import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpenCheck,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  History,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Settings,
  User,
  WifiOff,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  fetchSantriHistory,
  fetchSantriToday,
  formatWibDate,
  formatWibTime,
  saveSantriDailyLog,
} from '../lib/api';
import { MenuCardIllustration } from '../lib/menuCardIllustrations';
import { useAppTheme } from '../lib/theme';
import {
  DEFAULT_SHOLAT_WINDOWS,
  SHOLAT_LIST,
  SHOLAT_STATUS_OPTIONS,
  formatMinutesToHHMM,
} from '../types/ibadah';
import type {
  AuthSessionUser,
  DailyLogRow,
  SholatKey,
  SholatStatus,
  SholatWindowsMap,
} from '../types/ibadah';
import { BACAAN_MENU_ITEMS, BacaanPlaceholderView, isBacaanKey } from './BacaanPlaceholderView';
import type { BacaanKey } from './BacaanPlaceholderView';
import { PWAInstallButton } from './PWAInstallButton';
import { QasidahView } from './QasidahView';
import { ThemeSettingsModal } from './ThemeSettingsModal';
import { WiridBacaanView } from './WiridBacaanView';
import { WiridReaderView } from './WiridReaderView';
import { YasinReaderView } from './YasinReaderView';

interface SantriWorkspaceProps {
  token: string | null;
  user: AuthSessionUser;
  onLogout: () => void;
}

type SantriSection = 'home' | BacaanKey | 'sholat';

interface CachedSantriState {
  tanggalWib: string;
  jamWib: string;
  todayLog: DailyLogRow | null;
  historyLogs: DailyLogRow[];
  sholatWindows?: SholatWindowsMap;
}

const EDIT_WINDOW_MS = 20 * 60 * 1000;

function getWibTotalMinutesFromMs(ms: number): number {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(new Date(ms));
    const hourStr = parts.find((p) => p.type === 'hour')?.value || '0';
    const minStr = parts.find((p) => p.type === 'minute')?.value || '0';
    const hour = Number(hourStr === '24' ? '0' : hourStr);
    return hour * 60 + Number(minStr);
  } catch {
    return 12 * 60;
  }
}

function readSantriCache(santriId: string): CachedSantriState | null {
  try {
    const raw = window.localStorage.getItem(`mutabaah_santri_cache_${santriId}`);
    return raw ? (JSON.parse(raw) as CachedSantriState) : null;
  } catch {
    return null;
  }
}

