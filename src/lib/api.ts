import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type {
  AuditHistoryItem,
  AuthResponse,
  AuthSessionUser,
  DailyLogRow,
  DeltaSyncAdminResponse,
  DeltaSyncSantriResponse,
  HaidEndSlot,
  HaidPeriodRow,
  MonthCalendarDaySummary,
  PrayerLocationConfig,
  RegisterAdminResponse,
  SantriAccountRow,
  ServerClockInfo,
  SholatKey,
  SholatStatus,
  SholatWindowsMap,
  SyncDiagnosticResult,
  UstadzahDailyLogView,
} from '../types/ibadah';

import {
  SUPABASE_PROJECT_URL,
  SUPABASE_PUBLISHABLE_KEY,
  isSupabaseConfigured,
  supabaseClient,
} from './supabase';

const ENV_VARS =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

const EXPLICIT_API_BASE_URL = String(ENV_VARS.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

const DERIVED_EDGE_FUNCTION_URL = SUPABASE_PROJECT_URL
  ? `${SUPABASE_PROJECT_URL.replace(/\/+$/, '')}/functions/v1/ibadah-api`
  : '';

// Route all environments (web preview, Railway, and Capacitor Android APK)
// to the deployed Supabase Edge Function unless VITE_API_BASE_URL overrides it.
export const API_BASE_URL = EXPLICIT_API_BASE_URL || DERIVED_EDGE_FUNCTION_URL;

export function resolveApiUrl(url: string): string {
  if (url.startsWith('/api') && API_BASE_URL) {
    return `${API_BASE_URL}${url}`;
  }
  return url;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const isSupabaseEdgeTarget = API_BASE_URL.includes('.supabase.co/functions/');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'MutabaahApp',
    ...(isSupabaseEdgeTarget && SUPABASE_PUBLISHABLE_KEY
      ? { apikey: SUPABASE_PUBLISHABLE_KEY }
      : {}),
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else if (isSupabaseEdgeTarget && SUPABASE_PUBLISHABLE_KEY) {
    headers.Authorization = `Bearer ${SUPABASE_PUBLISHABLE_KEY}`;
  }

  const res = await fetch(resolveApiUrl(url), {
    cache: 'no-store',
    ...options,
    credentials: API_BASE_URL.startsWith('http') ? 'omit' : 'include',
    headers,
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    if (!res.ok) {
      throw new ApiError(`Permintaan gagal (${res.status})`, res.status);
    }
    throw new ApiError('Respons server tidak valid.', res.status);
  }
  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string'
        ? data.error
        : typeof data.message === 'string'
          ? data.message
          : `Permintaan gagal (${res.status})`;
    throw new ApiError(errMsg, res.status);
  }
  return data as T;
}

export async function fetchServerStatus(): Promise<ServerClockInfo> {
  return apiRequest<ServerClockInfo>('/api/system/status');
}

export async function fetchCurrentSession(
  token?: string | null
): Promise<{ user: AuthSessionUser; mode: 'demo' | 'supabase' }> {
  return apiRequest<{ user: AuthSessionUser; mode: 'demo' | 'supabase' }>(
    '/api/auth/me',
    {},
    token
  );
}

export async function logoutSession(token?: string | null): Promise<void> {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' }, token);
  } catch {
    // Ignore logout errors if offline
  }
}

export async function loginSantri(namaLengkap: string, pin: string): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/santri/login', {
    method: 'POST',
    body: JSON.stringify({ nama_lengkap: namaLengkap, pin }),
  });
}

export async function loginUstadzah(email: string, password: string): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/ustadzah/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function registerUstadzah(payload: {
  nama: string;
  email: string;
  password: string;
  regCode: string;
}): Promise<RegisterAdminResponse> {
  return apiRequest<RegisterAdminResponse>('/api/auth/ustadzah/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function setupInitialRegCode(regCode: string): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/auth/ustadzah/setup-reg-code', {
    method: 'POST',
    body: JSON.stringify({ regCode }),
  });
}

