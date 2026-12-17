import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Compass,
  Globe2,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useMutabaahSync } from '../hooks/useMutabaahSync';
import { useBackHandler } from '../lib/backNavigation';
import {
  DEFAULT_PRAYER_LOCATION,
  INDONESIA_CITIES,
  buildLocationFromCity,
  buildAutoSholatWindowsFromPrayerDay,
  computeKemenagPrayerDay,
  detectDeviceLocation,
  formatTzLabel,
  getLocalClockForTzOffset,
} from '../lib/prayerTimes';
import {
  CHRONO_SHOLAT_ORDER,
  SHOLAT_LABEL_MAP,
  formatMinutesToHHMM,
  getScheduleMode,
} from '../types/ibadah';
import type {
  PrayerLocationConfig,
  ScheduleLocationMode,
  SholatKey,
  SholatWindowsMap,
} from '../types/ibadah';

interface AdminTimeWindowModalProps {
  isOpen: boolean;
  token: string | null;
  isOnline: boolean;
  onClose: () => void;
  onSaved?: (windows: SholatWindowsMap, location?: PrayerLocationConfig) => void;
}

const SLOT_RULE_DESCRIPTIONS: Record<SholatKey, string> = {
  tahajud: 'Default 01:00 s.d. masuk Subuh',
  subuh: 'Masuk Subuh s.d. Syuruq (Terbit)',
  dhuha: 'Default tetap 07:00 s.d. 11:00',
  dzuhur: 'Masuk Dzuhur s.d. masuk Ashar',
  ashar: 'Masuk Ashar s.d. masuk Maghrib',
  maghrib: 'Masuk Maghrib s.d. masuk Isya',
  isya: 'Masuk Isya s.d. 23:59',
};

