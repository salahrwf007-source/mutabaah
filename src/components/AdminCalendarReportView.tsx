import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Droplets,
  FileEdit,
  FileText,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Search,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { useMutabaahSync } from '../hooks/useMutabaahSync';
import {
  downloadCsvFile,
  fetchUstadzahLogs,
  fetchUstadzahMonthSummary,
  formatWibDate,
} from '../lib/api';
import type {
  UstadzahLogsResponse,
  UstadzahMonthSummaryResponse,
} from '../lib/api';
import { useBackHandler } from '../lib/backNavigation';
import {
  DEFAULT_PRAYER_LOCATION,
  computeAutoSholatWindowsForDate,
  formatTzLabel,
  getLocalClockForTzOffset,
} from '../lib/prayerTimes';
import {
  CHRONO_SHOLAT_ORDER,
  CHRONO_SLOT_INDEX,
  SHOLAT_LABEL_MAP,
  SHOLAT_LIST,
  evaluateHaidAlerts,
  extractLocationFromLog,
  formatTimeForTzOffset,
  getActiveHaidPeriod,
  getHaidDurationDays,
  getMissedPunishedSlots,
  getScheduleMode,
  getSlotWindowState,
  getSuggestedStartSlotForWibMinutes,
  isDateHasHaidCoverage,
} from '../types/ibadah';
import type {
  DailyLogRow,
  HaidEndSlot,
  HaidPeriodRow,
  MonthCalendarDaySummary,
  PrayerLocationConfig,
  SholatWindowsMap,
  UstadzahDailyLogView,
} from '../types/ibadah';
import { PullToRefresh } from './PullToRefresh';
import { SantriFullReportModal } from './SantriFullReportModal';

interface AdminCalendarReportViewProps {
  token: string | null;
  userId: string;
  initialTanggalWib: string;
  isOnline: boolean;
  onOpenTimeSettings: () => void;
  onOpenSantriManagement: () => void;
}

const WEEKDAY_LABELS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const CACHE_TTL_HISTORY_MS = 10 * 60 * 1000;
const ACTIVE_WINDOW_DAYS = 45;

function isCacheFresh(syncedAt: string | undefined, ttlMs: number): boolean {
  if (!syncedAt) return false;
  const ts = new Date(syncedAt).getTime();
  if (Number.isNaN(ts)) return false;
  const age = Date.now() - ts;
  return age >= 0 && age < ttlMs;
}