export async function fetchSantriToday(token?: string | null): Promise<{
  tanggal_wib: string;
  jam_wib: string;
  wib_minutes?: number;
  server_now_iso: string;
  admin_id?: string | null;
  sholat_windows?: SholatWindowsMap;
  location_config?: PrayerLocationConfig | null;
  log: DailyLogRow | null;
  haid_periods?: HaidPeriodRow[];
}> {
  return apiRequest('/api/santri/today', {}, token);
}

export async function fetchSantriHistory(
  token?: string | null
): Promise<{ items: DailyLogRow[] }> {
  return apiRequest('/api/santri/history?limit=14', {}, token);
}

export async function fetchSantriSyncDelta(
  token: string | null | undefined,
  params: {
    mode?: 'full' | 'delta';
    since?: string | null;
    scope?: 'today' | 'history';
    windowDays?: number;
    limit?: number;
  }
): Promise<DeltaSyncSantriResponse> {
  const qs = new URLSearchParams();
  qs.set('mode', params.mode || (params.since ? 'delta' : 'full'));
  if (params.scope) qs.set('scope', params.scope);
  if (params.since) qs.set('since', params.since);
  if (params.windowDays) qs.set('windowDays', String(params.windowDays));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<DeltaSyncSantriResponse>(`/api/santri/sync/delta?${qs.toString()}`, {}, token);
}