export const AdminTimeWindowModal: React.FC<AdminTimeWindowModalProps> = ({
  isOpen,
  isOnline,
  onClose,
  onSaved,
}) => {
  const { snapshot, getServerNowMs, queueSavePrayerLocation } = useMutabaahSync();
  const [draftLocation, setDraftLocation] = useState<PrayerLocationConfig>(
    () => snapshot.prayerLocation || DEFAULT_PRAYER_LOCATION
  );
  const [cityQuery, setCityQuery] = useState('');
  const [showCityPicker, setShowCityPicker] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useBackHandler(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setSuccess('');
    setCityQuery('');
    setShowCityPicker(false);
    setDraftLocation(snapshot.prayerLocation || DEFAULT_PRAYER_LOCATION);
  }, [isOpen, snapshot.prayerLocation]);

  const localClock = useMemo(
    () => getLocalClockForTzOffset(draftLocation.tz_offset_hours, getServerNowMs()),
    [draftLocation.tz_offset_hours, getServerNowMs]
  );

  const previewDay = useMemo(
    () => computeKemenagPrayerDay(localClock.tanggal, draftLocation),
    [localClock.tanggal, draftLocation]
  );

  const previewWindows = useMemo(
    () => buildAutoSholatWindowsFromPrayerDay(previewDay),
    [previewDay]
  );

  const tzLabel = formatTzLabel(draftLocation.tz_offset_hours);

  const filteredCities = useMemo(() => {
    const q = cityQuery.trim().toLowerCase();
    if (!q) return INDONESIA_CITIES.slice(0, 24);
    return INDONESIA_CITIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.province.toLowerCase().includes(q)
    ).slice(0, 30);
  }, [cityQuery]);

  if (!isOpen) return null;

  const activeScheduleMode: ScheduleLocationMode = getScheduleMode(draftLocation);

  const handleSelectScheduleMode = (mode: ScheduleLocationMode) => {
    setError('');
    setSuccess('');
    setDraftLocation((prev) => ({
      ...prev,
      schedule_mode: mode,
    }));
  };

  const handleDetectGps = async () => {
    setError('');
    setSuccess('');
    setDetectingGps(true);
    try {
      const res = await detectDeviceLocation(draftLocation.minute_offset);
      if (!res.ok || !res.location) {
        setError(res.error || 'Gagal mendeteksi lokasi GPS.');
        return;
      }
      setDraftLocation((prev) => ({
        ...res.location!,
        schedule_mode: getScheduleMode(prev),
      }));
      setShowCityPicker(false);
    } finally {
      setDetectingGps(false);
    }
  };

  const handleAdjustOffset = (delta: number) => {
    setError('');
    setSuccess('');
    setDraftLocation((prev) => ({
      ...prev,
      minute_offset: Math.max(-5, Math.min(5, (prev.minute_offset || 0) + delta)),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const payload: PrayerLocationConfig = {
        ...draftLocation,
        schedule_mode: getScheduleMode(draftLocation),
      };
      const res = await queueSavePrayerLocation(payload);
      if (!res.ok) {
        setError(res.error || 'Gagal menyimpan lokasi jadwal sholat.');
        return;
      }
      const savedModeLabel =
        getScheduleMode(res.location) === 'daerah'
          ? 'Mode Luar Daerah / Liburan (Anti-Curang 3 Lapis)'
          : 'Mode Pesantren (Jadwal Seragam)';
      setSuccess(
        res.queuedOffline
          ? `Pengaturan ${savedModeLabel} · ${res.location.city_name} disimpan lokal (offline) dan akan disinkronkan saat online.`
          : `Tersimpan: ${savedModeLabel} · ${res.location.city_name} (${formatTzLabel(res.location.tz_offset_hours)}).`
      );
      onSaved?.(res.windows, res.location);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan lokasi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-safe-modal sm:p-4">
      <div className="flex max-h-full sm:max-h-[92dvh] w-full max-w-xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <MapPin className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                Lokasi &amp; Jadwal Sholat Otomatis
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Standar Kemenag RI · Jam laporan terbuka otomatis setiap hari
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan lokasi dan jadwal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {/* Hybrid Mode Switcher */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">
                  Mode Zona Waktu Santri
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Mode Hybrid
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSelectScheduleMode('pesantren')}
                  className={`min-h-[44px] rounded-xl border p-3 text-left transition-all ${
                    activeScheduleMode === 'pesantren'
                      ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Building2
                      className={`h-4 w-4 shrink-0 ${
                        activeScheduleMode === 'pesantren' ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    />
                    <span className="text-xs font-bold text-slate-900">
                      Mode Pesantren
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Semua santri wajib ikut lokasi &amp; jam pesantren. Paling ketat, nol celah ubah kota.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectScheduleMode('daerah')}
                  className={`min-h-[44px] rounded-xl border p-3 text-left transition-all ${
                    activeScheduleMode === 'daerah'
                      ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Globe2
                      className={`h-4 w-4 shrink-0 ${
                        activeScheduleMode === 'daerah' ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    />
                    <span className="text-xs font-bold text-slate-900">
                      Mode Luar Daerah
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Untuk liburan/pulang kampung (WIB/WITA/WIT). Kunci lokasi harian &amp; GPS utama.
                  </p>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 leading-relaxed">
              {activeScheduleMode === 'pesantren' ? (
                <>
                  Seluruh santri mengikuti jadwal Kemenag RI sesuai lokasi pesantren di bawah.
                  Pengaturan ganti kota di HP santri otomatis dikunci.
                </>
              ) : (
                <>
                  Tiap santri melapor sesuai jadwal sholat daerahnya. Lokasi terkunci setelah
                  laporan pertama hari itu, ganti kota manual dibatasi 1x/24 jam, dan perpindahan
                  daerah ditandai <strong className="text-slate-800">Perlu Dicek</strong> di laporan Admin.
                </>
              )}
              <span className="block mt-1 text-slate-700 font-medium">
                Dhuha tetap 07:00 – 11:00 · Tahajud tetap 01:00 – Subuh.
              </span>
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

            {/* Active Location Selector */}
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-500">
                    {activeScheduleMode === 'pesantren'
                      ? 'Lokasi Pesantren (Patokan Semua Santri)'
                      : 'Lokasi Default Pesantren / Admin'}
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-slate-900">
                    {draftLocation.city_name}
                    {draftLocation.province ? `, ${draftLocation.province}` : ''}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                    {tzLabel} · {draftLocation.latitude.toFixed(3)}, {draftLocation.longitude.toFixed(3)} ·{' '}
                    {draftLocation.source === 'gps' ? 'GPS' : 'Kota'}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDetectGps}
                    disabled={detectingGps || saving}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {detectingGps ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Compass className="h-3.5 w-3.5" />
                    )}
                    <span>Deteksi GPS</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCityPicker((prev) => !prev)}
                    className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {showCityPicker ? 'Tutup Kota' : 'Pilih Kota'}
                  </button>
                </div>
              </div>

              {showCityPicker && (
                <div className="border-t border-slate-100 pt-3 space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={cityQuery}
                      onChange={(e) => setCityQuery(e.target.value)}
                      placeholder="Cari kota atau provinsi (misal: Kediri, Jombang, Makassar)..."
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {filteredCities.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-slate-500">
                        Kota tidak ditemukan. Gunakan tombol Deteksi GPS untuk koordinat presisi.
                      </div>
                    ) : (
                      filteredCities.map((city) => {
                        const isSelected =
                          draftLocation.city_name === city.name &&
                          draftLocation.province === city.province;
                        return (
                          <button
                            key={city.id}
                            type="button"
                            onClick={() => {
                              setDraftLocation((prev) => ({
                                ...buildLocationFromCity(city, prev.minute_offset),
                                schedule_mode: getScheduleMode(prev),
                              }));
                              setShowCityPicker(false);
                              setError('');
                              setSuccess('');
                            }}
                            className={`w-full min-h-[44px] px-3 py-2 flex items-center justify-between text-left text-xs transition-colors ${
                              isSelected
                                ? 'bg-emerald-50 text-emerald-900 font-semibold'
                                : 'bg-white text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <div>
                              <div>{city.name}</div>
                              <div className="text-[11px] text-slate-500">{city.province}</div>
                            </div>
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {formatTzLabel(city.tzOffsetHours)}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Optional fine-tuning minute offset */}
              <div className="border-t border-slate-100 pt-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    Koreksi Tambahan (Opsional)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Standar Kemenag RI sudah termasuk ihtiyat +2 mnt
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleAdjustOffset(-1)}
                    disabled={(draftLocation.minute_offset || 0) <= -5}
                    aria-label="Kurangi 1 menit"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[56px] text-center font-mono text-xs font-bold text-slate-900 tabular-nums">
                    {(draftLocation.minute_offset || 0) > 0
                      ? `+${draftLocation.minute_offset}`
                      : draftLocation.minute_offset || 0}{' '}
                    mnt
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAdjustOffset(1)}
                    disabled={(draftLocation.minute_offset || 0) >= 5}
                    aria-label="Tambah 1 menit"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Live Automatic Schedule Preview */}
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900">
                  Jadwal Lapor Otomatis Hari Ini ({localClock.tanggal})
                </h3>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  Zona {tzLabel}
                </span>
              </div>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {CHRONO_SHOLAT_ORDER.map((key) => {
                  const win = previewWindows[key];
                  return (
                    <div
                      key={key}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900">
                          {SHOLAT_LABEL_MAP[key]}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {SLOT_RULE_DESCRIPTIONS[key]}
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-mono text-xs font-semibold text-emerald-800 tabular-nums">
                        {formatMinutesToHHMM(win.startMinutes)} – {formatMinutesToHHMM(win.endMinutes)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 px-5 py-3.5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={saving || detectingGps}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isOnline ? 'Simpan Pengaturan' : 'Simpan Lokal (Offline)'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
