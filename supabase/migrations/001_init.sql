-- ============================================================================
-- MUTABAAH - SUPABASE POSTGRESQL SCHEMA & MULTI-ADMIN ISOLATION RLS MIGRATION
-- Arsitektur Multi-Kamar / Multi-Admin:
--   - Setiap akun Admin (ustadzah_accounts / auth.users) memiliki ruang sendiri
--   - Setiap santri_accounts terikat ke admin_id milik Admin yang mendaftarkannya
--   - Satu Admin hanya dapat melihat, mengelola, dan memantau santri miliknya
--   - Tidak ada batasan jumlah Admin (terbuka untuk penggunaan umum)
-- Hemat Egress (< 5 GB Free Tier):
--   1. Struktur padat 1 row = 1 santri per hari pada daily_logs
--   2. Tanpa storage media/foto
--   3. Index teroptimasi untuk query admin_id + tanggal = HARI_INI + pagination
--   4. Timestamp server WIB (Asia/Jakarta) anti-manipulasi jam HP
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper fungsi tanggal hari ini dalam WIB (Asia/Jakarta)
CREATE OR REPLACE FUNCTION public.wib_today()
RETURNS DATE
LANGUAGE sql
STABLE
AS $$
  SELECT (NOW() AT TIME ZONE 'Asia/Jakarta')::date;
$$;

-- Helper fungsi waktu server sekarang
CREATE OR REPLACE FUNCTION public.server_now()
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
AS $$
  SELECT NOW();
$$;

-- 1. TABEL AKUN ADMIN (Terhubung ke Supabase Auth auth.users)
CREATE TABLE IF NOT EXISTS public.ustadzah_accounts (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nama TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. TABEL AKUN SANTRI (Terpisah per Admin via admin_id, tanpa self-signup)
CREATE TABLE IF NOT EXISTS public.santri_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES public.ustadzah_accounts(id) ON DELETE CASCADE,
  nama_lengkap TEXT NOT NULL,
  kelas TEXT NOT NULL DEFAULT '',
  kamar TEXT NOT NULL DEFAULT '',
  kelas_kamar TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  pin_encrypted TEXT,
  parent_pin_hash TEXT,
  must_change_pin BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Upgrade aman jika tabel santri_accounts sudah pernah dibuat sebelumnya
ALTER TABLE public.santri_accounts
  ADD COLUMN IF NOT EXISTS admin_id UUID REFERENCES public.ustadzah_accounts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS kelas TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS kamar TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pin_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS parent_pin_hash TEXT,
  ADD COLUMN IF NOT EXISTS must_change_pin BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.santri_accounts
  ALTER COLUMN must_change_pin SET DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_santri_admin_active_nama
  ON public.santri_accounts (admin_id, is_active, nama_lengkap);

-- 3. TABEL LAPORAN HARIAN PADAT (1 Row = 1 Santri per Hari)
CREATE TABLE IF NOT EXISTS public.daily_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  santri_id UUID NOT NULL REFERENCES public.santri_accounts(id) ON DELETE CASCADE,
  tanggal DATE NOT NULL DEFAULT public.wib_today(),
  sholat_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  tilawah_surah TEXT NOT NULL DEFAULT '',
  tilawah_halaman INTEGER NOT NULL DEFAULT 0 CHECK (tilawah_halaman >= 0 AND tilawah_halaman <= 604),
  wirid_status TEXT NOT NULL DEFAULT 'Belum' CHECK (wirid_status IN ('Selesai', 'Sebagian', 'Belum')),
  bantu_ortu_catatan TEXT NOT NULL DEFAULT '',
  parent_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  ibadah_lain_catatan TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  edit_count INTEGER NOT NULL DEFAULT 0 CHECK (edit_count >= 0),
  anomaly_flags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  CONSTRAINT uq_daily_log_santri_tanggal UNIQUE (santri_id, tanggal)
);

CREATE INDEX IF NOT EXISTS idx_daily_logs_tanggal_submitted
  ON public.daily_logs (tanggal, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_daily_logs_santri_tanggal
  ON public.daily_logs (santri_id, tanggal DESC);

-- 4. TABEL AUDIT TRAIL PERUBAHAN (Hanya di-fetch lazy saat Admin membuka detail)
CREATE TABLE IF NOT EXISTS public.log_audit_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  daily_log_id UUID NOT NULL REFERENCES public.daily_logs(id) ON DELETE CASCADE,
  field_changed TEXT NOT NULL,
  old_value TEXT NOT NULL DEFAULT '',
  new_value TEXT NOT NULL DEFAULT '',
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_history_log_id
  ON public.log_audit_history (daily_log_id, changed_at DESC);

-- Hapus view publik lama agar daftar nama santri tidak terekspos ke anon
DROP VIEW IF EXISTS public.santri_directory;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) - ISOLASI PER ADMIN / KAMAR
-- ============================================================================
ALTER TABLE public.ustadzah_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.santri_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.log_audit_history ENABLE ROW LEVEL SECURITY;

