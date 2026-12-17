import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Droplets,
  Loader2,
  Lock,
  MapPin,
  Settings,
  Sparkles,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import { useMutabaahSync } from '../hooks/useMutabaahSync';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { formatWibDate } from '../lib/api';
import { useBackHandler } from '../lib/backNavigation';
import { MenuCardIllustration } from '../lib/menuCardIllustrations';
import {
  checkNotificationPermission,
  loadPrayerReminderPreferences,
  requestNotificationPermission,
  subscribeNotificationTap,
  syncPrayerNotifications,
} from '../lib/prayerNotifications';
import type { NotificationPermissionState } from '../lib/prayerNotifications';
import {
  DEFAULT_PRAYER_LOCATION,
  buildAutoSholatWindowsFromPrayerDay,
  computeKemenagPrayerDay,
  formatCountdownLabel,
  formatTzLabel,
  getLocalClockForTzOffset,
  getNextPrayerInfo,
  loadDevicePrayerLocation,
} from '../lib/prayerTimes';
import { useAppTheme } from '../lib/theme';
import {
  CHRONO_SHOLAT_ORDER,
  CHRONO_SLOT_INDEX,
  DEFAULT_SHOLAT_WINDOWS,
  SHOLAT_LABEL_MAP,
  SHOLAT_LIST,
  SHOLAT_STATUS_OPTIONS,
  evaluateHaidAlerts,
  extractLocationFromLog,
  formatMinutesToHHMM,
  formatTimeForTzOffset,
  getActiveHaidPeriod,
  getHaidDurationDays,
  getMissedPunishedSlots,
  getScheduleMode,
  getSlotWindowState,
  getSuggestedStartSlotForWibMinutes,
} from '../types/ibadah';
import type {
  AuthSessionUser,
  HaidEndSlot,
  PrayerLocationConfig,
  PrayerReminderPreferences,
  SholatKey,
  SholatStatus,
} from '../types/ibadah';
import { BACAAN_MENU_ITEMS, BacaanPlaceholderView, isBacaanKey } from './BacaanPlaceholderView';
import type { BacaanKey } from './BacaanPlaceholderView';
import { PrayerReminderModal } from './PrayerReminderModal';
import { PWAInstallButton } from './PWAInstallButton';
import { PullToRefresh } from './PullToRefresh';
import { QasidahView } from './QasidahView';
import { ThemeSettingsModal } from './ThemeSettingsModal';
import { WiridBacaanView } from './WiridBacaanView';
import { WiridReaderView } from './WiridReaderView';
import { SurahPilihanView } from './SurahPilihanView';

interface SantriWorkspaceProps {
  token: string | null;
  user: AuthSessionUser;
  onLogout: () => void;
}

type SantriSection = 'home' | BacaanKey | 'sholat';

