import React, { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { MutabaahSyncEngine } from '../lib/syncService';
import { DEFAULT_SHOLAT_WINDOWS } from '../types/ibadah';
import type {
  AuthSessionUser,
  DailyLogRow,
  HaidEndSlot,
  HaidPeriodRow,
  PrayerLocationConfig,
  SantriAccountRow,
  SholatKey,
  SholatStatus,
  SholatWindowsMap,
  SyncDiagnosticResult,
  SyncEngineSnapshot,
} from '../types/ibadah';
import type { CreatedCredential } from '../lib/api';

interface MutabaahSyncContextValue {
  snapshot: SyncEngineSnapshot;
  getServerNowMs: () => number;
  syncNow: (opts?: { forceFull?: boolean; bypassCooldown?: boolean; manual?: boolean }) => Promise<void>;
  flushOutbox: () => Promise<void>;
  retryFailedOutbox: () => Promise<void>;
  dismissOutboxItem: (uuid: string) => void;
  queueSaveDailyLog: (
    sholatStatuses: Partial<Record<SholatKey, SholatStatus>>,
    targetDate?: string
  ) => Promise<{
    ok: boolean;
    queuedOffline: boolean;
    log: DailyLogRow;
    error?: string;
  }>;
  queueCreateSantri: (payload: {
    nama_lengkap: string;
    kelas: string;
    kamar: string;
    pin: string;
  }) => Promise<{
    ok: boolean;
    queuedOffline?: boolean;
    santri?: SantriAccountRow;
    credential?: CreatedCredential;
    error?: string;
  }>;
  queueToggleSantriActive: (
    santriId: string,
    isActive: boolean
  ) => Promise<{ ok: boolean; queuedOffline: boolean; error?: string }>;
  queueUpdateSantriPin: (
    santriId: string,
    pin: string
  ) => Promise<{ ok: boolean; queuedOffline: boolean; error?: string }>;
  queueDeleteSantri: (
    santriId: string
  ) => Promise<{ ok: boolean; queuedOffline: boolean; error?: string }>;
  queueSaveSholatWindows: (
    windows: SholatWindowsMap
  ) => Promise<{
    ok: boolean;
    queuedOffline: boolean;
    windows: SholatWindowsMap;
    error?: string;
  }>;
  queueSavePrayerLocation: (
    location: PrayerLocationConfig
  ) => Promise<{
    ok: boolean;
    queuedOffline: boolean;
    location: PrayerLocationConfig;
    windows: SholatWindowsMap;
    error?: string;
  }>;
  startSantriHaidMode: (payload: {
    start_slot: SholatKey;
    note?: string;
  }) => Promise<{ ok: boolean; period?: HaidPeriodRow; error?: string }>;
  endSantriHaidMode: (payload: {
    end_slot: HaidEndSlot;
    note?: string;
  }) => Promise<{ ok: boolean; period?: HaidPeriodRow; error?: string }>;
  adminStartSantriHaid: (payload: {
    santri_id: string;
    start_date?: string;
    start_slot: SholatKey;
    note?: string;
  }) => Promise<{ ok: boolean; period?: HaidPeriodRow; error?: string }>;
  adminEndSantriHaid: (
    periodId: string,
    payload: { end_date?: string; end_slot: HaidEndSlot; note?: string }
  ) => Promise<{ ok: boolean; period?: HaidPeriodRow; error?: string }>;
  adminCancelSantriHaid: (
    periodId: string,
    payload: { cancel_reason?: string }
  ) => Promise<{ ok: boolean; period?: HaidPeriodRow; error?: string }>;
  runDiagnostics: () => Promise<SyncDiagnosticResult>;
}

const MutabaahSyncContext = createContext<MutabaahSyncContextValue | null>(null);

interface MutabaahSyncProviderProps {
  token: string | null;
  supabaseAccessToken?: string | null;
  user: AuthSessionUser;
  initialTanggalWib?: string;
  children: React.ReactNode;
}

export const MutabaahSyncProvider: React.FC<MutabaahSyncProviderProps> = ({
  token,
  supabaseAccessToken,
  user,
  initialTanggalWib,
  children,
}) => {
  const tenantId =
    user.role === 'ustadzah' ? user.id : user.admin_id || 'pending';

  const engineKey = `${user.role}:${user.id}`;
  const engineRef = useRef<{ key: string; engine: MutabaahSyncEngine } | null>(null);

  if (!engineRef.current || engineRef.current.key !== engineKey) {
    if (engineRef.current) {
      engineRef.current.engine.destroy();
    }
    engineRef.current = {
      key: engineKey,
      engine: new MutabaahSyncEngine({
        token,
        supabaseAccessToken,
        role: user.role,
        userId: user.id,
        tenantId,
        initialTanggalWib,
      }),
    };
  }

  const engine = engineRef.current.engine;

  useEffect(() => {
    engine.updateAuth(token, supabaseAccessToken, user.role === 'ustadzah' ? user.id : user.admin_id);
  }, [engine, token, supabaseAccessToken, user.role, user.id, user.admin_id]);

  useEffect(() => {
    return () => {
      if (engineRef.current) {
        engineRef.current.engine.destroy();
        engineRef.current = null;
      }
    };
  }, [engineKey]);

  const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot);

  const value = useMemo<MutabaahSyncContextValue>(
    () => ({
      snapshot,
      getServerNowMs: () => engine.getServerNowMs(),
      syncNow: (opts) => engine.syncNow(opts),
      flushOutbox: () => engine.flushOutbox(),
      retryFailedOutbox: () => engine.retryFailedOutbox(),
      dismissOutboxItem: (uuid) => engine.dismissOutboxItem(uuid),
      queueSaveDailyLog: (statuses, targetDate) =>
        engine.queueSaveDailyLog(statuses, targetDate),
      queueCreateSantri: (payload) => engine.queueCreateSantri(payload),
      queueToggleSantriActive: (id, active) => engine.queueToggleSantriActive(id, active),
      queueUpdateSantriPin: (id, pin) => engine.queueUpdateSantriPin(id, pin),
      queueDeleteSantri: (id) => engine.queueDeleteSantri(id),
      queueSaveSholatWindows: (windows) => engine.queueSaveSholatWindows(windows),
      queueSavePrayerLocation: (location) => engine.queueSavePrayerLocation(location),
      startSantriHaidMode: (payload) => engine.startSantriHaidMode(payload),
      endSantriHaidMode: (payload) => engine.endSantriHaidMode(payload),
      adminStartSantriHaid: (payload) => engine.adminStartSantriHaid(payload),
      adminEndSantriHaid: (periodId, payload) => engine.adminEndSantriHaid(periodId, payload),
      adminCancelSantriHaid: (periodId, payload) =>
        engine.adminCancelSantriHaid(periodId, payload),
      runDiagnostics: () => engine.runDiagnostics(),
    }),
    [snapshot, engine]
  );

  return (
    <MutabaahSyncContext.Provider value={value}>
      {children}
    </MutabaahSyncContext.Provider>
  );
};

const FALLBACK_SNAPSHOT: SyncEngineSnapshot = {
  initialized: false,
  tenantId: '',
  role: 'santri',
  userId: '',
  isOnline: true,
  isRealtimeConnected: false,
  realtimeStatus: 'DISCONNECTED',
  isSyncing: false,
  isFlushing: false,
  lastSyncedAt: null,
  lastFullPullAt: null,
  deltaCursor: null,
  lastError: null,
  tanggalWib: '',
  jamWib: '',
  serverOffsetMs: 0,
  sholatWindows: DEFAULT_SHOLAT_WINDOWS,
  prayerLocation: null,
  santriList: [],
  logsByKey: {},
  haidPeriods: [],
  outbox: [],
  pendingOutboxCount: 0,
  failedOutboxCount: 0,
};

export function useMutabaahSync(): MutabaahSyncContextValue {
  const ctx = useContext(MutabaahSyncContext);
  if (!ctx) {
    throw new Error('useMutabaahSync must be used inside MutabaahSyncProvider');
  }
  return ctx;
}

export { FALLBACK_SNAPSHOT };
