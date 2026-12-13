-- ============================================================================
-- MUTABAAH - MIGRASI 002: REALTIME MESH, DELTA CURSOR SYNC, IDEMPOTENSI & KEAMANAN 42501
-- Jalankan skrip ini di SQL Editor Supabase setelah 001_init.sql.
-- Aman dijalankan ulang (idempoten).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. KOLOM DELTA SYNC, TENANT (admin_id), & UUID IDEMPOTENSI
ALTER TABLE public.santri_accounts
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS uuid UUID DEFAULT gen_random_uuid();

UPDATE public.santri_accounts
SET uuid = id
WHERE uuid IS NULL;

ALTER TABLE public.santri_accounts
  ALTER COLUMN uuid SET DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS idx_santri_accounts_uuid
  ON public.santri_accounts (uuid);

CREATE INDEX IF NOT EXISTS idx_santri_admin_updated
  ON public.santri_accounts (admin_id, updated_at DESC);

ALTER TABLE public.daily_logs
  ADD COLUMN IF NOT EXISTS admin_id UUID REFERENCES public.ustadzah_accounts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS uuid UUID DEFAULT gen_random_uuid();

-- Backfill admin_id dan uuid pada daily_logs yang sudah ada
UPDATE public.daily_logs d
SET
  admin_id = COALESCE(d.admin_id, s.admin_id),
  uuid = COALESCE(d.uuid, d.id)
FROM public.santri_accounts s
WHERE s.id = d.santri_id
  AND (d.admin_id IS NULL OR d.uuid IS NULL);

ALTER TABLE public.daily_logs
  ALTER COLUMN uuid SET DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_logs_uuid
  ON public.daily_logs (uuid);

CREATE INDEX IF NOT EXISTS idx_daily_logs_admin_updated
  ON public.daily_logs (admin_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_daily_logs_santri_updated
  ON public.daily_logs (santri_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_daily_logs_admin_tanggal
  ON public.daily_logs (admin_id, tanggal DESC);

-- 2. TRIGGER OTOMATIS updated_at & SINKRONISASI TENANT admin_id PADA daily_logs
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();
  IF TG_TABLE_NAME = 'santri_accounts' THEN
    NEW.uuid := COALESCE(NEW.uuid, NEW.id, gen_random_uuid());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_santri_accounts_updated_at ON public.santri_accounts;
CREATE TRIGGER trg_santri_accounts_updated_at
  BEFORE UPDATE ON public.santri_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_admin_sholat_settings_updated_at ON public.admin_sholat_settings;
CREATE TRIGGER trg_admin_sholat_settings_updated_at
  BEFORE UPDATE ON public.admin_sholat_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

CREATE OR REPLACE FUNCTION public.sync_daily_log_tenant_and_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_id UUID;
BEGIN
  IF NEW.admin_id IS NULL OR (TG_OP = 'UPDATE' AND NEW.santri_id IS DISTINCT FROM OLD.santri_id) THEN
    SELECT admin_id INTO v_admin_id
    FROM public.santri_accounts
    WHERE id = NEW.santri_id
    LIMIT 1;
    NEW.admin_id := v_admin_id;
  END IF;

  NEW.uuid := COALESCE(NEW.uuid, NEW.id, gen_random_uuid());
  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := GREATEST(COALESCE(NEW.updated_at, NOW()), NOW());
  ELSE
    NEW.updated_at := COALESCE(NEW.updated_at, NOW());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_daily_logs_tenant_updated_at ON public.daily_logs;
CREATE TRIGGER trg_daily_logs_tenant_updated_at
  BEFORE INSERT OR UPDATE ON public.daily_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_daily_log_tenant_and_updated_at();

-- 3. HELPER RLS SECURITY DEFINER & KEBIJAKAN MULTI-ADMIN
CREATE OR REPLACE FUNCTION public.is_ustadzah()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.ustadzah_accounts WHERE id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.current_santri_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NULLIF(current_setting('request.jwt.claims', true)::jsonb ->> 'santri_id', '')::uuid;
$$;

DROP POLICY IF EXISTS "ustadzah_read_own_santri_logs" ON public.daily_logs;
CREATE POLICY "ustadzah_read_own_santri_logs"
  ON public.daily_logs FOR SELECT
  USING (
    admin_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.santri_accounts s
      WHERE s.id = daily_logs.santri_id
        AND s.admin_id = auth.uid()
    )
  );

-- 4. RPC VERIFIKASI LOGIN SANTRI AMAN (TIDAK MEMBUKA LIST PIN KE ANON)
-- Catatan: mendukung hash bcrypt pgcrypto (prefix $2a$/$2b$) apabila login langsung via RPC,
-- sementara login PIN scrypt tetap diproses oleh Edge Function ibadah-api tanpa ekspos pin_hash ke publik.
CREATE OR REPLACE FUNCTION public.verify_santri_login(p_nama TEXT, p_pin TEXT)
RETURNS TABLE (
  id UUID,
  admin_id UUID,
  nama_lengkap TEXT,
  kelas TEXT,
  kamar TEXT,
  kelas_kamar TEXT,
  is_active BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_nama TEXT := TRIM(COALESCE(p_nama, ''));
  v_pin TEXT := TRIM(COALESCE(p_pin, ''));
BEGIN
  IF v_nama = '' OR v_pin !~ '^\d{4,6}$' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    s.admin_id,
    s.nama_lengkap,
    s.kelas,
    s.kamar,
    s.kelas_kamar,
    s.is_active
  FROM public.santri_accounts s
  WHERE s.is_active = TRUE
    AND LOWER(TRIM(s.nama_lengkap)) = LOWER(v_nama)
    AND (
      (s.pin_hash LIKE '$2%' AND crypt(v_pin, s.pin_hash) = s.pin_hash)
    );
END;
$$;

-- RPC Diagnostik Koneksi Ringan (tanpa { head: true } agar pesan error PostgREST terlihat jelas)
CREATE OR REPLACE FUNCTION public.mutabaah_connection_diagnostic()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'ok', true,
    'server_now', NOW(),
    'wib_today', public.wib_today()
  );
$$;

-- 5. SUPABASE REALTIME PUBLICATION & REPLICA IDENTITY FULL
ALTER TABLE public.daily_logs REPLICA IDENTITY FULL;
ALTER TABLE public.santri_accounts REPLICA IDENTITY FULL;
ALTER TABLE public.admin_sholat_settings REPLICA IDENTITY FULL;

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.daily_logs;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.santri_accounts;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_sholat_settings;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
  END;
END;
$$;

-- 6. PERMISSIONS & PENCEGAHAN ERROR 42501 (PERMISSION DENIED)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_ustadzah() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_santri_id() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_santri_login(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mutabaah_connection_diagnostic() TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL PRIVILEGES ON SEQUENCES TO anon, authenticated, service_role;