export async function saveSantriDailyLog(
  token: string | null | undefined,
  payload: {
    sholat_statuses: Partial<Record<SholatKey, SholatStatus>>;
    uuid?: string;
    client_mutation_id?: string;
    location_config?: PrayerLocationConfig | null;
  }
): Promise<{
  log: DailyLogRow;
  server_now_iso: string;
  sholat_windows?: SholatWindowsMap;
  location_config?: PrayerLocationConfig | null;
}> {
  return apiRequest(
    '/api/santri/daily-log',
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function startSantriHaid(
  token: string | null | undefined,
  payload: { start_slot: SholatKey; note?: string; location_config?: PrayerLocationConfig | null }
): Promise<{ period: HaidPeriodRow; server_now_iso: string }> {
  return apiRequest(
    '/api/santri/haid/start',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function endSantriHaid(
  token: string | null | undefined,
  payload: { end_slot: HaidEndSlot; note?: string; location_config?: PrayerLocationConfig | null }
): Promise<{ period: HaidPeriodRow; server_now_iso: string }> {
  return apiRequest(
    '/api/santri/haid/end',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function fetchUstadzahHaidPeriods(
  token?: string | null
): Promise<{ items: HaidPeriodRow[]; table_ready?: boolean }> {
  return apiRequest('/api/ustadzah/haid', {}, token);
}

export async function startUstadzahSantriHaid(
  token: string | null | undefined,
  payload: { santri_id: string; start_date?: string; start_slot: SholatKey; note?: string }
): Promise<{ period: HaidPeriodRow; server_now_iso: string }> {
  return apiRequest(
    '/api/ustadzah/haid/start',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function endUstadzahSantriHaid(
  token: string | null | undefined,
  periodId: string,
  payload: { end_date?: string; end_slot: HaidEndSlot; note?: string }
): Promise<{ period: HaidPeriodRow; server_now_iso: string }> {
  return apiRequest(
    `/api/ustadzah/haid/${encodeURIComponent(periodId)}/end`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function cancelUstadzahSantriHaid(
  token: string | null | undefined,
  periodId: string,
  payload: { cancel_reason?: string }
): Promise<{ period: HaidPeriodRow; server_now_iso: string }> {
  return apiRequest(
    `/api/ustadzah/haid/${encodeURIComponent(periodId)}/cancel`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    token
  );
}

export interface UstadzahLogsResponse {
  tanggal: string;
  tanggal_wib_hari_ini: string;
  summary: {
    totalSantriAktif: number;
    sudahLaporCount: number;
    terlambatCount: number;
    anomaliCount: number;
  };
  kelasOptions: string[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  items: {
    santri_id: string;
    nama_lengkap: string;
    kelas: string;
    kamar: string;
    kelas_kamar: string;
    log: UstadzahDailyLogView | null;
  }[];
}

export interface UstadzahMonthSummaryResponse {
  year: number;
  month: number;
  tanggal_wib_hari_ini: string;
  totalSantriAktif: number;
  days: MonthCalendarDaySummary[];
}

export async function fetchUstadzahMonthSummary(
  token: string | null | undefined,
  year: number,
  month: number
): Promise<UstadzahMonthSummaryResponse> {
  const qs = new URLSearchParams({
    year: String(year),
    month: String(month),
  });
  return apiRequest<UstadzahMonthSummaryResponse>(
    `/api/ustadzah/logs/month?${qs.toString()}`,
    {},
    token
  );
}

export async function fetchAdminSyncDelta(
  token: string | null | undefined,
  params: { mode?: 'full' | 'delta'; since?: string | null; windowDays?: number; limit?: number }
): Promise<DeltaSyncAdminResponse> {
  const qs = new URLSearchParams();
  qs.set('mode', params.mode || (params.since ? 'delta' : 'full'));
  if (params.since) qs.set('since', params.since);
  if (params.windowDays) qs.set('windowDays', String(params.windowDays));
  if (params.limit) qs.set('limit', String(params.limit));
  return apiRequest<DeltaSyncAdminResponse>(`/api/ustadzah/sync/delta?${qs.toString()}`, {}, token);
}

export async function fetchAdminSholatWindows(
  token?: string | null
): Promise<{ sholat_windows: SholatWindowsMap; location_config?: PrayerLocationConfig | null }> {
  return apiRequest<{ sholat_windows: SholatWindowsMap; location_config?: PrayerLocationConfig | null }>(
    '/api/ustadzah/sholat-windows',
    {},
    token
  );
}

export async function saveAdminSholatWindows(
  token: string | null | undefined,
  payload:
    | SholatWindowsMap
    | { location_config: PrayerLocationConfig; sholat_windows?: SholatWindowsMap }
): Promise<{ sholat_windows: SholatWindowsMap; location_config?: PrayerLocationConfig | null }> {
  const body =
    'location_config' in payload
      ? {
          location_config: payload.location_config,
          ...(payload.sholat_windows ? { sholat_windows: payload.sholat_windows } : {}),
        }
      : { sholat_windows: payload };
  return apiRequest<{ sholat_windows: SholatWindowsMap; location_config?: PrayerLocationConfig | null }>(
    '/api/ustadzah/sholat-windows',
    {
      method: 'PUT',
      body: JSON.stringify(body),
    },
    token
  );
}

export async function fetchUstadzahLogs(
  token: string | null | undefined,
  params: {
    tanggal?: string;
    kelas?: string;
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }
): Promise<UstadzahLogsResponse> {
  const qs = new URLSearchParams();
  if (params.tanggal) qs.set('tanggal', params.tanggal);
  if (params.kelas) qs.set('kelas', params.kelas);
  if (params.status) qs.set('status', params.status);
  if (params.search) qs.set('search', params.search);
  qs.set('page', String(params.page || 1));
  qs.set('pageSize', String(params.pageSize || 200));
  return apiRequest<UstadzahLogsResponse>(`/api/ustadzah/logs?${qs.toString()}`, {}, token);
}

export async function fetchLogAuditHistory(
  token: string | null | undefined,
  logId: string
): Promise<{ items: AuditHistoryItem[] }> {
  return apiRequest<{ items: AuditHistoryItem[] }>(
    `/api/ustadzah/logs/${encodeURIComponent(logId)}/audit`,
    {},
    token
  );
}

export interface SantriFullReportResponse {
  santri: {
    id: string;
    nama_lengkap: string;
    kelas: string;
    kamar: string;
    kelas_kamar: string;
    is_active: boolean;
    last_login_at: string | null;
    created_at: string;
  };
  tanggal_wib_hari_ini: string;
  logs: DailyLogRow[];
  haid_periods?: HaidPeriodRow[];
}

export async function fetchSantriFullReport(
  token: string | null | undefined,
  santriId: string
): Promise<SantriFullReportResponse> {
  return apiRequest<SantriFullReportResponse>(
    `/api/ustadzah/santri/${encodeURIComponent(santriId)}/logs`,
    {},
    token
  );
}

export async function fetchUstadzahSantriList(
  token?: string | null
): Promise<{ items: SantriAccountRow[] }> {
  return apiRequest<{ items: SantriAccountRow[] }>('/api/ustadzah/santri', {}, token);
}

export interface CreatedCredential {
  id: string;
  nama_lengkap: string;
  kelas: string;
  kamar: string;
  pin_awal: string;
}

export async function createSingleSantri(
  token: string | null | undefined,
  payload: { nama_lengkap: string; kelas: string; kamar: string; pin: string; uuid?: string }
): Promise<{ santri: SantriAccountRow; credential: CreatedCredential }> {
  return apiRequest(
    '/api/ustadzah/santri',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token
  );
}

export async function fetchSantriCredential(
  token: string | null | undefined,
  santriId: string
): Promise<{ credential: CreatedCredential }> {
  return apiRequest<{ credential: CreatedCredential }>(
    `/api/ustadzah/santri/${encodeURIComponent(santriId)}/credential`,
    {},
    token
  );
}

export async function toggleSantriActive(
  token: string | null | undefined,
  santriId: string,
  isActive: boolean
): Promise<{ ok: boolean; is_active: boolean; santri?: SantriAccountRow }> {
  return apiRequest(
    `/api/ustadzah/santri/${encodeURIComponent(santriId)}/toggle-active`,
    {
      method: 'PATCH',
      body: JSON.stringify({ is_active: isActive }),
    },
    token
  );
}

export async function updateSantriPin(
  token: string | null | undefined,
  santriId: string,
  pin: string
): Promise<{ ok: boolean; santri: SantriAccountRow }> {
  return apiRequest(
    `/api/ustadzah/santri/${encodeURIComponent(santriId)}/pin`,
    {
      method: 'PATCH',
      body: JSON.stringify({ pin }),
    },
    token
  );
}

export async function deleteSantriAccount(
  token: string | null | undefined,
  santriId: string
): Promise<{ ok: boolean; id: string }> {
  return apiRequest(
    `/api/ustadzah/santri/${encodeURIComponent(santriId)}`,
    {
      method: 'DELETE',
    },
    token
  );
}

export async function runSupabaseConnectionDiagnostic(
  realtimeConnected: boolean
): Promise<SyncDiagnosticResult> {
  const started = Date.now();
  let apiReachable = false;
  let tablesReady = false;
  let supabaseDirectOk = false;
  let supabaseErrorCode: string | undefined;
  let supabaseErrorMessage: string | undefined;
  let rpcDiagnosticOk = false;
  let rpcMessage: string | undefined;

  try {
    const status = await fetchServerStatus();
    apiReachable = true;
    tablesReady = Boolean(status.supabase_tables_ready);
  } catch (err) {
    apiReachable = false;
    supabaseErrorMessage = err instanceof Error ? err.message : 'Server API tidak terjangkau.';
  }

  if (isSupabaseConfigured && supabaseClient) {
    try {
      // IMPORTANT: Never use { head: true } here so PostgREST error codes like 42501 remain visible
      const { error } = await supabaseClient.from('daily_logs').select('id').limit(1);
      if (error) {
        supabaseDirectOk = false;
        supabaseErrorCode = error.code || undefined;
        supabaseErrorMessage = error.message || 'Gagal mengakses tabel daily_logs.';
      } else {
        supabaseDirectOk = true;
      }
    } catch (err) {
      supabaseDirectOk = false;
      supabaseErrorMessage = err instanceof Error ? err.message : 'Koneksi Supabase gagal.';
    }

    try {
      const { data: rpcData, error: rpcErr } = await supabaseClient.rpc(
        'mutabaah_connection_diagnostic'
      );
      if (rpcErr) {
        rpcDiagnosticOk = false;
        rpcMessage = rpcErr.code
          ? `[${rpcErr.code}] ${rpcErr.message}`
          : rpcErr.message || 'RPC diagnostik belum terpasang.';
      } else {
        rpcDiagnosticOk = true;
        const parsed = rpcData as { server_time?: string; role?: string } | null;
        rpcMessage = parsed?.role
          ? `RPC aktif (role: ${parsed.role})`
          : 'RPC diagnostik aktif.';
      }
    } catch (err) {
      rpcDiagnosticOk = false;
      rpcMessage = err instanceof Error ? err.message : 'RPC gagal dijalankan.';
    }
  } else {
    rpcMessage = 'Supabase client belum dikonfigurasi.';
  }

  return {
    checkedAt: new Date().toISOString(),
    latencyMs: Math.max(1, Date.now() - started),
    apiReachable,
    tablesReady,
    supabaseDirectOk,
    supabaseErrorCode,
    supabaseErrorMessage,
    rpcDiagnosticOk,
    rpcMessage,
    realtimeConnected,
  };
}

export function purgeAdminReportCaches(adminUserId?: string, removedSantriId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (removedSantriId) {
      window.localStorage.removeItem(`mutabaah_santri_cache_${removedSantriId}`);
    }
    const logsPrefix = adminUserId
      ? `mutabaah_admin_logs_${adminUserId}_`
      : 'mutabaah_admin_logs_';
    const monthPrefix = adminUserId
      ? `mutabaah_admin_month_${adminUserId}_`
      : 'mutabaah_admin_month_';
    const fullPrefix = adminUserId
      ? `mutabaah_admin_santri_full_${adminUserId}_`
      : 'mutabaah_admin_santri_full_';
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (
        k.startsWith(logsPrefix) ||
        k.startsWith(monthPrefix) ||
        (removedSantriId
          ? k.startsWith(`${fullPrefix}${removedSantriId}`)
          : k.startsWith(fullPrefix))
      ) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function pruneAdminReportCachesByActiveSantri(
  adminUserId: string,
  activeSantriIds: Set<string>,
  preserveMonthKey?: string
): void {
  if (typeof window === 'undefined' || !adminUserId) return;
  try {
    const logsPrefix = `mutabaah_admin_logs_${adminUserId}_`;
    const monthPrefix = `mutabaah_admin_month_${adminUserId}_`;
    const logKeysToRemove: string[] = [];
    let prunedAny = false;

    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(logsPrefix)) continue;
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as {
          data?: { items?: Array<{ santri_id?: string }> };
        };
        const items = parsed?.data?.items;
        if (!Array.isArray(items)) continue;
        const hasStaleSantri = items.some(
          (item) => typeof item?.santri_id === 'string' && !activeSantriIds.has(item.santri_id)
        );
        if (hasStaleSantri) {
          logKeysToRemove.push(k);
          prunedAny = true;
        }
      } catch {
        logKeysToRemove.push(k);
      }
    }

    for (const k of logKeysToRemove) {
      window.localStorage.removeItem(k);
    }

    if (prunedAny) {
      const monthKeysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(monthPrefix) && k !== preserveMonthKey) {
          monthKeysToRemove.push(k);
        }
      }
      for (const k of monthKeysToRemove) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage access errors
  }
}

function escapeCsvCell(val: string | number | boolean | null | undefined): string {
  const str = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][]
) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const csvContent = '\uFEFF' + lines.join('\r\n');

  if (typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform()) {
    void (async () => {
      try {
        const writeRes = await Filesystem.writeFile({
          path: filename,
          data: csvContent,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
        });
        await Share.share({
          title: filename,
          dialogTitle: 'Simpan / Bagikan File CSV',
          files: [writeRes.uri],
        });
      } catch {
        // Ignore cancelled/failed native share
      }
    })();
    return;
  }

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.setAttribute('download', filename);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
    URL.revokeObjectURL(url);
  }, 5000);
}

export function formatWibTime(isoString?: string | null): string {
  if (!isoString) return '-';
  try {
    return (
      new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(isoString)) + ' WIB'
    );
  } catch {
    return '-';
  }
}

export function formatWibDate(dateStr: string): string {
  try {
    const d = new Date(`${dateStr}T00:00:00+07:00`);
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(d);
  } catch {
    return dateStr;
  }
}
