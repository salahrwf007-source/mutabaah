-- ============================================================================
-- MUTABAAH - MIGRASI 003: SISTEM UDZUR HAID HYBRID (MANDIRI + KONTROL USTADZAH)
-- Jalankan skrip ini di SQL Editor Supabase setelah 001_init.sql & 002_realtime_delta_sync.sql.
-- Aman dijalankan ulang (idempoten).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. TABEL PERIODE HAID SANTRI (Multi-Admin Isolated via admin_id)
CREATE TABLE IF NOT EXISTS public.santri_haid_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES public.ustadzah_accounts(id) ON DELETE CASCADE,
  santri_id UUID NOT NULL REFERENCES public.santri_accounts(id) ON DELETE CASCADE,
  start_date DATE NOT NULL DEFAULT public.wib_today(),
  start_slot TEXT NOT NULL CHECK (
    start_slot IN ('tahajud', 'subuh', 'dhuha', 'dzuhur', 'ashar', 'maghrib', 'isya')
  ),
  end_date DATE,
  end_slot TEXT CHECK (
    end_slot IS NULL
    OR end_slot IN ('tahajud', 'subuh', 'dhuha', 'dzuhur', 'ashar', 'maghrib', 'isya', 'after_all')
  ),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  note TEXT NOT NULL DEFAULT '',
  started_by_role TEXT NOT NULL DEFAULT 'santri' CHECK (started_by_role IN ('santri', 'ustadzah')),
  ended_by_role TEXT CHECK (ended_by_role IS NULL OR ended_by_role IN ('santri', 'ustadzah')),
  ended_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_haid_dates_order CHECK (end_date IS NULL OR end_date >= start_date)
);

-- Pastikan maksimal 1 periode haid berstatus 'active' per santri pada satu waktu
CREATE UNIQUE INDEX IF NOT EXISTS uq_santri_haid_one_active
  ON public.santri_haid_periods (santri_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_santri_haid_admin_status
  ON public.santri_haid_periods (admin_id, status, start_date DESC);

CREATE INDEX IF NOT EXISTS idx_santri_haid_santri_dates
  ON public.santri_haid_periods (santri_id, start_date DESC);

CREATE INDEX IF NOT EXISTS idx_santri_haid_admin_updated
  ON public.santri_haid_periods (admin_id, updated_at DESC);

-- 2. TRIGGER OTOMATIS updated_at & TENANT admin_id
CREATE OR REPLACE FUNCTION public.sync_haid_period_tenant_and_updated_at()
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

  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := GREATEST(COALESCE(NEW.updated_at, NOW()), NOW());
  ELSE
    NEW.updated_at := COALESCE(NEW.updated_at, NOW());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_santri_haid_periods_updated_at ON public.santri_haid_periods;
CREATE TRIGGER trg_santri_haid_periods_updated_at
  BEFORE INSERT OR UPDATE ON public.santri_haid_periods
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_haid_period_tenant_and_updated_at();

-- 3. ROW LEVEL SECURITY (RLS) - ISOLASI MULTI-ADMIN & HAK SANTRI
ALTER TABLE public.santri_haid_periods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ustadzah_manage_own_santri_haid" ON public.santri_haid_periods;
CREATE POLICY "ustadzah_manage_own_santri_haid"
  ON public.santri_haid_periods FOR ALL
  USING (admin_id = auth.uid())
  WITH CHECK (admin_id = auth.uid());

DROP POLICY IF EXISTS "santri_read_own_haid" ON public.santri_haid_periods;
CREATE POLICY "santri_read_own_haid"
  ON public.santri_haid_periods FOR SELECT
  USING (santri_id = public.current_santri_id());

DROP POLICY IF EXISTS "santri_insert_own_haid" ON public.santri_haid_periods;
CREATE POLICY "santri_insert_own_haid"
  ON public.santri_haid_periods FOR INSERT
  WITH CHECK (santri_id = public.current_santri_id());

DROP POLICY IF EXISTS "santri_update_own_haid" ON public.santri_haid_periods;
CREATE POLICY "santri_update_own_haid"
  ON public.santri_haid_periods FOR UPDATE
  USING (santri_id = public.current_santri_id())
  WITH CHECK (santri_id = public.current_santri_id());

-- 4. SUPABASE REALTIME PUBLICATION & REPLICA IDENTITY
ALTER TABLE public.santri_haid_periods REPLICA IDENTITY FULL;

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.santri_haid_periods;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
  END;
END;
$$;

-- 5. GRANTS
GRANT SELECT, INSERT, UPDATE, DELETE ON public.santri_haid_periods TO anon, authenticated, service_role;
