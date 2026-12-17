export type SholatKey =
  | 'subuh'
  | 'dhuha'
  | 'dzuhur'
  | 'ashar'
  | 'maghrib'
  | 'isya'
  | 'tahajud';

export type SholatStatus = 'Jamaah' | 'Munfarid' | 'Haid';

export type HaidEndSlot = SholatKey | 'after_all';
export type HaidPeriodStatus = 'active' | 'completed' | 'cancelled';

export interface HaidPeriodRow {
  id: string;
  admin_id?: string;
  santri_id: string;
  start_date: string; // YYYY-MM-DD (WIB)
  start_slot: SholatKey;
  end_date: string | null; // YYYY-MM-DD (WIB) or null while active
  end_slot: HaidEndSlot | null; // Slot when santri is suci again (slots < end_slot are still Haid)
  status: HaidPeriodStatus;
  note: string;
  started_by_role: 'santri' | 'ustadzah';
  ended_by_role: 'santri' | 'ustadzah' | null;
  ended_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string;
  created_at: string;
  updated_at: string;
}

export interface HaidAlertItem {
  code: 'melewati_kebiasaan' | 'batas_fikih_15_hari' | 'jarak_suci_pendek' | 'frekuensi_tinggi';
  severity: 'warning' | 'danger';
  label: string;
  detail: string;
}

export const CHRONO_SHOLAT_ORDER: SholatKey[] = [
  'tahajud',
  'subuh',
  'dhuha',
  'dzuhur',
  'ashar',
  'maghrib',
  'isya',
];

export const CHRONO_SLOT_INDEX: Record<SholatKey, number> = {
  tahajud: 0,
  subuh: 1,
  dhuha: 2,
  dzuhur: 3,
  ashar: 4,
  maghrib: 5,
  isya: 6,
};

export const SHOLAT_LABEL_MAP: Record<SholatKey, string> = {
  subuh: 'Subuh',
  dhuha: 'Dhuha',
  dzuhur: 'Dzuhur',
  ashar: 'Ashar',
  maghrib: 'Maghrib',
  isya: 'Isya',
  tahajud: 'Tahajud',
};

export interface SholatSlotEntry {
  status: SholatStatus;
  reported_at: string;
  is_late_report: boolean;
  city_name?: string;
  tz_offset_hours?: number;
  latitude?: number;
  longitude?: number;
  location_source?: 'gps' | 'city' | 'pesantren';
}

export type SholatDataMap = Partial<Record<SholatKey, SholatSlotEntry>>;

export interface SholatTimeWindow {
  startMinutes: number;
  endMinutes: number;
}

export type SholatWindowsMap = Record<SholatKey, SholatTimeWindow>;

export type PrayerNotifSlotKey = 'subuh' | 'dhuha' | 'dzuhur' | 'ashar' | 'maghrib' | 'isya';

export const PRAYER_NOTIF_SLOTS: PrayerNotifSlotKey[] = [
  'subuh',
  'dhuha',
  'dzuhur',
  'ashar',
  'maghrib',
  'isya',
];

export type PrayerNotificationSoundMode = 'adzan' | 'chime' | 'silent';

/**
 * Mode jadwal laporan:
 * - 'pesantren' (default): Semua santri wajib ikut lokasi & jadwal pesantren (0% celah ganti kota).
 * - 'daerah': Mode liburan / luar daerah — tiap santri ikut zona waktu & jadwal daerah masing-masing
 *   dengan proteksi GPS-first, kunci lokasi 24 jam, dan penanda perubahan lokasi di Admin.
 */
export type ScheduleLocationMode = 'pesantren' | 'daerah';

export interface PrayerLocationConfig {
  latitude: number;
  longitude: number;
  city_name: string;
  province?: string;
  timezone: string;
  tz_offset_hours: number;
  minute_offset: number;
  source: 'gps' | 'city' | 'default';
  schedule_mode?: ScheduleLocationMode;
  updated_at?: string;
}

