import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  cancelUstadzahSantriHaid,
  createSingleSantri,
  deleteSantriAccount,
  endSantriHaid,
  endUstadzahSantriHaid,
  fetchAdminSyncDelta,
  fetchSantriSyncDelta,
  fetchSantriToday,
  fetchUstadzahLogs,
  fetchUstadzahSantriList,
  purgeAdminReportCaches,
  runSupabaseConnectionDiagnostic,
  saveAdminSholatWindows,
  saveSantriDailyLog,
  startSantriHaid,
  startUstadzahSantriHaid,
  toggleSantriActive,
  updateSantriPin,
} from './api';
import type { CreatedCredential } from './api';
import { isSupabaseConfigured, supabaseClient } from './supabase';
import {
  DEFAULT_PRAYER_LOCATION,
  computeAutoSholatWindowsForDate,
  formatTzLabel,
  getLocalClockForTzOffset,
  loadDevicePrayerLocation,
} from './prayerTimes';
import {
  DEFAULT_SHOLAT_WINDOWS,
  SHOLAT_LIST,
  extractLocationFromLog,
  findCoveringHaidPeriod,
  formatMinutesToHHMM,
  getScheduleMode,
} from '../types/ibadah';
import type {
  DailyLogRow,
  HaidEndSlot,
  HaidPeriodRow,
  HaidPeriodStatus,
  OutboxItem,
  PrayerLocationConfig,
  RealtimeMeshEvent,
  SantriAccountRow,
  SholatKey,
  SholatStatus,
  SholatWindowsMap,
  SyncDiagnosticResult,
  SyncEngineSnapshot,
} from '../types/ibadah';

const DEVICE_ID_STORAGE_KEY = 'mutabaah_device_id_v1';
const CACHE_PREFIX = 'mutabaah_sync_v2_';
const ACTIVE_WINDOW_DAYS = 45;
const CACHE_RETENTION_DAYS = 60;
const FULL_RECONCILE_INTERVAL_MS = 8 * 60 * 60 * 1000; // 8 hours
const CATCHUP_COOLDOWN_REALTIME_MS = 10 * 60 * 1000; // 10 minutes when WS connected
const CATCHUP_COOLDOWN_FALLBACK_MS = 2 * 60 * 1000; // 2 minutes when WS disconnected
const CLOCK_OVERLAP_MS = 60 * 1000; // 60s delta overlap
const TOMBSTONE_TTL_MS = 120 * 1000; // 2 minutes anti-resurrection tombstone

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server-ssr';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;
    const next = createUuid();
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, next);
    return next;
  } catch {
    return createUuid();
  }
}

function getLocalWibDateStr(ms: number): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return fmt.format(new Date(ms));
  } catch {
    return new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
  }
}

function getLocalWibTimeStr(ms: number): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return new Date(ms + 7 * 3600_000).toISOString().slice(11, 16);
  }
}

function getWibTotalMinutes(ms: number): number {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(new Date(ms));
    const h = Number(parts.find((p) => p.type === 'hour')?.value || '0');
    const m = Number(parts.find((p) => p.type === 'minute')?.value || '0');
    return (h === 24 ? 0 : h) * 60 + m;
  } catch {
    return 12 * 60;
  }
}

