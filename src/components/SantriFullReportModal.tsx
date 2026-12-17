import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Download,
  Droplets,
  Loader2,
  PlusCircle,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { useMutabaahSync } from '../hooks/useMutabaahSync';
import {
  fetchSantriFullReport,
  formatWibDate,
} from '../lib/api';
import type { SantriFullReportResponse } from '../lib/api';
import { useBackHandler } from '../lib/backNavigation';
import {
  deliverPngExport,
  downloadSantriFullReportCardPng,
  downloadSantriOverallReportCardPng,
  isNativeCapacitorApp,
} from '../lib/pngCards';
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
} from '../types/ibadah';
import type {
  DailyLogRow,
  HaidEndSlot,
  HaidPeriodRow,
  PrayerLocationConfig,
  SholatKey,
} from '../types/ibadah';
import { PullToRefresh } from './PullToRefresh';

interface SantriFullReportModalProps {
  isOpen: boolean;
  token: string | null;
  userId: string;
  santriPreview: {
    santri_id: string;
    nama_lengkap: string;
    kelas: string;
    kamar: string;
    kelas_kamar: string;
    log?: DailyLogRow | null;
  } | null;
  selectedDate: string;
  isOnline: boolean;
  onClose: () => void;
}

type PeriodMode = 'today' | 'overall';

const REPORT_CACHE_TTL_MS = 5 * 60 * 1000;

function isReportCacheFresh(cachedAt?: string): boolean {
  if (!cachedAt) return false;
  const ts = new Date(cachedAt).getTime();
  if (Number.isNaN(ts)) return false;
  const age = Date.now() - ts;
  return age >= 0 && age < REPORT_CACHE_TTL_MS;
}