export interface ComputedPrayerDay {
  tanggal: string;
  subuh: number;
  syuruq: number;
  dhuhaStart: number;
  dhuhaEnd: number;
  dzuhur: number;
  ashar: number;
  maghrib: number;
  isya: number;
  tahajudStart: number;
  tahajudEnd: number;
}

export interface PrayerReminderPreferences {
  enabled: boolean;
  soundMode: PrayerNotificationSoundMode;
  slots: Record<PrayerNotifSlotKey, boolean>;
  updatedAt: string;
}

export const DEFAULT_SHOLAT_WINDOWS: SholatWindowsMap = {
  subuh: { startMinutes: 4 * 60 + 25, endMinutes: 5 * 60 + 48 },
  dhuha: { startMinutes: 7 * 60, endMinutes: 11 * 60 },
  dzuhur: { startMinutes: 11 * 60 + 50, endMinutes: 15 * 60 + 10 },
  ashar: { startMinutes: 15 * 60 + 10, endMinutes: 17 * 60 + 55 },
  maghrib: { startMinutes: 17 * 60 + 55, endMinutes: 19 * 60 + 8 },
  isya: { startMinutes: 19 * 60 + 8, endMinutes: 23 * 60 + 59 },
  tahajud: { startMinutes: 1 * 60, endMinutes: 4 * 60 + 25 },
};

export function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.floor(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function parseHHMMToMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function diffCalendarDays(startDate: string, endDate: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return 0;
  }
  const s = Date.parse(`${startDate}T00:00:00Z`);
  const e = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(s) || Number.isNaN(e)) return 0;
  return Math.round((e - s) / 86_400_000);
}

export function getHaidDurationDays(period: HaidPeriodRow, todayWib: string): number {
  const refEnd = period.status === 'active' ? todayWib : period.end_date || todayWib;
  return Math.max(1, diffCalendarDays(period.start_date, refEnd) + 1);
}

export function isSlotCoveredByHaidPeriod(
  period: HaidPeriodRow,
  tanggal: string,
  slotKey: SholatKey,
  todayWib?: string
): boolean {
  if (period.status === 'cancelled') return false;
  if (!tanggal || !period.start_date) return false;
  if (tanggal < period.start_date) return false;
  if (todayWib && tanggal > todayWib) return false;

  const slotIdx = CHRONO_SLOT_INDEX[slotKey];
  const startIdx = CHRONO_SLOT_INDEX[period.start_slot] ?? 0;

  if (tanggal === period.start_date && slotIdx < startIdx) {
    return false;
  }

  if (period.status === 'active') {
    return true;
  }

  // Completed period
  if (!period.end_date) return false;
  if (tanggal > period.end_date) return false;
  if (tanggal === period.end_date) {
    if (!period.end_slot || period.end_slot === 'after_all') {
      return true;
    }
    const endIdx = CHRONO_SLOT_INDEX[period.end_slot];
    if (typeof endIdx === 'number') {
      return slotIdx < endIdx;
    }
  }
  return true;
}

export function findCoveringHaidPeriod(
  haidPeriods: HaidPeriodRow[] | null | undefined,
  tanggal: string,
  slotKey: SholatKey,
  todayWib?: string
): HaidPeriodRow | null {
  if (!haidPeriods || haidPeriods.length === 0) return null;
  for (const period of haidPeriods) {
    if (isSlotCoveredByHaidPeriod(period, tanggal, slotKey, todayWib)) {
      return period;
    }
  }
  return null;
}

export function isDateHasHaidCoverage(
  haidPeriods: HaidPeriodRow[] | null | undefined,
  tanggal: string,
  todayWib?: string
): boolean {
  if (!haidPeriods || haidPeriods.length === 0) return false;
  return CHRONO_SHOLAT_ORDER.some((slot) =>
    Boolean(findCoveringHaidPeriod(haidPeriods, tanggal, slot, todayWib))
  );
}

