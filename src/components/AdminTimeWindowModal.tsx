import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, RotateCcw, X } from 'lucide-react';
import { fetchAdminSholatWindows, saveAdminSholatWindows } from '../lib/api';
import { useBackHandler } from '../lib/backNavigation';
import {
  DEFAULT_SHOLAT_WINDOWS,
  SHOLAT_LIST,
  formatMinutesToHHMM,
  parseHHMMToMinutes,
} from '../types/ibadah';
import type { SholatKey, SholatWindowsMap } from '../types/ibadah';

interface AdminTimeWindowModalProps {
  isOpen: boolean;
  token: string | null;
  isOnline: boolean;
  onClose: () => void;
  onSaved?: (windows: SholatWindowsMap) => void;
}

type DraftTimesMap = Record<SholatKey, { start: string; end: string }>;

function windowsToDraft(windows: SholatWindowsMap): DraftTimesMap {
  return {
    subuh: {
      start: formatMinutesToHHMM(windows.subuh.startMinutes),
      end: formatMinutesToHHMM(windows.subuh.endMinutes),
    },
    dhuha: {
      start: formatMinutesToHHMM(windows.dhuha.startMinutes),
      end: formatMinutesToHHMM(windows.dhuha.endMinutes),
    },
    dzuhur: {
      start: formatMinutesToHHMM(windows.dzuhur.startMinutes),
      end: formatMinutesToHHMM(windows.dzuhur.endMinutes),
    },
    ashar: {
      start: formatMinutesToHHMM(windows.ashar.startMinutes),
      end: formatMinutesToHHMM(windows.ashar.endMinutes),
    },
    maghrib: {
      start: formatMinutesToHHMM(windows.maghrib.startMinutes),
      end: formatMinutesToHHMM(windows.maghrib.endMinutes),
    },
    isya: {
      start: formatMinutesToHHMM(windows.isya.startMinutes),
      end: formatMinutesToHHMM(windows.isya.endMinutes),
    },
    tahajud: {
      start: formatMinutesToHHMM(windows.tahajud.startMinutes),
      end: formatMinutesToHHMM(windows.tahajud.endMinutes),
    },
  };
}

export const AdminTimeWindowModal: React.FC<AdminTimeWindowModalProps> = ({
  isOpen,
  token,
  isOnline,
  onClose,
  onSaved,
}) => {
  const [draft, setDraft] = useState<DraftTimesMap>(() => windowsToDraft(DEFAULT_SHOLAT_WINDOWS));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useBackHandler(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setSuccess('');
    if (!isOnline) {
      setError('Butuh koneksi internet untuk memuat dan menyimpan pengaturan jam laporan.');
      return;
    }

    let cancelled = false;
    setLoading(true);
    fetchAdminSholatWindows(token)
      .then((res) => {
        if (!cancelled) {
          setDraft(windowsToDraft(res.sholat_windows));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat jadwal laporan.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, isOnline, token]);

  if (!isOpen) return null;

  const handleFieldChange = (key: SholatKey, field: 'start' | 'end', value: string) => {
    setError('');
    setSuccess('');
    setDraft((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        [field]: value,
      },
    }));
  };

  const handleResetDefault = () => {
    setError('');
    setSuccess('');
    setDraft(windowsToDraft(DEFAULT_SHOLAT_WINDOWS));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!isOnline) {
      setError('Koneksi internet diperlukan untuk menyimpan jadwal.');
      return;
    }

    const nextWindows: Partial<SholatWindowsMap> = {};
    for (const slot of SHOLAT_LIST) {
      const startMin = parseHHMMToMinutes(draft[slot.key].start);
      const endMin = parseHHMMToMinutes(draft[slot.key].end);
      if (startMin === null || endMin === null) {
        setError(`Format jam untuk Sholat ${slot.label} belum lengkap.`);
        return;
      }
      if (startMin >= endMin) {
        setError(
          `Jam mulai Sholat ${slot.label} (${draft[slot.key].start}) harus lebih awal daripada batas akhir (${draft[slot.key].end}).`
        );
        return;
      }
      nextWindows[slot.key] = { startMinutes: startMin, endMinutes: endMin };
    }

    setSaving(true);
    try {
      const res = await saveAdminSholatWindows(token, nextWindows as SholatWindowsMap);
      setDraft(windowsToDraft(res.sholat_windows));
      setSuccess('Jadwal batas waktu laporan WIB berhasil disimpan.');
      onSaved?.(res.sholat_windows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan jadwal.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3 sm:p-4">
      <div className="flex max-h-[92dvh] w-full max-w-xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Clock className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Atur Jam Laporan Sholat</h2>
              <p className="text-xs text-slate-500">
                Zona waktu server WIB · Berlaku untuk seluruh santri Anda
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan jam"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 leading-relaxed">
              Santri baru dapat mengisi laporan setelah <strong className="text-slate-800">Jam Mulai</strong>.
              Laporan yang dikirim melewati <strong className="text-slate-800">Batas Akhir</strong> tetap masuk, namun otomatis ditandai <strong className="text-amber-800">Terlambat Lapor</strong>.
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{success}</span>
              </div>
            )}

            {loading ? (
              <div className="py-12 text-center text-xs text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-600 mx-auto mb-2" />
                Memuat jadwal laporan saat ini...
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {SHOLAT_LIST.map((slot) => (
                  <div
                    key={slot.key}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                  >
                    <div className="min-w-[90px]">
                      <span className="text-sm font-bold text-slate-900">{slot.label}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 flex-1 sm:max-w-[320px]">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Mulai (WIB)
                        </label>
                        <input
                          type="time"
                          required
                          value={draft[slot.key].start}
                          onChange={(e) => handleFieldChange(slot.key, 'start', e.target.value)}
                          className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Batas Akhir (WIB)
                        </label>
                        <input
                          type="time"
                          required
                          value={draft[slot.key].end}
                          onChange={(e) => handleFieldChange(slot.key, 'end', e.target.value)}
                          className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-slate-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleResetDefault}
              disabled={loading || saving}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Default
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={loading || saving || !isOnline}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Simpan Jadwal
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