function writeSantriCache(santriId: string, state: CachedSantriState) {
  try {
    window.localStorage.setItem(`mutabaah_santri_cache_${santriId}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export const SantriWorkspace: React.FC<SantriWorkspaceProps> = ({
  token,
  user,
  onLogout,
}) => {
  const isOnline = useOnlineStatus();
  const { theme } = useAppTheme();
  const isDark = theme.mode === 'dark';
  const initialCache = useMemo(() => readSantriCache(user.id), [user.id]);

  const [section, setSection] = useState<SantriSection>('home');
  const [activeTab, setActiveTab] = useState<'today' | 'history'>('today');
  const [showThemeSettings, setShowThemeSettings] = useState(false);

  const [loading, setLoading] = useState(!initialCache);
  const [saving, setSaving] = useState(false);
  const [tanggalWib, setTanggalWib] = useState(initialCache?.tanggalWib || '');
  const [jamWib, setJamWib] = useState(initialCache?.jamWib || '');
  const [serverNowMs, setServerNowMs] = useState<number>(Date.now());

  const [todayLog, setTodayLog] = useState<DailyLogRow | null>(initialCache?.todayLog || null);
  const [historyLogs, setHistoryLogs] = useState<DailyLogRow[]>(initialCache?.historyLogs || []);
  const [sholatWindows, setSholatWindows] = useState<SholatWindowsMap>(
    initialCache?.sholatWindows || DEFAULT_SHOLAT_WINDOWS
  );
  const [historyLoading, setHistoryLoading] = useState(false);

  const [sholatStatuses, setSholatStatuses] = useState<Partial<Record<SholatKey, SholatStatus>>>(() => {
    const next: Partial<Record<SholatKey, SholatStatus>> = {};
    if (initialCache?.todayLog) {
      for (const item of SHOLAT_LIST) {
        const entry = initialCache.todayLog.sholat_data[item.key];
        if (entry) next[item.key] = entry.status;
      }
    }
    return next;
  });
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const hydrateFromLog = (log: DailyLogRow | null) => {
    setTodayLog(log);
    if (!log) {
      setSholatStatuses({});
      return;
    }

    const nextSholat: Partial<Record<SholatKey, SholatStatus>> = {};
    for (const item of SHOLAT_LIST) {
      const entry = log.sholat_data[item.key];
      if (entry) nextSholat[item.key] = entry.status;
    }
    setSholatStatuses(nextSholat);
  };

  const loadToday = useCallback(async () => {
    if (!isOnline) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchSantriToday(token);
      const nextWindows = res.sholat_windows || DEFAULT_SHOLAT_WINDOWS;
      setTanggalWib(res.tanggal_wib);
      setJamWib(res.jam_wib);
      setServerNowMs(new Date(res.server_now_iso).getTime());
      setSholatWindows(nextWindows);
      hydrateFromLog(res.log);
      writeSantriCache(user.id, {
        tanggalWib: res.tanggal_wib,
        jamWib: res.jam_wib,
        todayLog: res.log,
        historyLogs,
        sholatWindows: nextWindows,
      });
    } catch (err) {
      if (isOnline) {
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal memuat laporan hari ini.',
        });
      }
    } finally {
      setLoading(false);
    }
  }, [token, isOnline, user.id, historyLogs]);

  const loadHistory = useCallback(async () => {
    if (!isOnline) return;
    setHistoryLoading(true);
    try {
      const res = await fetchSantriHistory(token);
      setHistoryLogs(res.items);
      writeSantriCache(user.id, {
        tanggalWib,
        jamWib,
        todayLog,
        historyLogs: res.items,
        sholatWindows,
      });
    } catch {
      // Ignore transient error
    } finally {
      setHistoryLoading(false);
    }
  }, [token, isOnline, user.id, tanggalWib, jamWib, todayLog, sholatWindows]);

  // Auto-sync today's prayer log & clock whenever online
  useEffect(() => {
    if (isOnline) {
      loadToday();
    } else {
      setLoading(false);
    }
  }, [isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (section === 'sholat' && activeTab === 'history' && isOnline) {
      loadHistory();
    }
  }, [section, activeTab, isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

  const remainingGlobalEditMin = useMemo(() => {
    if (!todayLog) return null;
    const elapsed = serverNowMs - new Date(todayLog.submitted_at).getTime();
    const remMs = EDIT_WINDOW_MS - elapsed;
    return remMs > 0 ? Math.ceil(remMs / 60000) : 0;
  }, [todayLog, serverNowMs]);

  const serverWibMinutes = useMemo(() => getWibTotalMinutesFromMs(serverNowMs), [serverNowMs]);

  const isSlotBeforeStart = (key: SholatKey): boolean => {
    if (todayLog?.sholat_data[key]) return false;
    const win = sholatWindows[key] || DEFAULT_SHOLAT_WINDOWS[key];
    return serverWibMinutes < win.startMinutes;
  };

  const isSlotLocked = (key: SholatKey): boolean => {
    const existingSlot = todayLog?.sholat_data[key];
    if (!existingSlot) return false;
    const elapsed = serverNowMs - new Date(existingSlot.reported_at).getTime();
    return elapsed > EDIT_WINDOW_MS;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!isOnline) {
      setFeedback({
        type: 'error',
        text: 'Koneksi internet wajib aktif untuk melaporkan sholat.',
      });
      return;
    }

    if (Object.keys(sholatStatuses).length === 0) {
      setFeedback({
        type: 'error',
        text: 'Pilih minimal satu waktu sholat (Jamaah atau Munfarid).',
      });
      return;
    }

    setSaving(true);
    try {
      const res = await saveSantriDailyLog(token, {
        sholat_statuses: sholatStatuses,
      });
      const nextWindows = res.sholat_windows || sholatWindows;
      setServerNowMs(new Date(res.server_now_iso).getTime());
      setSholatWindows(nextWindows);
      hydrateFromLog(res.log);
      writeSantriCache(user.id, {
        tanggalWib,
        jamWib,
        todayLog: res.log,
        historyLogs,
        sholatWindows: nextWindows,
      });
      setFeedback({
        type: 'success',
        text: `Laporan sholat tersimpan pada ${formatWibTime(res.log.updated_at)} (waktu server WIB).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan laporan.',
      });
    } finally {
      setSaving(false);
    }
  };

  const completedSholatCount = Object.keys(sholatStatuses).length;
  const isBacaan = isBacaanKey(section);

  return (
    <div
      className={`app-shell relative z-10 min-h-dvh flex flex-col bg-transparent ${
        section === 'sholat' ? 'pb-16 sm:pb-8' : ''
      }`}
    >
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            {section !== 'home' ? (
              <button
                type="button"
                onClick={() => setSection('home')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2 -ml-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-4 w-4 text-emerald-600" />
                <span>Menu Santri</span>
              </button>
            ) : (
              <>
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
                  <BookOpenCheck className="h-4 w-4" />
                </div>
                <span className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap truncate">
                  Mutabaah
                </span>
              </>
            )}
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
                Riwayat &amp; Akun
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
                Riwayat &amp; Akun
              </button>
            </nav>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton />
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
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      {section === 'home' ? (
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-3.5 py-3 sm:px-6 sm:py-6">
          <div className="mb-2.5 sm:mb-5 flex items-baseline justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <h1 className="text-base sm:text-xl font-bold text-slate-900 truncate">
                {user.nama}
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                {user.kelas_kamar} ·{' '}
                <span className="font-mono">
                  {isOnline ? `${jamWib || '--:--'} WIB` : 'Offline (Bacaan tersedia)'}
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
                <span className="font-mono text-[10px] sm:text-[11px] font-semibold tracking-wider text-emerald-700 tabular-nums">
                  05 · {completedSholatCount}/{SHOLAT_LIST.length} hari ini
                </span>
                <h2 className="mt-0.5 text-sm sm:text-base font-bold text-slate-900 leading-snug">
                  Laporan Sholat
                </h2>
                <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500 truncate">
                  {isOnline
                    ? 'Sholat wajib, Dhuha & Tahajud (Jamaah / Munfarid)'
                    : 'Wajib online untuk mengirim laporan sholat'}
                </p>
              </div>
            </button>
          </section>
        </main>
      ) : section === 'yasin' ? (
        <YasinReaderView
          backLabel="Menu"
          onExit={() => setSection('home')}
        />
      ) : section === 'wirid' ? (
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6">
          <WiridBacaanView
            backLabel="Kembali ke Menu Santri"
            onBack={() => setSection('home')}
          />
        </main>
      ) : section === 'tahlil' ? (
        <WiridReaderView
          wiridId="tahlil"
          dataUrl="/data/tahlil.json"
          backLabel="Menu"
          onExit={() => setSection('home')}
        />
      ) : section === 'qasidah' ? (
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6">
          <QasidahView
            backLabel="Kembali ke Menu Santri"
            onBack={() => setSection('home')}
          />
        </main>
      ) : isBacaan ? (
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6">
          <BacaanPlaceholderView
            bacaanKey={section as BacaanKey}
            backLabel="Kembali ke Menu Santri"
            onBack={() => setSection('home')}
          />
        </main>
      ) : (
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
                      Anda sedang offline. Koneksi internet wajib aktif untuk melaporkan sholat ke server WIB.
                    </span>
                  </div>
                )}

                {/* Day Overview Card */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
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
                      {' · '}
                      {todayLog
                        ? remainingGlobalEditMin && remainingGlobalEditMin > 0
                          ? `Batas ubah isian tersisa ${remainingGlobalEditMin} menit`
                          : 'Isian yang sudah disimpan terkunci (>20 menit)'
                        : 'Waktu pelaporan mengikuti jam server WIB'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={loadToday}
                    disabled={!isOnline}
                    className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Segarkan
                  </button>
                </div>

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

                {/* Sholat 5 Waktu Card (Jamaah / Munfarid) */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="divide-y divide-slate-100">
                    {SHOLAT_LIST.map((slot) => {
                      const savedSlot = todayLog?.sholat_data[slot.key];
                      const currentVal = sholatStatuses[slot.key];
                      const win = sholatWindows[slot.key] || DEFAULT_SHOLAT_WINDOWS[slot.key];
                      const notYetStarted = isSlotBeforeStart(slot.key);
                      const isPastCutoff = !savedSlot && serverWibMinutes > win.endMinutes;
                      const locked = isSlotLocked(slot.key) || notYetStarted || !isOnline;
                      const windowLabel = `${formatMinutesToHHMM(win.startMinutes)} – ${formatMinutesToHHMM(win.endMinutes)} WIB`;

                      return (
                        <div key={slot.key} className="py-4 first:pt-1 last:pb-1 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span className="text-base font-semibold text-slate-900">{slot.label}</span>
                              <span className="font-mono text-xs text-slate-500 tabular-nums">
                                · {windowLabel}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 text-[11px]">
                              {notYetStarted && (
                                <span className="inline-flex items-center gap-1 text-slate-500">
                                  <Clock className="h-3 w-3" />
                                  Dibuka {formatMinutesToHHMM(win.startMinutes)} WIB
                                </span>
                              )}
                              {isPastCutoff && (
                                <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                                  <Clock className="h-3 w-3" />
                                  Melewati batas · tercatat terlambat
                                </span>
                              )}
                              {savedSlot && (
                                <span className="font-mono text-slate-500 tabular-nums">
                                  Dilaporkan {formatWibTime(savedSlot.reported_at)}
                                </span>
                              )}
                              {savedSlot?.is_late_report && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-1.5 py-0.5 font-medium text-amber-800">
                                  <AlertTriangle className="h-3 w-3" />
                                  Terlambat Lapor
                                </span>
                              )}
                              {isSlotLocked(slot.key) && (
                                <span className="inline-flex items-center gap-1 text-slate-400">
                                  <Lock className="h-3 w-3" />
                                  Terkunci
                                </span>
                              )}
                            </div>
                          </div>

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
                                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                                  } disabled:opacity-55 disabled:cursor-not-allowed`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <button
                  type="submit"
                  disabled={saving || !isOnline}
                  className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60 transition-colors"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clock className="h-4 w-4" />}
                  {isOnline
                    ? 'Kirim Laporan'
                    : 'Butuh Koneksi Internet untuk Mengirim Laporan'}
                </button>
              </form>
            )
          ) : (
            /* Tab Riwayat & Akun */
            <div className="space-y-6">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 flex items-center gap-3.5">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <User className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">{user.nama}</h2>
                  <p className="text-xs text-slate-500">
                    {user.kelas || user.kamar
                      ? `Kelas ${user.kelas || '-'} · Kamar ${user.kamar || '-'}`
                      : user.kelas_kamar}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <h3 className="text-base font-semibold text-slate-900">Riwayat Sholat (14 Hari Terakhir)</h3>
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={loadHistory}
                    className="text-xs font-medium text-emerald-700 hover:text-emerald-800 disabled:opacity-50"
                  >
                    Segarkan
                  </button>
                </div>

                {historyLoading ? (
                  <div className="py-10 text-center text-xs text-slate-500">Memuat riwayat...</div>
                ) : historyLogs.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    Belum ada riwayat laporan sholat.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {historyLogs.map((log) => {
                      const entries = SHOLAT_LIST.map((s) => ({
                        label: s.label,
                        val: log.sholat_data?.[s.key]?.status,
                      })).filter((x) => Boolean(x.val));
                      const jamaahCount = entries.filter((e) => e.val === 'Jamaah').length;

                      return (
                        <div key={log.id} className="py-4 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {formatWibDate(log.tanggal)}
                            </span>
                            <span className="font-mono text-xs text-slate-500 tabular-nums">
                              {entries.length}/{SHOLAT_LIST.length} Sholat ({jamaahCount} Jamaah) · {formatWibTime(log.submitted_at)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">
                            {entries.map((e) => `${e.label}: ${e.val}`).join(' · ')}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      )}

      {/* Mobile Fixed Bottom Navigation (Only inside Laporan Sholat / Riwayat view) */}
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
              <History className="h-5 w-5" />
              <span>Riwayat &amp; Akun</span>
            </button>
          </div>
        </nav>
      )}

      <ThemeSettingsModal
        isOpen={showThemeSettings}
        onClose={() => setShowThemeSettings(false)}
      />
    </div>
  );
};