export function getActiveHaidPeriod(
  haidPeriods: HaidPeriodRow[] | null | undefined
): HaidPeriodRow | null {
  if (!haidPeriods || haidPeriods.length === 0) return null;
  return haidPeriods.find((p) => p.status === 'active') || null;
}

export function evaluateHaidAlerts(
  target: HaidPeriodRow,
  allSantriPeriods: HaidPeriodRow[],
  todayWib: string
): HaidAlertItem[] {
  if (target.status === 'cancelled') return [];
  const alerts: HaidAlertItem[] = [];
  const durationDays = getHaidDurationDays(target, todayWib);

  if (durationDays > 15) {
    alerts.push({
      code: 'batas_fikih_15_hari',
      severity: 'danger',
      label: `Hari ke-${durationDays} (>15 hari)`,
      detail: `Sudah berlangsung ${durationDays} hari, melewati batas maksimal haid 15 hari (hukum istihadhah). Mohon dicek Ustadzah.`,
    });
  } else if (durationDays > 7) {
    alerts.push({
      code: 'melewati_kebiasaan',
      severity: 'warning',
      label: `Hari ke-${durationDays} (>7 hari)`,
      detail: `Sudah berlangsung ${durationDays} hari (melebihi kebiasaan 7 hari). Pastikan santri tidak lupa menandai suci.`,
    });
  }

  // Check purity gap from previous non-cancelled completed period (< 15 days minimal suci dalam fikih)
  const previousCompleted = allSantriPeriods
    .filter(
      (p) =>
        p.id !== target.id &&
        p.status === 'completed' &&
        Boolean(p.end_date) &&
        (p.end_date as string) <= target.start_date
    )
    .sort((a, b) => (b.end_date || '').localeCompare(a.end_date || ''));

  if (previousCompleted.length > 0 && previousCompleted[0].end_date) {
    const cleanGapDays = diffCalendarDays(previousCompleted[0].end_date, target.start_date);
    if (cleanGapDays < 15) {
      alerts.push({
        code: 'jarak_suci_pendek',
        severity: 'danger',
        label: `Jarak suci ${Math.max(0, cleanGapDays)} hari`,
        detail: `Jarak suci dari haid sebelumnya hanya ${Math.max(0, cleanGapDays)} hari (di bawah batas minimal suci 15 hari). Perlu dicek Ustadzah.`,
      });
    }
  }

  // Check frequency: >= 2 non-cancelled periods started within 20 days ending at target.start_date
  const recentCount = allSantriPeriods.filter((p) => {
    if (p.status === 'cancelled') return false;
    const diff = diffCalendarDays(p.start_date, target.start_date);
    return diff >= 0 && diff <= 20;
  }).length;

  if (recentCount >= 2) {
    alerts.push({
      code: 'frekuensi_tinggi',
      severity: 'warning',
      label: `${recentCount}x dalam 20 hari`,
      detail: `Tercatat ${recentCount} periode haid dalam rentang 20 hari terakhir. Mohon dikonfirmasi.`,
    });
  }

  return alerts;
}

export function getSuggestedStartSlotForWibMinutes(
  wibMinutes: number,
  windows?: SholatWindowsMap | null,
  existingSholatData?: SholatDataMap | null
): SholatKey {
  const winMap = windows || DEFAULT_SHOLAT_WINDOWS;
  // Prefer currently open unreported slot
  for (const key of CHRONO_SHOLAT_ORDER) {
    if (existingSholatData?.[key]) continue;
    const w = winMap[key] || DEFAULT_SHOLAT_WINDOWS[key];
    if (wibMinutes >= w.startMinutes && wibMinutes <= w.endMinutes) {
      return key;
    }
  }
  // Otherwise next upcoming unreported slot
  for (const key of CHRONO_SHOLAT_ORDER) {
    if (existingSholatData?.[key]) continue;
    const w = winMap[key] || DEFAULT_SHOLAT_WINDOWS[key];
    if (wibMinutes < w.startMinutes) {
      return key;
    }
  }
  return 'isya';
}

