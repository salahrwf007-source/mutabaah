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

export interface MonthCalendarDaySummary {
  tanggal: string;
  sudahLaporCount: number;
  terlambatCount: number;
  anomaliCount: number;
}

export interface SantriAccountRow {
  id: string;
  admin_id?: string;
  nama_lengkap: string;
  kelas: string;
  kamar: string;
  kelas_kamar: string;
  has_credential_pin?: boolean;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface DailyLogRow {
  id: string;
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
