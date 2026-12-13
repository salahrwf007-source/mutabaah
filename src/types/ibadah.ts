export type SholatKey =
  | 'subuh'
  | 'dhuha'
  | 'dzuhur'
  | 'ashar'
  | 'maghrib'
  | 'isya'
  | 'tahajud';

export type SholatStatus = 'Jamaah' | 'Munfarid';

export interface SholatSlotEntry {
  status: SholatStatus;
  reported_at: string;
  is_late_report: boolean;
}

export type SholatDataMap = Partial<Record<SholatKey, SholatSlotEntry>>;

export interface SholatTimeWindow {
  startMinutes: number;
  endMinutes: number;
}

export type SholatWindowsMap = Record<SholatKey, SholatTimeWindow>;

export const DEFAULT_SHOLAT_WINDOWS: SholatWindowsMap = {
  subuh: { startMinutes: 4 * 60, endMinutes: 10 * 60 },
  dhuha: { startMinutes: 6 * 60, endMinutes: 11 * 60 + 30 },
  dzuhur: { startMinutes: 11 * 60 + 30, endMinutes: 16 * 60 },
  ashar: { startMinutes: 14 * 60 + 45, endMinutes: 19 * 60 + 30 },
  maghrib: { startMinutes: 17 * 60 + 30, endMinutes: 21 * 60 + 30 },
  isya: { startMinutes: 18 * 60 + 45, endMinutes: 23 * 60 + 59 },
  tahajud: { startMinutes: 1 * 60, endMinutes: 5 * 60 },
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

export type SlotWindowState =
  | 'reported'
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
}): SlotWindowState {
  const { slotKey, tanggal, todayWib, currentWibMinutes, windows, entry } = params;
  if (entry) return 'reported';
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
}) {
  const { tanggal, todayWib, currentWibMinutes, windows, sholatData } = params;
  return SHOLAT_LIST.filter(
    (slot) =>
      getSlotWindowState({
        slotKey: slot.key,
        tanggal,
        todayWib,
        currentWibMinutes,
        windows,
        entry: sholatData?.[slot.key] || null,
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

export type OutboxEntity = 'daily_log' | 'santri_account' | 'sholat_windows';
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
  sholat_windows?: SholatWindowsMap;
  sholat_windows_updated_at?: string | null;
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
  sholat_windows?: SholatWindowsMap;
  sholat_windows_updated_at?: string | null;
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
  santriList: SantriAccountRow[];
  logsByKey: Record<string, DailyLogRow>;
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
  { key: 'subuh', label: 'Subuh', cutoffLabel: '04:00 – 10:00 WIB', cutoffMinutes: 10 * 60 },
  { key: 'dhuha', label: 'Dhuha', cutoffLabel: '06:00 – 11:30 WIB', cutoffMinutes: 11 * 60 + 30 },
  { key: 'dzuhur', label: 'Dzuhur', cutoffLabel: '11:30 – 16:00 WIB', cutoffMinutes: 16 * 60 },
  { key: 'ashar', label: 'Ashar', cutoffLabel: '14:45 – 19:30 WIB', cutoffMinutes: 19 * 60 + 30 },
  { key: 'maghrib', label: 'Maghrib', cutoffLabel: '17:30 – 21:30 WIB', cutoffMinutes: 21 * 60 + 30 },
  { key: 'isya', label: 'Isya', cutoffLabel: '18:45 – 23:59 WIB', cutoffMinutes: 23 * 60 + 59 },
  { key: 'tahajud', label: 'Tahajud', cutoffLabel: '01:00 – 05:00 WIB', cutoffMinutes: 5 * 60 },
];

export const SHOLAT_STATUS_OPTIONS: SholatStatus[] = ['Jamaah', 'Munfarid'];