export type SlotWindowState =
  | 'reported'
  | 'haid'
  | 'before_start'
  | 'open'
  | 'missed_punished';

export function getWibDateFromMs(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
  }
}

export function getWibMinutesFromMs(ms: number): number {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(new Date(ms));
    const hStr = parts.find((p) => p.type === 'hour')?.value || '0';
    const mStr = parts.find((p) => p.type === 'minute')?.value || '0';
    const hour = Number(hStr === '24' ? '0' : hStr);
    return hour * 60 + Number(mStr);
  } catch {
    return 12 * 60;
  }
}

export function getSlotWindowState(params: {
  slotKey: SholatKey;
  tanggal: string;
  todayWib: string;
  currentWibMinutes: number;
  windows?: SholatWindowsMap | null;
  entry?: SholatSlotEntry | null;
  haidPeriods?: HaidPeriodRow[] | null;
}): SlotWindowState {
  const { slotKey, tanggal, todayWib, currentWibMinutes, windows, entry, haidPeriods } = params;
  if (entry) {
    return entry.status === 'Haid' ? 'haid' : 'reported';
  }
  if (findCoveringHaidPeriod(haidPeriods, tanggal, slotKey, todayWib)) {
    return 'haid';
  }
  if (!tanggal || !todayWib) return 'before_start';
  if (tanggal > todayWib) return 'before_start';
  if (tanggal < todayWib) return 'missed_punished';

  const win = windows?.[slotKey] || DEFAULT_SHOLAT_WINDOWS[slotKey];
  if (currentWibMinutes < win.startMinutes) return 'before_start';
  if (currentWibMinutes > win.endMinutes) return 'missed_punished';
  return 'open';
}

export function getMissedPunishedSlots(params: {
  tanggal: string;
  todayWib: string;
  currentWibMinutes: number;
  windows?: SholatWindowsMap | null;
  sholatData?: SholatDataMap | null;
  haidPeriods?: HaidPeriodRow[] | null;
}) {
  const { tanggal, todayWib, currentWibMinutes, windows, sholatData, haidPeriods } = params;
  return SHOLAT_LIST.filter(
    (slot) =>
      getSlotWindowState({
        slotKey: slot.key,
        tanggal,
        todayWib,
        currentWibMinutes,
        windows,
        entry: sholatData?.[slot.key] || null,
        haidPeriods,
      }) === 'missed_punished'
  );
}

export interface MonthCalendarDaySummary {
  tanggal: string;
  sudahLaporCount: number;
  terlambatCount: number;
  anomaliCount: number;
}

export interface SantriAccountRow {
  id: string;
  admin_id?: string;
  uuid?: string;
  nama_lengkap: string;
  kelas: string;
  kamar: string;
  kelas_kamar: string;
  has_credential_pin?: boolean;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at?: string;
}

export interface DailyLogRow {
  id: string;
  admin_id?: string;
  uuid?: string;
  santri_id: string;
  tanggal: string;
  sholat_data: SholatDataMap;
  submitted_at: string;
  updated_at: string;
  edit_count: number;
  anomaly_flags: string[];
}

export interface UstadzahDailyLogView extends DailyLogRow {
  nama_lengkap: string;
  kelas: string;
  kamar: string;
  kelas_kamar: string;
}

export interface AuditHistoryItem {
  id: string;
  daily_log_id: string;
  field_changed: string;
  old_value: string;
  new_value: string;
  changed_at: string;
}

export interface AuthSessionUser {
  role: 'ustadzah' | 'santri';
  id: string;
  admin_id?: string;
  nama: string;
  email?: string;
  kelas?: string;
  kamar?: string;
  kelas_kamar?: string;
}