function shiftDateStr(baseTanggal: string, deltaDays: number): string {
  try {
    const dt = new Date(`${baseTanggal}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return dt.toISOString().slice(0, 10);
  } catch {
    return baseTanggal;
  }
}

function parseYearMonth(dateStr: string): { year: number; month: number } {
  const parts = dateStr.split('-').map(Number);
  if (parts.length >= 2 && parts[0] >= 2020 && parts[1] >= 1 && parts[1] <= 12) {
    return { year: parts[0], month: parts[1] };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const idx = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(idx / 12);
  const nextMonth = (idx % 12) + 1;
  return { year: nextYear, month: nextMonth };
}

function buildCalendarCells(year: number, month: number): (string | null)[] {
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = [];
  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push(null);
  }
  const mm = String(month).padStart(2, '0');
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${year}-${mm}-${String(day).padStart(2, '0')}`);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

export const AdminCalendarReportView: React.FC<AdminCalendarReportViewProps> = ({
  token,
  userId,
  initialTanggalWib,
  isOnline,
  onOpenTimeSettings,
  onOpenSantriManagement,
}) => {
  const {
    snapshot,
    syncNow,
    getServerNowMs,
    adminEndSantriHaid,
    adminCancelSantriHaid,
  } = useMutabaahSync();
  const [clockTickMs, setClockTickMs] = useState<number>(() => getServerNowMs());

  useEffect(() => {
    setClockTickMs(getServerNowMs());
    const id = window.setInterval(() => {
      setClockTickMs(getServerNowMs());
    }, 30_000);
    return () => window.clearInterval(id);
  }, [getServerNowMs, snapshot.serverOffsetMs]);

  const adminLocation = snapshot.prayerLocation || DEFAULT_PRAYER_LOCATION;
  const scheduleMode = getScheduleMode(adminLocation);
  const isDaerahMode = scheduleMode === 'daerah';

  const adminClock = useMemo(
    () => getLocalClockForTzOffset(adminLocation.tz_offset_hours, clockTickMs),
    [adminLocation.tz_offset_hours, clockTickMs]
  );
  const serverWibMinutes = adminClock.totalMinutes;
  const todayWib = adminClock.tanggal || snapshot.tanggalWib || initialTanggalWib;
  const activeWindowStart = useMemo(
    () => shiftDateStr(todayWib, -(ACTIVE_WINDOW_DAYS - 1)),
    [todayWib]
  );

  // Track each santri's most recently recorded regional location (used in Mode Luar Daerah
  // so Admin does not falsely mark WITA/WIT santri as "Tidak Melapor" before their local time)
  const latestSantriLocMap = useMemo(() => {
    const best = new Map<string, { tanggal: string; loc: PrayerLocationConfig }>();
    if (!isDaerahMode) return new Map<string, PrayerLocationConfig>();
    for (const log of Object.values(snapshot.logsByKey)) {
      const loc = extractLocationFromLog(log, adminLocation.minute_offset);
      if (!loc) continue;
      const prev = best.get(log.santri_id);
      if (!prev || log.tanggal >= prev.tanggal) {
        best.set(log.santri_id, { tanggal: log.tanggal, loc });
      }
    }
    const result = new Map<string, PrayerLocationConfig>();
    for (const [sid, item] of best.entries()) {
      result.set(sid, item.loc);
    }
    return result;
  }, [isDaerahMode, snapshot.logsByKey, adminLocation.minute_offset]);

  const getSantriEvalContext = useCallback(
    (
      santriId: string,
      log: DailyLogRow | null | undefined,
      evalDate: string
    ): {
      loc: PrayerLocationConfig;
      tzLabel: string;
      evalToday: string;
      evalMinutes: number;
      evalWindows: SholatWindowsMap;
      hasRecordedRegion: boolean;
      isDifferentFromAdmin: boolean;
    } => {
      const recordedLoc = isDaerahMode
        ? extractLocationFromLog(log, adminLocation.minute_offset) ||
          latestSantriLocMap.get(santriId) ||
          null
        : null;
      const loc = recordedLoc || adminLocation;
      const clock = getLocalClockForTzOffset(loc.tz_offset_hours, clockTickMs);
      const evalWindows = computeAutoSholatWindowsForDate(evalDate, loc).windows;
      const isDifferentFromAdmin =
        loc.tz_offset_hours !== adminLocation.tz_offset_hours ||
        loc.city_name.toLowerCase() !== adminLocation.city_name.toLowerCase();
      return {
        loc,
        tzLabel: formatTzLabel(loc.tz_offset_hours),
        evalToday: clock.tanggal,
        evalMinutes: clock.totalMinutes,
        evalWindows,
        hasRecordedRegion: Boolean(recordedLoc),
        isDifferentFromAdmin,
      };
    },
    [isDaerahMode, adminLocation, latestSantriLocMap, clockTickMs]
  );

  const [tanggal, setTanggal] = useState(todayWib);
  const initialYM = useMemo(() => parseYearMonth(todayWib), [todayWib]);
  const [viewYear, setViewYear] = useState(initialYM.year);
  const [viewMonth, setViewMonth] = useState(initialYM.month);

  const [isExpanded, setIsExpanded] = useState(false);
  const [haidPanelExpanded, setHaidPanelExpanded] = useState(true);
  const [kelasFilter, setKelasFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('semua');
  const [search, setSearch] = useState('');
  const [selectedSantriForCard, setSelectedSantriForCard] = useState<{
    santri_id: string;
    nama_lengkap: string;
    kelas: string;
    kamar: string;
    kelas_kamar: string;
    log?: DailyLogRow | null;
  } | null>(null);

  const [haidActionModal, setHaidActionModal] = useState<{
    mode: 'end' | 'cancel';
    period: HaidPeriodRow;
    santriName: string;
  } | null>(null);
  const [adminEndDate, setAdminEndDate] = useState(todayWib);
  const [adminEndSlot, setAdminEndSlot] = useState<HaidEndSlot>('subuh');
  const [adminActionNote, setAdminActionNote] = useState('');
  const [adminActionSubmitting, setAdminActionSubmitting] = useState(false);
  const [adminActionError, setAdminActionError] = useState<string | null>(null);
  const [haidToast, setHaidToast] = useState<string | null>(null);

  useBackHandler(isExpanded, () => setIsExpanded(false));
  useBackHandler(haidActionModal !== null, () => {
    if (!adminActionSubmitting) setHaidActionModal(null);
  });

  // Archive-only state (for dates older than 45-day active window)
  const [archiveMonthData, setArchiveMonthData] = useState<UstadzahMonthSummaryResponse | null>(null);
  const [monthLoading, setMonthLoading] = useState(false);

  const [archiveDayData, setArchiveDayData] = useState<UstadzahLogsResponse | null>(null);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [error, setError] = useState('');

  // Horizontal swipe gesture tracking for the top calendar panel
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const fullscreenListRef = useRef<HTMLDivElement | null>(null);

  const isDateInActiveWindow = tanggal >= activeWindowStart;
  const viewMonthPrefix = `${viewYear}-${String(viewMonth).padStart(2, '0')}`;
  const viewMonthStartDate = `${viewMonthPrefix}-01`;
  const monthNeedsArchiveFetch = viewMonthStartDate < activeWindowStart;

  const cacheKey = `mutabaah_admin_logs_${userId}_${tanggal}`;
  const monthCacheKey = `mutabaah_admin_month_${userId}_${viewYear}_${viewMonth}`;

  const readCachedSnapshot = useCallback((): { data: UstadzahLogsResponse; syncedAt: string } | null => {
    try {
      const raw = localStorage.getItem(cacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { data?: UstadzahLogsResponse; syncedAt?: string };
      if (!parsed.data || !Array.isArray(parsed.data.items)) return null;
      return { data: parsed.data, syncedAt: parsed.syncedAt || '' };
    } catch {
      return null;
    }
  }, [cacheKey]);

  const readCachedMonth = useCallback((): {
    data: UstadzahMonthSummaryResponse;
    syncedAt: string;
  } | null => {
    try {
      const raw = localStorage.getItem(monthCacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as
        | { data?: UstadzahMonthSummaryResponse; syncedAt?: string }
        | UstadzahMonthSummaryResponse;
      if ('data' in parsed && parsed.data && Array.isArray(parsed.data.days)) {
        return { data: parsed.data, syncedAt: parsed.syncedAt || '' };
      }
      if ('days' in parsed && Array.isArray(parsed.days)) {
        return { data: parsed, syncedAt: '' };
      }
      return null;
    } catch {
      return null;
    }
  }, [monthCacheKey]);

  const loadArchiveMonthSummary = useCallback(
    async (force = false) => {
      if (!monthNeedsArchiveFetch) {
        setArchiveMonthData(null);
        return;
      }
      const cached = readCachedMonth();
      if (!navigator.onLine) {
        if (cached) setArchiveMonthData(cached.data);
        return;
      }

      if (!force && cached && isCacheFresh(cached.syncedAt, CACHE_TTL_HISTORY_MS)) {
        setArchiveMonthData(cached.data);
        return;
      }

      if (cached) {
        setArchiveMonthData(cached.data);
      }
      setMonthLoading(true);
      try {
        const res = await fetchUstadzahMonthSummary(token, viewYear, viewMonth);
        setArchiveMonthData(res);
        try {
          localStorage.setItem(
            monthCacheKey,
            JSON.stringify({ data: res, syncedAt: new Date().toISOString() })
          );
        } catch {
          // Ignore storage quota errors
        }
      } catch {
        if (cached) setArchiveMonthData(cached.data);
      } finally {
        setMonthLoading(false);
      }
    },
    [monthNeedsArchiveFetch, token, viewYear, viewMonth, monthCacheKey, readCachedMonth]
  );

  const loadArchiveLogs = useCallback(
    async (silent = false, force = false) => {
      if (isDateInActiveWindow) {
        setArchiveDayData(null);
        setArchiveLoading(false);
        setError('');
        return;
      }

      const cached = readCachedSnapshot();
      if (!navigator.onLine) {
        if (cached) {
          setArchiveDayData(cached.data);
        } else {
          setArchiveDayData((prev) => (prev && prev.tanggal !== tanggal ? null : prev));
        }
        setArchiveLoading(false);
        setError('');
        return;
      }

      if (!force && cached && isCacheFresh(cached.syncedAt, CACHE_TTL_HISTORY_MS)) {
        setArchiveDayData(cached.data);
        setArchiveLoading(false);
        setError('');
        return;
      }

      if (cached) {
        setArchiveDayData(cached.data);
        setArchiveLoading(false);
      } else if (!silent) {
        setArchiveLoading(true);
      }
      setError('');

      try {
        const res = await fetchUstadzahLogs(token, {
          tanggal,
          kelas: '',
          status: 'semua',
          search: '',
          page: 1,
          pageSize: 500,
        });
        if (!res || !Array.isArray(res.items)) {
          throw new Error('Format data rekap sholat tidak valid.');
        }
        setArchiveDayData(res);
        try {
          localStorage.setItem(
            cacheKey,
            JSON.stringify({ data: res, syncedAt: new Date().toISOString() })
          );
        } catch {
          // Ignore storage quota errors
        }
      } catch (err) {
        if (cached) {
          setArchiveDayData(cached.data);
        } else if (!silent) {
          setError(err instanceof Error ? err.message : 'Gagal memuat rekap arsip.');
        }
      } finally {
        setArchiveLoading(false);
      }
    },
    [isDateInActiveWindow, token, tanggal, cacheKey, readCachedSnapshot]
  );

  // On-demand fetch ONLY when viewed month has days older than 45-day active window
  useEffect(() => {
    void loadArchiveMonthSummary(false);
  }, [viewYear, viewMonth, isOnline, monthNeedsArchiveFetch]); // eslint-disable-line react-hooks/exhaustive-deps

  // On-demand fetch ONLY when selected date is older than 45-day active window
  useEffect(() => {
    if (isDateInActiveWindow) {
      setArchiveDayData(null);
      setArchiveLoading(false);
      setError('');
      return;
    }
    const cached = readCachedSnapshot();
    if (cached) setArchiveDayData(cached.data);
    if (!isOnline) {
      setArchiveLoading(false);
      return;
    }
    void loadArchiveLogs(false, false);
  }, [isOnline, tanggal, isDateInActiveWindow]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlePullRefresh = useCallback(async () => {
    if (!isOnline) return;
    await syncNow({ bypassCooldown: true, manual: true });
    if (!isDateInActiveWindow) {
      await loadArchiveLogs(true, true);
    }
    if (monthNeedsArchiveFetch) {
      await loadArchiveMonthSummary(true);
    }
  }, [isOnline, syncNow, isDateInActiveWindow, monthNeedsArchiveFetch, loadArchiveLogs, loadArchiveMonthSummary]);

  // Build active-window daily report instantaneously from synced state (<1ms, zero DB query)
  const activeDayData = useMemo<UstadzahLogsResponse | null>(() => {
    if (!isDateInActiveWindow) return null;
    const activeSantris = snapshot.santriList.filter((s) => s.is_active);
    const kelasSet = new Set<string>();
    let sudahLaporCount = 0;
    let terlambatCount = 0;
    let anomaliCount = 0;

    const items = activeSantris.map((s) => {
      if (s.kelas_kamar && s.kelas_kamar !== '-') kelasSet.add(s.kelas_kamar);
      const rawLog = snapshot.logsByKey[`${s.id}:${tanggal}`] || null;
      let logView: UstadzahDailyLogView | null = null;
      if (rawLog) {
        sudahLaporCount += 1;
        const flags = Array.isArray(rawLog.anomaly_flags) ? rawLog.anomaly_flags : [];
        if (flags.some((f) => f.startsWith('Terlambat Lapor'))) terlambatCount += 1;
        if (flags.some((f) => f.startsWith('Perlu Dicek'))) anomaliCount += 1;
        logView = {
          ...rawLog,
          nama_lengkap: s.nama_lengkap,
          kelas: s.kelas,
          kamar: s.kamar,
          kelas_kamar: s.kelas_kamar,
        };
      }
      return {
        santri_id: s.id,
        nama_lengkap: s.nama_lengkap,
        kelas: s.kelas,
        kamar: s.kamar,
        kelas_kamar: s.kelas_kamar,
        log: logView,
      };
    });

    return {
      tanggal,
      tanggal_wib_hari_ini: todayWib,
      summary: {
        totalSantriAktif: activeSantris.length,
        sudahLaporCount,
        terlambatCount,
        anomaliCount,
      },
      kelasOptions: Array.from(kelasSet).sort((a, b) => a.localeCompare(b, 'id')),
      pagination: {
        page: 1,
        pageSize: items.length || 50,
        total: items.length,
        totalPages: 1,
      },
      items,
    };
  }, [isDateInActiveWindow, snapshot.santriList, snapshot.logsByKey, tanggal, todayWib]);

  const data = isDateInActiveWindow ? activeDayData : archiveDayData;
  const loading = isDateInActiveWindow
    ? snapshot.isSyncing && snapshot.santriList.length === 0 && !snapshot.lastSyncedAt
    : archiveLoading;

  const handlePrevMonth = () => {
    const prev = shiftMonth(viewYear, viewMonth, -1);
    setViewYear(prev.year);
    setViewMonth(prev.month);
  };

  const handleNextMonth = () => {
    const next = shiftMonth(viewYear, viewMonth, 1);
    setViewYear(next.year);
    setViewMonth(next.month);
  };

  const handleJumpToday = () => {
    const ym = parseYearMonth(todayWib);
    setViewYear(ym.year);
    setViewMonth(ym.month);
    setTanggal(todayWib);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!swipeStartRef.current || e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - swipeStartRef.current.x;
    const dy = e.changedTouches[0].clientY - swipeStartRef.current.y;
    swipeStartRef.current = null;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      if (dx < 0) {
        handleNextMonth();
      } else {
        handlePrevMonth();
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return; // Handled cleanly by touch events
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' || !swipeStartRef.current) return;
    const dx = e.clientX - swipeStartRef.current.x;
    const dy = e.clientY - swipeStartRef.current.y;
    swipeStartRef.current = null;
    if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      if (dx < 0) {
        handleNextMonth();
      } else {
        handlePrevMonth();
      }
    }
  };

  const haidBySantriId = useMemo(() => {
    const map = new Map<string, HaidPeriodRow[]>();
    for (const period of snapshot.haidPeriods) {
      const list = map.get(period.santri_id) || [];
      list.push(period);
      map.set(period.santri_id, list);
    }
    return map;
  }, [snapshot.haidPeriods]);

  const activeHaidMonitorList = useMemo(() => {
    const activeSantris = snapshot.santriList.filter((s) => s.is_active);
    const list: {
      santri: (typeof activeSantris)[number];
      period: HaidPeriodRow;
      durationDays: number;
      alerts: ReturnType<typeof evaluateHaidAlerts>;
    }[] = [];

    for (const s of activeSantris) {
      const periods = haidBySantriId.get(s.id) || [];
      const active = getActiveHaidPeriod(periods);
      if (!active) continue;
      const durationDays = getHaidDurationDays(active, todayWib);
      const alerts = evaluateHaidAlerts(active, periods, todayWib);
      list.push({ santri: s, period: active, durationDays, alerts });
    }

    list.sort((a, b) => {
      const aScore = a.alerts.some((x) => x.severity === 'danger')
        ? 2
        : a.alerts.length > 0
          ? 1
          : 0;
      const bScore = b.alerts.some((x) => x.severity === 'danger')
        ? 2
        : b.alerts.length > 0
          ? 1
          : 0;
      if (aScore !== bScore) return bScore - aScore;
      if (a.durationDays !== b.durationDays) return b.durationDays - a.durationDays;
      return a.santri.nama_lengkap.localeCompare(b.santri.nama_lengkap, 'id');
    });
    return list;
  }, [snapshot.santriList, haidBySantriId, todayWib]);

  const activeHaidAlertCount = useMemo(
    () => activeHaidMonitorList.filter((item) => item.alerts.length > 0).length,
    [activeHaidMonitorList]
  );

  const openAdminEndHaidModal = (period: HaidPeriodRow, santriName: string) => {
    const suggested = getSuggestedStartSlotForWibMinutes(
      serverWibMinutes,
      snapshot.sholatWindows
    );
    const endDate = todayWib >= period.start_date ? todayWib : period.start_date;
    setAdminEndDate(endDate);
    if (
      endDate === period.start_date &&
      CHRONO_SLOT_INDEX[suggested] < CHRONO_SLOT_INDEX[period.start_slot]
    ) {
      setAdminEndSlot(period.start_slot);
    } else {
      setAdminEndSlot(suggested);
    }
    setAdminActionNote(period.note || '');
    setAdminActionError(null);
    setHaidActionModal({ mode: 'end', period, santriName });
  };

  const openAdminCancelHaidModal = (period: HaidPeriodRow, santriName: string) => {
    setAdminActionNote('');
    setAdminActionError(null);
    setHaidActionModal({ mode: 'cancel', period, santriName });
  };

  const handleConfirmAdminHaidAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!haidActionModal) return;
    setAdminActionError(null);
    setAdminActionSubmitting(true);
    try {
      if (haidActionModal.mode === 'end') {
        const res = await adminEndSantriHaid(haidActionModal.period.id, {
          end_date: adminEndDate,
          end_slot: adminEndSlot,
          note: adminActionNote.trim() || undefined,
        });
        if (!res.ok) {
          setAdminActionError(res.error || 'Gagal menandai santri sudah suci.');
          return;
        }
        setHaidToast(`${haidActionModal.santriName} berhasil ditandai Sudah Suci.`);
      } else {
        const res = await adminCancelSantriHaid(haidActionModal.period.id, {
          cancel_reason:
            adminActionNote.trim() || 'Dibatalkan oleh Ustadzah (tidak sesuai kondisi)',
        });
        if (!res.ok) {
          setAdminActionError(res.error || 'Gagal membatalkan periode haid.');
          return;
        }
        setHaidToast(
          `Mode Haid ${haidActionModal.santriName} dibatalkan. Slot yang belum dilaporkan kembali ke perhitungan disiplin normal.`
        );
      }
      setHaidActionModal(null);
    } finally {
      setAdminActionSubmitting(false);
    }
  };

  const allItems = useMemo(
    () => (Array.isArray(data?.items) ? data.items : []),
    [data]
  );

  const sedangHaidOnDateCount = useMemo(() => {
    return allItems.filter((row) =>
      isDateHasHaidCoverage(haidBySantriId.get(row.santri_id) || [], tanggal)
    ).length;
  }, [allItems, haidBySantriId, tanggal]);

  const tidakMelaporCount = useMemo(() => {
    return allItems.filter((row) => {
      const ctx = getSantriEvalContext(row.santri_id, row.log, tanggal);
      return (
        getMissedPunishedSlots({
          tanggal,
          todayWib: ctx.evalToday,
          currentWibMinutes: ctx.evalMinutes,
          windows: ctx.evalWindows,
          sholatData: row.log?.sholat_data || null,
          haidPeriods: haidBySantriId.get(row.santri_id) || [],
        }).length > 0
      );
    }).length;
  }, [allItems, tanggal, getSantriEvalContext, haidBySantriId]);

  const belumLaporCount = useMemo(() => {
    return allItems.filter(
      (row) =>
        !row.log &&
        !isDateHasHaidCoverage(haidBySantriId.get(row.santri_id) || [], tanggal)
    ).length;
  }, [allItems, haidBySantriId, tanggal]);

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter((row) => {
      if (kelasFilter && row.kelas_kamar !== kelasFilter) return false;
      if (q) {
        const matchName = row.nama_lengkap.toLowerCase().includes(q);
        const matchKelas = row.kelas_kamar.toLowerCase().includes(q);
        if (!matchName && !matchKelas) return false;
      }
      const rowHaid = haidBySantriId.get(row.santri_id) || [];
      const hasHaid = isDateHasHaidCoverage(rowHaid, tanggal);
      if (statusFilter === 'haid') return hasHaid;
      if (statusFilter === 'sudah_lapor') return Boolean(row.log);
      if (statusFilter === 'belum_lapor') return !row.log && !hasHaid;
      if (statusFilter === 'tidak_melapor') {
        const ctx = getSantriEvalContext(row.santri_id, row.log, tanggal);
        return (
          getMissedPunishedSlots({
            tanggal,
            todayWib: ctx.evalToday,
            currentWibMinutes: ctx.evalMinutes,
            windows: ctx.evalWindows,
            sholatData: row.log?.sholat_data || null,
            haidPeriods: rowHaid,
          }).length > 0
        );
      }
      if (statusFilter === 'terlambat') {
        return Boolean(row.log?.anomaly_flags?.some((f) => f.startsWith('Terlambat Lapor')));
      }
      if (statusFilter === 'anomali') {
        return Boolean(row.log?.anomaly_flags?.some((f) => f.startsWith('Perlu Dicek')));
      }
      if (statusFilter === 'diedit') {
        return (row.log?.edit_count || 0) > 0;
      }
      return true;
    });
  }, [
    allItems,
    kelasFilter,
    search,
    statusFilter,
    tanggal,
    getSantriEvalContext,
    haidBySantriId,
  ]);

  const handleExportCsv = () => {
    if (!data || items.length === 0) return;
    const slotValueForCsv = (
      l: UstadzahDailyLogView | null,
      key: typeof SHOLAT_LIST[number]['key'],
      rowHaid: HaidPeriodRow[],
      ctx: ReturnType<typeof getSantriEvalContext>
    ) => {
      const entry = l?.sholat_data?.[key] || null;
      if (entry) return entry.status;
      const state = getSlotWindowState({
        slotKey: key,
        tanggal: data.tanggal,
        todayWib: ctx.evalToday,
        currentWibMinutes: ctx.evalMinutes,
        windows: ctx.evalWindows,
        entry: null,
        haidPeriods: rowHaid,
      });
      if (state === 'haid') return 'Udzur Haid';
      return state === 'missed_punished' ? 'Tidak Melapor' : 'Belum Lapor';
    };

    downloadCsvFile(
      `rekap-sholat-${data.tanggal}.csv`,
      [
        'Tanggal',
        'Nama Santri',
        'Kelas / Kamar',
        'Lokasi / Zona',
        'Subuh',
        'Dhuha',
        'Dzuhur',
        'Ashar',
        'Maghrib',
        'Isya',
        'Tahajud',
        'Submit Pertama',
        'Edit Count',
        'Catatan',
      ],
      items.map((row) => {
        const l = row.log;
        const rowHaid = haidBySantriId.get(row.santri_id) || [];
        const ctx = getSantriEvalContext(row.santri_id, l, data.tanggal);
        const flags = Array.isArray(l?.anomaly_flags) ? [...l.anomaly_flags] : [];
        const haidSlots = SHOLAT_LIST.filter(
          (slot) =>
            getSlotWindowState({
              slotKey: slot.key,
              tanggal: data.tanggal,
              todayWib: ctx.evalToday,
              currentWibMinutes: ctx.evalMinutes,
              windows: ctx.evalWindows,
              entry: l?.sholat_data?.[slot.key] || null,
              haidPeriods: rowHaid,
            }) === 'haid'
        );
        if (haidSlots.length > 0) {
          flags.push(`Udzur Haid (${haidSlots.length} waktu)`);
        }
        const missed = getMissedPunishedSlots({
          tanggal: data.tanggal,
          todayWib: ctx.evalToday,
          currentWibMinutes: ctx.evalMinutes,
          windows: ctx.evalWindows,
          sholatData: l?.sholat_data || null,
          haidPeriods: rowHaid,
        });
        if (missed.length > 0) {
          flags.push(`Tidak Melapor (${missed.map((m) => m.label).join(', ')})`);
        }
        return [
          data.tanggal,
          row.nama_lengkap,
          row.kelas_kamar,
          `${ctx.loc.city_name} (${ctx.tzLabel})`,
          slotValueForCsv(l, 'subuh', rowHaid, ctx),
          slotValueForCsv(l, 'dhuha', rowHaid, ctx),
          slotValueForCsv(l, 'dzuhur', rowHaid, ctx),
          slotValueForCsv(l, 'ashar', rowHaid, ctx),
          slotValueForCsv(l, 'maghrib', rowHaid, ctx),
          slotValueForCsv(l, 'isya', rowHaid, ctx),
          slotValueForCsv(l, 'tahajud', rowHaid, ctx),
          l ? formatTimeForTzOffset(l.submitted_at, ctx.loc.tz_offset_hours) : '-',
          l?.edit_count ?? 0,
          flags.join('; ') || (l ? 'Tepat Waktu' : 'Belum Lapor'),
        ];
      })
    );
  };

  // Merge archive month dots (< activeWindowStart) with live synced active-window dots
  const daySummaryMap = useMemo(() => {
    const map = new Map<string, MonthCalendarDaySummary>();
    for (const d of archiveMonthData?.days || []) {
      if (d.tanggal < activeWindowStart) {
        map.set(d.tanggal, d);
      }
    }
    const activeIds = new Set(
      snapshot.santriList.filter((s) => s.is_active).map((s) => s.id)
    );
    for (const log of Object.values(snapshot.logsByKey)) {
      if (!log.tanggal.startsWith(viewMonthPrefix)) continue;
      if (log.tanggal < activeWindowStart) continue;
      if (!activeIds.has(log.santri_id)) continue;
      const existing = map.get(log.tanggal) || {
        tanggal: log.tanggal,
        sudahLaporCount: 0,
        terlambatCount: 0,
        anomaliCount: 0,
      };
      existing.sudahLaporCount += 1;
      const flags = Array.isArray(log.anomaly_flags) ? log.anomaly_flags : [];
      if (flags.some((f) => f.startsWith('Terlambat Lapor'))) {
        existing.terlambatCount += 1;
      }
      const ctx = getSantriEvalContext(log.santri_id, log, log.tanggal);
      const missedCount = getMissedPunishedSlots({
        tanggal: log.tanggal,
        todayWib: ctx.evalToday,
        currentWibMinutes: ctx.evalMinutes,
        windows: ctx.evalWindows,
        sholatData: log.sholat_data,
        haidPeriods: haidBySantriId.get(log.santri_id) || [],
      }).length;
      if (flags.some((f) => f.startsWith('Perlu Dicek')) || missedCount > 0) {
        existing.anomaliCount += 1;
      }
      map.set(log.tanggal, existing);
    }
    return map;
  }, [
    archiveMonthData,
    activeWindowStart,
    snapshot.santriList,
    snapshot.logsByKey,
    viewMonthPrefix,
    getSantriEvalContext,
    haidBySantriId,
  ]);

  const calendarCells = useMemo(
    () => buildCalendarCells(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const summary = data?.summary || {
    totalSantriAktif: 0,
    sudahLaporCount: 0,
    terlambatCount: 0,
    anomaliCount: 0,
  };

  const renderReportListBody = () => {
    if (loading) {
      return (
        <div className="px-4 py-12 text-center text-xs text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-emerald-600 mx-auto mb-2" />
          Memuat laporan tanggal {tanggal}...
        </div>
      );
    }
    if (!data || items.length === 0) {
      return (
        <div className="px-4 py-12 text-center text-xs text-slate-500">
          {summary.totalSantriAktif === 0 ? (
            <>
              Belum ada santri aktif terdaftar.{' '}
              <button
                type="button"
                onClick={() => {
                  setIsExpanded(false);
                  onOpenSantriManagement();
                }}
                className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
              >
                Buka Kelola Santri
              </button>{' '}
              untuk menambahkan santri.
            </>
          ) : (
            'Tidak ada santri yang sesuai dengan filter pada tanggal ini.'
          )}
        </div>
      );
    }

    return (
      <>
        {/* Mobile Compact Card List */}
        <div className="divide-y divide-slate-100 md:hidden">
          {items.map((row) => {
            const log = row.log;
            const rowHaid = haidBySantriId.get(row.santri_id) || [];
            const ctx = getSantriEvalContext(row.santri_id, log, tanggal);
            const entries = log ? Object.values(log.sholat_data || {}) : [];
            const sholatCount = entries.length;
            const jamaahCount = entries.filter((e) => e?.status === 'Jamaah').length;
            const munfaridCount = entries.filter((e) => e?.status === 'Munfarid').length;
            const flags = Array.isArray(log?.anomaly_flags) ? log.anomaly_flags : [];
            const anomalyReasons = flags.filter((f) => f.startsWith('Perlu Dicek'));
            const hasAnomaly = anomalyReasons.length > 0;
            const hasLate = flags.some((f) => f.startsWith('Terlambat Lapor'));
            const wasEdited = (log?.edit_count || 0) > 0;
            const haidSlots = SHOLAT_LIST.filter(
              (slot) =>
                getSlotWindowState({
                  slotKey: slot.key,
                  tanggal,
                  todayWib: ctx.evalToday,
                  currentWibMinutes: ctx.evalMinutes,
                  windows: ctx.evalWindows,
                  entry: log?.sholat_data?.[slot.key] || null,
                  haidPeriods: rowHaid,
                }) === 'haid'
            );
            const hasHaid = haidSlots.length > 0;
            const missedSlots = getMissedPunishedSlots({
              tanggal,
              todayWib: ctx.evalToday,
              currentWibMinutes: ctx.evalMinutes,
              windows: ctx.evalWindows,
              sholatData: log?.sholat_data || null,
              haidPeriods: rowHaid,
            });
            const hasTidakMelapor = missedSlots.length > 0;
            const showRegionMeta = isDaerahMode && (ctx.hasRecordedRegion || ctx.isDifferentFromAdmin);

            return (
              <div
                key={row.santri_id}
                onClick={() => setSelectedSantriForCard(row)}
                className={`px-4 py-3.5 transition-colors cursor-pointer hover:bg-slate-50 active:bg-slate-100/70 ${
                  hasTidakMelapor
                    ? 'bg-red-50/25'
                    : hasHaid && !log
                      ? 'bg-rose-50/35'
                      : log
                        ? ''
                        : 'bg-slate-50/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedSantriForCard(row);
                      }}
                      className="text-left text-sm font-semibold text-slate-900 hover:text-emerald-700 hover:underline underline-offset-2 truncate max-w-full block"
                    >
                      {row.nama_lengkap}
                    </button>
                    <div className="text-[11px] text-slate-500 truncate">
                      {row.kelas_kamar}
                      {showRegionMeta && (
                        <span className="text-slate-600">
                          {' · '}
                          {ctx.loc.city_name} ({ctx.tzLabel})
                        </span>
                      )}
                    </div>
                  </div>

                  {log ? (
                    <div className="text-right shrink-0">
                      <span className="font-mono text-xs font-bold text-emerald-700 tabular-nums">
                        {sholatCount}/{SHOLAT_LIST.length} Sholat
                      </span>
                      <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                        {formatTimeForTzOffset(log.submitted_at, ctx.loc.tz_offset_hours)}
                      </div>
                    </div>
                  ) : hasHaid ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-[11px] font-semibold text-rose-700 shrink-0">
                      <Droplets className="h-3 w-3" />
                      Udzur Haid ({haidSlots.length})
                    </span>
                  ) : hasTidakMelapor ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-semibold text-red-700 shrink-0">
                      <AlertTriangle className="h-3 w-3" />
                      Tidak Melapor ({missedSlots.length})
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-slate-400 shrink-0">
                      Belum Lapor
                    </span>
                  )}
                </div>

                {(log || hasTidakMelapor || hasHaid) && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-slate-600 tabular-nums">
                      {log
                        ? `${jamaahCount} Jamaah · ${munfaridCount} Munfarid${hasHaid ? ` · ${haidSlots.length} Haid` : ''}`
                        : hasHaid
                          ? `${haidSlots.length} waktu Udzur Haid`
                          : '0 laporan masuk'}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      {hasHaid && log && (
                        <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                          <Droplets className="h-3 w-3" />
                          Udzur Haid ({haidSlots.length})
                        </span>
                      )}
                      {hasTidakMelapor && (
                        <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                          <AlertTriangle className="h-3 w-3" />
                          Tidak Melapor ({missedSlots.length})
                        </span>
                      )}
                      {log && !hasTidakMelapor && !hasAnomaly && !hasLate && !wasEdited && (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          Tepat Waktu
                        </span>
                      )}
                      {hasLate && (
                        <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                          <Clock className="h-3 w-3" />
                          Terlambat
                        </span>
                      )}
                      {wasEdited && log && (
                        <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                          <FileEdit className="h-3 w-3" />
                          Edit {log.edit_count}x
                        </span>
                      )}
                      {hasAnomaly && (
                        <span
                          title={anomalyReasons.join(' · ')}
                          className="inline-flex items-center gap-1 font-semibold text-red-700"
                        >
                          <AlertTriangle className="h-3 w-3" />
                          {anomalyReasons.some((f) => f.includes('Perubahan Lokasi'))
                            ? 'Pindah Lokasi'
                            : 'Perlu Dicek'}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div className="mt-2.5 grid grid-cols-4 gap-1">
                  {SHOLAT_LIST.map((slot) => {
                    const sEntry = log?.sholat_data[slot.key];
                    const slotState = getSlotWindowState({
                      slotKey: slot.key,
                      tanggal,
                      todayWib: ctx.evalToday,
                      currentWibMinutes: ctx.evalMinutes,
                      windows: ctx.evalWindows,
                      entry: sEntry || null,
                      haidPeriods: rowHaid,
                    });
                    return (
                      <div
                        key={slot.key}
                        className={`rounded-lg px-1.5 py-1 text-center text-[10px] ${
                          sEntry
                            ? sEntry.status === 'Jamaah'
                              ? 'bg-emerald-50 text-emerald-800 font-semibold'
                              : 'bg-slate-200/80 text-slate-800 font-semibold'
                            : slotState === 'haid'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200 font-semibold'
                              : slotState === 'missed_punished'
                                ? 'bg-red-50 text-red-700 border border-red-200 font-semibold'
                                : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        <div className="truncate">{slot.label}</div>
                        <div className="truncate text-[9px]">
                          {sEntry
                            ? sEntry.status === 'Jamaah'
                              ? 'Jamaah'
                              : 'Munfarid'
                            : slotState === 'haid'
                              ? 'Haid'
                              : slotState === 'missed_punished'
                                ? 'Tdk Lapor'
                                : '-'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Santri &amp; Kamar</th>
                <th className="px-4 py-3 font-semibold">Rincian Sholat</th>
                <th className="px-4 py-3 font-semibold">Ringkasan</th>
                <th className="px-4 py-3 font-semibold">Status &amp; Peringatan</th>
                <th className="px-4 py-3 font-semibold text-right">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((row) => {
                const log = row.log;
                const rowHaid = haidBySantriId.get(row.santri_id) || [];
                const ctx = getSantriEvalContext(row.santri_id, log, tanggal);
                const entries = log ? Object.values(log.sholat_data || {}) : [];
                const sholatCount = entries.length;
                const jamaahCount = entries.filter((e) => e?.status === 'Jamaah').length;
                const munfaridCount = entries.filter((e) => e?.status === 'Munfarid').length;
                const flags = Array.isArray(log?.anomaly_flags) ? log.anomaly_flags : [];
                const anomalyReasons = flags.filter((f) => f.startsWith('Perlu Dicek'));
                const hasAnomaly = anomalyReasons.length > 0;
                const hasLate = flags.some((f) => f.startsWith('Terlambat Lapor'));
                const wasEdited = (log?.edit_count || 0) > 0;
                const haidSlots = SHOLAT_LIST.filter(
                  (slot) =>
                    getSlotWindowState({
                      slotKey: slot.key,
                      tanggal,
                      todayWib: ctx.evalToday,
                      currentWibMinutes: ctx.evalMinutes,
                      windows: ctx.evalWindows,
                      entry: log?.sholat_data?.[slot.key] || null,
                      haidPeriods: rowHaid,
                    }) === 'haid'
                );
                const hasHaid = haidSlots.length > 0;
                const missedSlots = getMissedPunishedSlots({
                  tanggal,
                  todayWib: ctx.evalToday,
                  currentWibMinutes: ctx.evalMinutes,
                  windows: ctx.evalWindows,
                  sholatData: log?.sholat_data || null,
                  haidPeriods: rowHaid,
                });
                const hasTidakMelapor = missedSlots.length > 0;
                const showRegionMeta = isDaerahMode && (ctx.hasRecordedRegion || ctx.isDifferentFromAdmin);

                return (
                  <tr
                    key={row.santri_id}
                    onClick={() => setSelectedSantriForCard(row)}
                    className={`transition-colors cursor-pointer hover:bg-slate-50 ${
                      hasTidakMelapor
                        ? 'bg-red-50/20'
                        : hasHaid && !log
                          ? 'bg-rose-50/30'
                          : log
                            ? ''
                            : 'bg-slate-50/40'
                    }`}
                  >
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSantriForCard(row);
                        }}
                        className="text-left font-semibold text-slate-900 hover:text-emerald-700 hover:underline underline-offset-2"
                      >
                        {row.nama_lengkap}
                      </button>
                      <div className="text-[11px] text-slate-500">
                        {row.kelas_kamar}
                        {showRegionMeta && (
                          <span className="text-slate-600">
                            {' · '}
                            {ctx.loc.city_name} ({ctx.tzLabel})
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {SHOLAT_LIST.map((slot) => {
                          const sEntry = log?.sholat_data[slot.key];
                          const slotState = getSlotWindowState({
                            slotKey: slot.key,
                            tanggal,
                            todayWib: ctx.evalToday,
                            currentWibMinutes: ctx.evalMinutes,
                            windows: ctx.evalWindows,
                            entry: sEntry || null,
                            haidPeriods: rowHaid,
                          });
                          return (
                            <span
                              key={slot.key}
                              title={`${slot.label}: ${
                                sEntry
                                  ? sEntry.status
                                  : slotState === 'haid'
                                    ? 'Udzur Haid'
                                    : slotState === 'missed_punished'
                                      ? 'Tidak Melapor'
                                      : 'Belum Lapor'
                              }`}
                              className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                                sEntry
                                  ? sEntry.status === 'Jamaah'
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : 'bg-slate-100 text-slate-800 border border-slate-300'
                                  : slotState === 'haid'
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                    : slotState === 'missed_punished'
                                      ? 'bg-red-50 text-red-700 border border-red-200'
                                      : 'bg-slate-100 text-slate-400'
                              }`}
                            >
                              {slot.label.slice(0, 2)}:{' '}
                              {sEntry
                                ? sEntry.status.slice(0, 1)
                                : slotState === 'haid'
                                  ? 'H'
                                  : slotState === 'missed_punished'
                                    ? 'Tdk'
                                    : '-'}
                            </span>
                          );
                        })}
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      {log ? (
                        <div>
                          <div className="font-mono font-semibold text-slate-900 tabular-nums">
                            {sholatCount}/{SHOLAT_LIST.length} ({jamaahCount}J · {munfaridCount}M
                            {hasHaid ? ` · ${haidSlots.length}H` : ''})
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                            {formatTimeForTzOffset(log.submitted_at, ctx.loc.tz_offset_hours)}
                          </div>
                        </div>
                      ) : hasHaid ? (
                        <span className="font-mono font-semibold text-rose-700 tabular-nums">
                          {haidSlots.length}/{SHOLAT_LIST.length} Udzur Haid
                        </span>
                      ) : (
                        <span className="text-slate-400">Belum ada laporan</span>
                      )}
                    </td>

                    <td className="px-4 py-3">
                      {!log && !hasTidakMelapor && !hasHaid ? (
                        <span className="text-slate-400 font-medium">Belum Lapor</span>
                      ) : (
                        <div className="flex flex-wrap gap-2 text-[11px]">
                          {hasHaid && (
                            <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                              <Droplets className="h-3.5 w-3.5" />
                              Udzur Haid ({haidSlots.length})
                            </span>
                          )}
                          {hasTidakMelapor && (
                            <span
                              title={missedSlots.map((m) => m.label).join(', ')}
                              className="inline-flex items-center gap-1 font-semibold text-red-700"
                            >
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Tidak Melapor ({missedSlots.length})
                            </span>
                          )}
                          {log && !hasTidakMelapor && !hasAnomaly && !hasLate && !wasEdited && (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Tepat Waktu
                            </span>
                          )}
                          {hasLate && (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                              <Clock className="h-3.5 w-3.5" />
                              Terlambat Lapor
                            </span>
                          )}
                          {wasEdited && log && (
                            <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                              <FileEdit className="h-3.5 w-3.5" />
                              Diedit ({log.edit_count}x)
                            </span>
                          )}
                          {hasAnomaly && (
                            <span
                              title={anomalyReasons.join(' · ')}
                              className="inline-flex items-center gap-1 font-semibold text-red-700"
                            >
                              <AlertTriangle className="h-3.5 w-3.5" />
                              {anomalyReasons.some((f) => f.includes('Perubahan Lokasi'))
                                ? 'Pindah Lokasi'
                                : 'Perlu Dicek'}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSantriForCard(row);
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Kartu Laporan
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </>
    );
  };

  const renderBottomReportPanel = (fullScreen: boolean) => (
    <section
      aria-label="Laporan Sholat Harian"
      className={
        fullScreen
          ? 'fixed inset-0 z-40 flex flex-col bg-slate-50'
          : 'flex flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs'
      }
    >
      {/* Bottom Panel Header */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-white px-4 py-3 sm:px-5 ${
          fullScreen ? 'shrink-0 shadow-xs pt-safe' : ''
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <CalendarIcon className="h-4 w-4 text-emerald-600 shrink-0" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {formatWibDate(tanggal)}
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            <span className="font-semibold text-emerald-700">{summary.sudahLaporCount} Sudah Lapor</span>
            {sedangHaidOnDateCount > 0 && (
              <>
                {' · '}
                <span className="font-semibold text-rose-700">{sedangHaidOnDateCount} Udzur Haid</span>
              </>
            )}
            {' · '}
            <span className="font-semibold text-slate-700">{belumLaporCount} Belum Lapor</span>
            {tidakMelaporCount > 0 && (
              <>
                {' · '}
                <span className="font-semibold text-red-700">{tidakMelaporCount} Tidak Melapor</span>
              </>
            )}
            {summary.terlambatCount > 0 && (
              <>
                {' · '}
                <span className="text-amber-700">{summary.terlambatCount} Terlambat</span>
              </>
            )}
            {summary.anomaliCount > 0 && (
              <>
                {' · '}
                <span className="font-semibold text-red-700">{summary.anomaliCount} Perlu Dicek</span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data || items.length === 0}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-emerald-600" />
            <span className="hidden sm:inline">CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
          >
            {fullScreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Tutup Layar Penuh</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Layar Penuh</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 sm:px-5 shrink-0">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama santri..."
              className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter status laporan"
            className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
          >
            <option value="semua">Semua Status ({summary.totalSantriAktif})</option>
            <option value="haid">Sedang Haid ({sedangHaidOnDateCount})</option>
            <option value="tidak_melapor">Tidak Melapor ({tidakMelaporCount})</option>
            <option value="sudah_lapor">Sudah Lapor ({summary.sudahLaporCount})</option>
            <option value="belum_lapor">Belum Lapor ({belumLaporCount})</option>
            {summary.terlambatCount > 0 && (
              <option value="terlambat">Terlambat Lapor ({summary.terlambatCount})</option>
            )}
            <option value="anomali">Perlu Dicek ({summary.anomaliCount})</option>
            <option value="diedit">Pernah Diedit</option>
          </select>

          <select
            value={kelasFilter}
            onChange={(e) => setKelasFilter(e.target.value)}
            aria-label="Filter kelas atau kamar"
            className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
          >
            <option value="">Semua Kelas / Kamar</option>
            {(data?.kelasOptions || []).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 shrink-0">
          {error}
        </div>
      )}

      {/* Report List / Table */}
      {fullScreen ? (
        <PullToRefresh
          onRefresh={handlePullRefresh}
          disabled={!isOnline}
          scrollContainerRef={fullscreenListRef}
          className="flex-1 flex flex-col min-h-0 bg-white"
        >
          <div ref={fullscreenListRef} className="flex-1 overflow-y-auto bg-white pb-safe">
            {renderReportListBody()}
          </div>
        </PullToRefresh>
      ) : (
        <div className="flex-1 overflow-y-auto bg-white max-h-[420px] sm:max-h-[480px]">
          {renderReportListBody()}
        </div>
      )}
    </section>
  );

  return (
    <PullToRefresh onRefresh={handlePullRefresh} disabled={!isOnline || isExpanded}>
      <div className="space-y-4">
        {!isOnline && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <WifiOff className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
          <div>
            <span className="font-semibold">Sedang Offline — </span>
            Pembaruan laporan santri dijeda sementara dan akan diterima secara otomatis saat koneksi kembali online.
          </div>
        </div>
      )}

      {/* TOP PANEL: Phone-Style Swipeable Monthly Calendar */}
      <section
        aria-label="Kalender Bulanan Laporan"
        className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Bulan sebelumnya"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 active:scale-95"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div className="px-2 min-w-[138px] text-center">
              <div className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">
                {MONTH_NAMES_ID[viewMonth - 1]} {viewYear}
              </div>
              <div className="text-[10px] text-slate-400">
                Geser kiri / kanan untuk ganti bulan
              </div>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Bulan berikutnya"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 active:scale-95"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleJumpToday}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Hari Ini
            </button>
            <button
              type="button"
              onClick={onOpenTimeSettings}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>{isDaerahMode ? 'Mode Daerah' : 'Mode Pesantren'}</span>
            </button>
          </div>
        </div>

        {/* Swipeable Calendar Grid */}
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          className="p-3 sm:p-4 select-none touch-pan-y"
        >
          <div className="grid grid-cols-7 gap-1 mb-1.5">
            {WEEKDAY_LABELS.map((wd, idx) => (
              <div
                key={wd}
                className={`text-center text-[11px] font-semibold py-1 ${
                  idx === 0 ? 'text-red-500' : 'text-slate-500'
                }`}
              >
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cellDate, idx) => {
              if (!cellDate) {
                return <div key={`empty-${idx}`} className="min-h-[46px] sm:min-h-[52px]" />;
              }

              const dayNum = Number(cellDate.slice(8, 10));
              const isSelected = cellDate === tanggal;
              const isToday = cellDate === todayWib;
              const isSunday = idx % 7 === 0;
              const dayInfo = daySummaryMap.get(cellDate);
              const hasReports = Boolean(dayInfo && dayInfo.sudahLaporCount > 0);
              const hasAttention = Boolean(
                dayInfo && (dayInfo.anomaliCount > 0 || dayInfo.terlambatCount > 0)
              );

              return (
                <button
                  key={cellDate}
                  type="button"
                  onClick={() => setTanggal(cellDate)}
                  aria-label={`Pilih tanggal ${formatWibDate(cellDate)}`}
                  aria-pressed={isSelected}
                  className={`min-h-[46px] sm:min-h-[52px] flex flex-col items-center justify-center rounded-xl transition-all active:scale-95 ${
                    isSelected
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : isToday
                        ? 'border-2 border-emerald-500 bg-emerald-50/50 text-emerald-900 hover:bg-emerald-50'
                        : 'hover:bg-slate-100 text-slate-800'
                  }`}
                >
                  <span
                    className={`font-mono text-xs sm:text-sm font-semibold tabular-nums leading-none ${
                      !isSelected && isSunday && !isToday ? 'text-red-600' : ''
                    }`}
                  >
                    {dayNum}
                  </span>

                  <div className="mt-1 flex items-center gap-0.5 h-2.5">
                    {hasReports ? (
                      <>
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isSelected
                              ? 'bg-white'
                              : hasAttention
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                        />
                        <span
                          className={`hidden sm:inline font-mono text-[9px] leading-none tabular-nums ${
                            isSelected ? 'text-emerald-100' : 'text-slate-500'
                          }`}
                        >
                          {dayInfo?.sudahLaporCount}
                        </span>
                      </>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400 px-1">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Ada laporan
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> Ada catatan terlambat/cek
              </span>
            </div>
            {monthLoading && (
              <span className="inline-flex items-center gap-1 text-slate-400">
                <Loader2 className="h-3 w-3 animate-spin" /> Memuat bulan...
              </span>
            )}
          </div>
        </div>
      </section>

      {/* PANTAUAN SANTRI SEDANG HAID (Kontrol Penuh Ustadzah) */}
      {haidToast && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {haidToast}
          </span>
          <button
            type="button"
            onClick={() => setHaidToast(null)}
            aria-label="Tutup notifikasi"
            className="text-emerald-700 hover:text-emerald-900 p-1"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {activeHaidMonitorList.length > 0 && (
        <section
          aria-label="Pantauan Santri Sedang Haid"
          className="rounded-2xl border border-rose-200 bg-white overflow-hidden shadow-xs"
        >
          <button
            type="button"
            onClick={() => setHaidPanelExpanded((prev) => !prev)}
            className="w-full flex flex-wrap items-center justify-between gap-2 bg-rose-50/80 px-4 py-3 sm:px-5 text-left hover:bg-rose-50 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
                <Droplets className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-rose-950">
                    Pantauan Santri Sedang Haid
                  </h2>
                  <span className="rounded-md bg-rose-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
                    {activeHaidMonitorList.length} Santri
                  </span>
                  {activeHaidAlertCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 border border-amber-300 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                      <AlertTriangle className="h-3 w-3" />
                      {activeHaidAlertCount} Perlu Perhatian
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-rose-900/75 truncate">
                  Pantau durasi, cek peringatan fikih, tandai suci, atau batalkan jika tidak sesuai.
                </p>
              </div>
            </div>
            <span className="text-rose-700 shrink-0">
              {haidPanelExpanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          </button>

          {haidPanelExpanded && (
            <div className="divide-y divide-rose-100">
              {activeHaidMonitorList.map(({ santri, period, durationDays, alerts }) => {
                const hasDanger = alerts.some((a) => a.severity === 'danger');
                return (
                  <div
                    key={period.id}
                    className={`px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                      hasDanger ? 'bg-red-50/40' : alerts.length > 0 ? 'bg-amber-50/35' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedSantriForCard({
                              santri_id: santri.id,
                              nama_lengkap: santri.nama_lengkap,
                              kelas: santri.kelas,
                              kamar: santri.kamar,
                              kelas_kamar: santri.kelas_kamar,
                              log: snapshot.logsByKey[`${santri.id}:${tanggal}`] || null,
                            })
                          }
                          className="text-sm font-bold text-slate-900 hover:text-emerald-700 hover:underline underline-offset-2 text-left"
                        >
                          {santri.nama_lengkap}
                        </button>
                        <span className="text-[11px] text-slate-500">{santri.kelas_kamar}</span>
                        <span
                          className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                            durationDays > 15
                              ? 'bg-red-600 text-white'
                              : durationDays > 7
                                ? 'bg-amber-500 text-white'
                                : 'bg-rose-100 text-rose-800 border border-rose-200'
                          }`}
                        >
                          Hari ke-{durationDays}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600">
                        Mulai <strong>{formatWibDate(period.start_date)}</strong> sejak{' '}
                        <strong>{SHOLAT_LABEL_MAP[period.start_slot]}</strong>
                        {period.started_by_role === 'ustadzah' ? ' · Dicatat Ustadzah' : ''}
                      </p>

                      {period.note && (
                        <p className="text-xs text-slate-500 italic">Catatan: {period.note}</p>
                      )}

                      {alerts.length > 0 && (
                        <div className="flex flex-col gap-1 pt-1">
                          {alerts.map((al) => (
                            <div
                              key={al.code}
                              className={`inline-flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
                                al.severity === 'danger'
                                  ? 'bg-red-100 text-red-900 border border-red-200'
                                  : 'bg-amber-100 text-amber-950 border border-amber-200'
                              }`}
                            >
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                              <span>
                                <strong>{al.label}:</strong> {al.detail}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => openAdminEndHaidModal(period, santri.nama_lengkap)}
                        className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Tandai Suci
                      </button>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => openAdminCancelHaidModal(period, santri.nama_lengkap)}
                        className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Batalkan
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* BOTTOM PANEL: Selected Date Report (Split view or Full-Screen Modal) */}
      {!isExpanded && renderBottomReportPanel(false)}
      {isExpanded && renderBottomReportPanel(true)}

      {/* Modal Kontrol Ustadzah: Tandai Suci / Batalkan Mode Haid */}
      {haidActionModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => {
            if (!adminActionSubmitting) setHaidActionModal(null);
          }}
        >
          <form
            onSubmit={handleConfirmAdminHaidAction}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden pb-safe"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    haidActionModal.mode === 'end'
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-red-100 text-red-700'
                  }`}
                >
                  {haidActionModal.mode === 'end' ? (
                    <Sparkles className="h-4 w-4" />
                  ) : (
                    <Ban className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                    {haidActionModal.mode === 'end'
                      ? 'Tandai Santri Sudah Suci'
                      : 'Batalkan Mode Haid Santri'}
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    {haidActionModal.santriName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={adminActionSubmitting}
                onClick={() => setHaidActionModal(null)}
                aria-label="Tutup"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75dvh] overflow-y-auto">
              {adminActionError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{adminActionError}</span>
                </div>
              )}

              {haidActionModal.mode === 'end' ? (
                <>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Tanggal suci (WIB)
                    </label>
                    <input
                      type="date"
                      required
                      min={haidActionModal.period.start_date}
                      max={todayWib}
                      value={adminEndDate}
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        setAdminEndDate(nextDate);
                        if (
                          nextDate === haidActionModal.period.start_date &&
                          adminEndSlot !== 'after_all' &&
                          CHRONO_SLOT_INDEX[adminEndSlot] <
                            CHRONO_SLOT_INDEX[haidActionModal.period.start_slot]
                        ) {
                          setAdminEndSlot(haidActionModal.period.start_slot);
                        }
                      }}
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Mulai sholat kembali sejak waktu:
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {CHRONO_SHOLAT_ORDER.map((slotKey) => {
                        const disabledSameDay =
                          adminEndDate === haidActionModal.period.start_date &&
                          CHRONO_SLOT_INDEX[slotKey] <
                            CHRONO_SLOT_INDEX[haidActionModal.period.start_slot];
                        const active = adminEndSlot === slotKey;
                        return (
                          <button
                            key={slotKey}
                            type="button"
                            disabled={disabledSameDay}
                            onClick={() => setAdminEndSlot(slotKey)}
                            className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-semibold text-left transition-colors ${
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
                        onClick={() => setAdminEndSlot('after_all')}
                        className={`col-span-2 min-h-[40px] rounded-xl border px-3 py-2 text-xs font-semibold text-left transition-colors ${
                          adminEndSlot === 'after_all'
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Suci penuh di akhir hari (seluruh sholat tanggal tersebut tetap udzur)
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Catatan Ustadzah (opsional)
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={adminActionNote}
                      onChange={(e) => setAdminActionNote(e.target.value)}
                      placeholder="Contoh: Ditutup Ustadzah karena santri lupa klik suci"
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-3 text-xs text-red-900 leading-relaxed">
                    Membatalkan Mode Haid akan langsung mencabut status <strong>Udzur Haid</strong>{' '}
                    pada periode mulai <strong>{formatWibDate(haidActionModal.period.start_date)}</strong>.
                    Waktu sholat yang belum dilaporkan akan otomatis kembali dihitung normal.
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Alasan pembatalan
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={adminActionNote}
                      onChange={(e) => setAdminActionNote(e.target.value)}
                      placeholder="Contoh: Salah pencet / bukan udzur haid"
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:outline-none"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
              <button
                type="button"
                disabled={adminActionSubmitting}
                onClick={() => setHaidActionModal(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={adminActionSubmitting}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-2xs disabled:opacity-55 ${
                  haidActionModal.mode === 'end'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {adminActionSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {haidActionModal.mode === 'end' ? 'Konfirmasi Suci' : 'Ya, Batalkan Haid'}
              </button>
            </div>
          </form>
        </div>
      )}

      <SantriFullReportModal
        isOpen={selectedSantriForCard !== null}
        token={token}
        userId={userId}
        santriPreview={selectedSantriForCard}
        selectedDate={tanggal}
        isOnline={isOnline}
        onClose={() => setSelectedSantriForCard(null)}
      />
      </div>
    </PullToRefresh>
  );
};