export const SantriWorkspace: React.FC<SantriWorkspaceProps> = ({
  user,
  onLogout,
}) => {
  const isOnline = useOnlineStatus();
  const { theme } = useAppTheme();
  const isDark = theme.mode === 'dark';
  const {
    snapshot,
    getServerNowMs,
    syncNow,
    queueSaveDailyLog,
    startSantriHaidMode,
    endSantriHaidMode,
  } = useMutabaahSync();

  const [section, setSection] = useState<SantriSection>('home');
  const [activeTab, setActiveTab] = useState<'today' | 'history'>('today');
  const [showThemeSettings, setShowThemeSettings] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);

  const [deviceLocation, setDeviceLocation] = useState<PrayerLocationConfig | null>(() =>
    loadDevicePrayerLocation()
  );
  const [reminderPrefs, setReminderPrefs] = useState<PrayerReminderPreferences>(() =>
    loadPrayerReminderPreferences('santri', user.id)
  );
  const [notifPermission, setNotifPermission] = useState<NotificationPermissionState>('granted');

  const [haidModalMode, setHaidModalMode] = useState<'start' | 'end' | null>(null);
  const [haidStartSlot, setHaidStartSlot] = useState<SholatKey>('subuh');
  const [haidEndSlot, setHaidEndSlot] = useState<HaidEndSlot>('subuh');
  const [haidNote, setHaidNote] = useState('');
  const [haidSubmitting, setHaidSubmitting] = useState(false);
  const [haidError, setHaidError] = useState<string | null>(null);

  useBackHandler(section !== 'home', () => setSection('home'));
  useBackHandler(haidModalMode !== null, () => {
    if (!haidSubmitting) setHaidModalMode(null);
  });

  const [saving, setSaving] = useState(false);
  const [clockTickMs, setClockTickMs] = useState<number>(() => getServerNowMs());

  useEffect(() => {
    setClockTickMs(getServerNowMs());
    const id = window.setInterval(() => {
      setClockTickMs(getServerNowMs());
    }, 30_000);
    return () => window.clearInterval(id);
  }, [getServerNowMs, snapshot.serverOffsetMs]);

  useEffect(() => {
    void checkNotificationPermission().then(setNotifPermission);
  }, []);

  const adminLocation = useMemo(
    () => snapshot.prayerLocation || DEFAULT_PRAYER_LOCATION,
    [snapshot.prayerLocation]
  );

  const scheduleMode = useMemo(
    () => getScheduleMode(adminLocation),
    [adminLocation]
  );

  const serverNowMs = clockTickMs;

  const provisionalLocation = useMemo(
    () => (scheduleMode === 'daerah' ? deviceLocation || adminLocation : adminLocation),
    [scheduleMode, deviceLocation, adminLocation]
  );

  const provisionalTanggal = useMemo(
    () =>
      getLocalClockForTzOffset(provisionalLocation.tz_offset_hours, serverNowMs).tanggal ||
      snapshot.tanggalWib,
    [provisionalLocation.tz_offset_hours, serverNowMs, snapshot.tanggalWib]
  );

  const todayLockedLocation = useMemo(() => {
    if (scheduleMode !== 'daerah' || !provisionalTanggal) return null;
    const provisionalLog = snapshot.logsByKey[`${user.id}:${provisionalTanggal}`] || null;
    return extractLocationFromLog(provisionalLog, provisionalLocation.minute_offset);
  }, [
    scheduleMode,
    provisionalTanggal,
    snapshot.logsByKey,
    user.id,
    provisionalLocation.minute_offset,
  ]);

  const activeLocation = useMemo(() => {
    if (scheduleMode === 'pesantren') return adminLocation;
    if (todayLockedLocation) return todayLockedLocation;
    return deviceLocation || adminLocation;
  }, [scheduleMode, adminLocation, todayLockedLocation, deviceLocation]);

  const tzLabel = formatTzLabel(activeLocation.tz_offset_hours);

  const localClock = useMemo(
    () => getLocalClockForTzOffset(activeLocation.tz_offset_hours, serverNowMs),
    [activeLocation.tz_offset_hours, serverNowMs]
  );

  const tanggalWib = localClock.tanggal || snapshot.tanggalWib;
  const jamWib = localClock.jam || snapshot.jamWib;
  const serverWibMinutes = localClock.totalMinutes;

  const tomorrowDateStr = useMemo(() => {
    try {
      const dt = new Date(`${tanggalWib}T00:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() + 1);
      return dt.toISOString().slice(0, 10);
    } catch {
      return tanggalWib;
    }
  }, [tanggalWib]);

  const todayPrayerDay = useMemo(
    () => computeKemenagPrayerDay(tanggalWib, activeLocation),
    [tanggalWib, activeLocation]
  );

  const tomorrowPrayerDay = useMemo(
    () => computeKemenagPrayerDay(tomorrowDateStr, activeLocation),
    [tomorrowDateStr, activeLocation]
  );

  const sholatWindows = useMemo(
    () => buildAutoSholatWindowsFromPrayerDay(todayPrayerDay),
    [todayPrayerDay]
  );

  const nextPrayer = useMemo(
    () => getNextPrayerInfo(todayPrayerDay, serverWibMinutes, tomorrowPrayerDay),
    [todayPrayerDay, serverWibMinutes, tomorrowPrayerDay]
  );

  const todayLog = useMemo(
    () => (tanggalWib ? snapshot.logsByKey[`${user.id}:${tanggalWib}`] || null : null),
    [snapshot.logsByKey, user.id, tanggalWib]
  );

  const [sholatStatuses, setSholatStatuses] = useState<Partial<Record<SholatKey, SholatStatus>>>(() => {
    const next: Partial<Record<SholatKey, SholatStatus>> = {};
    if (todayLog) {
      for (const item of SHOLAT_LIST) {
        const entry = todayLog.sholat_data?.[item.key];
        if (entry) next[item.key] = entry.status;
      }
    }
    return next;
  });
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const next: Partial<Record<SholatKey, SholatStatus>> = {};
    if (todayLog) {
      for (const item of SHOLAT_LIST) {
        const entry = todayLog.sholat_data?.[item.key];
        if (entry) next[item.key] = entry.status;
      }
    }
    setSholatStatuses(next);
  }, [todayLog?.updated_at, tanggalWib]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlePullRefresh = useCallback(async () => {
    if (!isOnline) return;
    await syncNow({ bypassCooldown: true, manual: true });
  }, [isOnline, syncNow]);

  const myHaidPeriods = useMemo(
    () => snapshot.haidPeriods.filter((h) => h.santri_id === user.id),
    [snapshot.haidPeriods, user.id]
  );

  const activeHaid = useMemo(
    () => getActiveHaidPeriod(myHaidPeriods),
    [myHaidPeriods]
  );

  const suciTodayFromSlot = useMemo<HaidEndSlot | null>(() => {
    if (activeHaid || !tanggalWib) return null;
    const endedToday = myHaidPeriods.find(
      (p) => p.status === 'completed' && p.end_date === tanggalWib && p.end_slot
    );
    return endedToday?.end_slot || null;
  }, [activeHaid, myHaidPeriods, tanggalWib]);

  // Wajib Santri: Jadwalkan Adzan otomatis sesuai daerah & hentikan otomatis saat Mode Haid aktif
  useEffect(() => {
    void syncPrayerNotifications({
      role: 'santri',
      userId: user.id,
      location: activeLocation,
      preferences: reminderPrefs,
      isHaidActive: Boolean(activeHaid),
      suciTodayFromSlot,
      serverNowMs: getServerNowMs(),
    });
  }, [
    user.id,
    activeLocation,
    reminderPrefs,
    activeHaid?.id,
    activeHaid?.status,
    suciTodayFromSlot,
    getServerNowMs,
  ]);

  useEffect(() => {
    return subscribeNotificationTap(() => {
      setActiveTab('today');
      setSection('sholat');
    });
  }, []);

  const activeHaidDays = useMemo(
    () => (activeHaid && tanggalWib ? getHaidDurationDays(activeHaid, tanggalWib) : 0),
    [activeHaid, tanggalWib]
  );

  const activeHaidAlerts = useMemo(
    () =>
      activeHaid && tanggalWib
        ? evaluateHaidAlerts(activeHaid, myHaidPeriods, tanggalWib)
        : [],
    [activeHaid, myHaidPeriods, tanggalWib]
  );

  const loading = snapshot.isSyncing && !todayLog && !snapshot.lastSyncedAt;

  const missedSlotsToday = useMemo(
    () =>
      getMissedPunishedSlots({
        tanggal: tanggalWib,
        todayWib: tanggalWib,
        currentWibMinutes: serverWibMinutes,
        windows: sholatWindows,
        sholatData: todayLog?.sholat_data || null,
        haidPeriods: myHaidPeriods,
      }),
    [tanggalWib, serverWibMinutes, sholatWindows, todayLog?.sholat_data, myHaidPeriods]
  );

  const haidSlotsTodayCount = useMemo(
    () =>
      SHOLAT_LIST.filter(
        (slot) =>
          getSlotWindowState({
            slotKey: slot.key,
            tanggal: tanggalWib,
            todayWib: tanggalWib,
            currentWibMinutes: serverWibMinutes,
            windows: sholatWindows,
            entry: todayLog?.sholat_data?.[slot.key] || null,
            haidPeriods: myHaidPeriods,
          }) === 'haid'
      ).length,
    [tanggalWib, serverWibMinutes, sholatWindows, todayLog?.sholat_data, myHaidPeriods]
  );

  const openSlotsCount = useMemo(
    () =>
      SHOLAT_LIST.filter(
        (slot) =>
          getSlotWindowState({
            slotKey: slot.key,
            tanggal: tanggalWib,
            todayWib: tanggalWib,
            currentWibMinutes: serverWibMinutes,
            windows: sholatWindows,
            entry: todayLog?.sholat_data?.[slot.key] || null,
            haidPeriods: myHaidPeriods,
          }) === 'open'
      ).length,
    [tanggalWib, serverWibMinutes, sholatWindows, todayLog?.sholat_data, myHaidPeriods]
  );

  const openSelectedCount = useMemo(
    () =>
      SHOLAT_LIST.filter((slot) => {
        const state = getSlotWindowState({
          slotKey: slot.key,
          tanggal: tanggalWib,
          todayWib: tanggalWib,
          currentWibMinutes: serverWibMinutes,
          windows: sholatWindows,
          entry: todayLog?.sholat_data?.[slot.key] || null,
          haidPeriods: myHaidPeriods,
        });
        return state === 'open' && Boolean(sholatStatuses[slot.key]);
      }).length,
    [tanggalWib, serverWibMinutes, sholatWindows, todayLog?.sholat_data, sholatStatuses, myHaidPeriods]
  );

  const openStartHaidModal = () => {
    const suggested = getSuggestedStartSlotForWibMinutes(serverWibMinutes, sholatWindows);
    setHaidStartSlot(suggested);
    setHaidNote('');
    setHaidError(null);
    setHaidModalMode('start');
  };

  const openEndHaidModal = () => {
    const suggested = getSuggestedStartSlotForWibMinutes(serverWibMinutes, sholatWindows);
    if (
      activeHaid &&
      activeHaid.start_date === tanggalWib &&
      CHRONO_SLOT_INDEX[suggested] < CHRONO_SLOT_INDEX[activeHaid.start_slot]
    ) {
      setHaidEndSlot(activeHaid.start_slot);
    } else {
      setHaidEndSlot(suggested);
    }
    setHaidNote(activeHaid?.note || '');
    setHaidError(null);
    setHaidModalMode('end');
  };

  const handleConfirmStartHaid = async (e: React.FormEvent) => {
    e.preventDefault();
    setHaidError(null);
    setHaidSubmitting(true);
    try {
      const res = await startSantriHaidMode({
        start_slot: haidStartSlot,
        note: haidNote.trim() || undefined,
      });
      if (!res.ok) {
        setHaidError(res.error || 'Gagal mengaktifkan Mode Haid.');
        return;
      }
      setHaidModalMode(null);
      setFeedback({
        type: 'success',
        text: `Mode Haid aktif sejak Sholat ${SHOLAT_LABEL_MAP[haidStartSlot]}. Waktu sholat selama haid otomatis tercatat Udzur Haid dan langsung terpantau Ustadzah.`,
      });
    } finally {
      setHaidSubmitting(false);
    }
  };

  const handleConfirmEndHaid = async (e: React.FormEvent) => {
    e.preventDefault();
    setHaidError(null);
    setHaidSubmitting(true);
    try {
      const res = await endSantriHaidMode({
        end_slot: haidEndSlot,
        note: haidNote.trim() || undefined,
      });
      if (!res.ok) {
        setHaidError(res.error || 'Gagal mengakhiri Mode Haid.');
        return;
      }
      setHaidModalMode(null);
      setFeedback({
        type: 'success',
        text:
          haidEndSlot === 'after_all'
            ? 'Alhamdulillah, Mode Haid diakhiri. Semua waktu sholat hari ini tetap tercatat Udzur Haid dan laporan normal dimulai besok.'
            : `Alhamdulillah, Mode Haid diakhiri. Mulai waktu ${SHOLAT_LABEL_MAP[haidEndSlot]} hari ini Anda sudah dapat melapor sholat kembali.`,
      });
    } finally {
      setHaidSubmitting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const payloadStatuses: Partial<Record<SholatKey, SholatStatus>> = {};
    let newOpenSelected = 0;

    for (const slot of SHOLAT_LIST) {
      const savedSlot = todayLog?.sholat_data?.[slot.key] || null;
      if (savedSlot) {
        payloadStatuses[slot.key] = savedSlot.status;
        continue;
      }
      const chosen = sholatStatuses[slot.key];
      if (!chosen) continue;

      const state = getSlotWindowState({
        slotKey: slot.key,
        tanggal: tanggalWib,
        todayWib: tanggalWib,
        currentWibMinutes: serverWibMinutes,
        windows: sholatWindows,
        entry: null,
        haidPeriods: myHaidPeriods,
      });
      if (state === 'open') {
        payloadStatuses[slot.key] = chosen;
        newOpenSelected += 1;
      } else if (state === 'haid') {
        setFeedback({
          type: 'error',
          text: `Sholat ${slot.label} sedang tercatat Udzur Haid. Jika sudah suci, klik tombol "Sudah Suci / Mandi Wajib" terlebih dahulu.`,
        });
        return;
      } else if (state === 'missed_punished') {
        setFeedback({
          type: 'error',
          text: `Waktu melapor Sholat ${slot.label} sudah habis dan tercatat Tidak Melapor.`,
        });
        return;
      } else if (state === 'before_start') {
        const win = sholatWindows[slot.key] || DEFAULT_SHOLAT_WINDOWS[slot.key];
        setFeedback({
          type: 'error',
          text: `Belum waktunya melapor Sholat ${slot.label}. Jadwal (${activeLocation.city_name}) dimulai pukul ${formatMinutesToHHMM(win.startMinutes)} ${tzLabel}.`,
        });
        return;
      }
    }

    if (newOpenSelected === 0) {
      setFeedback({
        type: 'error',
        text:
          openSlotsCount === 0
            ? 'Saat ini tidak ada waktu sholat yang sedang dibuka untuk dilaporkan.'
            : 'Pilih minimal satu waktu sholat yang sedang dibuka (Jamaah atau Munfarid).',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await queueSaveDailyLog(payloadStatuses, tanggalWib);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'Gagal menyimpan laporan.',
        });
      } else if (res.queuedOffline) {
        setFeedback({
          type: 'success',
          text: 'Laporan disimpan di antrian lokal (offline) dan akan terkirim otomatis saat internet tersambung.',
        });
      } else {
        setFeedback({
          type: 'success',
          text: `Laporan sholat tersimpan pada ${formatTimeForTzOffset(
            res.log.updated_at,
            activeLocation.tz_offset_hours
          )} dan langsung dikunci (1x lapor).`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan laporan.',
      });
    } finally {
      setSaving(false);
    }
  };

  const completedSholatCount = Object.keys(todayLog?.sholat_data || {}).length;
  const isBacaan = isBacaanKey(section);

  return (
    <div
      className={`app-shell relative z-10 min-h-dvh flex flex-col bg-transparent ${
        section === 'sholat'
          ? 'pb-[calc(4.5rem+max(env(safe-area-inset-bottom,0px),var(--safe-area-inset-bottom,0px)))] sm:pb-8'
          : 'pb-safe'
      }`}
    >
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <BookOpenCheck className="h-4 w-4" />
            </div>
            <span className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap truncate">
              Mutabaah
            </span>
          </div>

          {section === 'sholat' ? (
            <div className="hidden sm:flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setActiveTab('today')}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'today' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'history' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                Akun
              </button>
            </div>
          ) : (
            <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600">
              <button
                type="button"
                onClick={() => setSection('home')}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 ${
                  section === 'home' ? 'font-semibold text-emerald-700' : ''
                }`}
              >
                Menu Utama
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('today');
                  setSection('sholat');
                }}
                className="whitespace-nowrap shrink-0 transition-colors hover:text-slate-900"
              >
                Lapor Sholat
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('history');
                  setSection('sholat');
                }}
                className="whitespace-nowrap shrink-0 transition-colors hover:text-slate-900"
              >
                Akun
              </button>
            </nav>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setShowReminderModal(true)}
              aria-label="Pengingat Waktu Sholat"
              title="Pengingat Waktu Sholat"
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 text-xs font-medium whitespace-nowrap ${
                activeHaid
                  ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              {activeHaid ? (
                <BellOff className="h-3.5 w-3.5 text-rose-600" />
              ) : (
                <Bell className="h-3.5 w-3.5 text-emerald-600" />
              )}
              <span className="hidden sm:inline">{activeHaid ? 'Dijeda' : 'Adzan'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowThemeSettings(true)}
              aria-label="Pengaturan Tema"
              title="Pengaturan Tema"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Settings className="h-3.5 w-3.5 text-emerald-600" />
              <span className="hidden sm:inline">Pengaturan</span>
            </button>
          </div>
        </div>
      </header>

      {section === 'home' ? (
        <PullToRefresh onRefresh={handlePullRefresh} disabled={!isOnline} className="flex-1 flex flex-col">
          <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-3.5 py-3 sm:px-6 sm:py-6">
          <div className="mb-2.5 sm:mb-5 flex items-baseline justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <h1 className="text-base sm:text-xl font-bold text-slate-900 truncate">
                {user.nama}
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                {user.kelas_kamar} · {activeLocation.city_name} ·{' '}
                <span className="font-mono tabular-nums">
                  {isOnline
                    ? `${jamWib || '--:--'} ${tzLabel}`
                    : 'Offline (Bacaan tersedia)'}
                </span>
              </p>
            </div>
          </div>

          <section
            aria-label="Menu Utama Santri"
            className="grid flex-1 grid-cols-2 grid-rows-3 gap-2.5 sm:gap-4 md:grid-cols-3 md:grid-rows-2 md:flex-none md:min-h-[430px]"
          >
            {BACAAN_MENU_ITEMS.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setSection(card.id)}
                  className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-1 top-1.5 bottom-0 w-[80%] sm:w-[74%] opacity-95 transition-transform duration-300 ease-out group-hover:scale-[1.05]"
                  >
                    <MenuCardIllustration category={card.id} isDark={isDark} />
                  </div>

                  <div
                    aria-hidden="true"
                    className="menu-card-scrim pointer-events-none absolute inset-0"
                  />

                  <div className="relative z-10 flex w-full items-start justify-start">
                    <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70 transition-colors group-hover:bg-emerald-600 group-hover:text-white group-hover:ring-emerald-600">
                      <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                    </div>
                  </div>

                  <div className="relative z-10 mt-6 sm:mt-8 min-w-0 max-w-[90%] sm:max-w-[80%]">
                    <span className="font-mono text-[10px] font-semibold tracking-wider text-emerald-700/80 tabular-nums">
                      {card.number}
                    </span>
                    <h2 className="mt-0.5 text-sm sm:text-base font-bold text-slate-900 leading-snug line-clamp-2">
                      {card.title}
                    </h2>
                    <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500 line-clamp-1">
                      {card.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}

            {/* Kartu 5: Laporan Sholat 5 Waktu Santri (col-span-2 agar pas satu layar HP) */}
            <button
              type="button"
              onClick={() => {
                setActiveTab('today');
                setSection('sholat');
              }}
              className="col-span-2 md:col-span-2 group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-emerald-200 bg-white p-3.5 sm:p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-md active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-0 top-1 bottom-0 w-[56%] sm:w-[46%] opacity-95 transition-transform duration-300 ease-out group-hover:scale-[1.05]"
              >
                <MenuCardIllustration category="sholat" isDark={isDark} />
              </div>

              <div
                aria-hidden="true"
                className="menu-card-scrim pointer-events-none absolute inset-0"
              />

              <div className="relative z-10 flex w-full items-start justify-start">
                <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-2xs">
                  <ClipboardCheck className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
              </div>

              <div className="relative z-10 mt-6 sm:mt-8 min-w-0 max-w-[78%] sm:max-w-[66%]">
                <span
                  className={`font-mono text-[10px] sm:text-[11px] font-semibold tracking-wider tabular-nums ${
                    activeHaid ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {activeHaid
                    ? `05 · Udzur Haid (Hari ke-${activeHaidDays})`
                    : `05 · ${completedSholatCount}/${SHOLAT_LIST.length} hari ini`}
                </span>
                <h2 className="mt-0.5 text-sm sm:text-base font-bold text-slate-900 leading-snug">
                  Laporan Sholat
                </h2>
                <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500 truncate">
                  {activeHaid
                    ? 'Mode Haid aktif · Tandai Sudah Suci saat selesai'
                    : isOnline
                      ? 'Sholat wajib, Dhuha & Tahajud (Jamaah / Munfarid)'
                      : 'Offline · laporan tetap disimpan lokal & terkirim otomatis'}
                </p>
              </div>
            </button>
          </section>
          </main>
        </PullToRefresh>
      ) : section === 'yasin' ? (
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6">
          <SurahPilihanView />
        </main>
      ) : section === 'wirid' ? (
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6">
          <WiridBacaanView />
        </main>
      ) : section === 'tahlil' ? (
        <WiridReaderView
          wiridId="tahlil"
          dataUrl="/data/tahlil.json"
        />
      ) : section === 'qasidah' ? (
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6">
          <QasidahView />
        </main>
      ) : isBacaan ? (
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6">
          <BacaanPlaceholderView bacaanKey={section as BacaanKey} />
        </main>
      ) : (
        <PullToRefresh onRefresh={handlePullRefresh} disabled={!isOnline}>
          <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6 sm:py-7">
          {activeTab === 'today' ? (
            loading ? (
              <div className="flex flex-col items-center justify-center py-20 text-slate-500">
                <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                <p className="mt-2 text-sm">Memuat laporan sholat hari ini...</p>
              </div>
            ) : (
              <form onSubmit={handleSave} className="space-y-5">
                {!isOnline && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
                    <WifiOff className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                    <span>
                      Mode Offline — laporan yang Anda kirim tetap tersimpan aman di antrian lokal dan terkirim otomatis begitu internet tersambung.
                    </span>
                  </div>
                )}

                {/* Day Overview Card */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5" />
                        {tanggalWib ? formatWibDate(tanggalWib) : 'Hari Ini'}
                      </p>
                      <h1 className="mt-1 text-lg sm:text-xl font-bold text-slate-900">
                        Sholat Wajib, Dhuha &amp; Tahajud
                      </h1>
                      <p className="mt-1 text-xs text-slate-500">
                        Tercatat:{' '}
                        <span className="font-mono font-semibold text-slate-800 tabular-nums">
                          {completedSholatCount}/{SHOLAT_LIST.length}
                        </span>
                        {haidSlotsTodayCount > 0 && (
                          <>
                            {' · '}
                            <span className="font-semibold text-rose-700 tabular-nums">
                              {haidSlotsTodayCount} Udzur Haid
                            </span>
                          </>
                        )}
                        {missedSlotsToday.length > 0 && (
                          <>
                            {' · '}
                            <span className="font-semibold text-red-700 tabular-nums">
                              {missedSlotsToday.length} Tidak Melapor
                            </span>
                          </>
                        )}
                        {' · '}
                        <span>
                          {scheduleMode === 'pesantren'
                            ? `Jadwal Pesantren (${activeLocation.city_name} · ${tzLabel})`
                            : `Mode Luar Daerah (${activeLocation.city_name} · ${tzLabel})`}
                        </span>
                      </p>
                    </div>

                    {!activeHaid && (
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={openStartHaidModal}
                        className="w-full sm:w-auto shrink-0 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 text-xs sm:text-sm font-semibold text-rose-800 hover:bg-rose-100 active:scale-[0.99] disabled:opacity-55 transition-colors"
                      >
                        <Droplets className="h-4 w-4 text-rose-600" />
                        Udzur Haid
                      </button>
                    )}
                  </div>

                  {/* Compact Location & Next Prayer Bar */}
                  <button
                    type="button"
                    onClick={() => setShowReminderModal(true)}
                    className="w-full min-h-[44px] flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2 text-left text-xs hover:border-emerald-300 hover:bg-emerald-50/40 transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                      {scheduleMode === 'pesantren' || todayLockedLocation ? (
                        <Lock className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <MapPin className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      )}
                      <span>
                        {activeLocation.city_name} ({tzLabel})
                      </span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-600">
                      {activeHaid ? (
                        <span className="font-sans font-semibold text-rose-700">
                          Pengingat Adzan dijeda (Haid)
                        </span>
                      ) : (
                        <>
                          Berikutnya: <strong className="text-emerald-800">{nextPrayer.label}</strong>{' '}
                          {formatMinutesToHHMM(nextPrayer.timeMinutes)} ·{' '}
                          {formatCountdownLabel(nextPrayer.minutesRemaining)}
                        </>
                      )}
                    </span>
                  </button>
                </div>

                {/* Non-blocking Permission Bar if Notification Permission Prompt */}
                {!activeHaid && notifPermission === 'prompt' && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
                    <span className="flex items-center gap-2 min-w-0">
                      <Bell className="h-4 w-4 text-amber-700 shrink-0" />
                      <span>Aktifkan izin notifikasi agar pengingat Adzan berbunyi tepat waktu.</span>
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await requestNotificationPermission();
                        setNotifPermission(res);
                        if (res === 'granted') {
                          await syncPrayerNotifications({
                            role: 'santri',
                            userId: user.id,
                            location: activeLocation,
                            preferences: reminderPrefs,
                            isHaidActive: false,
                            suciTodayFromSlot,
                            serverNowMs: getServerNowMs(),
                            forceReschedule: true,
                          });
                        }
                      }}
                      className="min-h-[38px] shrink-0 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      Izinkan
                    </button>
                  </div>
                )}

                {/* Status Mode Haid Aktif */}
                {activeHaid && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/85 p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white shadow-2xs">
                          <Droplets className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-sm font-bold text-rose-950">
                              Udzur Haid
                            </h2>
                            <span className="rounded-md bg-rose-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
                              Hari ke-{activeHaidDays}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-rose-900/85">
                            Sejak {formatWibDate(activeHaid.start_date)} ·{' '}
                            {SHOLAT_LABEL_MAP[activeHaid.start_slot]}
                            {activeHaid.note ? ` · ${activeHaid.note}` : ''}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={openEndHaidModal}
                        className="w-full sm:w-auto shrink-0 min-h-[40px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs sm:text-sm font-semibold text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-55 transition-colors"
                      >
                        <Sparkles className="h-4 w-4" />
                        Sudah Suci
                      </button>
                    </div>

                    {activeHaidAlerts.length > 0 && (
                      <div className="space-y-1.5 pt-1 border-t border-rose-200/70">
                        {activeHaidAlerts.map((alert) => (
                          <div
                            key={alert.code}
                            className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs font-medium ${
                              alert.severity === 'danger'
                                ? 'bg-red-100/90 text-red-900 border border-red-200'
                                : 'bg-amber-100/90 text-amber-950 border border-amber-200'
                            }`}
                          >
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                            <span>
                              <strong>{alert.label}:</strong> {alert.detail}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {missedSlotsToday.length > 0 && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                    <span>
                      <strong>Tidak Melapor ({missedSlotsToday.length} waktu):</strong>{' '}
                      {missedSlotsToday.map((s) => s.label).join(', ')} sudah melewati batas waktu laporan dan otomatis dikunci.
                    </span>
                  </div>
                )}

                {feedback && (
                  <div
                    role="status"
                    className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center gap-2 ${
                      feedback.type === 'success'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-800'
                    }`}
                  >
                    {feedback.type === 'success' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
                    )}
                    <span>{feedback.text}</span>
                  </div>
                )}

                {/* Sholat 5 Waktu Card (Jamaah / Munfarid / Udzur Haid) */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="divide-y divide-slate-100">
                    {SHOLAT_LIST.map((slot) => {
                      const savedSlot = todayLog?.sholat_data?.[slot.key];
                      const win = sholatWindows[slot.key] || DEFAULT_SHOLAT_WINDOWS[slot.key];
                      const slotState = getSlotWindowState({
                        slotKey: slot.key,
                        tanggal: tanggalWib,
                        todayWib: tanggalWib,
                        currentWibMinutes: serverWibMinutes,
                        windows: sholatWindows,
                        entry: savedSlot || null,
                        haidPeriods: myHaidPeriods,
                      });
                      const currentVal = savedSlot
                        ? savedSlot.status
                        : slotState === 'open'
                          ? sholatStatuses[slot.key]
                          : undefined;
                      const locked = slotState !== 'open';
                      const windowLabel = `${formatMinutesToHHMM(win.startMinutes)} – ${formatMinutesToHHMM(win.endMinutes)} ${tzLabel}`;

                      return (
                        <div key={slot.key} className="py-4 first:pt-1 last:pb-1 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span className="text-base font-semibold text-slate-900">{slot.label}</span>
                              <span className="font-mono text-xs text-slate-500 tabular-nums">
                                · {windowLabel}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              {slotState === 'haid' && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-rose-700 font-semibold">
                                  <Droplets className="h-3 w-3" />
                                  Udzur Haid
                                </span>
                              )}
                              {slotState === 'before_start' && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-slate-600 font-medium">
                                  <Lock className="h-3 w-3" />
                                  Belum Waktunya · Dibuka {formatMinutesToHHMM(win.startMinutes)} {tzLabel}
                                </span>
                              )}
                              {slotState === 'open' && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-emerald-700 font-semibold">
                                  <Clock className="h-3 w-3" />
                                  Dibuka s.d. {formatMinutesToHHMM(win.endMinutes)} {tzLabel}
                                </span>
                              )}
                              {slotState === 'missed_punished' && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-red-700 font-semibold">
                                  <AlertTriangle className="h-3 w-3" />
                                  Tidak Melapor (Waktu Habis)
                                </span>
                              )}
                              {savedSlot && (
                                <>
                                  <span className="font-mono text-slate-500 tabular-nums">
                                    Dilaporkan{' '}
                                    {formatTimeForTzOffset(
                                      savedSlot.reported_at,
                                      savedSlot.tz_offset_hours ?? activeLocation.tz_offset_hours
                                    )}
                                  </span>
                                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 font-medium text-emerald-800">
                                    <Lock className="h-3 w-3" />
                                    Terkunci (1x Lapor)
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          {slotState === 'haid' ? (
                            <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-xs font-medium text-rose-800">
                              <span className="inline-flex items-center gap-2">
                                <Droplets className="h-4 w-4 text-rose-600 shrink-0" />
                                Tercatat Udzur Haid · Otomatis bebas dari catatan Tidak Melapor
                              </span>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 gap-3">
                              {SHOLAT_STATUS_OPTIONS.map((opt) => {
                                const selected = currentVal === opt;
                                return (
                                  <button
                                    key={opt}
                                    type="button"
                                    disabled={locked}
                                    onClick={() =>
                                      setSholatStatuses((prev) => ({
                                        ...prev,
                                        [slot.key]: opt,
                                      }))
                                    }
                                    className={`min-h-[48px] rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors ${
                                      selected
                                        ? opt === 'Jamaah'
                                          ? 'border-emerald-600 bg-emerald-600 text-white'
                                          : 'border-slate-800 bg-slate-800 text-white'
                                        : slotState === 'missed_punished'
                                          ? 'border-red-200 bg-red-50/40 text-red-400'
                                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                                    } disabled:opacity-55 disabled:cursor-not-allowed`}
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>

                <button
                  type="submit"
                  disabled={saving || openSelectedCount === 0}
                  className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-55 disabled:cursor-not-allowed transition-colors"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clock className="h-4 w-4" />}
                  {openSlotsCount === 0
                    ? 'Tidak Ada Jadwal Laporan yang Sedang Dibuka'
                    : openSelectedCount === 0
                      ? 'Pilih Waktu Sholat yang Sedang Dibuka'
                      : isOnline
                        ? `Kirim Laporan (${openSelectedCount} Sholat)`
                        : `Simpan ke Antrian Lokal (${openSelectedCount} Sholat)`}
                </button>
              </form>
            )
          ) : (
            /* Tab Akun */
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 flex items-center gap-3.5">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <User className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 truncate">{user.nama}</h2>
                  <p className="text-xs text-slate-500 truncate">
                    {user.kelas || user.kamar
                      ? `Kelas ${user.kelas || '-'} · Kamar ${user.kamar || '-'}`
                      : user.kelas_kamar}
                  </p>
                </div>
              </div>

              {activeHaid && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50/75 p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Droplets className="h-4 w-4 text-rose-600 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-rose-950">
                        Udzur Haid · Hari ke-{activeHaidDays}
                      </p>
                      <p className="text-[11px] text-rose-800/85 truncate">
                        Sejak {formatWibDate(activeHaid.start_date)} ·{' '}
                        {SHOLAT_LABEL_MAP[activeHaid.start_slot]}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={openEndHaidModal}
                    className="shrink-0 min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-55"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Sudah Suci
                  </button>
                </div>
              )}

              {/* Pengingat Waktu Sholat & Lokasi Santri (Wajib Aktif) */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      activeHaid
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {activeHaid ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">
                      Pengingat Waktu Sholat &amp; Adzan
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {activeLocation.city_name} ({tzLabel}) ·{' '}
                      <span className={activeHaid ? 'font-semibold text-rose-700' : 'font-semibold text-emerald-700'}>
                        {activeHaid ? 'Dijeda Otomatis (Haid)' : 'Aktif Permanen'}
                      </span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowReminderModal(true)}
                  className="min-h-[44px] rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  {scheduleMode === 'pesantren' ? 'Suara & Jadwal' : 'Lokasi & Suara'}
                </button>
              </div>
            </div>
          )}
          </main>
        </PullToRefresh>
      )}

      {/* Mobile Fixed Bottom Navigation (Only inside Laporan Sholat view) */}
      {section === 'sholat' && (
        <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe">
          <div className="grid grid-cols-2 h-14">
            <button
              type="button"
              onClick={() => setActiveTab('today')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                activeTab === 'today' ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              <CheckCircle2 className="h-5 w-5" />
              <span>Hari Ini</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                activeTab === 'history' ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              <User className="h-5 w-5" />
              <span>Akun</span>
            </button>
          </div>
        </nav>
      )}

      {/* Modal Mulai Haid / Sudah Suci */}
      {haidModalMode && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => {
            if (!haidSubmitting) setHaidModalMode(null);
          }}
        >
          <form
            onSubmit={haidModalMode === 'start' ? handleConfirmStartHaid : handleConfirmEndHaid}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden pb-safe"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    haidModalMode === 'start'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {haidModalMode === 'start' ? (
                    <Droplets className="h-4 w-4" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                    {haidModalMode === 'start'
                      ? 'Aktifkan Mode Haid'
                      : 'Tandai Sudah Suci / Mandi Wajib'}
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    {tanggalWib ? `${formatWibDate(tanggalWib)} · ${tzLabel}` : `Hari Ini (${tzLabel})`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={haidSubmitting}
                onClick={() => setHaidModalMode(null)}
                aria-label="Tutup"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75dvh] overflow-y-auto">
              {haidError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{haidError}</span>
                </div>
              )}

              {haidModalMode === 'start' ? (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Mulai haid sejak waktu sholat hari ini:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {CHRONO_SHOLAT_ORDER.map((slotKey) => {
                      const active = haidStartSlot === slotKey;
                      return (
                        <button
                          key={slotKey}
                          type="button"
                          onClick={() => setHaidStartSlot(slotKey)}
                          className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-semibold text-left transition-colors ${
                            active
                              ? 'border-rose-600 bg-rose-600 text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {SHOLAT_LABEL_MAP[slotKey]}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Mulai dari waktu <strong>{SHOLAT_LABEL_MAP[haidStartSlot]}</strong> hari ini
                    dan hari-hari berikutnya otomatis tercatat Udzur Haid sampai Anda menandai
                    Sudah Suci.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Mulai wajib sholat kembali sejak waktu:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {CHRONO_SHOLAT_ORDER.map((slotKey) => {
                      const disabledSameDay =
                        Boolean(activeHaid) &&
                        activeHaid?.start_date === tanggalWib &&
                        CHRONO_SLOT_INDEX[slotKey] < CHRONO_SLOT_INDEX[activeHaid.start_slot];
                      const active = haidEndSlot === slotKey;
                      return (
                        <button
                          key={slotKey}
                          type="button"
                          disabled={disabledSameDay}
                          onClick={() => setHaidEndSlot(slotKey)}
                          className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-semibold text-left transition-colors ${
                            active
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          } disabled:opacity-40 disabled:cursor-not-allowed`}
                        >
                          {SHOLAT_LABEL_MAP[slotKey]}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setHaidEndSlot('after_all')}
                      className={`col-span-2 min-h-[42px] rounded-xl border px-3 py-2 text-xs font-semibold text-left transition-colors ${
                        haidEndSlot === 'after_all'
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Mulai besok (seluruh sholat hari ini masih udzur)
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {haidEndSlot === 'after_all'
                      ? 'Seluruh waktu sholat hari ini tetap tercatat Udzur Haid. Pelaporan normal dimulai besok.'
                      : `Waktu sebelum ${SHOLAT_LABEL_MAP[haidEndSlot]} tetap Udzur Haid, dan mulai ${SHOLAT_LABEL_MAP[haidEndSlot]} dibuka kembali untuk melapor sholat.`}
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Catatan singkat (opsional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={haidNote}
                  onChange={(e) => setHaidNote(e.target.value)}
                  placeholder={
                    haidModalMode === 'start'
                      ? 'Contoh: Mulai haid siang hari'
                      : 'Contoh: Sudah mandi wajib sebelum Ashar'
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
              <button
                type="button"
                disabled={haidSubmitting}
                onClick={() => setHaidModalMode(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={haidSubmitting}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-2xs disabled:opacity-55 ${
                  haidModalMode === 'start'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {haidSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {haidModalMode === 'start' ? 'Aktifkan Mode Haid' : 'Konfirmasi Sudah Suci'}
              </button>
            </div>
          </form>
        </div>
      )}

      <PrayerReminderModal
        isOpen={showReminderModal}
        role="santri"
        userId={user.id}
        fallbackLocation={activeLocation}
        scheduleMode={scheduleMode}
        lockedLocationToday={todayLockedLocation}
        isHaidActive={Boolean(activeHaid)}
        suciTodayFromSlot={suciTodayFromSlot}
        serverNowMs={getServerNowMs()}
        onClose={() => setShowReminderModal(false)}
        onLocationChanged={(loc) => setDeviceLocation(loc)}
        onPreferencesChanged={(next) => setReminderPrefs(next)}
      />

      <ThemeSettingsModal
        isOpen={showThemeSettings}
        onClose={() => setShowThemeSettings(false)}
        onLogout={onLogout}
      />
    </div>
  );
};