export interface AuthResponse {
  token: string;
  user: AuthSessionUser;
  mode: 'demo' | 'supabase';
  supabase_access_token?: string;
}

export type RegisterAdminResponse =
  | AuthResponse
  | {
      requires_email_confirmation: true;
      message: string;
      email: string;
    };

export interface ServerClockInfo {
  tanggal_wib: string;
  jam_wib: string;
  iso: string;
  mode: 'demo' | 'supabase';
  supabase_tables_ready?: boolean;
  reg_code_configured: boolean;
}

export type OutboxEntity = 'daily_log' | 'santri_account' | 'sholat_windows' | 'haid_period';
export type OutboxOperation = 'INSERT' | 'UPDATE' | 'DELETE';
export type OutboxSyncStatus = 'PENDING' | 'SYNCING' | 'SYNCED' | 'FAILED';

export interface OutboxItem {
  uuid: string;
  entity: OutboxEntity;
  operation: OutboxOperation;
  entityId: string;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  syncStatus: OutboxSyncStatus;
  attempts: number;
  lastError?: string;
  summaryLabel?: string;
}

export interface DeltaSyncAdminResponse {
  mode: 'full' | 'delta';
  server_now_iso: string;
  tanggal_wib_hari_ini: string;
  delta_cursor: string;
  santri_items: SantriAccountRow[];
  log_items: DailyLogRow[];
  haid_periods?: HaidPeriodRow[];
  sholat_windows?: SholatWindowsMap;
  sholat_windows_updated_at?: string | null;
  location_config?: PrayerLocationConfig | null;
  active_santri_ids?: string[];
  all_santri_ids?: string[];
}

export interface DeltaSyncSantriResponse {
  mode: 'full' | 'delta';
  server_now_iso: string;
  tanggal_wib_hari_ini: string;
  jam_wib: string;
  wib_minutes: number;
  delta_cursor: string;
  admin_id: string | null;
  santri: SantriAccountRow | null;
  log_items: DailyLogRow[];
  haid_periods?: HaidPeriodRow[];
  sholat_windows?: SholatWindowsMap;
  sholat_windows_updated_at?: string | null;
  location_config?: PrayerLocationConfig | null;
}

export interface RealtimeMeshEvent {
  originDeviceId: string;
  tenantId: string;
  entity: OutboxEntity;
  operation: OutboxOperation;
  entityId: string;
  updatedAt: string;
  dailyLog?: DailyLogRow;
  santriAccount?: SantriAccountRow;
  sholatWindows?: SholatWindowsMap;
  locationConfig?: PrayerLocationConfig | null;
  haidPeriod?: HaidPeriodRow;
}

export interface SyncDiagnosticResult {
  checkedAt: string;
  latencyMs: number;
  apiReachable: boolean;
  tablesReady: boolean;
  supabaseDirectOk: boolean;
  supabaseErrorCode?: string;
  supabaseErrorMessage?: string;
  rpcDiagnosticOk: boolean;
  rpcMessage?: string;
  realtimeConnected: boolean;
}

export interface SyncEngineSnapshot {
  initialized: boolean;
  tenantId: string;
  role: 'ustadzah' | 'santri';
  userId: string;
  isOnline: boolean;
  isRealtimeConnected: boolean;
  realtimeStatus: 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED';
  isSyncing: boolean;
  isFlushing: boolean;
  lastSyncedAt: string | null;
  lastFullPullAt: string | null;
  deltaCursor: string | null;
  lastError: string | null;
  tanggalWib: string;
  jamWib: string;
  serverOffsetMs: number;
  sholatWindows: SholatWindowsMap;
  prayerLocation: PrayerLocationConfig | null;
  santriList: SantriAccountRow[];
  logsByKey: Record<string, DailyLogRow>;
  haidPeriods: HaidPeriodRow[];
  outbox: OutboxItem[];
  pendingOutboxCount: number;
  failedOutboxCount: number;
}