-- Helper check apakah user saat ini adalah Admin terdaftar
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

-- Helper ambil santri_id dari JWT custom claim (jika diakses via Edge/JWT santri)
CREATE OR REPLACE FUNCTION public.current_santri_id()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claims', true)::jsonb ->> 'santri_id', '')::uuid;
$$;

-- Policy ustadzah_accounts (setiap admin hanya mengakses profilnya sendiri)
DROP POLICY IF EXISTS "ustadzah_select_self" ON public.ustadzah_accounts;
CREATE POLICY "ustadzah_select_self"
  ON public.ustadzah_accounts FOR SELECT
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "ustadzah_insert_self" ON public.ustadzah_accounts;
CREATE POLICY "ustadzah_insert_self"
  ON public.ustadzah_accounts FOR INSERT
  WITH CHECK (auth.uid() = id);

-- Policy santri_accounts (setiap admin hanya mengelola santri miliknya: admin_id = auth.uid())
DROP POLICY IF EXISTS "ustadzah_manage_santri" ON public.santri_accounts;
DROP POLICY IF EXISTS "ustadzah_manage_own_santri" ON public.santri_accounts;
CREATE POLICY "ustadzah_manage_own_santri"
  ON public.santri_accounts FOR ALL
  USING (admin_id = auth.uid())
  WITH CHECK (admin_id = auth.uid());

-- Policy daily_logs (Admin hanya melihat log santri miliknya; Santri hanya miliknya sendiri)
DROP POLICY IF EXISTS "ustadzah_read_all_logs" ON public.daily_logs;
DROP POLICY IF EXISTS "ustadzah_read_own_santri_logs" ON public.daily_logs;
CREATE POLICY "ustadzah_read_own_santri_logs"
  ON public.daily_logs FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.santri_accounts s
      WHERE s.id = daily_logs.santri_id
        AND s.admin_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "santri_read_own_logs" ON public.daily_logs;
CREATE POLICY "santri_read_own_logs"
  ON public.daily_logs FOR SELECT
  USING (santri_id = public.current_santri_id());

DROP POLICY IF EXISTS "santri_insert_own_logs" ON public.daily_logs;
CREATE POLICY "santri_insert_own_logs"
  ON public.daily_logs FOR INSERT
  WITH CHECK (santri_id = public.current_santri_id());

DROP POLICY IF EXISTS "santri_update_own_logs_within_20m" ON public.daily_logs;
CREATE POLICY "santri_update_own_logs_within_20m"
  ON public.daily_logs FOR UPDATE
  USING (santri_id = public.current_santri_id())
  WITH CHECK (santri_id = public.current_santri_id());

-- Policy log_audit_history (Admin hanya melihat audit trail log santri miliknya)
DROP POLICY IF EXISTS "ustadzah_read_audit_history" ON public.log_audit_history;
DROP POLICY IF EXISTS "ustadzah_read_own_audit_history" ON public.log_audit_history;
CREATE POLICY "ustadzah_read_own_audit_history"
  ON public.log_audit_history FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.daily_logs d
      JOIN public.santri_accounts s ON s.id = d.santri_id
      WHERE d.id = log_audit_history.daily_log_id
        AND s.admin_id = auth.uid()
    )
  );

-- 5. TABEL PENGATURAN JAM LAPORAN SHOLAT PER ADMIN
CREATE TABLE IF NOT EXISTS public.admin_sholat_settings (
  admin_id UUID PRIMARY KEY REFERENCES public.ustadzah_accounts(id) ON DELETE CASCADE,
  sholat_windows JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.admin_sholat_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ustadzah_manage_own_sholat_settings" ON public.admin_sholat_settings;
CREATE POLICY "ustadzah_manage_own_sholat_settings"
  ON public.admin_sholat_settings FOR ALL
  USING (admin_id = auth.uid())
  WITH CHECK (admin_id = auth.uid());

-- ============================================================================
-- GRANTS UNTUK SERVICE_ROLE & AUTHENTICATED
-- ============================================================================
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO postgres, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.ustadzah_accounts,
  public.santri_accounts,
  public.daily_logs,
  public.log_audit_history,
  public.admin_sholat_settings
TO authenticated;

