import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileEdit,
  Loader2,
  Share2,
  User,
  X,
} from 'lucide-react';
import {
  fetchLogAuditHistory,
  fetchSantriFullReport,
  formatWibDate,
  formatWibTime,
} from '../lib/api';
import type { SantriFullReportResponse } from '../lib/api';
import { useBackHandler } from '../lib/backNavigation';
import {
  deliverPngExport,
  downloadSantriFullReportCardPng,
  downloadSantriOverallReportCardPng,
  isNativeCapacitorApp,
} from '../lib/pngCards';
import { SHOLAT_LIST } from '../types/ibadah';
import type { AuditHistoryItem, DailyLogRow } from '../types/ibadah';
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

const REPORT_CACHE_TTL_MS = 5 * 60 * 1000;

function isReportCacheFresh(cachedAt?: string): boolean {
  if (!cachedAt) return false;
  const ts = new Date(cachedAt).getTime();
  if (Number.isNaN(ts)) return false;
  const age = Date.now() - ts;
  return age >= 0 && age < REPORT_CACHE_TTL_MS;
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return ym;
  return `${MONTH_NAMES_ID[m - 1]} ${y}`;
}

function formatShortTimeWib(iso?: string | null): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return '';
  }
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
  useBackHandler(isOpen, () => {
    if (showPngPreview) {
      setShowPngPreview(false);
      return;
    }
    onClose();
  });

  const [report, setReport] = useState<SantriFullReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [periodFilter, setPeriodFilter] = useState<string>('all');
  const [activeFocusDate, setActiveFocusDate] = useState<string>(selectedDate);

  const [auditItems, setAuditItems] = useState<AuditHistoryItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');

  const [pngPreview, setPngPreview] = useState<{
    dataUrl: string;
    blobUrl?: string;
    blob?: Blob;
    filename: string;
  } | null>(null);
  const [showPngPreview, setShowPngPreview] = useState(false);
  const [exportingMode, setExportingMode] = useState<'daily' | 'overall' | null>(null);
  const [downloadNotice, setDownloadNotice] = useState('');
  const [downloadError, setDownloadError] = useState('');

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
        setError(err instanceof Error ? err.message : 'Gagal memuat laporan lengkap santri.');
        return null;
      } finally {
        setLoading(false);
      }
    },
    [santriId, token, cacheKey, readCache]
  );

  useEffect(() => {
    if (!isOpen || !santriId) return;
    setPeriodFilter('all');
    setActiveFocusDate(selectedDate);
    setAuditItems([]);
    setAuditError('');
    setError('');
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
    return () => {
      if (pngPreview?.blobUrl) {
        URL.revokeObjectURL(pngPreview.blobUrl);
      }
    };
  }, [pngPreview?.blobUrl]);

  const allLogs = useMemo(() => report?.logs || [], [report]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const l of allLogs) {
      if (l.tanggal && l.tanggal.length >= 7) {
        set.add(l.tanggal.slice(0, 7));
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [allLogs]);

  const filteredLogs = useMemo<DailyLogRow[]>(() => {
    if (periodFilter === 'all') return allLogs;
    return allLogs.filter((l) => l.tanggal.startsWith(periodFilter));
  }, [allLogs, periodFilter]);

  const focusedLog = useMemo<DailyLogRow | null>(() => {
    const fromAll = allLogs.find((l) => l.tanggal === activeFocusDate);
    if (fromAll) return fromAll;
    if (
      santriPreview?.log &&
      santriPreview.log.tanggal === activeFocusDate
    ) {
      return santriPreview.log;
    }
    return null;
  }, [allLogs, activeFocusDate, santriPreview?.log]);

  // Lazy-load edit audit trail ONLY when edit_count > 0 to avoid wasted requests
  useEffect(() => {
    if (!isOpen || !focusedLog || focusedLog.edit_count <= 0) {
      setAuditItems([]);
      setAuditLoading(false);
      setAuditError('');
      return;
    }

    let cancelled = false;
    setAuditItems([]);
    setAuditError('');

    if (!navigator.onLine) {
      setAuditLoading(false);
      setAuditError('Sedang offline — detail riwayat edit memerlukan koneksi internet.');
      return;
    }

    setAuditLoading(true);
    fetchLogAuditHistory(token, focusedLog.id)
      .then((res) => {
        if (!cancelled) {
          setAuditItems(res.items || []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAuditItems([]);
          setAuditError(err instanceof Error ? err.message : 'Gagal memuat riwayat edit.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAuditLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, focusedLog?.id, focusedLog?.edit_count, token, isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => {
    let totalFilled = 0;
    let totalJamaah = 0;
    let totalMunfarid = 0;
    let totalLate = 0;
    let totalOnTime = 0;
    const perSlot = new Map<
      string,
      { total: number; jamaah: number; munfarid: number; late: number }
    >();
    for (const s of SHOLAT_LIST) {
      perSlot.set(s.key, { total: 0, jamaah: 0, munfarid: 0, late: 0 });
    }

    for (const log of filteredLogs) {
      for (const s of SHOLAT_LIST) {
        const entry = log.sholat_data?.[s.key];
        if (!entry) continue;
        totalFilled += 1;
        const st = perSlot.get(s.key)!;
        st.total += 1;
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
        }
      }
    }

    const totalPossible = filteredLogs.length * SHOLAT_LIST.length;
    const fillPct = totalPossible > 0 ? Math.round((totalFilled / totalPossible) * 100) : 0;
    const jamaahPct = totalFilled > 0 ? Math.round((totalJamaah / totalFilled) * 100) : 0;

    return {
      totalFilled,
      totalPossible,
      fillPct,
      totalJamaah,
      totalMunfarid,
      jamaahPct,
      totalLate,
      totalOnTime,
      perSlot,
    };
  }, [filteredLogs]);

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

  const periodLabel =
    periodFilter === 'all'
      ? `Semua Riwayat (${filteredLogs.length} Hari)`
      : formatMonthLabel(periodFilter);

  const handleSelectFocusDate = (targetDate: string) => {
    setActiveFocusDate(targetDate);
    bodyScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const runPngDelivery = async (
    result: ReturnType<typeof downloadSantriFullReportCardPng>,
    shareTitle: string,
    modeLabel: string
  ) => {
    const outcome = await deliverPngExport(result, shareTitle);

    if (!outcome.ok || !outcome.dataUrl) {
      setDownloadError(outcome.error || `Gagal membuat ${modeLabel} PNG.`);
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
        setDownloadNotice(`${modeLabel} PNG berhasil dibuat dan siap disimpan/dibagikan.`);
      } else if (outcome.cancelled) {
        setDownloadNotice(`Pembuatan ${modeLabel} PNG selesai. Ketuk Lihat / Simpan Manual untuk membagikan ulang.`);
      } else {
        if (outcome.error) setDownloadError(outcome.error);
        setShowPngPreview(true);
      }
      return;
    }

    if (outcome.isEmbeddedFrame) {
      setShowPngPreview(true);
      setDownloadNotice(
        `${modeLabel} PNG siap. Jika browser preview menahan unduhan otomatis, simpan dari pratinjau.`
      );
    } else {
      setDownloadNotice(`${modeLabel} PNG berhasil diunduh.`);
    }
  };

  const handleDownloadDailyPng = async () => {
    setDownloadError('');
    setDownloadNotice('');
    setExportingMode('daily');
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

      const result = downloadSantriFullReportCardPng({
        santri: activeSantri,
        printedAtLabel: nowLabel,
        focusDate: activeFocusDate,
        focusedLog,
      });

      await runPngDelivery(
        result,
        `Laporan Harian ${activeSantri.nama_lengkap} (${formatWibDate(activeFocusDate)})`,
        'Laporan harian'
      );
    } finally {
      setExportingMode(null);
    }
  };

  const handleModalPullRefresh = useCallback(async () => {
    if (!isOnline) return;
    await loadReport(true);
    if (focusedLog && focusedLog.edit_count > 0) {
      setAuditLoading(true);
      try {
        const res = await fetchLogAuditHistory(token, focusedLog.id);
        setAuditItems(res.items || []);
        setAuditError('');
      } catch (err) {
        setAuditError(err instanceof Error ? err.message : 'Gagal memuat riwayat edit.');
      } finally {
        setAuditLoading(false);
      }
    }
  }, [isOnline, loadReport, focusedLog, token]);

  const handleDownloadOverallPng = async () => {
    setDownloadError('');
    setDownloadNotice('');
    setExportingMode('overall');
    try {
      let targetReport = report;
      if (!targetReport) {
        targetReport = await loadReport(true);
        if (!targetReport) {
          setDownloadError('Gagal memuat riwayat keseluruhan. Periksa koneksi internet.');
          return;
        }
      }

      const sourceLogs = targetReport.logs || [];
      const logsForExport =
        periodFilter === 'all'
          ? sourceLogs
          : sourceLogs.filter((l) => l.tanggal.startsWith(periodFilter));
      const labelForExport =
        periodFilter === 'all'
          ? `Semua Riwayat (${logsForExport.length} Hari)`
          : formatMonthLabel(periodFilter);
      const santriForExport = targetReport.santri || activeSantri;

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

      const result = downloadSantriOverallReportCardPng({
        santri: santriForExport,
        logs: logsForExport,
        periodLabel: labelForExport,
        periodSlug: periodFilter === 'all' ? 'semua' : periodFilter,
        printedAtLabel: nowLabel,
      });

      await runPngDelivery(
        result,
        `Laporan Keseluruhan ${santriForExport.nama_lengkap} (${labelForExport})`,
        'Laporan keseluruhan'
      );
    } finally {
      setExportingMode(null);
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
        `Kartu Laporan ${activeSantri.nama_lengkap}`
      );
      if (outcome.nativeSavedOrShared) {
        setDownloadNotice('Kartu laporan PNG berhasil dibagikan / disimpan.');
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
          title: `Kartu Laporan ${activeSantri.nama_lengkap}`,
        });
      } catch {
        // User cancelled share or unsupported
      }
    }
  };

  const focusedEntries = focusedLog ? Object.values(focusedLog.sholat_data || {}) : [];
  const focusedJamaahCount = focusedEntries.filter((e) => e?.status === 'Jamaah').length;
  const focusedMunfaridCount = focusedEntries.filter((e) => e?.status === 'Munfarid').length;
  const focusedFlags = Array.isArray(focusedLog?.anomaly_flags) ? focusedLog.anomaly_flags : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Kartu laporan sholat harian dan keseluruhan ${activeSantri.nama_lengkap}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-2.5 sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Emerald Card Header */}
        <div className="bg-emerald-600 px-4 py-4 sm:px-6 text-white shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold tracking-wide text-emerald-100">
                Kartu Laporan Sholat · Harian &amp; Keseluruhan
              </p>
              <h2 className="mt-0.5 text-lg sm:text-xl font-bold text-white truncate">
                {activeSantri.nama_lengkap}
              </h2>
              <p className="mt-0.5 text-xs text-emerald-50 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="inline-flex items-center gap-1">
                  <User className="h-3.5 w-3.5" />
                  {activeSantri.kelas || activeSantri.kamar
                    ? `${activeSantri.kelas ? `Kelas ${activeSantri.kelas}` : ''}${
                        activeSantri.kelas && activeSantri.kamar ? ' · ' : ''
                      }${activeSantri.kamar ? `Kamar ${activeSantri.kamar}` : ''}`
                    : activeSantri.kelas_kamar}
                </span>
                {activeSantri.last_login_at && (
                  <span>· Login terakhir: {formatWibTime(activeSantri.last_login_at)}</span>
                )}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup kartu laporan"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25 transition-colors shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 sm:px-6 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <label htmlFor="santri-report-period" className="text-xs font-semibold text-slate-600">
              Periode Keseluruhan:
            </label>
            <select
              id="santri-report-period"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-emerald-600 focus:outline-none"
            >
              <option value="all">
                {report ? `Semua Riwayat (${allLogs.length} Hari)` : 'Semua Riwayat'}
              </option>
              {availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>
          </div>
          <span className="text-[11px] text-slate-400">
            Tarik layar ke bawah untuk memperbarui
          </span>
        </div>

        {/* Scrollable Unified Body */}
        <div ref={bodyScrollRef} className="flex-1 overflow-y-auto">
          <PullToRefresh
            scrollContainerRef={bodyScrollRef}
            onRefresh={handleModalPullRefresh}
            disabled={!isOnline}
            className="p-4 sm:p-6 space-y-6 text-xs"
          >
            {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
              {error}
            </div>
          )}

          {/* BAGIAN 1: LAPORAN HARIAN (TANGGAL FOKUS) */}
          <section aria-label="Laporan Harian" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Laporan Harian · {formatWibDate(activeFocusDate)}
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  {focusedLog ? (
                    <>
                      <span className="font-semibold text-emerald-700">
                        {focusedEntries.length}/{SHOLAT_LIST.length} Waktu
                      </span>
                      {' · '}
                      <span>
                        {focusedJamaahCount} Jamaah · {focusedMunfaridCount} Munfarid
                      </span>
                      {' · '}
                      <span>Submit pertama: {formatWibTime(focusedLog.submitted_at)}</span>
                    </>
                  ) : (
                    'Belum ada laporan dikirim pada tanggal ini'
                  )}
                </p>
              </div>

              {activeFocusDate !== selectedDate && (
                <button
                  type="button"
                  onClick={() => handleSelectFocusDate(selectedDate)}
                  className="min-h-[32px] rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Kembali ke {formatWibDate(selectedDate)}
                </button>
              )}
            </div>

            {focusedLog ? (
              <div className="space-y-3">
                {focusedFlags.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1">
                    <div className="font-semibold text-amber-900 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Catatan Sistem Deteksi Pola
                    </div>
                    <p className="text-amber-800">{focusedFlags.join(' · ')}</p>
                  </div>
                )}

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                  {SHOLAT_LIST.map((slot) => {
                    const entry = focusedLog.sholat_data?.[slot.key];
                    return (
                      <div
                        key={slot.key}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <span className="font-semibold text-slate-900">{slot.label}</span>
                        {entry ? (
                          <div className="flex flex-wrap items-center justify-end gap-x-2.5 gap-y-0.5 text-right">
                            <span
                              className={`font-semibold ${
                                entry.status === 'Jamaah' ? 'text-emerald-700' : 'text-slate-800'
                              }`}
                            >
                              {entry.status}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono text-slate-600 tabular-nums">
                              {formatWibTime(entry.reported_at)}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span
                              className={`font-medium ${
                                entry.is_late_report ? 'text-amber-700' : 'text-emerald-700'
                              }`}
                            >
                              {entry.is_late_report ? 'Terlambat Lapor' : 'Tepat Waktu'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">Belum dilaporkan</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Inline Audit Trail */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      Riwayat Edit Hari Ini ({focusedLog.edit_count}x perubahan)
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      Submit pertama: {formatWibTime(focusedLog.submitted_at)}
                    </span>
                  </div>

                  {auditLoading ? (
                    <div className="text-slate-500 py-1 flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                      Memuat log audit...
                    </div>
                  ) : auditError ? (
                    <div className="text-amber-800">{auditError}</div>
                  ) : auditItems.length === 0 ? (
                    <div className="text-slate-500">
                      Tidak ada perubahan setelah laporan pertama dikirim.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200/70 rounded-lg border border-slate-200 bg-white">
                      {auditItems.map((aud) => (
                        <div
                          key={aud.id}
                          className="px-3 py-2 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-semibold text-slate-800">
                              {aud.field_changed}
                            </span>
                            <span className="text-slate-400 mx-1.5">:</span>
                            <span className="line-through text-slate-400">
                              {aud.old_value || '(kosong)'}
                            </span>
                            <span className="mx-1.5 text-slate-400">→</span>
                            <span className="font-semibold text-emerald-700">{aud.new_value}</span>
                          </div>
                          <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                            {formatWibTime(aud.changed_at)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-5 text-center text-slate-500 space-y-2">
                <p>
                  {activeSantri.nama_lengkap} belum mengirim laporan sholat pada tanggal{' '}
                  <span className="font-semibold text-slate-700">
                    {formatWibDate(activeFocusDate)}
                  </span>
                  .
                </p>
                {allLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleSelectFocusDate(allLogs[0].tanggal)}
                    className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                  >
                    Lihat laporan terbaru ({formatWibDate(allLogs[0].tanggal)})
                  </button>
                )}
              </div>
            )}
          </section>

          <hr className="border-slate-200" />

          {/* BAGIAN 2: RINGKASAN & RIWAYAT KESELURUHAN */}
          <section aria-label="Ringkasan dan Riwayat Keseluruhan" className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Ringkasan &amp; Riwayat Keseluruhan
                {report ? ` · ${periodLabel}` : ''}
              </h3>
              {loading && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                  Memuat riwayat...
                </span>
              )}
            </div>

            {loading && !report ? (
              <div className="flex flex-col items-center justify-center py-10 text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                <p className="mt-2 text-xs">Memuat seluruh riwayat laporan sholat...</p>
              </div>
            ) : !report ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-5 text-center space-y-3">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Riwayat keseluruhan belum dimuat otomatis untuk menghemat kuota data. Ketuk tombol di bawah untuk melihat ringkasan lengkap, atau langsung unduh PNG keseluruhan.
                </p>
                <button
                  type="button"
                  onClick={() => void loadReport(true)}
                  disabled={!isOnline || loading}
                  className="min-h-[40px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Muat Riwayat Keseluruhan</span>
                </button>
              </div>
            ) : (
              <>
                {/* 4 Summary Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                    <p className="text-[11px] font-semibold text-slate-500">Hari Melapor</p>
                    <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
                      {filteredLogs.length} Hari
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {filteredLogs.length > 0 ? `${stats.fillPct}% kelengkapan` : 'Belum ada data'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                    <p className="text-[11px] font-semibold text-slate-500">Total Waktu Terisi</p>
                    <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
                      {stats.totalFilled}{' '}
                      <span className="text-xs font-medium text-slate-500">
                        / {stats.totalPossible}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {SHOLAT_LIST.length} waktu sholat per hari
                    </p>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
                    <p className="text-[11px] font-semibold text-emerald-700">
                      Jamaah / Munfarid
                    </p>
                    <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-emerald-800 tabular-nums">
                      {stats.totalJamaah}J · {stats.totalMunfarid}M
                    </p>
                    <p className="mt-0.5 text-[11px] text-emerald-700">
                      {stats.jamaahPct}% sholat berjamaah
                    </p>
                  </div>

                  <div
                    className={`rounded-xl border p-3.5 ${
                      stats.totalLate > 0
                        ? 'border-amber-200 bg-amber-50/60'
                        : 'border-slate-200 bg-slate-50/70'
                    }`}
                  >
                    <p
                      className={`text-[11px] font-semibold ${
                        stats.totalLate > 0 ? 'text-amber-800' : 'text-slate-500'
                      }`}
                    >
                      Ketepatan Waktu
                    </p>
                    <p
                      className={`mt-1 font-mono text-lg sm:text-xl font-bold tabular-nums ${
                        stats.totalLate > 0 ? 'text-amber-800' : 'text-emerald-700'
                      }`}
                    >
                      {stats.totalOnTime} Tepat
                    </p>
                    <p
                      className={`mt-0.5 text-[11px] ${
                        stats.totalLate > 0 ? 'text-amber-700 font-medium' : 'text-slate-500'
                      }`}
                    >
                      {stats.totalLate} terlambat lapor
                    </p>
                  </div>
                </div>

                {/* Per-Sholat Breakdown */}
                <div>
                  <h4 className="text-xs font-bold text-slate-900 mb-2">
                    Rekap per Waktu Sholat
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                    {SHOLAT_LIST.map((slot) => {
                      const st = stats.perSlot.get(slot.key)!;
                      return (
                        <div
                          key={slot.key}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                        >
                          <div className="text-xs font-bold text-slate-900">{slot.label}</div>
                          <div className="mt-1 font-mono text-xs font-bold text-emerald-700 tabular-nums">
                            {st.jamaah}J · {st.munfarid}M
                          </div>
                          <div
                            className={`mt-0.5 text-[10px] ${
                              st.late > 0 ? 'text-amber-700 font-semibold' : 'text-slate-500'
                            }`}
                          >
                            {st.late > 0 ? `${st.late} terlambat` : `${st.total}x tercatat`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Complete Daily Log History */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-emerald-600" />
                      Rincian Laporan Harian Lengkap ({filteredLogs.length} Hari)
                    </h4>
                    {filteredLogs.length > 0 && (
                      <span className="text-[11px] text-slate-500">
                        Klik tanggal mana saja untuk menampilkan rincian &amp; audit hariannya di atas
                      </span>
                    )}
                  </div>

                  {filteredLogs.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 py-10 px-4 text-center text-xs text-slate-500">
                      Belum ada laporan sholat yang dikirim oleh {activeSantri.nama_lengkap} pada periode ini.
                    </div>
                  ) : (
                    <>
                      {/* Mobile Cards */}
                      <div className="space-y-3 md:hidden">
                        {filteredLogs.map((log) => {
                          const entries = Object.values(log.sholat_data || {});
                          const jamaahCount = entries.filter((e) => e?.status === 'Jamaah').length;
                          const lateCount = entries.filter((e) => e?.is_late_report).length;
                          const flags = Array.isArray(log.anomaly_flags) ? log.anomaly_flags : [];
                          const hasAnomaly = flags.some((f) => f.startsWith('Perlu Dicek'));
                          const isFocusedDay = log.tanggal === activeFocusDate;

                          return (
                            <div
                              key={log.id}
                              onClick={() => handleSelectFocusDate(log.tanggal)}
                              className={`rounded-xl border p-3.5 space-y-2.5 cursor-pointer transition-colors ${
                                isFocusedDay
                                  ? 'border-emerald-400 bg-emerald-50/35'
                                  : 'border-slate-200 bg-white hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="font-semibold text-slate-900">
                                    {formatWibDate(log.tanggal)}
                                  </div>
                                  <div className="mt-0.5 text-[11px] font-mono text-slate-500 tabular-nums">
                                    {entries.length}/{SHOLAT_LIST.length} Sholat ({jamaahCount} Jamaah) ·{' '}
                                    {formatWibTime(log.submitted_at)}
                                  </div>
                                </div>

                                {isFocusedDay && (
                                  <span className="text-[10px] font-semibold text-emerald-700 shrink-0">
                                    Ditampilkan di atas
                                  </span>
                                )}
                              </div>

                              <div className="grid grid-cols-4 gap-1.5">
                                {SHOLAT_LIST.map((slot) => {
                                  const entry = log.sholat_data?.[slot.key];
                                  return (
                                    <div
                                      key={slot.key}
                                      className={`rounded-lg px-1.5 py-1.5 text-center text-[10px] ${
                                        !entry
                                          ? 'bg-slate-100 text-slate-400'
                                          : entry.is_late_report
                                            ? 'bg-amber-50 text-amber-900 border border-amber-200'
                                            : entry.status === 'Jamaah'
                                              ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                                              : 'bg-slate-100 text-slate-800 border border-slate-200'
                                      }`}
                                    >
                                      <div className="font-semibold truncate">{slot.label}</div>
                                      <div className="truncate text-[9px] font-medium">
                                        {entry
                                          ? `${entry.status === 'Jamaah' ? 'Jamaah' : 'Munfarid'}${
                                              entry.is_late_report ? '*' : ''
                                            }`
                                          : '-'}
                                      </div>
                                      {entry?.reported_at && (
                                        <div className="font-mono text-[8.5px] opacity-75 tabular-nums">
                                          {formatShortTimeWib(entry.reported_at)}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[11px]">
                                <div className="flex flex-wrap items-center gap-2">
                                  {lateCount === 0 && !hasAnomaly && log.edit_count === 0 && (
                                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                      <CheckCircle2 className="h-3 w-3" />
                                      Tepat Waktu
                                    </span>
                                  )}
                                  {lateCount > 0 && (
                                    <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                                      <Clock className="h-3 w-3" />
                                      {lateCount} Terlambat
                                    </span>
                                  )}
                                  {log.edit_count > 0 && (
                                    <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                                      <FileEdit className="h-3 w-3" />
                                      Edit {log.edit_count}x
                                    </span>
                                  )}
                                  {hasAnomaly && (
                                    <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                                      <AlertTriangle className="h-3 w-3" />
                                      Perlu Dicek
                                    </span>
                                  )}
                                </div>

                                {!isFocusedDay && (
                                  <span className="text-[11px] font-semibold text-emerald-700">
                                    Lihat Harian &amp; Audit
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop Full Table */}
                      <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <tr>
                              <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Tanggal</th>
                              {SHOLAT_LIST.map((slot) => (
                                <th key={slot.key} className="px-2 py-2.5 text-center font-semibold">
                                  {slot.label}
                                </th>
                              ))}
                              <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">
                                Ringkasan
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredLogs.map((log) => {
                              const entries = Object.values(log.sholat_data || {});
                              const jamaahCount = entries.filter((e) => e?.status === 'Jamaah').length;
                              const lateCount = entries.filter((e) => e?.is_late_report).length;
                              const isFocusedDay = log.tanggal === activeFocusDate;

                              return (
                                <tr
                                  key={log.id}
                                  onClick={() => handleSelectFocusDate(log.tanggal)}
                                  className={`cursor-pointer transition-colors ${
                                    isFocusedDay ? 'bg-emerald-50/45' : 'hover:bg-slate-50/80'
                                  }`}
                                >
                                  <td className="px-3 py-2.5 whitespace-nowrap">
                                    <div className="font-semibold text-slate-900">
                                      {formatWibDate(log.tanggal)}
                                    </div>
                                    <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                                      Submit: {formatWibTime(log.submitted_at)}
                                      {isFocusedDay ? ' · Fokus di atas' : ''}
                                    </div>
                                  </td>

                                  {SHOLAT_LIST.map((slot) => {
                                    const entry = log.sholat_data?.[slot.key];
                                    return (
                                      <td key={slot.key} className="px-1.5 py-2 text-center">
                                        {entry ? (
                                          <div
                                            className={`inline-flex flex-col items-center rounded-lg px-2 py-1 min-w-[68px] ${
                                              entry.is_late_report
                                                ? 'bg-amber-50 text-amber-900 border border-amber-200'
                                                : entry.status === 'Jamaah'
                                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                                  : 'bg-slate-100 text-slate-800 border border-slate-200'
                                            }`}
                                          >
                                            <span className="text-[10px] font-bold">
                                              {entry.status}
                                              {entry.is_late_report ? '*' : ''}
                                            </span>
                                            <span className="font-mono text-[9.5px] opacity-80 tabular-nums">
                                              {formatShortTimeWib(entry.reported_at)}
                                            </span>
                                          </div>
                                        ) : (
                                          <span className="text-slate-300 font-semibold">-</span>
                                        )}
                                      </td>
                                    );
                                  })}

                                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                    <div className="font-mono font-semibold text-slate-900 tabular-nums">
                                      {entries.length}/{SHOLAT_LIST.length} ({jamaahCount}J)
                                    </div>
                                    <div className="text-[10px] text-slate-500">
                                      {lateCount > 0 ? (
                                        <span className="text-amber-700 font-semibold">
                                          {lateCount} Telat
                                        </span>
                                      ) : log.edit_count > 0 ? (
                                        <span>Edit {log.edit_count}x</span>
                                      ) : (
                                        <span className="text-emerald-700 font-medium">Tepat Waktu</span>
                                      )}
                                    </div>
                                    {!isFocusedDay && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleSelectFocusDate(log.tanggal);
                                        }}
                                        className="mt-0.5 text-[10px] font-semibold text-emerald-700 hover:underline"
                                      >
                                        Fokus Harian
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </section>
          </PullToRefresh>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 bg-white px-4 py-3 sm:px-6 space-y-2 shrink-0">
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
                  Lihat / Simpan Manual
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <p className="text-[11px] text-slate-500 hidden sm:block">
              Tanda <span className="font-semibold text-amber-700">*</span> menandakan laporan terlambat melewati batas waktu.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => void handleDownloadDailyPng()}
                disabled={exportingMode !== null || (loading && !report && !focusedLog)}
                className="flex-1 sm:flex-none min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
              >
                {exportingMode === 'daily' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>
                  {exportingMode === 'daily' ? 'Menyiapkan...' : 'Unduh Laporan Harian (PNG)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleDownloadOverallPng()}
                disabled={exportingMode !== null || loading}
                className="flex-1 sm:flex-none min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
              >
                {exportingMode === 'overall' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>
                  {exportingMode === 'overall' ? 'Menyiapkan...' : 'Unduh Keseluruhan (PNG)'}
                </span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      </div>

      {showPngPreview && pngPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau Kartu Laporan PNG"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-3 sm:p-5"
        >
          <div className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  Kartu Laporan Siap Disimpan
                </h3>
                <p className="text-[11px] text-slate-500 truncate">{pngPreview.filename}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPngPreview(false)}
                aria-label="Tutup pratinjau PNG"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto bg-slate-100 p-3 sm:p-4 flex justify-center items-start">
              <img
                src={pngPreview.dataUrl}
                alt={`Kartu laporan sholat ${activeSantri.nama_lengkap}`}
                className="max-w-full h-auto rounded-lg border border-slate-200 shadow-sm bg-white"
              />
            </div>

            <div className="border-t border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500">
                {isNativeCapacitorApp()
                  ? 'Pilih Bagikan / Simpan untuk menyimpan ke Galeri/Files atau kirim ke WhatsApp.'
                  : 'Jika browser preview menahan unduhan otomatis, klik kanan / tekan tahan gambar lalu pilih Simpan Gambar.'}
              </p>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                {(isNativeCapacitorApp() ||
                  (typeof navigator !== 'undefined' && typeof navigator.share === 'function')) && (
                  <button
                    type="button"
                    onClick={() => void handleSharePng()}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>Bagikan / Simpan</span>
                  </button>
                )}
                {!isNativeCapacitorApp() && (
                  <a
                    href={pngPreview.blobUrl || pngPreview.dataUrl}
                    download={pngPreview.filename}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Unduh PNG</span>
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