export const SHOLAT_LIST: {
  key: SholatKey;
  label: string;
  cutoffLabel: string;
  cutoffMinutes: number;
}[] = [
  { key: 'subuh', label: 'Subuh', cutoffLabel: 'Otomatis Subuh – Syuruq', cutoffMinutes: 5 * 60 + 48 },
  { key: 'dhuha', label: 'Dhuha', cutoffLabel: '07:00 – 11:00', cutoffMinutes: 11 * 60 },
  { key: 'dzuhur', label: 'Dzuhur', cutoffLabel: 'Otomatis Dzuhur – Ashar', cutoffMinutes: 15 * 60 + 10 },
  { key: 'ashar', label: 'Ashar', cutoffLabel: 'Otomatis Ashar – Maghrib', cutoffMinutes: 17 * 60 + 55 },
  { key: 'maghrib', label: 'Maghrib', cutoffLabel: 'Otomatis Maghrib – Isya', cutoffMinutes: 19 * 60 + 8 },
  { key: 'isya', label: 'Isya', cutoffLabel: 'Otomatis Isya – 23:59', cutoffMinutes: 23 * 60 + 59 },
  { key: 'tahajud', label: 'Tahajud', cutoffLabel: '01:00 – Masuk Subuh', cutoffMinutes: 4 * 60 + 25 },
];

export const SHOLAT_STATUS_OPTIONS: SholatStatus[] = ['Jamaah', 'Munfarid'];

export function getScheduleMode(
  loc: PrayerLocationConfig | null | undefined
): ScheduleLocationMode {
  return loc?.schedule_mode === 'daerah' ? 'daerah' : 'pesantren';
}

export function extractLocationFromLog(
  log: DailyLogRow | null | undefined,
  minuteOffsetFallback = 0
): PrayerLocationConfig | null {
  if (!log?.sholat_data) return null;
  let latestEntry: SholatSlotEntry | null = null;
  let latestMs = -1;
  for (const key of CHRONO_SHOLAT_ORDER) {
    const entry = log.sholat_data[key];
    if (
      !entry ||
      typeof entry.latitude !== 'number' ||
      typeof entry.longitude !== 'number' ||
      !entry.city_name
    ) {
      continue;
    }
    const ms = new Date(entry.reported_at || 0).getTime();
    if (ms >= latestMs) {
      latestMs = ms;
      latestEntry = entry;
    }
  }
  if (!latestEntry || typeof latestEntry.latitude !== 'number' || typeof latestEntry.longitude !== 'number') {
    return null;
  }
  const tz =
    latestEntry.tz_offset_hours === 8 || latestEntry.tz_offset_hours === 9
      ? latestEntry.tz_offset_hours
      : 7;
  return {
    latitude: latestEntry.latitude,
    longitude: latestEntry.longitude,
    city_name: latestEntry.city_name || 'Indonesia',
    timezone: tz === 8 ? 'Asia/Makassar' : tz === 9 ? 'Asia/Jayapura' : 'Asia/Jakarta',
    tz_offset_hours: tz,
    minute_offset: minuteOffsetFallback,
    source: latestEntry.location_source === 'gps' ? 'gps' : 'city',
    updated_at: latestEntry.reported_at,
  };
}

export function formatTimeForTzOffset(
  isoString: string | null | undefined,
  tzOffsetHours?: number | null
): string {
  if (!isoString) return '-';
  const tz = tzOffsetHours === 8 || tzOffsetHours === 9 ? tzOffsetHours : 7;
  const tzLabel = tz === 8 ? 'WITA' : tz === 9 ? 'WIT' : 'WIB';
  try {
    const ms = new Date(isoString).getTime();
    if (Number.isNaN(ms)) return '-';
    const shifted = new Date(ms + tz * 3_600_000);
    const hh = String(shifted.getUTCHours()).padStart(2, '0');
    const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
    return `${hh}:${mm} ${tzLabel}`;
  } catch {
    return '-';
  }
}