export const SantriFullReportModal: React.FC<SantriFullReportModalProps> = ({
  isOpen,
  token,
  userId,
  santriPreview,
  selectedDate,
  isOnline,
  onClose,
}) => {
  const {
    snapshot,
    getServerNowMs,
    adminStartSantriHaid,
    adminEndSantriHaid,
    adminCancelSantriHaid,
  } = useMutabaahSync();
  const [clockTickMs, setClockTickMs] = useState<number>(() => getServerNowMs());

  useEffect(() => {
    if (!isOpen) return;
    setClockTickMs(getServerNowMs());
    const id = window.setInterval(() => {
      setClockTickMs(getServerNowMs());
    }, 30_000);
    return () => window.clearInterval(id);
  }, [isOpen, getServerNowMs]);

  const adminLocation = snapshot.prayerLocation || DEFAULT_PRAYER_LOCATION;
  const isDaerahMode = getScheduleMode(adminLocation) === 'daerah';
  const adminClock = useMemo(
    () => getLocalClockForTzOffset(adminLocation.tz_offset_hours, clockTickMs),
    [adminLocation.tz_offset_hours, clockTickMs]
  );
  const todayWib = adminClock.tanggal || snapshot.tanggalWib;
  const currentWibMinutes = adminClock.totalMinutes;
  const sholatWindows = snapshot.sholatWindows;

  const [periodMode, setPeriodMode] = useState<PeriodMode>('today');
  const [report, setReport] = useState<SantriFullReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [haidFormMode, setHaidFormMode] = useState<'start' | 'end' | 'cancel' | null>(null);
  const [haidFormDate, setHaidFormDate] = useState(todayWib);
  const [haidFormStartSlot, setHaidFormStartSlot] = useState<SholatKey>('subuh');
  const [haidFormEndSlot, setHaidFormEndSlot] = useState<HaidEndSlot>('subuh');
  const [haidFormNote, setHaidFormNote] = useState('');
  const [haidFormBusy, setHaidFormBusy] = useState(false);
  const [haidFormError, setHaidFormError] = useState('');
  const [haidFormNotice, setHaidFormNotice] = useState('');

  const [pngPreview, setPngPreview] = useState<{
    dataUrl: string;
    blobUrl?: string;
    blob?: Blob;
    filename: string;
  } | null>(null);
  const [showPngPreview, setShowPngPreview] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState('');
  const [downloadError, setDownloadError] = useState('');

  useBackHandler(isOpen, onClose);
  useBackHandler(isOpen && showPngPreview, () => setShowPngPreview(false));

  const bodyScrollRef = useRef<HTMLDivElement | null>(null);

  const santriId = santriPreview?.santri_id || '';
  const cacheKey = santriId ? `mutabaah_admin_santri_full_${userId}_${santriId}` : '';

  const readCache = useCallback((): {
    data: SantriFullReportResponse;
    cachedAt?: string;
  } | null => {
    if (!cacheKey) return null;
    try {
      const raw = window.localStorage.getItem(cacheKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as
        | { data?: SantriFullReportResponse; cachedAt?: string }
        | SantriFullReportResponse;
      if ('data' in parsed && parsed.data && Array.isArray(parsed.data.logs)) {
        return { data: parsed.data, cachedAt: parsed.cachedAt };
      }
      if ('logs' in parsed && Array.isArray(parsed.logs)) {
        return { data: parsed };
      }
      return null;
    } catch {
      return null;
    }
  }, [cacheKey]);

  const loadReport = useCallback(
    async (force = false): Promise<SantriFullReportResponse | null> => {
      if (!santriId) return null;
      const cached = readCache();

      if (!navigator.onLine) {
        if (cached) {
          setReport(cached.data);
          setError('');
          setLoading(false);
          return cached.data;
        }
        setError('Sedang offline dan belum ada cache laporan untuk santri ini.');
        setLoading(false);
        return null;
      }

      if (!force && cached && isReportCacheFresh(cached.cachedAt)) {
        setReport(cached.data);
        setError('');
        setLoading(false);
        return cached.data;
      }

      setLoading(true);
      setError('');
      try {
        const res = await fetchSantriFullReport(token, santriId);
        setReport(res);
        if (cacheKey) {
          try {
            window.localStorage.setItem(
              cacheKey,
              JSON.stringify({ data: res, cachedAt: new Date().toISOString() })
            );
          } catch {
            // Ignore storage quota errors
          }
        }
        return res;
      } catch (err) {
        if (cached) {
          setReport(cached.data);
          return cached.data;
        }
        setError(err instanceof Error ? err.message : 'Gagal memuat rekap keseluruhan santri.');
        return null;
      } finally {
        setLoading(false);
      }
    },
    [santriId, token, cacheKey, readCache]
  );

  useEffect(() => {
    if (!isOpen || !santriId) return;
    setPeriodMode('today');
    setError('');
    setHaidFormMode(null);
    setHaidFormError('');
    setHaidFormNotice('');
    setShowPngPreview(false);
    setDownloadNotice('');
    setDownloadError('');
    setPngPreview((prev) => {
      if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
      return null;
    });
    const cached = readCache();
    setReport(cached?.data || null);
  }, [isOpen, santriId, selectedDate]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isOpen || !santriId) return;
    if (periodMode === 'overall' && !report && !loading) {
      void loadReport(false);
    }
  }, [isOpen, santriId, periodMode, report, loading, loadReport]);

  useEffect(() => {
    return () => {
      if (pngPreview?.blobUrl) {
        URL.revokeObjectURL(pngPreview.blobUrl);
      }
    };
  }, [pngPreview?.blobUrl]);

  const allLogs = useMemo(() => report?.logs || [], [report]);

  const santriHaidPeriods = useMemo<HaidPeriodRow[]>(() => {
    const byId = new Map<string, HaidPeriodRow>();
    for (const p of report?.haid_periods || []) {
      byId.set(p.id, p);
    }
    for (const p of snapshot.haidPeriods) {
      if (p.santri_id !== santriId) continue;
      const existing = byId.get(p.id);
      if (
        !existing ||
        new Date(p.updated_at || p.created_at).getTime() >=
          new Date(existing.updated_at || existing.created_at).getTime()
      ) {
        byId.set(p.id, p);
      }
    }
    return Array.from(byId.values()).sort((a, b) => {
      if (a.status === 'active' && b.status !== 'active') return -1;
      if (b.status === 'active' && a.status !== 'active') return 1;
      if (a.start_date !== b.start_date) return b.start_date.localeCompare(a.start_date);
      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    });
  }, [report?.haid_periods, snapshot.haidPeriods, santriId]);

  const activeHaid = useMemo(
    () => getActiveHaidPeriod(santriHaidPeriods),
    [santriHaidPeriods]
  );

  const activeHaidDays = useMemo(
    () => (activeHaid ? getHaidDurationDays(activeHaid, todayWib) : 0),
    [activeHaid, todayWib]
  );

  const activeHaidAlerts = useMemo(
    () =>
      activeHaid
        ? evaluateHaidAlerts(activeHaid, santriHaidPeriods, todayWib)
        : [],
    [activeHaid, santriHaidPeriods, todayWib]
  );

  const dailyLog = useMemo<DailyLogRow | null>(() => {
    const fromAll = allLogs.find((l) => l.tanggal === selectedDate);
    if (fromAll) return fromAll;
    if (santriPreview?.log && santriPreview.log.tanggal === selectedDate) {
      return santriPreview.log;
    }
    return null;
  }, [allLogs, selectedDate, santriPreview?.log]);

  const latestSantriRecordedLoc = useMemo<PrayerLocationConfig | null>(() => {
    if (!isDaerahMode) return null;
    const fromDaily = extractLocationFromLog(dailyLog, adminLocation.minute_offset);
    if (fromDaily) return fromDaily;
    for (const l of allLogs) {
      const loc = extractLocationFromLog(l, adminLocation.minute_offset);
      if (loc) return loc;
    }
    for (const l of Object.values(snapshot.logsByKey)) {
      if (l.santri_id !== santriId) continue;
      const loc = extractLocationFromLog(l, adminLocation.minute_offset);
      if (loc) return loc;
    }
    return null;
  }, [isDaerahMode, dailyLog, allLogs, snapshot.logsByKey, santriId, adminLocation.minute_offset]);

  const dailyEvalLoc = isDaerahMode ? latestSantriRecordedLoc || adminLocation : adminLocation;
  const dailyEvalClock = useMemo(
    () => getLocalClockForTzOffset(dailyEvalLoc.tz_offset_hours, clockTickMs),
    [dailyEvalLoc.tz_offset_hours, clockTickMs]
  );
  const dailyEvalWindows = useMemo(
    () => computeAutoSholatWindowsForDate(selectedDate, dailyEvalLoc).windows,
    [selectedDate, dailyEvalLoc]
  );
  const dailyEvalToday = dailyEvalClock.tanggal;
  const dailyEvalMinutes = dailyEvalClock.totalMinutes;
  const dailyTzLabel = formatTzLabel(dailyEvalLoc.tz_offset_hours);

  const locationAnomalyFlags = useMemo(
    () =>
      (dailyLog?.anomaly_flags || []).filter((f) => f.includes('Perubahan Lokasi')),
    [dailyLog?.anomaly_flags]
  );

  const haidTodayCount = useMemo(
    () =>
      SHOLAT_LIST.filter(
        (slot) =>
          getSlotWindowState({
            slotKey: slot.key,
            tanggal: selectedDate,
            todayWib: dailyEvalToday,
            currentWibMinutes: dailyEvalMinutes,
            windows: dailyEvalWindows,
            entry: dailyLog?.sholat_data?.[slot.key] || null,
            haidPeriods: santriHaidPeriods,
          }) === 'haid'
      ).length,
    [selectedDate, dailyEvalToday, dailyEvalMinutes, dailyEvalWindows, dailyLog?.sholat_data, santriHaidPeriods]
  );

  const missedToday = useMemo(
    () =>
      getMissedPunishedSlots({
        tanggal: selectedDate,
        todayWib: dailyEvalToday,
        currentWibMinutes: dailyEvalMinutes,
        windows: dailyEvalWindows,
        sholatData: dailyLog?.sholat_data,
        haidPeriods: santriHaidPeriods,
      }),
    [selectedDate, dailyEvalToday, dailyEvalMinutes, dailyEvalWindows, dailyLog?.sholat_data, santriHaidPeriods]
  );

  const overallStats = useMemo(() => {
    let totalJamaah = 0;
    let totalMunfarid = 0;
    let totalHaid = 0;
    let totalOnTime = 0;
    let totalLate = 0;
    let totalMissed = 0;

    const perSlot = new Map<
      string,
      {
        jamaah: number;
        munfarid: number;
        haid: number;
        onTime: number;
        late: number;
        missed: number;
      }
    >();
    for (const s of SHOLAT_LIST) {
      perSlot.set(s.key, { jamaah: 0, munfarid: 0, haid: 0, onTime: 0, late: 0, missed: 0 });
    }

    for (const log of allLogs) {
      const logLoc = isDaerahMode
        ? extractLocationFromLog(log, adminLocation.minute_offset) ||
          latestSantriRecordedLoc ||
          adminLocation
        : adminLocation;
      const logClock = getLocalClockForTzOffset(logLoc.tz_offset_hours, clockTickMs);
      const logWindows = computeAutoSholatWindowsForDate(log.tanggal, logLoc).windows;

      for (const s of SHOLAT_LIST) {
        const entry = log.sholat_data?.[s.key];
        const st = perSlot.get(s.key)!;
        if (!entry) {
          const slotState = getSlotWindowState({
            slotKey: s.key,
            tanggal: log.tanggal,
            todayWib: logClock.tanggal,
            currentWibMinutes: logClock.totalMinutes,
            windows: logWindows,
            entry: null,
            haidPeriods: santriHaidPeriods,
          });
          if (slotState === 'haid') {
            totalHaid += 1;
            st.haid += 1;
          } else if (slotState === 'missed_punished') {
            totalMissed += 1;
            st.missed += 1;
          }
          continue;
        }
        if (entry.status === 'Jamaah') {
          totalJamaah += 1;
          st.jamaah += 1;
        } else {
          totalMunfarid += 1;
          st.munfarid += 1;
        }
        if (entry.is_late_report) {
          totalLate += 1;
          st.late += 1;
        } else {
          totalOnTime += 1;
          st.onTime += 1;
        }
      }
    }

    return {
      totalDays: allLogs.length,
      totalJamaah,
      totalMunfarid,
      totalHaid,
      totalOnTime,
      totalLate,
      totalMissed,
      perSlot,
    };
  }, [allLogs, isDaerahMode, adminLocation, latestSantriRecordedLoc, clockTickMs, santriHaidPeriods]);

  const handleModalPullRefresh = useCallback(async () => {
    if (!isOnline) return;
    await loadReport(true);
  }, [isOnline, loadReport]);

  if (!isOpen || !santriPreview) return null;

  const activeSantri = report?.santri || {
    id: santriPreview.santri_id,
    nama_lengkap: santriPreview.nama_lengkap,
    kelas: santriPreview.kelas,
    kamar: santriPreview.kamar,
    kelas_kamar: santriPreview.kelas_kamar,
    is_active: true,
    last_login_at: null,
    created_at: '',
  };

  const kelasSubtitle =
    activeSantri.kelas || activeSantri.kamar
      ? `${activeSantri.kelas ? `Kelas ${activeSantri.kelas}` : ''}${
          activeSantri.kelas && activeSantri.kamar ? ' · ' : ''
        }${activeSantri.kamar ? `Kamar ${activeSantri.kamar}` : ''}`
      : activeSantri.kelas_kamar;

  const runPngDelivery = async (
    result: ReturnType<typeof downloadSantriFullReportCardPng>,
    shareTitle: string
  ) => {
    const outcome = await deliverPngExport(result, shareTitle);

    if (!outcome.ok || !outcome.dataUrl) {
      setDownloadError(outcome.error || 'Gagal membuat gambar laporan.');
      return;
    }

    setPngPreview((prev) => {
      if (prev?.blobUrl && prev.blobUrl !== outcome.blobUrl) {
        URL.revokeObjectURL(prev.blobUrl);
      }
      return {
        dataUrl: outcome.dataUrl!,
        blobUrl: outcome.blobUrl,
        blob: outcome.blob,
        filename: outcome.filename,
      };
    });

    if (outcome.isNative) {
      if (outcome.nativeSavedOrShared) {
        setDownloadNotice('Laporan PNG siap disimpan atau dibagikan.');
      } else if (outcome.cancelled) {
        setDownloadNotice('Laporan PNG selesai dibuat.');
      } else {
        if (outcome.error) setDownloadError(outcome.error);
        setShowPngPreview(true);
      }
      return;
    }

    if (outcome.isEmbeddedFrame) {
      setShowPngPreview(true);
      setDownloadNotice('Laporan PNG siap disimpan.');
    } else {
      setDownloadNotice('Laporan PNG berhasil diunduh.');
    }
  };

  const handleDownloadReport = async () => {
    setDownloadError('');
    setDownloadNotice('');
    setExporting(true);
    try {
      const nowLabel =
        new Intl.DateTimeFormat('id-ID', {
          timeZone: 'Asia/Jakarta',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(new Date()) + ' WIB';

      if (periodMode === 'today') {
        const result = downloadSantriFullReportCardPng({
          santri: activeSantri,
          printedAtLabel: nowLabel,
          focusDate: selectedDate,
          focusedLog: dailyLog,
          sholatWindows: dailyEvalWindows,
          todayWib: dailyEvalToday,
          currentWibMinutes: dailyEvalMinutes,
          haidPeriods: santriHaidPeriods,
        });

        await runPngDelivery(
          result,
          `Laporan ${activeSantri.nama_lengkap} (${formatWibDate(selectedDate)})`
        );
        return;
      }

      let targetReport = report;
      if (!targetReport) {
        targetReport = await loadReport(true);
        if (!targetReport) {
          setDownloadError('Gagal memuat data keseluruhan. Periksa koneksi internet.');
          return;
        }
      }

      const sourceLogs = targetReport.logs || [];
      const santriForExport = targetReport.santri || activeSantri;
      const periodLabel = `Keseluruhan (${sourceLogs.length} Hari)`;
      const exportHaidPeriods = targetReport.haid_periods?.length
        ? targetReport.haid_periods
        : santriHaidPeriods;

      const result = downloadSantriOverallReportCardPng({
        santri: santriForExport,
        logs: sourceLogs,
        periodLabel,
        periodSlug: 'keseluruhan',
        printedAtLabel: nowLabel,
        sholatWindows,
        todayWib,
        currentWibMinutes,
        haidPeriods: exportHaidPeriods,
      });

      await runPngDelivery(
        result,
        `Laporan Keseluruhan ${santriForExport.nama_lengkap}`
      );
    } finally {
      setExporting(false);
    }
  };

  const openModalHaidForm = (mode: 'start' | 'end' | 'cancel') => {
    const suggested = getSuggestedStartSlotForWibMinutes(currentWibMinutes, sholatWindows);
    setHaidFormError('');
    setHaidFormNotice('');
    if (mode === 'start') {
      const defDate = selectedDate <= todayWib ? selectedDate : todayWib;
      setHaidFormDate(defDate);
      setHaidFormStartSlot(suggested);
      setHaidFormNote('');
    } else if (mode === 'end' && activeHaid) {
      const defDate = todayWib >= activeHaid.start_date ? todayWib : activeHaid.start_date;
      setHaidFormDate(defDate);
      if (
        defDate === activeHaid.start_date &&
        CHRONO_SLOT_INDEX[suggested] < CHRONO_SLOT_INDEX[activeHaid.start_slot]
      ) {
        setHaidFormEndSlot(activeHaid.start_slot);
      } else {
        setHaidFormEndSlot(suggested);
      }
      setHaidFormNote(activeHaid.note || '');
    } else {
      setHaidFormNote('');
    }
    setHaidFormMode(mode);
  };

  const handleSubmitModalHaidForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!haidFormMode) return;
    setHaidFormError('');
    setHaidFormBusy(true);
    try {
      if (haidFormMode === 'start') {
        const res = await adminStartSantriHaid({
          santri_id: santriId,
          start_date: haidFormDate,
          start_slot: haidFormStartSlot,
          note: haidFormNote.trim() || undefined,
        });
        if (!res.ok) {
          setHaidFormError(res.error || 'Gagal mencatat periode haid.');
          return;
        }
        setHaidFormNotice('Mode Haid berhasil dicatat oleh Ustadzah.');
      } else if (haidFormMode === 'end' && activeHaid) {
        const res = await adminEndSantriHaid(activeHaid.id, {
          end_date: haidFormDate,
          end_slot: haidFormEndSlot,
          note: haidFormNote.trim() || undefined,
        });
        if (!res.ok) {
          setHaidFormError(res.error || 'Gagal menandai sudah suci.');
          return;
        }
        setHaidFormNotice('Santri berhasil ditandai Sudah Suci.');
      } else if (haidFormMode === 'cancel' && activeHaid) {
        const res = await adminCancelSantriHaid(activeHaid.id, {
          cancel_reason: haidFormNote.trim() || 'Dibatalkan oleh Ustadzah',
        });
        if (!res.ok) {
          setHaidFormError(res.error || 'Gagal membatalkan periode haid.');
          return;
        }
        setHaidFormNotice('Periode Haid dibatalkan oleh Ustadzah.');
      }
      setHaidFormMode(null);
      if (report) {
        void loadReport(true);
      }
    } finally {
      setHaidFormBusy(false);
    }
  };

  const handleSharePng = async () => {
    if (!pngPreview) return;
    if (isNativeCapacitorApp()) {
      const outcome = await deliverPngExport(
        {
          ok: true,
          filename: pngPreview.filename,
          dataUrl: pngPreview.dataUrl,
          blobUrl: pngPreview.blobUrl,
          blob: pngPreview.blob,
        },
        `Laporan ${activeSantri.nama_lengkap}`
      );
      if (outcome.nativeSavedOrShared) {
        setDownloadNotice('Laporan PNG berhasil dibagikan / disimpan.');
      } else if (outcome.error) {
        setDownloadError(outcome.error);
      }
      return;
    }

    if (pngPreview.blob && typeof navigator.share === 'function') {
      try {
        const file = new File([pngPreview.blob], pngPreview.filename, { type: 'image/png' });
        await navigator.share({
          files: [file],
          title: `Laporan ${activeSantri.nama_lengkap}`,
        });
      } catch {
        // User cancelled share
      }
    }
  };

  const dailyFilledCount = dailyLog ? Object.keys(dailyLog.sholat_data || {}).length : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Laporan sholat ${activeSantri.nama_lengkap}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-safe-modal sm:p-4"
    >
      <div className="flex max-h-full sm:max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Compact Header */}
        <div className="flex items-start justify-between gap-3 bg-emerald-600 px-4 py-3.5 sm:px-5 text-white shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-white truncate">
              {activeSantri.nama_lengkap}
            </h2>
            <p className="mt-0.5 text-xs text-emerald-50 truncate">{kelasSubtitle}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup laporan"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25 transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Simple Periode Filter */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2.5 sm:px-5 shrink-0">
          <label htmlFor="santri-report-period" className="text-xs font-semibold text-slate-700">
            Periode
          </label>
          <select
            id="santri-report-period"
            value={periodMode}
            onChange={(e) => setPeriodMode(e.target.value as PeriodMode)}
            className="min-h-[40px] min-w-[160px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
          >
            <option value="today">Hari Ini</option>
            <option value="overall">Keseluruhan</option>
          </select>
        </div>

        {/* Body */}
        <div ref={bodyScrollRef} className="flex-1 overflow-y-auto">
          <PullToRefresh
            scrollContainerRef={bodyScrollRef}
            onRefresh={handleModalPullRefresh}
            disabled={!isOnline}
            className="p-4 sm:p-5 space-y-3 text-xs"
          >
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                {error}
              </div>
            )}

            {haidFormNotice && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-900">
                {haidFormNotice}
              </div>
            )}

            {/* Status & Kontrol Haid Ustadzah */}
            <div
              className={`rounded-xl border p-3 space-y-2.5 ${
                activeHaid
                  ? 'border-rose-200 bg-rose-50/75'
                  : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Droplets
                    className={`h-4 w-4 shrink-0 ${
                      activeHaid ? 'text-rose-600' : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0">
                    {activeHaid ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-rose-950">Sedang Mode Haid</span>
                        <span className="rounded bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                          Hari ke-{activeHaidDays}
                        </span>
                      </div>
                    ) : (
                      <span className="font-semibold text-slate-700">
                        Tidak sedang udzur haid
                      </span>
                    )}
                    {activeHaid && (
                      <p className="text-[11px] text-rose-900/80">
                        Mulai {formatWibDate(activeHaid.start_date)} ({SHOLAT_LABEL_MAP[activeHaid.start_slot]})
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {activeHaid ? (
                    <>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => openModalHaidForm('end')}
                        className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Sparkles className="h-3 w-3" />
                        Tandai Suci
                      </button>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => openModalHaidForm('cancel')}
                        className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                      >
                        <Ban className="h-3 w-3" />
                        Batalkan
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => openModalHaidForm('start')}
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <PlusCircle className="h-3.5 w-3.5" />
                      Catat Haid
                    </button>
                  )}
                </div>
              </div>

              {activeHaid && activeHaidAlerts.length > 0 && (
                <div className="space-y-1">
                  {activeHaidAlerts.map((al) => (
                    <div
                      key={al.code}
                      className={`flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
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

              {haidFormMode && (
                <form
                  onSubmit={handleSubmitModalHaidForm}
                  className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {haidFormMode === 'start'
                        ? 'Catat Mulai Haid (Ustadzah)'
                        : haidFormMode === 'end'
                          ? 'Tandai Santri Sudah Suci'
                          : 'Batalkan Periode Haid'}
                    </span>
                    <button
                      type="button"
                      disabled={haidFormBusy}
                      onClick={() => setHaidFormMode(null)}
                      className="text-slate-400 hover:text-slate-700 p-1"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {haidFormError && (
                    <p className="rounded-lg bg-red-50 border border-red-200 px-2.5 py-1.5 text-[11px] font-medium text-red-700">
                      {haidFormError}
                    </p>
                  )}

                  {haidFormMode === 'start' && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span className="block text-[11px] font-semibold text-slate-600">
                            Tanggal Mulai (WIB)
                          </span>
                          <input
                            type="date"
                            required
                            max={todayWib}
                            value={haidFormDate}
                            onChange={(e) => setHaidFormDate(e.target.value)}
                            className="w-full min-h-[36px] rounded-lg border border-slate-200 px-2.5 text-xs"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="block text-[11px] font-semibold text-slate-600">
                            Sejak Waktu Sholat
                          </span>
                          <select
                            value={haidFormStartSlot}
                            onChange={(e) => setHaidFormStartSlot(e.target.value as SholatKey)}
                            className="w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                          >
                            {CHRONO_SHOLAT_ORDER.map((k) => (
                              <option key={k} value={k}>
                                {SHOLAT_LABEL_MAP[k]}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <input
                        type="text"
                        maxLength={240}
                        value={haidFormNote}
                        onChange={(e) => setHaidFormNote(e.target.value)}
                        placeholder="Catatan (opsional)"
                        className="w-full min-h-[36px] rounded-lg border border-slate-200 px-2.5 text-xs"
                      />
                    </>
                  )}

                  {haidFormMode === 'end' && activeHaid && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span className="block text-[11px] font-semibold text-slate-600">
                            Tanggal Suci (WIB)
                          </span>
                          <input
                            type="date"
                            required
                            min={activeHaid.start_date}
                            max={todayWib}
                            value={haidFormDate}
                            onChange={(e) => {
                              const nextD = e.target.value;
                              setHaidFormDate(nextD);
                              if (
                                nextD === activeHaid.start_date &&
                                haidFormEndSlot !== 'after_all' &&
                                CHRONO_SLOT_INDEX[haidFormEndSlot] <
                                  CHRONO_SLOT_INDEX[activeHaid.start_slot]
                              ) {
                                setHaidFormEndSlot(activeHaid.start_slot);
                              }
                            }}
                            className="w-full min-h-[36px] rounded-lg border border-slate-200 px-2.5 text-xs"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="block text-[11px] font-semibold text-slate-600">
                            Sholat Kembali Mulai
                          </span>
                          <select
                            value={haidFormEndSlot}
                            onChange={(e) => setHaidFormEndSlot(e.target.value as HaidEndSlot)}
                            className="w-full min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                          >
                            {CHRONO_SHOLAT_ORDER.map((k) => {
                              const disabledSameDay =
                                haidFormDate === activeHaid.start_date &&
                                CHRONO_SLOT_INDEX[k] < CHRONO_SLOT_INDEX[activeHaid.start_slot];
                              return (
                                <option key={k} value={k} disabled={disabledSameDay}>
                                  {SHOLAT_LABEL_MAP[k]}
                                </option>
                              );
                            })}
                            <option value="after_all">
                              Besok (semua sholat hari itu masih udzur)
                            </option>
                          </select>
                        </label>
                      </div>
                      <input
                        type="text"
                        maxLength={240}
                        value={haidFormNote}
                        onChange={(e) => setHaidFormNote(e.target.value)}
                        placeholder="Catatan (opsional)"
                        className="w-full min-h-[36px] rounded-lg border border-slate-200 px-2.5 text-xs"
                      />
                    </>
                  )}

                  {haidFormMode === 'cancel' && (
                    <input
                      type="text"
                      maxLength={240}
                      value={haidFormNote}
                      onChange={(e) => setHaidFormNote(e.target.value)}
                      placeholder="Alasan pembatalan (mis. salah pencet)"
                      className="w-full min-h-[36px] rounded-lg border border-slate-200 px-2.5 text-xs"
                    />
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={haidFormBusy}
                      onClick={() => setHaidFormMode(null)}
                      className="min-h-[34px] rounded-lg border border-slate-200 px-3 text-[11px] font-semibold text-slate-600"
                    >
                      Tutup
                    </button>
                    <button
                      type="submit"
                      disabled={haidFormBusy}
                      className={`min-h-[34px] inline-flex items-center gap-1 rounded-lg px-3 text-[11px] font-semibold text-white disabled:opacity-50 ${
                        haidFormMode === 'cancel'
                          ? 'bg-red-600 hover:bg-red-700'
                          : haidFormMode === 'start'
                            ? 'bg-rose-600 hover:bg-rose-700'
                            : 'bg-emerald-600 hover:bg-emerald-700'
                      }`}
                    >
                      {haidFormBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                      Simpan
                    </button>
                  </div>
                </form>
              )}
            </div>

            {periodMode === 'today' ? (
              <div className="space-y-2.5">
                {locationAnomalyFlags.length > 0 && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-950">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                    <div>{locationAnomalyFlags.join(' · ')}</div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                  <span>
                    {formatWibDate(selectedDate)}
                    {isDaerahMode && (
                      <span className="text-slate-600 font-medium">
                        {' · '}
                        {dailyEvalLoc.city_name} ({dailyTzLabel})
                      </span>
                    )}
                  </span>
                  <span>
                    <span className="font-semibold text-slate-800">
                      {dailyFilledCount}/{SHOLAT_LIST.length}
                    </span>{' '}
                    melapor
                    {haidTodayCount > 0 && (
                      <span className="text-rose-700 font-semibold">
                        {' '}
                        · {haidTodayCount} udzur haid
                      </span>
                    )}
                    {missedToday.length > 0 && (
                      <span className="text-red-600 font-semibold">
                        {' '}
                        · {missedToday.length} tidak melapor
                      </span>
                    )}
                  </span>
                </div>

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                  {SHOLAT_LIST.map((slot) => {
                    const entry = dailyLog?.sholat_data?.[slot.key];
                    const slotState = getSlotWindowState({
                      slotKey: slot.key,
                      tanggal: selectedDate,
                      todayWib: dailyEvalToday,
                      currentWibMinutes: dailyEvalMinutes,
                      windows: dailyEvalWindows,
                      entry: entry || null,
                      haidPeriods: santriHaidPeriods,
                    });

                    return (
                      <div
                        key={slot.key}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <span className="font-semibold text-slate-900">{slot.label}</span>
                        {entry ? (
                          <div className="text-right tabular-nums">
                            <span
                              className={`font-semibold ${
                                entry.status === 'Jamaah' ? 'text-emerald-700' : 'text-slate-800'
                              }`}
                            >
                              {entry.status}
                            </span>
                            <span className="text-slate-300 mx-1.5">·</span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {formatTimeForTzOffset(
                                entry.reported_at,
                                entry.tz_offset_hours ?? dailyEvalLoc.tz_offset_hours
                              )}
                            </span>
                          </div>
                        ) : slotState === 'haid' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                            <Droplets className="h-3.5 w-3.5" />
                            Udzur Haid
                          </span>
                        ) : slotState === 'missed_punished' ? (
                          <span className="font-semibold text-red-600">Tidak Melapor</span>
                        ) : (
                          <span className="text-slate-400">
                            {slotState === 'open' ? 'Sedang Dibuka' : 'Belum Waktunya'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : loading && !report ? (
              <div className="flex flex-col items-center justify-center py-10 text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                <p className="mt-2 text-xs">Memuat rekap keseluruhan...</p>
              </div>
            ) : !report ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center space-y-3">
                <p className="text-xs text-slate-600">Data rekap keseluruhan belum tersedia.</p>
                <button
                  type="button"
                  onClick={() => void loadReport(true)}
                  disabled={!isOnline || loading}
                  className="min-h-[40px] inline-flex items-center justify-center rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Muat Ulang
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                  <span>Rekap Keseluruhan</span>
                  <span className="font-semibold text-slate-700">{overallStats.totalDays} Hari</span>
                </div>

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
                  {SHOLAT_LIST.map((slot) => {
                    const st = overallStats.perSlot.get(slot.key)!;
                    return (
                      <div
                        key={slot.key}
                        className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3.5 py-2.5"
                      >
                        <span className="font-semibold text-slate-900">{slot.label}</span>
                        <div className="text-right tabular-nums text-[11.5px] leading-snug">
                          <span className="font-semibold text-emerald-700">{st.jamaah}</span>{' '}
                          <span className="text-slate-600">Jamaah</span>
                          <span className="text-slate-300 mx-1">/</span>
                          <span className="font-semibold text-slate-800">{st.munfarid}</span>{' '}
                          <span className="text-slate-600">Munfarid</span>
                          {st.haid > 0 && (
                            <>
                              <span className="text-slate-300 mx-1">/</span>
                              <span className="font-semibold text-rose-700">{st.haid} Haid</span>
                            </>
                          )}
                          <span className="text-slate-400 mx-1.5">-</span>
                          <span className="font-semibold text-emerald-700">{st.onTime}</span>{' '}
                          <span className="text-slate-600">Tepat Waktu</span>
                          <span className="text-slate-300 mx-1">/</span>
                          <span
                            className={`font-semibold ${
                              st.missed > 0 ? 'text-red-600' : 'text-slate-600'
                            }`}
                          >
                            {st.missed} Tidak Melapor
                          </span>
                          {st.late > 0 && (
                            <span className="text-amber-700 font-medium"> ({st.late} Telat)</span>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Total Keseluruhan */}
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 bg-slate-50 px-3.5 py-3 border-t border-slate-200">
                    <span className="font-bold text-slate-900">Jumlah Keseluruhan</span>
                    <div className="text-right tabular-nums text-[11.5px] font-semibold leading-snug">
                      <span className="text-emerald-700">{overallStats.totalJamaah} Jamaah</span>
                      <span className="text-slate-300 mx-1">/</span>
                      <span className="text-slate-800">{overallStats.totalMunfarid} Munfarid</span>
                      {overallStats.totalHaid > 0 && (
                        <>
                          <span className="text-slate-300 mx-1">/</span>
                          <span className="text-rose-700">{overallStats.totalHaid} Haid</span>
                        </>
                      )}
                      <span className="text-slate-400 mx-1.5">-</span>
                      <span className="text-emerald-700">{overallStats.totalOnTime} Tepat Waktu</span>
                      <span className="text-slate-300 mx-1">/</span>
                      <span
                        className={
                          overallStats.totalMissed > 0 ? 'text-red-600' : 'text-slate-700'
                        }
                      >
                        {overallStats.totalMissed} Tidak Melapor
                      </span>
                      {overallStats.totalLate > 0 && (
                        <span className="text-amber-700"> ({overallStats.totalLate} Telat)</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Riwayat Siklus Haid Santri */}
                {santriHaidPeriods.length > 0 && (
                  <div className="rounded-xl border border-rose-200/80 bg-white overflow-hidden">
                    <div className="flex items-center justify-between gap-2 border-b border-rose-100 bg-rose-50/70 px-3.5 py-2">
                      <span className="font-bold text-rose-950 flex items-center gap-1.5">
                        <Droplets className="h-3.5 w-3.5 text-rose-600" />
                        Riwayat Siklus Haid
                      </span>
                      <span className="font-mono text-[11px] text-rose-800 tabular-nums">
                        {santriHaidPeriods.length} catatan
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {santriHaidPeriods.slice(0, 12).map((p) => {
                        const days = getHaidDurationDays(p, todayWib);
                        const pAlerts = evaluateHaidAlerts(p, santriHaidPeriods, todayWib);
                        return (
                          <div key={p.id} className="px-3.5 py-2.5 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-semibold text-slate-900">
                                {formatWibDate(p.start_date)}
                                {p.end_date && p.end_date !== p.start_date
                                  ? ` – ${formatWibDate(p.end_date)}`
                                  : ''}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  p.status === 'active'
                                    ? 'bg-rose-100 text-rose-800'
                                    : p.status === 'completed'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {p.status === 'active'
                                  ? `Aktif · Hari ke-${days}`
                                  : p.status === 'completed'
                                    ? `Selesai (${days} hari)`
                                    : 'Dibatalkan'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600">
                              Mulai {SHOLAT_LABEL_MAP[p.start_slot]}
                              {p.status === 'completed' && p.end_slot
                                ? p.end_slot === 'after_all'
                                  ? ' · Suci penuh akhir hari'
                                  : ` · Sholat lagi sejak ${SHOLAT_LABEL_MAP[p.end_slot]}`
                                : ''}
                            </p>
                            {p.note && (
                              <p className="text-[11px] text-slate-500 italic">Catatan: {p.note}</p>
                            )}
                            {p.status === 'cancelled' && p.cancel_reason && (
                              <p className="text-[11px] font-medium text-red-700">
                                Dibatalkan: {p.cancel_reason}
                              </p>
                            )}
                            {pAlerts.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {pAlerts.map((a) => (
                                  <span
                                    key={a.code}
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                      a.severity === 'danger'
                                        ? 'bg-red-100 text-red-800'
                                        : 'bg-amber-100 text-amber-900'
                                    }`}
                                  >
                                    {a.label}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </PullToRefresh>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 bg-white px-4 py-3 sm:px-5 space-y-2 shrink-0">
          {(downloadError || downloadNotice) && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px] font-medium ${
                downloadError
                  ? 'bg-red-50 text-red-800 border border-red-200'
                  : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              }`}
            >
              <span>{downloadError || downloadNotice}</span>
              {pngPreview && !downloadError && (
                <button
                  type="button"
                  onClick={() => setShowPngPreview(true)}
                  className="font-semibold text-emerald-700 underline hover:text-emerald-900 shrink-0"
                >
                  Lihat / Simpan
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleDownloadReport()}
            disabled={
              exporting || (periodMode === 'overall' && loading && !report)
            }
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
          >
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>{exporting ? 'Menyiapkan...' : 'Unduh Laporan'}</span>
          </button>
        </div>
      </div>

      {showPngPreview && pngPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau Laporan PNG"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-safe-modal sm:p-5"
        >
          <div className="flex max-h-full sm:max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  Laporan Siap Disimpan
                </h3>
                <p className="text-[11px] text-slate-500 truncate">{pngPreview.filename}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPngPreview(false)}
                aria-label="Tutup pratinjau PNG"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto bg-slate-100 p-3 sm:p-4 flex justify-center items-start">
              <img
                src={pngPreview.dataUrl}
                alt={`Laporan sholat ${activeSantri.nama_lengkap}`}
                className="max-w-full h-auto rounded-lg border border-slate-200 shadow-sm bg-white"
              />
            </div>

            <div className="border-t border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-end gap-2">
              {(isNativeCapacitorApp() ||
                (typeof navigator !== 'undefined' && typeof navigator.share === 'function')) && (
                <button
                  type="button"
                  onClick={() => void handleSharePng()}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Bagikan / Simpan</span>
                </button>
              )}
              {!isNativeCapacitorApp() && (
                <a
                  href={pngPreview.blobUrl || pngPreview.dataUrl}
                  download={pngPreview.filename}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Unduh PNG</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