function shiftDateStr(base: string, deltaDays: number): string {
  try {
    const dt = new Date(`${base}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return dt.toISOString().slice(0, 10);
  } catch {
    return base;
  }
}

function getTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function sanitizeSantriFromRealtime(raw: Record<string, unknown>): SantriAccountRow | null {
  const id = String(raw.id || '').trim();
  const nama = String(raw.nama_lengkap || '').trim();
  if (!id || !nama) return null;
  const kelas = String(raw.kelas || '').trim();
  const kamar = String(raw.kamar || '').trim();
  const kelasKamar =
    String(raw.kelas_kamar || '').trim() ||
    [kelas, kamar].filter(Boolean).join(' · ') ||
    '-';

  return {
    id,
    admin_id: typeof raw.admin_id === 'string' ? raw.admin_id : undefined,
    uuid: typeof raw.uuid === 'string' ? raw.uuid : id,
    nama_lengkap: nama,
    kelas,
    kamar,
    kelas_kamar: kelasKamar,
    has_credential_pin: Boolean(raw.pin_encrypted || raw.has_credential_pin),
    is_active: raw.is_active !== false,
    last_login_at: typeof raw.last_login_at === 'string' ? raw.last_login_at : null,
    created_at:
      typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
    updated_at:
      typeof raw.updated_at === 'string'
        ? raw.updated_at
        : typeof raw.created_at === 'string'
          ? raw.created_at
          : new Date().toISOString(),
  };
}

function sanitizeLogFromRealtime(raw: Record<string, unknown>): DailyLogRow | null {
  const id = String(raw.id || '').trim();
  const santriId = String(raw.santri_id || '').trim();
  const tanggal = String(raw.tanggal || '').slice(0, 10);
  if (!id || !santriId || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) return null;

  return {
    id,
    admin_id: typeof raw.admin_id === 'string' ? raw.admin_id : undefined,
    uuid: typeof raw.uuid === 'string' ? raw.uuid : id,
    santri_id: santriId,
    tanggal,
    sholat_data:
      raw.sholat_data && typeof raw.sholat_data === 'object'
        ? (raw.sholat_data as DailyLogRow['sholat_data'])
        : {},
    submitted_at:
      typeof raw.submitted_at === 'string' ? raw.submitted_at : new Date().toISOString(),
    updated_at:
      typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
    edit_count: Number(raw.edit_count) || 0,
    anomaly_flags: Array.isArray(raw.anomaly_flags)
      ? (raw.anomaly_flags as string[])
      : [],
  };
}

function sanitizeHaidPeriodFromRealtime(
  raw: Record<string, unknown>
): HaidPeriodRow | null {
  const id = String(raw.id || '').trim();
  const santriId = String(raw.santri_id || '').trim();
  const startDate = String(raw.start_date || '').slice(0, 10);
  const startSlot = String(raw.start_slot || '') as SholatKey;
  const status = String(raw.status || '') as HaidPeriodStatus;
  if (
    !id ||
    !santriId ||
    !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
    !SHOLAT_LIST.some((s) => s.key === startSlot) ||
    !['active', 'completed', 'cancelled'].includes(status)
  ) {
    return null;
  }

  const endDateRaw = typeof raw.end_date === 'string' ? raw.end_date.slice(0, 10) : null;
  const endDate = endDateRaw && /^\d{4}-\d{2}-\d{2}$/.test(endDateRaw) ? endDateRaw : null;
  const endSlotRaw = typeof raw.end_slot === 'string' ? raw.end_slot : null;
  const endSlot =
    endSlotRaw &&
    (endSlotRaw === 'after_all' || SHOLAT_LIST.some((s) => s.key === endSlotRaw))
      ? (endSlotRaw as HaidEndSlot)
      : null;

  return {
    id,
    admin_id: typeof raw.admin_id === 'string' ? raw.admin_id : undefined,
    santri_id: santriId,
    start_date: startDate,
    start_slot: startSlot,
    end_date: endDate,
    end_slot: endSlot,
    status,
    note: typeof raw.note === 'string' ? raw.note : '',
    started_by_role: raw.started_by_role === 'ustadzah' ? 'ustadzah' : 'santri',
    ended_by_role:
      raw.ended_by_role === 'santri' || raw.ended_by_role === 'ustadzah'
        ? raw.ended_by_role
        : null,
    ended_at: typeof raw.ended_at === 'string' ? raw.ended_at : null,
    cancelled_at: typeof raw.cancelled_at === 'string' ? raw.cancelled_at : null,
    cancel_reason: typeof raw.cancel_reason === 'string' ? raw.cancel_reason : '',
    created_at:
      typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
    updated_at:
      typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
  };
}

interface PersistedSyncCache {
  tenantId: string;
  deltaCursor: string | null;
  lastFullPullAt: string | null;
  lastSyncedAt: string | null;
  tanggalWib: string;
  jamWib: string;
  serverOffsetMs: number;
  sholatWindows: SholatWindowsMap;
  prayerLocation?: PrayerLocationConfig | null;
  santriById: Record<string, SantriAccountRow>;
  logsByKey: Record<string, DailyLogRow>;
  haidById?: Record<string, HaidPeriodRow>;
  outbox: OutboxItem[];
  deletedTombstones?: Record<string, number>;
}

export interface SyncConfig {
  token: string | null;
  supabaseAccessToken?: string | null;
  role: 'ustadzah' | 'santri';
  userId: string;
  tenantId: string;
  initialTanggalWib?: string;
}

export class MutabaahSyncEngine {
  private readonly deviceId = getOrCreateDeviceId();
  private token: string | null;
  private supabaseAccessToken: string | null;
  private readonly role: 'ustadzah' | 'santri';
  private readonly userId: string;
  private tenantId: string;

  private santriById: Record<string, SantriAccountRow> = {};
  private logsByKey: Record<string, DailyLogRow> = {};
  private haidById: Record<string, HaidPeriodRow> = {};
  private sholatWindows: SholatWindowsMap = { ...DEFAULT_SHOLAT_WINDOWS };
  private prayerLocation: PrayerLocationConfig | null = null;
  private outbox: OutboxItem[] = [];
  private deletedTombstones: Record<string, number> = {};

  private deltaCursor: string | null = null;
  private lastFullPullAt: string | null = null;
  private lastSyncedAt: string | null = null;
  private lastPullAttemptMs = 0;
  private lastError: string | null = null;

  private tanggalWib: string;
  private jamWib: string;
  private serverOffsetMs = 0;

  private isOnline: boolean =
    typeof navigator !== 'undefined' ? navigator.onLine : true;
  private realtimeStatus: 'CONNECTED' | 'CONNECTING' | 'DISCONNECTED' = 'DISCONNECTED';
  private isSyncing = false;
  private isFlushing = false;

  private channel: RealtimeChannel | null = null;
  private connectedChannelTenant = '';
  private syncPromise: Promise<void> | null = null;
  private flushPromise: Promise<void> | null = null;
  private destroyed = false;

  private listeners = new Set<() => void>();
  private snapshotCache: SyncEngineSnapshot | null = null;

  private onlineHandler = () => {
    this.isOnline = true;
    this.notify();
    void this.handleReconnect();
  };

  private offlineHandler = () => {
    this.isOnline = false;
    this.realtimeStatus = 'DISCONNECTED';
    this.notify();
  };

  private visibilityHandler = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      if (this.isOnline) {
        void this.handleReconnect();
      }
    }
  };

  constructor(config: SyncConfig) {
    this.token = config.token;
    this.supabaseAccessToken = config.supabaseAccessToken || null;
    this.role = config.role;
    this.userId = config.userId;
    this.tenantId = config.tenantId || (config.role === 'ustadzah' ? config.userId : 'pending');
    this.tanggalWib =
      config.initialTanggalWib || getLocalWibDateStr(Date.now());
    this.jamWib = getLocalWibTimeStr(Date.now());

    this.loadFromStorage();
    this.attachBrowserListeners();

    if (this.hasValidTenant()) {
      this.connectRealtimeMesh();
    }

    if (this.isOnline) {
      void this.flushOutbox().then(() => this.syncNow({ manual: false }));
    }
  }

  public updateAuth(token: string | null, supabaseAccessToken?: string | null, tenantId?: string) {
    const prevTenant = this.tenantId;
    this.token = token;
    if (supabaseAccessToken !== undefined) {
      this.supabaseAccessToken = supabaseAccessToken;
    }
    if (tenantId && tenantId !== this.tenantId) {
      this.setTenantId(tenantId);
    }
    if (this.hasValidTenant() && this.tenantId !== prevTenant) {
      this.connectRealtimeMesh();
    } else if (this.supabaseAccessToken && supabaseClient) {
      try {
        supabaseClient.realtime.setAuth(this.supabaseAccessToken);
      } catch {
        // Ignore realtime auth update failure
      }
    }
  }

  public destroy() {
    this.destroyed = true;
    this.detachBrowserListeners();
    this.disconnectRealtimeMesh();
    this.listeners.clear();
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): SyncEngineSnapshot => {
    if (this.snapshotCache) return this.snapshotCache;

    const santriList = Object.values(this.santriById).sort((a, b) =>
      a.nama_lengkap.localeCompare(b.nama_lengkap, 'id')
    );
    const haidPeriods = Object.values(this.haidById).sort((a, b) => {
      if (a.status === 'active' && b.status !== 'active') return -1;
      if (b.status === 'active' && a.status !== 'active') return 1;
      if (a.start_date !== b.start_date) return b.start_date.localeCompare(a.start_date);
      return getTimestampMs(b.created_at) - getTimestampMs(a.created_at);
    });
    const pendingOutboxCount = this.outbox.filter(
      (i) => i.syncStatus === 'PENDING' || i.syncStatus === 'SYNCING'
    ).length;
    const failedOutboxCount = this.outbox.filter(
      (i) => i.syncStatus === 'FAILED'
    ).length;

    this.snapshotCache = {
      initialized: true,
      tenantId: this.tenantId,
      role: this.role,
      userId: this.userId,
      isOnline: this.isOnline,
      isRealtimeConnected: this.realtimeStatus === 'CONNECTED',
      realtimeStatus: this.realtimeStatus,
      isSyncing: this.isSyncing,
      isFlushing: this.isFlushing,
      lastSyncedAt: this.lastSyncedAt,
      lastFullPullAt: this.lastFullPullAt,
      deltaCursor: this.deltaCursor,
      lastError: this.lastError,
      tanggalWib: this.tanggalWib,
      jamWib: this.jamWib,
      serverOffsetMs: this.serverOffsetMs,
      sholatWindows: this.sholatWindows,
      prayerLocation: this.prayerLocation,
      santriList,
      logsByKey: this.logsByKey,
      haidPeriods,
      outbox: [...this.outbox],
      pendingOutboxCount,
      failedOutboxCount,
    };
    return this.snapshotCache;
  };

  public getServerNowMs(): number {
    return Date.now() + this.serverOffsetMs;
  }

  private getStorageKey(tenantOverride?: string): string {
    const t = tenantOverride || this.tenantId || 'pending';
    if (this.role === 'ustadzah') {
      return `${CACHE_PREFIX}admin_${t}`;
    }
    return `${CACHE_PREFIX}santri_${t}_${this.userId}`;
  }

  private hasValidTenant(): boolean {
    return Boolean(this.tenantId && this.tenantId !== 'pending');
  }

  private setTenantId(nextTenantId: string) {
    if (!nextTenantId || nextTenantId === this.tenantId) return;
    const oldKey = this.getStorageKey();
    const hadPendingKey = oldKey.includes('_pending_');
    this.tenantId = nextTenantId;
    this.saveToStorage();
    if (hadPendingKey && typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(oldKey);
      } catch {
        // Ignore storage error
      }
    }
    this.connectRealtimeMesh();
    this.notify();
  }

  private notify() {
    this.snapshotCache = null;
    for (const cb of this.listeners) {
      cb();
    }
  }

  private loadFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      const primaryKey = this.getStorageKey();
      const pendingKey = this.getStorageKey('pending');
      const raw =
        window.localStorage.getItem(primaryKey) ||
        (primaryKey !== pendingKey ? window.localStorage.getItem(pendingKey) : null);

      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedSyncCache>;
        if (parsed.deltaCursor) this.deltaCursor = parsed.deltaCursor;
        if (parsed.lastFullPullAt) this.lastFullPullAt = parsed.lastFullPullAt;
        if (parsed.lastSyncedAt) this.lastSyncedAt = parsed.lastSyncedAt;
        if (parsed.tanggalWib) this.tanggalWib = parsed.tanggalWib;
        if (parsed.jamWib) this.jamWib = parsed.jamWib;
        if (typeof parsed.serverOffsetMs === 'number') {
          this.serverOffsetMs = parsed.serverOffsetMs;
        }
        if (parsed.sholatWindows) {
          this.sholatWindows = parsed.sholatWindows;
        }
        if (parsed.prayerLocation && typeof parsed.prayerLocation === 'object') {
          this.prayerLocation = parsed.prayerLocation;
        }
        if (parsed.santriById && typeof parsed.santriById === 'object') {
          this.santriById = parsed.santriById;
        }
        if (parsed.logsByKey && typeof parsed.logsByKey === 'object') {
          this.logsByKey = parsed.logsByKey;
        }
        if (parsed.haidById && typeof parsed.haidById === 'object') {
          this.haidById = parsed.haidById;
        }
        if (Array.isArray(parsed.outbox)) {
          // Recover any interrupted SYNCING items back to PENDING on fresh page load
          this.outbox = parsed.outbox
            .filter((item) => item && item.syncStatus !== 'SYNCED')
            .map((item) =>
              item.syncStatus === 'SYNCING'
                ? { ...item, syncStatus: 'PENDING' as const }
                : item
            );
        }
        if (parsed.deletedTombstones && typeof parsed.deletedTombstones === 'object') {
          this.deletedTombstones = parsed.deletedTombstones;
        }
        this.pruneTombstones();
        this.pruneOldLogs();
        return;
      }

      // Bootstrap Santri cache from legacy v1 key if present so zero cold wait
      if (this.role === 'santri') {
        const legacyRaw = window.localStorage.getItem(
          `mutabaah_santri_cache_${this.userId}`
        );
        if (legacyRaw) {
          const legacy = JSON.parse(legacyRaw) as {
            tanggalWib?: string;
            jamWib?: string;
            todayLog?: DailyLogRow | null;
            historyLogs?: DailyLogRow[];
            sholatWindows?: SholatWindowsMap;
          };
          if (legacy.tanggalWib) this.tanggalWib = legacy.tanggalWib;
          if (legacy.jamWib) this.jamWib = legacy.jamWib;
          if (legacy.sholatWindows) this.sholatWindows = legacy.sholatWindows;
          if (legacy.todayLog) {
            this.logsByKey[`${legacy.todayLog.santri_id}:${legacy.todayLog.tanggal}`] =
              legacy.todayLog;
          }
          for (const h of legacy.historyLogs || []) {
            if (h?.santri_id && h?.tanggal) {
              this.logsByKey[`${h.santri_id}:${h.tanggal}`] = h;
            }
          }
        }
      }
    } catch {
      // Ignore corrupt cache
    }
  }

  private pruneTombstones() {
    const cutoff = Date.now() - TOMBSTONE_TTL_MS;
    for (const [id, ts] of Object.entries(this.deletedTombstones)) {
      if (ts < cutoff) {
        delete this.deletedTombstones[id];
      }
    }
  }

  private pruneOldLogs() {
    const cutoffDate = shiftDateStr(
      this.tanggalWib || getLocalWibDateStr(Date.now()),
      -CACHE_RETENTION_DAYS
    );
    for (const [key, row] of Object.entries(this.logsByKey)) {
      if (row?.tanggal && row.tanggal < cutoffDate) {
        delete this.logsByKey[key];
      }
    }
  }

  private saveToStorage() {
    if (typeof window === 'undefined') return;
    this.pruneTombstones();
    this.pruneOldLogs();
    const payload: PersistedSyncCache = {
      tenantId: this.tenantId,
      deltaCursor: this.deltaCursor,
      lastFullPullAt: this.lastFullPullAt,
      lastSyncedAt: this.lastSyncedAt,
      tanggalWib: this.tanggalWib,
      jamWib: this.jamWib,
      serverOffsetMs: this.serverOffsetMs,
      sholatWindows: this.sholatWindows,
      prayerLocation: this.prayerLocation,
      santriById: this.santriById,
      logsByKey: this.logsByKey,
      haidById: this.haidById,
      outbox: this.outbox.filter((item) => item.syncStatus !== 'SYNCED'),
      deletedTombstones: this.deletedTombstones,
    };
    try {
      window.localStorage.setItem(this.getStorageKey(), JSON.stringify(payload));
    } catch {
      // If localStorage is tight, prune logs down to last 30 days and retry
      try {
        const tightCutoff = shiftDateStr(
          this.tanggalWib || getLocalWibDateStr(Date.now()),
          -30
        );
        for (const [k, row] of Object.entries(payload.logsByKey)) {
          if (row.tanggal < tightCutoff) delete payload.logsByKey[k];
        }
        window.localStorage.setItem(this.getStorageKey(), JSON.stringify(payload));
      } catch {
        // Ignore unrecoverable quota error
      }
    }
  }

  private attachBrowserListeners() {
    if (typeof window === 'undefined') return;
    window.addEventListener('online', this.onlineHandler);
    window.addEventListener('offline', this.offlineHandler);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }
  }

  private detachBrowserListeners() {
    if (typeof window === 'undefined') return;
    window.removeEventListener('online', this.onlineHandler);
    window.removeEventListener('offline', this.offlineHandler);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
  }

  private getPendingDeleteSantriIds(): Set<string> {
    const now = Date.now();
    const ids = new Set<string>();
    for (const item of this.outbox) {
      if (
        item.entity === 'santri_account' &&
        item.operation === 'DELETE' &&
        item.syncStatus !== 'SYNCED'
      ) {
        ids.add(item.entityId);
      }
    }
    for (const [id, ts] of Object.entries(this.deletedTombstones)) {
      if (now - ts < TOMBSTONE_TTL_MS) {
        ids.add(id);
      }
    }
    return ids;
  }

  private getPendingMutationEntityIds(): Set<string> {
    const ids = new Set<string>();
    for (const item of this.outbox) {
      if (item.syncStatus === 'PENDING' || item.syncStatus === 'SYNCING') {
        ids.add(item.entityId);
      }
    }
    return ids;
  }

  private updateClockFromServer(serverIso?: string | null, tanggal?: string, jam?: string) {
    if (serverIso) {
      const serverMs = new Date(serverIso).getTime();
      if (!Number.isNaN(serverMs)) {
        this.serverOffsetMs = serverMs - Date.now();
      }
    }
    if (tanggal) this.tanggalWib = tanggal;
    if (jam) this.jamWib = jam;
  }

  // --------------------------------------------------------------------------
  // HYBRID REALTIME MESH (Broadcast <100ms + Tenant-Filtered postgres_changes)
  // --------------------------------------------------------------------------
  private connectRealtimeMesh() {
    // Mode Ultra-Hemat Egress: Realtime WebSocket hanya aktif di akun Ustadzah.
    // Kiriman santri tetap masuk real-time ke Ustadzah lewat postgres_changes di server.
    if (this.role === 'santri') {
      this.disconnectRealtimeMesh();
      return;
    }

    if (this.destroyed || !isSupabaseConfigured || !supabaseClient || !this.hasValidTenant()) {
      return;
    }

    if (
      this.channel &&
      this.connectedChannelTenant === this.tenantId &&
      this.realtimeStatus !== 'DISCONNECTED'
    ) {
      return;
    }

    this.disconnectRealtimeMesh();

    if (this.supabaseAccessToken) {
      try {
        supabaseClient.realtime.setAuth(this.supabaseAccessToken);
      } catch {
        // Ignore if realtime auth not supported
      }
    }

    const channelName = `mutabaah_mesh_${this.tenantId}`;
    this.connectedChannelTenant = this.tenantId;
    this.realtimeStatus = 'CONNECTING';
    this.notify();

    const ch = supabaseClient.channel(channelName, {
      config: {
        broadcast: { self: false, ack: false },
      },
    });

    // 1. Instant diff-only broadcast (<100ms)
    ch.on('broadcast', { event: 'mutabaah_diff' }, (msg) => {
      const payload = (msg?.payload || null) as RealtimeMeshEvent | null;
      if (!payload) return;
      if (payload.originDeviceId === this.deviceId) return;
      if (payload.tenantId !== this.tenantId) return;
      this.applyRealtimeBroadcast(payload);
    });

    // 2. Second safety net: tenant-filtered postgres_changes (Ustadzah only)
    const tenantFilter = `admin_id=eq.${this.tenantId}`;

    ch.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'daily_logs',
        filter: tenantFilter,
      },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          const oldRow = payload.old as { id?: string; santri_id?: string; tanggal?: string } | null;
          if (oldRow?.santri_id && oldRow?.tanggal) {
            delete this.logsByKey[`${oldRow.santri_id}:${oldRow.tanggal}`];
            this.saveToStorage();
            this.notify();
          } else if (oldRow?.id) {
            for (const [k, v] of Object.entries(this.logsByKey)) {
              if (v.id === oldRow.id) delete this.logsByKey[k];
            }
            this.saveToStorage();
            this.notify();
          }
          return;
        }
        const row = sanitizeLogFromRealtime((payload.new || {}) as Record<string, unknown>);
        if (!row) return;
        if (this.getPendingDeleteSantriIds().has(row.santri_id)) return;
        this.mergeDailyLog(row);
        this.saveToStorage();
        this.notify();
      }
    );

    ch.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'santri_accounts',
        filter: tenantFilter,
      },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          const oldId = String((payload.old as { id?: string } | null)?.id || '');
          if (oldId) {
            this.removeSantriLocally(oldId);
            this.saveToStorage();
            this.notify();
          }
          return;
        }
        const santri = sanitizeSantriFromRealtime(
          (payload.new || {}) as Record<string, unknown>
        );
        if (!santri) return;
        if (this.getPendingDeleteSantriIds().has(santri.id)) return;
        this.mergeSantriAccount(santri);
        this.saveToStorage();
        this.notify();
      }
    );

    ch.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'admin_sholat_settings',
        filter: tenantFilter,
      },
      (payload) => {
        const rawWin = (payload.new as { sholat_windows?: Record<string, unknown> } | null)
          ?.sholat_windows;
        if (rawWin && typeof rawWin === 'object') {
          const embeddedLoc = rawWin._location as PrayerLocationConfig | undefined;
          if (embeddedLoc && typeof embeddedLoc.latitude === 'number' && typeof embeddedLoc.longitude === 'number') {
            this.prayerLocation = embeddedLoc;
            const localClock = getLocalClockForTzOffset(embeddedLoc.tz_offset_hours, this.getServerNowMs());
            this.sholatWindows = computeAutoSholatWindowsForDate(localClock.tanggal, embeddedLoc).windows;
          } else {
            this.sholatWindows = rawWin as unknown as SholatWindowsMap;
          }
          this.saveToStorage();
          this.notify();
        }
      }
    );

    ch.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'santri_haid_periods',
        filter: tenantFilter,
      },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          const oldId = String((payload.old as { id?: string } | null)?.id || '');
          if (oldId && this.haidById[oldId]) {
            delete this.haidById[oldId];
            this.saveToStorage();
            this.notify();
          }
          return;
        }
        const row = sanitizeHaidPeriodFromRealtime(
          (payload.new || {}) as Record<string, unknown>
        );
        if (!row) return;
        if (this.getPendingDeleteSantriIds().has(row.santri_id)) return;
        this.mergeHaidPeriod(row);
        this.saveToStorage();
        this.notify();
      }
    );

    ch.subscribe((status) => {
      if (this.destroyed || this.channel !== ch) return;
      if (status === 'SUBSCRIBED') {
        this.realtimeStatus = 'CONNECTED';
        this.notify();
        // Flush any outbox items immediately when WebSocket connects
        void this.flushOutbox();
      } else if (
        status === 'CHANNEL_ERROR' ||
        status === 'TIMED_OUT' ||
        status === 'CLOSED'
      ) {
        this.realtimeStatus = 'DISCONNECTED';
        this.notify();
      }
    });

    this.channel = ch;
  }

  private disconnectRealtimeMesh() {
    if (this.channel && supabaseClient) {
      try {
        void supabaseClient.removeChannel(this.channel);
      } catch {
        // Ignore cleanup error
      }
    }
    this.channel = null;
    this.connectedChannelTenant = '';
    this.realtimeStatus = 'DISCONNECTED';
  }

  private emitRealtimeBroadcast(event: Omit<RealtimeMeshEvent, 'originDeviceId' | 'tenantId'>) {
    if (
      !this.channel ||
      this.realtimeStatus !== 'CONNECTED' ||
      !this.hasValidTenant()
    ) {
      return;
    }
    const payload: RealtimeMeshEvent = {
      originDeviceId: this.deviceId,
      tenantId: this.tenantId,
      ...event,
    };
    try {
      void this.channel.send({
        type: 'broadcast',
        event: 'mutabaah_diff',
        payload,
      });
    } catch {
      // Broadcast is best-effort; postgres_changes + delta catch-up back it up
    }
  }

  private applyRealtimeBroadcast(ev: RealtimeMeshEvent) {
    const deletedSet = this.getPendingDeleteSantriIds();
    const pendingSet = this.getPendingMutationEntityIds();

    if (ev.entity === 'daily_log' && ev.dailyLog) {
      const log = ev.dailyLog;
      if (this.role === 'santri' && log.santri_id !== this.userId) return;
      if (deletedSet.has(log.santri_id)) return;
      if (pendingSet.has(`${log.santri_id}:${log.tanggal}`)) return;
      this.mergeDailyLog(log);
      this.saveToStorage();
      this.notify();
      return;
    }

    if (ev.entity === 'santri_account') {
      if (ev.operation === 'DELETE') {
        if (this.role === 'santri' && ev.entityId !== this.userId) return;
        this.removeSantriLocally(ev.entityId);
        this.saveToStorage();
        this.notify();
        return;
      }
      if (ev.santriAccount) {
        if (this.role === 'santri' && ev.santriAccount.id !== this.userId) return;
        if (deletedSet.has(ev.santriAccount.id)) return;
        if (pendingSet.has(ev.santriAccount.id)) return;
        this.mergeSantriAccount(ev.santriAccount);
        this.saveToStorage();
        this.notify();
      }
      return;
    }

    if (ev.entity === 'sholat_windows' && (ev.sholatWindows || ev.locationConfig)) {
      if (pendingSet.has(this.tenantId)) return;
      if (ev.locationConfig) {
        this.prayerLocation = ev.locationConfig;
        const localClock = getLocalClockForTzOffset(
          ev.locationConfig.tz_offset_hours,
          this.getServerNowMs()
        );
        this.sholatWindows =
          ev.sholatWindows ||
          computeAutoSholatWindowsForDate(localClock.tanggal, ev.locationConfig).windows;
      } else if (ev.sholatWindows) {
        this.sholatWindows = ev.sholatWindows;
      }
      this.saveToStorage();
      this.notify();
      return;
    }

    if (ev.entity === 'haid_period' && ev.haidPeriod) {
      const row = ev.haidPeriod;
      if (this.role === 'santri' && row.santri_id !== this.userId) return;
      if (deletedSet.has(row.santri_id)) return;
      this.mergeHaidPeriod(row);
      this.saveToStorage();
      this.notify();
    }
  }

  // --------------------------------------------------------------------------
  // IDEMPOTENT MERGE HELPERS & ANTI-RESURRECTION
  // --------------------------------------------------------------------------
  private mergeDailyLog(incoming: DailyLogRow) {
    const key = `${incoming.santri_id}:${incoming.tanggal}`;
    const existing = this.logsByKey[key];
    if (!existing) {
      this.logsByKey[key] = incoming;
      return;
    }
    const incMs = getTimestampMs(incoming.updated_at);
    const curMs = getTimestampMs(existing.updated_at);
    if (incMs >= curMs) {
      this.logsByKey[key] = incoming;
    }
  }

  private mergeSantriAccount(incoming: SantriAccountRow) {
    const existing = this.santriById[incoming.id];
    if (!existing) {
      this.santriById[incoming.id] = incoming;
      return;
    }
    const incMs = getTimestampMs(incoming.updated_at || incoming.created_at);
    const curMs = getTimestampMs(existing.updated_at || existing.created_at);
    if (incMs >= curMs) {
      this.santriById[incoming.id] = {
        ...existing,
        ...incoming,
      };
    }
  }

  private mergeHaidPeriod(incoming: HaidPeriodRow) {
    const existing = this.haidById[incoming.id];
    if (!existing) {
      this.haidById[incoming.id] = incoming;
      return;
    }
    const incMs = getTimestampMs(incoming.updated_at || incoming.created_at);
    const curMs = getTimestampMs(existing.updated_at || existing.created_at);
    if (incMs >= curMs) {
      this.haidById[incoming.id] = incoming;
    }
  }

  private removeSantriLocally(santriId: string) {
    this.deletedTombstones[santriId] = Date.now();
    delete this.santriById[santriId];
    for (const [k, log] of Object.entries(this.logsByKey)) {
      if (log.santri_id === santriId) {
        delete this.logsByKey[k];
      }
    }
    for (const [hid, hp] of Object.entries(this.haidById)) {
      if (hp.santri_id === santriId) {
        delete this.haidById[hid];
      }
    }
    purgeAdminReportCaches(
      this.role === 'ustadzah' ? this.userId : this.tenantId,
      santriId
    );
  }

  // --------------------------------------------------------------------------
  // ADAPTIVE DELTA SYNC (ZERO REDUNDANT QUERY)
  // --------------------------------------------------------------------------
  private async handleReconnect() {
    if (!this.isOnline) return;
    if (this.hasValidTenant() && this.realtimeStatus === 'DISCONNECTED') {
      this.connectRealtimeMesh();
    }
    await this.flushOutbox();
    await this.syncNow({ manual: false });
  }

  public async syncNow(options?: {
    forceFull?: boolean;
    bypassCooldown?: boolean;
    manual?: boolean;
  }): Promise<void> {
    if (this.destroyed || !this.token) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.isOnline = false;
      this.notify();
      return;
    }
    if (
      !options?.manual &&
      typeof document !== 'undefined' &&
      document.visibilityState !== 'visible'
    ) {
      return;
    }

    const forceFull = Boolean(options?.forceFull);
    const bypassCooldown = Boolean(options?.bypassCooldown || forceFull);

    const hasLocalCache =
      Boolean(this.deltaCursor) &&
      (this.role === 'santri'
        ? Boolean(this.lastFullPullAt)
        : Object.keys(this.santriById).length > 0 || Boolean(this.lastFullPullAt));

    const cooldownMs =
      this.realtimeStatus === 'CONNECTED'
        ? CATCHUP_COOLDOWN_REALTIME_MS
        : CATCHUP_COOLDOWN_FALLBACK_MS;

    if (
      !bypassCooldown &&
      hasLocalCache &&
      this.lastPullAttemptMs > 0 &&
      Date.now() - this.lastPullAttemptMs < cooldownMs
    ) {
      return;
    }

    if (options?.manual) {
      await this.flushOutbox();
    }

    if (this.syncPromise) {
      return this.syncPromise;
    }

    this.syncPromise = this.runSyncInternal(forceFull).finally(() => {
      this.syncPromise = null;
    });
    return this.syncPromise;
  }

  private async runSyncInternal(forceFull: boolean): Promise<void> {
    this.isSyncing = true;
    this.lastError = null;
    this.lastPullAttemptMs = Date.now();
    this.notify();

    try {
      const fullAgeMs = this.lastFullPullAt
        ? Date.now() - getTimestampMs(this.lastFullPullAt)
        : Infinity;
      const shouldFull =
        forceFull || !this.deltaCursor || fullAgeMs > FULL_RECONCILE_INTERVAL_MS;

      const sinceIso =
        !shouldFull && this.deltaCursor
          ? new Date(
              Math.max(0, getTimestampMs(this.deltaCursor) - CLOCK_OVERLAP_MS)
            ).toISOString()
          : null;

      if (this.role === 'santri') {
        await this.pullSantriDelta();
      } else {
        await this.pullAdminDelta(shouldFull ? 'full' : 'delta', sinceIso);
      }
      this.lastSyncedAt = new Date().toISOString();
      this.saveToStorage();
    } catch (err) {
      this.lastError =
        err instanceof Error ? err.message : 'Gagal sinkronisasi data.';
    } finally {
      this.isSyncing = false;
      this.notify();
    }
  }

  private async pullSantriDelta() {
    try {
      // Mode Ultra-Hemat Egress: tarik hanya paket hari ini (jam WIB, jadwal sholat,
      // maksimal 1 baris log hari ini, dan 0-2 baris status haid aktif/hari ini).
      const res = await fetchSantriSyncDelta(this.token, {
        mode: 'full',
        scope: 'today',
        limit: 1,
      });

      this.updateClockFromServer(
        res.server_now_iso,
        res.tanggal_wib_hari_ini,
        res.jam_wib
      );
      if (res.admin_id) {
        this.setTenantId(res.admin_id);
      }
      if (res.location_config) {
        this.prayerLocation = res.location_config;
      }
      if (res.sholat_windows) {
        this.sholatWindows = res.sholat_windows;
      } else if (this.prayerLocation) {
        const localClock = getLocalClockForTzOffset(
          this.prayerLocation.tz_offset_hours,
          this.getServerNowMs()
        );
        this.sholatWindows = computeAutoSholatWindowsForDate(
          localClock.tanggal,
          this.prayerLocation
        ).windows;
      }

      const pendingSet = this.getPendingMutationEntityIds();
      if (res.santri && !this.getPendingDeleteSantriIds().has(res.santri.id)) {
        this.mergeSantriAccount(res.santri);
      }

      // Prune log hari-hari sebelumnya dari cache santri (simpan hari ini / besok WITA-WIT & antrian pending saja)
      const todayWib = res.tanggal_wib_hari_ini;
      for (const [k, row] of Object.entries(this.logsByKey)) {
        if (row.tanggal < todayWib && !pendingSet.has(k)) {
          delete this.logsByKey[k];
        }
      }
      for (const row of res.log_items || []) {
        if (row.santri_id !== this.userId) continue;
        if (row.tanggal < todayWib) continue;
        if (pendingSet.has(`${row.santri_id}:${row.tanggal}`)) continue;
        this.mergeDailyLog(row);
      }

      // Sinkronkan status haid aktif/hari ini secara otoritatif agar pembatalan/tandai suci
      // dari Ustadzah langsung tercermin bersih di HP santri
      if (Array.isArray(res.haid_periods)) {
        const nextHaid: Record<string, HaidPeriodRow> = {};
        for (const hp of res.haid_periods) {
          if (hp.santri_id !== this.userId) continue;
          nextHaid[hp.id] = hp;
        }
        this.haidById = nextHaid;
      }

      this.deltaCursor = res.delta_cursor || res.server_now_iso;
      this.lastFullPullAt = res.server_now_iso;
    } catch (err) {
      // Backward compatibility fallback if Edge Function hasn't been redeployed with /santri/sync/delta yet
      const status = (err as { status?: number })?.status;
      if (status !== 404) throw err;

      const todayRes = await fetchSantriToday(this.token);
      this.updateClockFromServer(
        todayRes.server_now_iso,
        todayRes.tanggal_wib,
        todayRes.jam_wib
      );
      if (todayRes.admin_id) {
        this.setTenantId(todayRes.admin_id);
      }
      if (todayRes.location_config) {
        this.prayerLocation = todayRes.location_config;
      }
      if (todayRes.sholat_windows) {
        this.sholatWindows = todayRes.sholat_windows;
      }
      const pendingSet = this.getPendingMutationEntityIds();
      for (const [k, row] of Object.entries(this.logsByKey)) {
        if (row.tanggal !== todayRes.tanggal_wib && !pendingSet.has(k)) {
          delete this.logsByKey[k];
        }
      }
      if (
        todayRes.log &&
        !pendingSet.has(`${todayRes.log.santri_id}:${todayRes.log.tanggal}`)
      ) {
        this.mergeDailyLog(todayRes.log);
      }
      if (Array.isArray(todayRes.haid_periods)) {
        const nextHaid: Record<string, HaidPeriodRow> = {};
        for (const hp of todayRes.haid_periods) {
          if (hp.santri_id !== this.userId) continue;
          nextHaid[hp.id] = hp;
        }
        this.haidById = nextHaid;
      }
      this.lastFullPullAt = todayRes.server_now_iso;
      this.deltaCursor = todayRes.server_now_iso;
    }
  }

  private async pullAdminDelta(mode: 'full' | 'delta', since: string | null) {
    try {
      const res = await fetchAdminSyncDelta(this.token, {
        mode,
        since,
        windowDays: ACTIVE_WINDOW_DAYS,
        limit: 180,
      });

      this.updateClockFromServer(
        res.server_now_iso,
        res.tanggal_wib_hari_ini,
        getLocalWibTimeStr(new Date(res.server_now_iso).getTime())
      );

      const pendingSet = this.getPendingMutationEntityIds();
      const deletedSet = this.getPendingDeleteSantriIds();

      if (!pendingSet.has(this.tenantId)) {
        if (res.location_config) {
          this.prayerLocation = res.location_config;
        }
        if (res.sholat_windows) {
          this.sholatWindows = res.sholat_windows;
        }
      }

      if (mode === 'full' && Array.isArray(res.all_santri_ids)) {
        const serverIdSet = new Set(res.all_santri_ids);
        for (const existingId of Object.keys(this.santriById)) {
          if (!serverIdSet.has(existingId) && !pendingSet.has(existingId)) {
            this.removeSantriLocally(existingId);
          }
        }
      }

      for (const s of res.santri_items || []) {
        if (deletedSet.has(s.id) || pendingSet.has(s.id)) continue;
        this.mergeSantriAccount(s);
      }

      for (const l of res.log_items || []) {
        if (deletedSet.has(l.santri_id)) continue;
        if (pendingSet.has(`${l.santri_id}:${l.tanggal}`)) continue;
        this.mergeDailyLog(l);
      }

      for (const hp of res.haid_periods || []) {
        if (deletedSet.has(hp.santri_id)) continue;
        this.mergeHaidPeriod(hp);
      }

      this.deltaCursor = res.delta_cursor || res.server_now_iso;
      if (mode === 'full') {
        this.lastFullPullAt = res.server_now_iso;
      }
    } catch (err) {
      // Backward compatibility fallback if Edge Function hasn't been redeployed with /ustadzah/sync/delta yet
      const status = (err as { status?: number })?.status;
      if (status !== 404) throw err;

      const [santriRes, logsRes] = await Promise.all([
        fetchUstadzahSantriList(this.token),
        fetchUstadzahLogs(this.token, {
          tanggal: this.tanggalWib,
          page: 1,
          pageSize: 500,
        }),
      ]);

      const pendingSet = this.getPendingMutationEntityIds();
      const deletedSet = this.getPendingDeleteSantriIds();
      const nowIso = new Date().toISOString();

      this.tanggalWib = logsRes.tanggal_wib_hari_ini || this.tanggalWib;
      const serverIds = new Set(santriRes.items.map((s) => s.id));
      for (const existingId of Object.keys(this.santriById)) {
        if (!serverIds.has(existingId) && !pendingSet.has(existingId)) {
          this.removeSantriLocally(existingId);
        }
      }
      for (const s of santriRes.items) {
        if (!deletedSet.has(s.id) && !pendingSet.has(s.id)) {
          this.mergeSantriAccount(s);
        }
      }
      for (const item of logsRes.items) {
        if (item.log && !deletedSet.has(item.santri_id)) {
          if (!pendingSet.has(`${item.santri_id}:${item.log.tanggal}`)) {
            this.mergeDailyLog(item.log);
          }
        }
      }
      this.deltaCursor = nowIso;
      if (mode === 'full') {
        this.lastFullPullAt = nowIso;
      }
    }
  }

  // --------------------------------------------------------------------------
  // OFFLINE-FIRST IDEMPOTENT OUTBOX QUEUE + DIFF-ONLY MUTATIONS
  // --------------------------------------------------------------------------
  public async queueSaveDailyLog(
    sholatStatuses: Partial<Record<SholatKey, SholatStatus>>,
    targetDate?: string
  ): Promise<{
    ok: boolean;
    queuedOffline: boolean;
    log: DailyLogRow;
    error?: string;
  }> {
    const serverNowMs = this.getServerNowMs();
    const nowIso = new Date(serverNowMs).toISOString();
    const adminLocation = this.prayerLocation || DEFAULT_PRAYER_LOCATION;
    const scheduleMode = getScheduleMode(adminLocation);
    const deviceLoc = scheduleMode === 'daerah' ? loadDevicePrayerLocation() : null;
    const effectiveLocation = deviceLoc || adminLocation;
    const locationSource: 'gps' | 'city' | 'pesantren' =
      scheduleMode === 'pesantren' || !deviceLoc
        ? 'pesantren'
        : deviceLoc.source === 'gps'
          ? 'gps'
          : 'city';
    const localClock = getLocalClockForTzOffset(effectiveLocation.tz_offset_hours, serverNowMs);
    const activeMinutes = localClock.totalMinutes;
    const tzLabel = formatTzLabel(effectiveLocation.tz_offset_hours);
    const tanggal = targetDate || localClock.tanggal || this.tanggalWib || getLocalWibDateStr(serverNowMs);
    const activeWindows = computeAutoSholatWindowsForDate(tanggal, effectiveLocation).windows;
    const entityId = `${this.userId}:${tanggal}`;
    const existing = this.logsByKey[entityId] || null;
    const mutationUuid = createUuid();

    const emptyFallbackLog: DailyLogRow = existing || {
      id: mutationUuid,
      admin_id: this.hasValidTenant() ? this.tenantId : undefined,
      uuid: mutationUuid,
      santri_id: this.userId,
      tanggal,
      sholat_data: {},
      submitted_at: nowIso,
      updated_at: nowIso,
      edit_count: 0,
      anomaly_flags: [],
    };

    // Client-side instant check for same-day location lock in daerah mode
    if (scheduleMode === 'daerah' && existing) {
      const lockedTodayLoc = extractLocationFromLog(existing, effectiveLocation.minute_offset);
      if (lockedTodayLoc) {
        const avgLatRad = ((effectiveLocation.latitude + lockedTodayLoc.latitude) / 2) * (Math.PI / 180);
        const distKm = Math.hypot(
          (effectiveLocation.latitude - lockedTodayLoc.latitude) * 111.32,
          (effectiveLocation.longitude - lockedTodayLoc.longitude) * 111.32 * Math.cos(avgLatRad)
        );
        if (effectiveLocation.tz_offset_hours !== lockedTodayLoc.tz_offset_hours || distKm > 50) {
          return {
            ok: false,
            queuedOffline: false,
            log: emptyFallbackLog,
            error: `Lokasi laporan hari ini sudah terkunci di ${lockedTodayLoc.city_name} (${formatTzLabel(lockedTodayLoc.tz_offset_hours)}). Perubahan lokasi baru berlaku besok.`,
          };
        }
      }
    }

    const nextSholatData: DailyLogRow['sholat_data'] = {
      ...(existing?.sholat_data || {}),
    };
    const sanitizedIncoming: Partial<Record<SholatKey, SholatStatus>> = {};
    let hasNewSlot = false;

    for (const slot of SHOLAT_LIST) {
      const incoming = sholatStatuses[slot.key];
      const prevSlot = existing?.sholat_data?.[slot.key];
      const win = activeWindows[slot.key] || this.sholatWindows[slot.key] || DEFAULT_SHOLAT_WINDOWS[slot.key];

      const santriHaidPeriods = Object.values(this.haidById).filter(
        (h) => h.santri_id === this.userId
      );

      if (!prevSlot && incoming) {
        const coveringHaid = findCoveringHaidPeriod(santriHaidPeriods, tanggal, slot.key);
        if (coveringHaid) {
          return {
            ok: false,
            queuedOffline: false,
            log: emptyFallbackLog,
            error: `Sholat ${slot.label} sedang tercatat Udzur Haid. Jika sudah suci, klik tombol "Sudah Suci / Mandi Wajib" terlebih dahulu.`,
          };
        }
        if (activeMinutes < win.startMinutes) {
          return {
            ok: false,
            queuedOffline: false,
            log: emptyFallbackLog,
            error: `Belum waktunya melapor Sholat ${slot.label}. Rentang waktu melapor (${effectiveLocation.city_name}): ${formatMinutesToHHMM(win.startMinutes)} – ${formatMinutesToHHMM(win.endMinutes)} ${tzLabel}.`,
          };
        }
        if (activeMinutes > win.endMinutes) {
          return {
            ok: false,
            queuedOffline: false,
            log: emptyFallbackLog,
            error: `Waktu melapor Sholat ${slot.label} sudah habis (batas ${formatMinutesToHHMM(win.endMinutes)} ${tzLabel}) dan tercatat Tidak Melapor.`,
          };
        }
        nextSholatData[slot.key] = {
          status: incoming,
          reported_at: nowIso,
          is_late_report: false,
          city_name: effectiveLocation.city_name,
          tz_offset_hours: effectiveLocation.tz_offset_hours,
          latitude: effectiveLocation.latitude,
          longitude: effectiveLocation.longitude,
          location_source: locationSource,
        };
        sanitizedIncoming[slot.key] = incoming;
        hasNewSlot = true;
      } else if (prevSlot && incoming) {
        if (incoming !== prevSlot.status) {
          return {
            ok: false,
            queuedOffline: false,
            log: emptyFallbackLog,
            error: `Laporan Sholat ${slot.label} sudah dikirim dan hanya dapat dilaporkan satu kali.`,
          };
        }
        sanitizedIncoming[slot.key] = prevSlot.status;
      }
    }

    if (!hasNewSlot) {
      return {
        ok: false,
        queuedOffline: false,
        log: emptyFallbackLog,
        error: 'Pilih minimal satu waktu sholat yang sedang dibuka untuk dilaporkan.',
      };
    }

    const existingPendingForSameDay = this.outbox.find(
      (item) =>
        item.entity === 'daily_log' &&
        item.entityId === entityId &&
        (item.syncStatus === 'PENDING' || item.syncStatus === 'FAILED')
    );
    const rollbackLogSnapshot =
      existingPendingForSameDay && 'previous_log' in existingPendingForSameDay.payload
        ? ((existingPendingForSameDay.payload.previous_log as DailyLogRow | null) ?? null)
        : existing;

    const optimisticLog: DailyLogRow = {
      id: existing?.id || mutationUuid,
      admin_id: this.hasValidTenant() ? this.tenantId : existing?.admin_id,
      uuid: existing?.uuid || mutationUuid,
      santri_id: this.userId,
      tanggal,
      sholat_data: nextSholatData,
      submitted_at: existing?.submitted_at || nowIso,
      updated_at: nowIso,
      edit_count: existing?.edit_count || 0,
      anomaly_flags: existing?.anomaly_flags || [],
    };

    // 1. Update UI + localStorage immediately (zero lag)
    this.logsByKey[entityId] = optimisticLog;

    // Coalesce any existing unsent daily_log outbox item for the same santri+date
    this.outbox = this.outbox.filter(
      (item) =>
        !(
          item.entity === 'daily_log' &&
          item.entityId === entityId &&
          (item.syncStatus === 'PENDING' || item.syncStatus === 'FAILED')
        )
    );

    const outboxItem: OutboxItem = {
      uuid: mutationUuid,
      entity: 'daily_log',
      operation: existing ? 'UPDATE' : 'INSERT',
      entityId,
      payload: {
        sholat_statuses: sanitizedIncoming,
        tanggal,
        uuid: mutationUuid,
        client_mutation_id: mutationUuid,
        location_config: scheduleMode === 'daerah' ? effectiveLocation : null,
        previous_log: rollbackLogSnapshot,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
      syncStatus: 'PENDING',
      attempts: 0,
      summaryLabel: `Laporan sholat ${tanggal}`,
    };
    this.outbox.push(outboxItem);
    this.saveToStorage();
    this.notify();

    if (!this.isOnline) {
      return { ok: true, queuedOffline: true, log: optimisticLog };
    }

    await this.flushOutbox();
    const afterItem = this.outbox.find((i) => i.uuid === mutationUuid);
    const syncedLog = this.logsByKey[entityId] || emptyFallbackLog;

    if (!afterItem) {
      return { ok: true, queuedOffline: false, log: syncedLog };
    }
    if (afterItem.syncStatus === 'FAILED') {
      this.outbox = this.outbox.filter((i) => i.uuid !== mutationUuid);
      this.saveToStorage();
      this.notify();
      return {
        ok: false,
        queuedOffline: false,
        log: syncedLog,
        error: afterItem.lastError || 'Laporan ditolak server.',
      };
    }
    return { ok: true, queuedOffline: true, log: syncedLog };
  }

  public async queueCreateSantri(payload: {
    nama_lengkap: string;
    kelas: string;
    kamar: string;
    pin: string;
  }): Promise<{
    ok: boolean;
    queuedOffline?: boolean;
    santri?: SantriAccountRow;
    credential?: CreatedCredential;
    error?: string;
  }> {
    const mutationUuid = createUuid();
    const nowIso = new Date(this.getServerNowMs()).toISOString();
    const kelasKamar =
      [payload.kelas.trim(), payload.kamar.trim()].filter(Boolean).join(' · ') || '-';

    const optimisticSantri: SantriAccountRow = {
      id: mutationUuid,
      admin_id: this.tenantId,
      uuid: mutationUuid,
      nama_lengkap: payload.nama_lengkap.trim(),
      kelas: payload.kelas.trim(),
      kamar: payload.kamar.trim(),
      kelas_kamar: kelasKamar,
      has_credential_pin: true,
      is_active: true,
      last_login_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    this.santriById[mutationUuid] = optimisticSantri;
    const outboxItem: OutboxItem = {
      uuid: mutationUuid,
      entity: 'santri_account',
      operation: 'INSERT',
      entityId: mutationUuid,
      payload: {
        nama_lengkap: optimisticSantri.nama_lengkap,
        kelas: optimisticSantri.kelas,
        kamar: optimisticSantri.kamar,
        pin: payload.pin,
        uuid: mutationUuid,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
      syncStatus: 'PENDING',
      attempts: 0,
      summaryLabel: `Tambah santri ${optimisticSantri.nama_lengkap}`,
    };
    this.outbox.push(outboxItem);
    this.saveToStorage();
    this.notify();

    if (!this.isOnline) {
      return {
        ok: true,
        queuedOffline: true,
        santri: optimisticSantri,
        credential: {
          id: mutationUuid,
          nama_lengkap: optimisticSantri.nama_lengkap,
          kelas: optimisticSantri.kelas,
          kamar: optimisticSantri.kamar,
          pin_awal: payload.pin,
        },
      };
    }

    try {
      const res = await createSingleSantri(this.token, {
        ...payload,
        uuid: mutationUuid,
      });
      this.outbox = this.outbox.filter((i) => i.uuid !== mutationUuid);
      if (res.santri.id !== mutationUuid) {
        delete this.santriById[mutationUuid];
      }
      this.mergeSantriAccount(res.santri);
      this.lastSyncedAt = new Date().toISOString();
      this.saveToStorage();
      this.notify();
      this.emitRealtimeBroadcast({
        entity: 'santri_account',
        operation: 'INSERT',
        entityId: res.santri.id,
        updatedAt: res.santri.updated_at || res.santri.created_at,
        santriAccount: res.santri,
      });
      return {
        ok: true,
        queuedOffline: false,
        santri: res.santri,
        credential: res.credential,
      };
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status && status >= 400 && status < 500) {
        // Validation / duplicate error: rollback optimistic entry
        delete this.santriById[mutationUuid];
        this.outbox = this.outbox.filter((i) => i.uuid !== mutationUuid);
        this.saveToStorage();
        this.notify();
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Gagal mendaftarkan santri.',
        };
      }
      return {
        ok: true,
        queuedOffline: true,
        santri: optimisticSantri,
        credential: {
          id: mutationUuid,
          nama_lengkap: optimisticSantri.nama_lengkap,
          kelas: optimisticSantri.kelas,
          kamar: optimisticSantri.kamar,
          pin_awal: payload.pin,
        },
      };
    }
  }

  public async queueToggleSantriActive(
    santriId: string,
    isActive: boolean
  ): Promise<{ ok: boolean; queuedOffline: boolean; error?: string }> {
    const nowIso = new Date(this.getServerNowMs()).toISOString();
    const existing = this.santriById[santriId];
    if (existing) {
      this.santriById[santriId] = {
        ...existing,
        is_active: isActive,
        updated_at: nowIso,
      };
    }

    const mutationUuid = createUuid();
    this.outbox.push({
      uuid: mutationUuid,
      entity: 'santri_account',
      operation: 'UPDATE',
      entityId: santriId,
      payload: { santriId, is_active: isActive, action: 'toggle-active' },
      createdAt: nowIso,
      updatedAt: nowIso,
      syncStatus: 'PENDING',
      attempts: 0,
      summaryLabel: `${isActive ? 'Aktifkan' : 'Nonaktifkan'} ${existing?.nama_lengkap || 'santri'}`,
    });
    this.saveToStorage();
    this.notify();

    if (!this.isOnline) {
      return { ok: true, queuedOffline: true };
    }

    await this.flushOutbox();
    const remaining = this.outbox.find((i) => i.uuid === mutationUuid);
    if (!remaining) return { ok: true, queuedOffline: false };
    if (remaining.syncStatus === 'FAILED') {
      return { ok: false, queuedOffline: false, error: remaining.lastError };
    }
    return { ok: true, queuedOffline: true };
  }

  public async queueUpdateSantriPin(
    santriId: string,
    pin: string
  ): Promise<{ ok: boolean; queuedOffline: boolean; error?: string }> {
    const nowIso = new Date(this.getServerNowMs()).toISOString();
    const existing = this.santriById[santriId];
    if (existing) {
      this.santriById[santriId] = {
        ...existing,
        has_credential_pin: true,
        updated_at: nowIso,
      };
    }

    const mutationUuid = createUuid();
    this.outbox.push({
      uuid: mutationUuid,
      entity: 'santri_account',
      operation: 'UPDATE',
      entityId: santriId,
      payload: { santriId, pin, action: 'pin' },
      createdAt: nowIso,
      updatedAt: nowIso,
      syncStatus: 'PENDING',
      attempts: 0,
      summaryLabel: `Ubah PIN ${existing?.nama_lengkap || 'santri'}`,
    });
    this.saveToStorage();
    this.notify();

    if (!this.isOnline) {
      return { ok: true, queuedOffline: true };
    }

    await this.flushOutbox();
    const remaining = this.outbox.find((i) => i.uuid === mutationUuid);
    if (!remaining) return { ok: true, queuedOffline: false };
    if (remaining.syncStatus === 'FAILED') {
      return { ok: false, queuedOffline: false, error: remaining.lastError };
    }
    return { ok: true, queuedOffline: true };
  }

  public async queueDeleteSantri(
    santriId: string
  ): Promise<{ ok: boolean; queuedOffline: boolean; error?: string }> {
    const targetName = this.santriById[santriId]?.nama_lengkap || 'santri';
    const nowIso = new Date(this.getServerNowMs()).toISOString();

    // Remove pending INSERT/UPDATE for the same santriId
    const hadUnsyncedInsert = this.outbox.some(
      (i) =>
        i.entity === 'santri_account' &&
        i.operation === 'INSERT' &&
        i.entityId === santriId
    );
    this.outbox = this.outbox.filter((i) => i.entityId !== santriId);
    this.removeSantriLocally(santriId);

    if (hadUnsyncedInsert) {
      this.saveToStorage();
      this.notify();
      return { ok: true, queuedOffline: false };
    }

    const mutationUuid = createUuid();
    this.outbox.push({
      uuid: mutationUuid,
      entity: 'santri_account',
      operation: 'DELETE',
      entityId: santriId,
      payload: { santriId },
      createdAt: nowIso,
      updatedAt: nowIso,
      syncStatus: 'PENDING',
      attempts: 0,
      summaryLabel: `Hapus akun ${targetName}`,
    });
    this.saveToStorage();
    this.notify();

    if (!this.isOnline) {
      return { ok: true, queuedOffline: true };
    }

    await this.flushOutbox();
    const remaining = this.outbox.find((i) => i.uuid === mutationUuid);
    if (!remaining) return { ok: true, queuedOffline: false };
    if (remaining.syncStatus === 'FAILED') {
      return { ok: false, queuedOffline: false, error: remaining.lastError };
    }
    return { ok: true, queuedOffline: true };
  }

  public async queueSaveSholatWindows(
    windows: SholatWindowsMap
  ): Promise<{
    ok: boolean;
    queuedOffline: boolean;
    windows: SholatWindowsMap;
    error?: string;
  }> {
    const nowIso = new Date(this.getServerNowMs()).toISOString();
    this.sholatWindows = windows;

    this.outbox = this.outbox.filter(
      (i) => !(i.entity === 'sholat_windows' && i.syncStatus !== 'SYNCING')
    );

    const mutationUuid = createUuid();
    this.outbox.push({
      uuid: mutationUuid,
      entity: 'sholat_windows',
      operation: 'UPDATE',
      entityId: this.tenantId,
      payload: { sholat_windows: windows },
      createdAt: nowIso,
      updatedAt: nowIso,
      syncStatus: 'PENDING',
      attempts: 0,
      summaryLabel: 'Jadwal batas waktu sholat',
    });
    this.saveToStorage();
    this.notify();

    if (!this.isOnline) {
      return { ok: true, queuedOffline: true, windows };
    }

    await this.flushOutbox();
    const remaining = this.outbox.find((i) => i.uuid === mutationUuid);
    if (!remaining) return { ok: true, queuedOffline: false, windows: this.sholatWindows };
    if (remaining.syncStatus === 'FAILED') {
      return {
        ok: false,
        queuedOffline: false,
        windows: this.sholatWindows,
        error: remaining.lastError,
      };
    }
    return { ok: true, queuedOffline: true, windows: this.sholatWindows };
  }

  public async queueSavePrayerLocation(
    location: PrayerLocationConfig
  ): Promise<{
    ok: boolean;
    queuedOffline: boolean;
    location: PrayerLocationConfig;
    windows: SholatWindowsMap;
    error?: string;
  }> {
    const serverNowMs = this.getServerNowMs();
    const nowIso = new Date(serverNowMs).toISOString();
    const normalizedLoc: PrayerLocationConfig = {
      ...location,
      updated_at: nowIso,
    };
    const localClock = getLocalClockForTzOffset(normalizedLoc.tz_offset_hours, serverNowMs);
    const computedWindows = computeAutoSholatWindowsForDate(localClock.tanggal, normalizedLoc).windows;

    this.prayerLocation = normalizedLoc;
    this.sholatWindows = computedWindows;

    this.outbox = this.outbox.filter(
      (i) => !(i.entity === 'sholat_windows' && i.syncStatus !== 'SYNCING')
    );

    const mutationUuid = createUuid();
    this.outbox.push({
      uuid: mutationUuid,
      entity: 'sholat_windows',
      operation: 'UPDATE',
      entityId: this.tenantId,
      payload: {
        location_config: normalizedLoc,
        sholat_windows: computedWindows,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
      syncStatus: 'PENDING',
      attempts: 0,
      summaryLabel: `Lokasi sholat otomatis (${normalizedLoc.city_name})`,
    });
    this.saveToStorage();
    this.notify();

    if (!this.isOnline) {
      return {
        ok: true,
        queuedOffline: true,
        location: normalizedLoc,
        windows: computedWindows,
      };
    }

    await this.flushOutbox();
    const remaining = this.outbox.find((i) => i.uuid === mutationUuid);
    if (!remaining) {
      return {
        ok: true,
        queuedOffline: false,
        location: this.prayerLocation || normalizedLoc,
        windows: this.sholatWindows,
      };
    }
    if (remaining.syncStatus === 'FAILED') {
      return {
        ok: false,
        queuedOffline: false,
        location: this.prayerLocation || normalizedLoc,
        windows: this.sholatWindows,
        error: remaining.lastError,
      };
    }
    return {
      ok: true,
      queuedOffline: true,
      location: this.prayerLocation || normalizedLoc,
      windows: this.sholatWindows,
    };
  }

  public async retryFailedOutbox(): Promise<void> {
    this.outbox = this.outbox.map((item) =>
      item.syncStatus === 'FAILED'
        ? { ...item, syncStatus: 'PENDING', lastError: undefined }
        : item
    );
    this.saveToStorage();
    this.notify();
    if (this.isOnline) {
      await this.flushOutbox();
    }
  }

  public dismissOutboxItem(uuid: string): void {
    this.outbox = this.outbox.filter((i) => i.uuid !== uuid);
    this.saveToStorage();
    this.notify();
  }

  public async flushOutbox(): Promise<void> {
    if (this.destroyed || !this.token || !this.isOnline) return;
    if (this.flushPromise) return this.flushPromise;

    this.flushPromise = this.runFlushInternal().finally(() => {
      this.flushPromise = null;
    });
    return this.flushPromise;
  }

  private async runFlushInternal(): Promise<void> {
    const hasPending = this.outbox.some((i) => i.syncStatus === 'PENDING');
    if (!hasPending) return;

    this.isFlushing = true;
    this.notify();

    try {
      const queueSnapshot = [...this.outbox];
      for (const item of queueSnapshot) {
        if (item.syncStatus !== 'PENDING' || !this.isOnline || this.destroyed) continue;

        this.updateOutboxItem(item.uuid, { syncStatus: 'SYNCING' });

        try {
          await this.executeOutboxItem(item);
          // Successfully synced: remove from active outbox
          this.outbox = this.outbox.filter((i) => i.uuid !== item.uuid);
          this.lastSyncedAt = new Date().toISOString();
          this.saveToStorage();
          this.notify();
        } catch (err) {
          const status = (err as { status?: number })?.status;
          const message =
            err instanceof Error ? err.message : 'Gagal mengirim antrian sinkronisasi.';
          const isTerminalRejection =
            typeof status === 'number' &&
            status >= 400 &&
            status < 500 &&
            status !== 408 &&
            status !== 429;

          if (isTerminalRejection && item.entity === 'daily_log') {
            const prevLog =
              'previous_log' in item.payload
                ? ((item.payload.previous_log as DailyLogRow | null) ?? null)
                : null;
            if (prevLog) {
              this.logsByKey[item.entityId] = prevLog;
            } else {
              delete this.logsByKey[item.entityId];
            }
          }

          this.updateOutboxItem(item.uuid, {
            syncStatus: isTerminalRejection ? 'FAILED' : 'PENDING',
            attempts: item.attempts + 1,
            lastError: message,
            updatedAt: new Date().toISOString(),
          });
          this.lastError = message;
          this.saveToStorage();
          this.notify();

          if (!isTerminalRejection) {
            // Stop flushing remaining items on network/server outage
            break;
          }
        }
      }
    } finally {
      this.isFlushing = false;
      this.notify();
    }
  }

  private updateOutboxItem(uuid: string, patch: Partial<OutboxItem>) {
    this.outbox = this.outbox.map((i) => (i.uuid === uuid ? { ...i, ...patch } : i));
  }

  private async executeOutboxItem(item: OutboxItem): Promise<void> {
    if (item.entity === 'daily_log') {
      const sholatStatuses = (item.payload.sholat_statuses || {}) as Partial<
        Record<SholatKey, SholatStatus>
      >;
      const locationConfig = (item.payload.location_config || null) as PrayerLocationConfig | null;
      const res = await saveSantriDailyLog(this.token, {
        sholat_statuses: sholatStatuses,
        uuid: item.uuid,
        client_mutation_id: item.uuid,
        ...(locationConfig ? { location_config: locationConfig } : {}),
      });
      this.updateClockFromServer(res.server_now_iso);
      if (res.location_config) {
        this.prayerLocation = res.location_config;
      }
      if (res.sholat_windows) {
        this.sholatWindows = res.sholat_windows;
      }
      if (res.log.admin_id) {
        this.setTenantId(res.log.admin_id);
      }
      this.mergeDailyLog(res.log);
      this.emitRealtimeBroadcast({
        entity: 'daily_log',
        operation: item.operation,
        entityId: `${res.log.santri_id}:${res.log.tanggal}`,
        updatedAt: res.log.updated_at,
        dailyLog: res.log,
      });
      return;
    }

    if (item.entity === 'santri_account') {
      if (item.operation === 'INSERT') {
        const res = await createSingleSantri(this.token, {
          nama_lengkap: String(item.payload.nama_lengkap || ''),
          kelas: String(item.payload.kelas || ''),
          kamar: String(item.payload.kamar || ''),
          pin: String(item.payload.pin || ''),
          uuid: String(item.payload.uuid || item.uuid),
        });
        if (res.santri.id !== item.entityId) {
          delete this.santriById[item.entityId];
        }
        this.mergeSantriAccount(res.santri);
        this.emitRealtimeBroadcast({
          entity: 'santri_account',
          operation: 'INSERT',
          entityId: res.santri.id,
          updatedAt: res.santri.updated_at || res.santri.created_at,
          santriAccount: res.santri,
        });
        return;
      }

      if (item.operation === 'UPDATE') {
        const santriId = String(item.payload.santriId || item.entityId);
        const action = String(item.payload.action || '');
        if (action === 'pin') {
          const res = await updateSantriPin(
            this.token,
            santriId,
            String(item.payload.pin || '')
          );
          if (res.santri) {
            this.mergeSantriAccount(res.santri);
            this.emitRealtimeBroadcast({
              entity: 'santri_account',
              operation: 'UPDATE',
              entityId: res.santri.id,
              updatedAt: res.santri.updated_at || new Date().toISOString(),
              santriAccount: res.santri,
            });
          }
          return;
        }
        const isActive = Boolean(item.payload.is_active);
        const res = await toggleSantriActive(this.token, santriId, isActive);
        const updatedRow =
          res.santri ||
          (this.santriById[santriId]
            ? {
                ...this.santriById[santriId],
                is_active: res.is_active,
                updated_at: new Date().toISOString(),
              }
            : undefined);
        if (updatedRow) {
          this.mergeSantriAccount(updatedRow);
          this.emitRealtimeBroadcast({
            entity: 'santri_account',
            operation: 'UPDATE',
            entityId: updatedRow.id,
            updatedAt: updatedRow.updated_at || new Date().toISOString(),
            santriAccount: updatedRow,
          });
        }
        return;
      }

      if (item.operation === 'DELETE') {
        const santriId = String(item.payload.santriId || item.entityId);
        await deleteSantriAccount(this.token, santriId);
        this.removeSantriLocally(santriId);
        this.emitRealtimeBroadcast({
          entity: 'santri_account',
          operation: 'DELETE',
          entityId: santriId,
          updatedAt: new Date().toISOString(),
        });
        return;
      }
    }

    if (item.entity === 'sholat_windows') {
      const locationConfig = item.payload.location_config as PrayerLocationConfig | undefined;
      const windows = item.payload.sholat_windows as SholatWindowsMap;
      const res = await saveAdminSholatWindows(
        this.token,
        locationConfig
          ? { location_config: locationConfig, sholat_windows: windows }
          : windows
      );
      this.sholatWindows = res.sholat_windows;
      if (res.location_config) {
        this.prayerLocation = res.location_config;
      }
      this.emitRealtimeBroadcast({
        entity: 'sholat_windows',
        operation: 'UPDATE',
        entityId: this.tenantId,
        updatedAt: new Date().toISOString(),
        sholatWindows: res.sholat_windows,
        locationConfig: res.location_config || locationConfig || null,
      });
    }
  }

  // --------------------------------------------------------------------------
  // MODE HAID MANDIRI (SANTRI) & KONTROL PENUH (USTADZAH)
  // --------------------------------------------------------------------------
  private commitHaidPeriodUpdate(
    period: HaidPeriodRow,
    operation: 'INSERT' | 'UPDATE',
    serverNowIso?: string | null
  ) {
    if (serverNowIso) {
      this.updateClockFromServer(serverNowIso);
    }
    this.mergeHaidPeriod(period);
    this.lastSyncedAt = new Date().toISOString();
    if (this.role === 'ustadzah') {
      purgeAdminReportCaches(this.userId, period.santri_id);
    }
    this.saveToStorage();
    this.notify();
    this.emitRealtimeBroadcast({
      entity: 'haid_period',
      operation,
      entityId: period.id,
      updatedAt: period.updated_at || period.created_at,
      haidPeriod: period,
    });
  }

  public async startSantriHaidMode(payload: {
    start_slot: SholatKey;
    note?: string;
  }): Promise<{ ok: boolean; period?: HaidPeriodRow; error?: string }> {
    if (!this.isOnline) {
      return {
        ok: false,
        error: 'Koneksi internet diperlukan untuk mengaktifkan Mode Haid agar tercatat langsung di Ustadzah.',
      };
    }
    try {
      const scheduleMode = getScheduleMode(this.prayerLocation);
      const daerahLoc = scheduleMode === 'daerah' ? loadDevicePrayerLocation() : null;
      const res = await startSantriHaid(this.token, {
        ...payload,
        ...(daerahLoc ? { location_config: daerahLoc } : {}),
      });
      this.commitHaidPeriodUpdate(res.period, 'INSERT', res.server_now_iso);
      return { ok: true, period: res.period };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mengaktifkan Mode Haid.',
      };
    }
  }

  public async endSantriHaidMode(payload: {
    end_slot: HaidEndSlot;
    note?: string;
  }): Promise<{ ok: boolean; period?: HaidPeriodRow; error?: string }> {
    if (!this.isOnline) {
      return {
        ok: false,
        error: 'Koneksi internet diperlukan untuk menandai Sudah Suci agar langsung tersinkron.',
      };
    }
    try {
      const scheduleMode = getScheduleMode(this.prayerLocation);
      const daerahLoc = scheduleMode === 'daerah' ? loadDevicePrayerLocation() : null;
      const res = await endSantriHaid(this.token, {
        ...payload,
        ...(daerahLoc ? { location_config: daerahLoc } : {}),
      });
      this.commitHaidPeriodUpdate(res.period, 'UPDATE', res.server_now_iso);
      return { ok: true, period: res.period };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal menandai Sudah Suci.',
      };
    }
  }

  public async adminStartSantriHaid(payload: {
    santri_id: string;
    start_date?: string;
    start_slot: SholatKey;
    note?: string;
  }): Promise<{ ok: boolean; period?: HaidPeriodRow; error?: string }> {
    if (!this.isOnline) {
      return {
        ok: false,
        error: 'Koneksi internet diperlukan untuk mencatat periode haid santri.',
      };
    }
    try {
      const res = await startUstadzahSantriHaid(this.token, payload);
      this.commitHaidPeriodUpdate(res.period, 'INSERT', res.server_now_iso);
      return { ok: true, period: res.period };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal mencatat periode haid santri.',
      };
    }
  }

  public async adminEndSantriHaid(
    periodId: string,
    payload: { end_date?: string; end_slot: HaidEndSlot; note?: string }
  ): Promise<{ ok: boolean; period?: HaidPeriodRow; error?: string }> {
    if (!this.isOnline) {
      return {
        ok: false,
        error: 'Koneksi internet diperlukan untuk menandai santri sudah suci.',
      };
    }
    try {
      const res = await endUstadzahSantriHaid(this.token, periodId, payload);
      this.commitHaidPeriodUpdate(res.period, 'UPDATE', res.server_now_iso);
      return { ok: true, period: res.period };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal menandai santri sudah suci.',
      };
    }
  }

  public async adminCancelSantriHaid(
    periodId: string,
    payload: { cancel_reason?: string }
  ): Promise<{ ok: boolean; period?: HaidPeriodRow; error?: string }> {
    if (!this.isOnline) {
      return {
        ok: false,
        error: 'Koneksi internet diperlukan untuk membatalkan periode haid santri.',
      };
    }
    try {
      const res = await cancelUstadzahSantriHaid(this.token, periodId, payload);
      this.commitHaidPeriodUpdate(res.period, 'UPDATE', res.server_now_iso);
      return { ok: true, period: res.period };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal membatalkan periode haid.',
      };
    }
  }

  public async runDiagnostics(): Promise<SyncDiagnosticResult> {
    return runSupabaseConnectionDiagnostic(this.realtimeStatus === 'CONNECTED');
  }
}
