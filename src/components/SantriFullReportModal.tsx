import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileEdit,
  Loader2,
  RefreshCw,
  User,
  X,
} from 'lucide-react';
import {
  fetchSantriFullReport,
  formatWibDate,
  formatWibTime,
} from '../lib/api';
import type { SantriFullReportResponse } from '../lib/api';
import { useBackHandler } from '../lib/backNavigation';
import { downloadSantriFullReportCardPng } from '../lib/pngCards';
import { SHOLAT_LIST } from '../types/ibadah';
import type { DailyLogRow, UstadzahDailyLogView } from '../types/ibadah';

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
  } | null;
  selectedDate: string;
  isOnline: boolean;
  onClose: () => void;
  onOpenSingleDayAudit?: (log: UstadzahDailyLogView) => void;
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
  onOpenSingleDayAudit,
}) => {
  useBackHandler(isOpen, onClose);

  const [report, setReport] = useState<SantriFullReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [periodFilter, setPeriodFilter] = useState<string>('all');

  const santriId = santriPreview?.santri_id || '';
  const cacheKey = santriId ? `mutabaah_admin_santri_full_${userId}_${santriId}` : '';

  const readCache = useCallback((): SantriFullReportResponse | null => {
    if (!cacheKey) return null;
    try {
      const raw = window.localStorage.getItem(cacheKey);
      return raw ? (JSON.parse(raw) as SantriFullReportResponse) : null;
    } catch {
      return null;
    }
  }, [cacheKey]);

  const loadReport = useCallback(async () => {
    if (!santriId) return;
    if (!navigator.onLine) {
      const cached = readCache();
      if (cached) {
        setReport(cached);
        setError('');
      } else {
        setError('Sedang offline dan belum ada cache laporan untuk santri ini.');
      }
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await fetchSantriFullReport(token, santriId);
      setReport(res);
      if (cacheKey) {
        try {
          window.localStorage.setItem(cacheKey, JSON.stringify(res));
        } catch {
          // Ignore storage quota errors
        }
      }
    } catch (err) {
      const cached = readCache();
      if (cached) {
        setReport(cached);
      } else {
        setError(err instanceof Error ? err.message : 'Gagal memuat laporan lengkap santri.');
      }
    } finally {
      setLoading(false);
    }
  }, [santriId, token, cacheKey, readCache]);

  useEffect(() => {
    if (!isOpen || !santriId) return;
    setPeriodFilter('all');
    const cached = readCache();
    setReport(cached);
    void loadReport();
  }, [isOpen, santriId]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const handleDownloadPng = () => {
    const nowLabel = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date()) + ' WIB';

    downloadSantriFullReportCardPng({
      santri: activeSantri,
      logs: filteredLogs,
      periodLabel,
      printedAtLabel: nowLabel,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Kartu laporan sholat lengkap ${activeSantri.nama_lengkap}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-2.5 sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Emerald Card Header */}
        <div className="bg-emerald-600 px-4 py-4 sm:px-6 text-white shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-100">
                Kartu Laporan Sholat Lengkap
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

        {/* Filter & Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 sm:px-6 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <label htmlFor="santri-report-period" className="text-xs font-semibold text-slate-600">
              Periode:
            </label>
            <select
              id="santri-report-period"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-emerald-600 focus:outline-none"
            >
              <option value="all">Semua Riwayat ({allLogs.length} Hari)</option>
              {availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadReport()}
              disabled={!isOnline || loading}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Segarkan</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={loading && !report}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Unduh PNG</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
              {error}
            </div>
          )}

          {loading && !report ? (
            <div className="flex flex-col items-center justify-center py-14 text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
              <p className="mt-2 text-xs">Memuat seluruh riwayat laporan sholat...</p>
            </div>
          ) : (
            <>
              {/* 4 Summary Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Hari Melapor
                  </p>
                  <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
                    {filteredLogs.length} Hari
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {filteredLogs.length > 0 ? `${stats.fillPct}% kelengkapan` : 'Belum ada data'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Total Waktu Terisi
                  </p>
                  <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-slate-900 tabular-nums">
                    {stats.totalFilled}{' '}
                    <span className="text-xs font-medium text-slate-500">/ {stats.totalPossible}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">7 waktu sholat per hari</p>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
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
                    className={`text-[10px] font-bold uppercase tracking-wider ${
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
                <h3 className="text-xs font-bold text-slate-900 mb-2">
                  Rekap per Waktu Sholat
                </h3>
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
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-emerald-600" />
                    Rincian Laporan Harian Lengkap ({filteredLogs.length} Hari)
                  </h3>
                </div>

                {filteredLogs.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 py-12 px-4 text-center text-xs text-slate-500">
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
                        const isSelectedDay = log.tanggal === selectedDate;

                        return (
                          <div
                            key={log.id}
                            className={`rounded-xl border p-3.5 space-y-2.5 ${
                              isSelectedDay
                                ? 'border-emerald-300 bg-emerald-50/30'
                                : 'border-slate-200 bg-white'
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

                              {isSelectedDay && (
                                <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 shrink-0">
                                  Tgl Dipilih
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

                              {onOpenSingleDayAudit && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenSingleDayAudit({
                                      ...log,
                                      nama_lengkap: activeSantri.nama_lengkap,
                                      kelas: activeSantri.kelas,
                                      kamar: activeSantri.kamar,
                                      kelas_kamar: activeSantri.kelas_kamar,
                                    })
                                  }
                                  className="text-[11px] font-semibold text-emerald-700 hover:underline"
                                >
                                  Audit Hari Ini
                                </button>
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
                            const isSelectedDay = log.tanggal === selectedDate;

                            return (
                              <tr
                                key={log.id}
                                className={
                                  isSelectedDay ? 'bg-emerald-50/35' : 'hover:bg-slate-50/70'
                                }
                              >
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <div className="font-semibold text-slate-900">
                                    {formatWibDate(log.tanggal)}
                                  </div>
                                  <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                                    Submit: {formatWibTime(log.submitted_at)}
                                    {isSelectedDay ? ' · Tgl Dipilih' : ''}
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
                                  {onOpenSingleDayAudit && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onOpenSingleDayAudit({
                                          ...log,
                                          nama_lengkap: activeSantri.nama_lengkap,
                                          kelas: activeSantri.kelas,
                                          kamar: activeSantri.kamar,
                                          kelas_kamar: activeSantri.kelas_kamar,
                                        })
                                      }
                                      className="mt-0.5 text-[10px] font-semibold text-emerald-700 hover:underline"
                                    >
                                      Detail Audit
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
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 bg-white px-4 py-3 sm:px-6 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <p className="text-[11px] text-slate-500 hidden sm:block">
            Tanda <span className="font-semibold text-amber-700">*</span> menandakan laporan terlambat melewati batas waktu.
          </p>
          <div className="flex items-center justify-end gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={loading && !report}
              className="flex-1 sm:flex-none min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              <span>Unduh Kartu Lengkap (PNG)</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
