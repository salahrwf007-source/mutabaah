import React, { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  Compass,
  Droplets,
  Loader2,
  Lock,
  MapPin,
  Search,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';
import {
  checkNotificationPermission,
  loadPrayerReminderPreferences,
  playAdzanAudio,
  requestNotificationPermission,
  savePrayerReminderPreferences,
  stopAdzanAudio,
  subscribeAudioPreviewState,
  syncPrayerNotifications,
} from '../lib/prayerNotifications';
import type { NotificationPermissionState } from '../lib/prayerNotifications';
import {
  DEFAULT_PRAYER_LOCATION,
  INDONESIA_CITIES,
  buildLocationFromCity,
  computeKemenagPrayerDay,
  detectDeviceLocation,
  formatTzLabel,
  getLocalClockForTzOffset,
  loadDevicePrayerLocation,
  saveDevicePrayerLocation,
} from '../lib/prayerTimes';
import {
  PRAYER_NOTIF_SLOTS,
  SHOLAT_LABEL_MAP,
  formatMinutesToHHMM,
  getScheduleMode,
} from '../types/ibadah';
import type {
  HaidEndSlot,
  PrayerLocationConfig,
  PrayerNotifSlotKey,
  PrayerNotificationSoundMode,
  PrayerReminderPreferences,
  ScheduleLocationMode,
} from '../types/ibadah';

interface PrayerReminderModalProps {
  isOpen: boolean;
  role: 'ustadzah' | 'santri';
  userId: string;
  fallbackLocation: PrayerLocationConfig | null;
  scheduleMode?: ScheduleLocationMode;
  lockedLocationToday?: PrayerLocationConfig | null;
  isHaidActive?: boolean;
  suciTodayFromSlot?: HaidEndSlot | null;
  serverNowMs: number;
  onClose: () => void;
  onLocationChanged?: (location: PrayerLocationConfig) => void;
  onPreferencesChanged?: (prefs: PrayerReminderPreferences) => void;
}

export const PrayerReminderModal: React.FC<PrayerReminderModalProps> = ({
  isOpen,
  role,
  userId,
  fallbackLocation,
  scheduleMode,
  lockedLocationToday = null,
  isHaidActive = false,
  suciTodayFromSlot = null,
  serverNowMs,
  onClose,
  onLocationChanged,
  onPreferencesChanged,
}) => {
  const isSantri = role === 'santri';
  const isNative = Capacitor.isNativePlatform();
  const effectiveMode: ScheduleLocationMode = scheduleMode || getScheduleMode(fallbackLocation);
  const isLocationLockedByPesantren = isSantri && effectiveMode === 'pesantren';
  const isLocationLockedToday =
    isSantri && effectiveMode === 'daerah' && Boolean(lockedLocationToday);
  const isLocationLocked = isLocationLockedByPesantren || isLocationLockedToday;

  const resolveAuthoritativeLocation = (): PrayerLocationConfig => {
    if (isLocationLockedByPesantren) {
      return fallbackLocation || DEFAULT_PRAYER_LOCATION;
    }
    if (isLocationLockedToday && lockedLocationToday) {
      return lockedLocationToday;
    }
    return loadDevicePrayerLocation() || fallbackLocation || DEFAULT_PRAYER_LOCATION;
  };

  const [prefs, setPrefs] = useState<PrayerReminderPreferences>(() =>
    loadPrayerReminderPreferences(role, userId)
  );
  const [location, setLocation] = useState<PrayerLocationConfig>(() =>
    resolveAuthoritativeLocation()
  );
  const [permission, setPermission] = useState<NotificationPermissionState>('prompt');
  const [playingKind, setPlayingKind] = useState<'adzan' | 'subuh' | 'chime' | null>(null);
  const [showCityPicker, setShowCityPicker] = useState(false);
  const [cityQuery, setCityQuery] = useState('');
  const [detectingGps, setDetectingGps] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [error, setError] = useState('');

  const handleClose = () => {
    stopAdzanAudio();
    onClose();
  };

  useBackHandler(isOpen, handleClose);

  useEffect(() => {
    return subscribeAudioPreviewState(setPlayingKind);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopAdzanAudio();
      return;
    }
    setError('');
    setSyncNotice('');
    setShowCityPicker(false);
    setCityQuery('');
    setPrefs(loadPrayerReminderPreferences(role, userId));
    if (isLocationLockedByPesantren) {
      setLocation(fallbackLocation || DEFAULT_PRAYER_LOCATION);
    } else if (isLocationLockedToday && lockedLocationToday) {
      setLocation(lockedLocationToday);
    } else {
      setLocation(loadDevicePrayerLocation() || fallbackLocation || DEFAULT_PRAYER_LOCATION);
    }
    void checkNotificationPermission().then(setPermission);
  }, [
    isOpen,
    role,
    userId,
    fallbackLocation,
    isLocationLockedByPesantren,
    isLocationLockedToday,
    lockedLocationToday,
  ]);

  const localClock = useMemo(
    () => getLocalClockForTzOffset(location.tz_offset_hours, serverNowMs),
    [location.tz_offset_hours, serverNowMs]
  );

  const todayPrayer = useMemo(
    () => computeKemenagPrayerDay(localClock.tanggal, location),
    [localClock.tanggal, location]
  );

  const tzLabel = formatTzLabel(location.tz_offset_hours);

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

  const commitPrefsAndReschedule = async (
    nextPrefs: PrayerReminderPreferences,
    nextLoc: PrayerLocationConfig = location
  ) => {
    const saved = savePrayerReminderPreferences(role, userId, nextPrefs);
    setPrefs(saved);
    onPreferencesChanged?.(saved);

    const res = await syncPrayerNotifications({
      role,
      userId,
      location: nextLoc,
      preferences: saved,
      isHaidActive: isSantri ? isHaidActive : false,
      suciTodayFromSlot: isSantri ? suciTodayFromSlot : null,
      serverNowMs,
      forceReschedule: true,
    });

    if (res.status === 'paused_haid') {
      setSyncNotice('Pengingat otomatis dijeda selama masa Udzur Haid.');
    } else if (res.status === 'disabled_admin') {
      setSyncNotice('Pengingat waktu sholat dinonaktifkan.');
    } else if (res.status === 'permission_needed') {
      setSyncNotice('Izinkan notifikasi agar pengingat Adzan dapat berbunyi tepat waktu.');
    } else if (res.status === 'scheduled') {
      setSyncNotice(
        isNative
          ? `${res.scheduledCount} pengingat waktu sholat dijadwalkan untuk 7 hari ke depan (${nextLoc.city_name}).`
          : `Jadwal pengingat aktif untuk ${nextLoc.city_name} saat aplikasi terbuka.`
      );
    }
  };

  const handleRequestPermission = async () => {
    setError('');
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      await commitPrefsAndReschedule(prefs, location);
    } else if (result === 'denied') {
      setError('Izin notifikasi ditolak. Aktifkan izin notifikasi di pengaturan perangkat Anda.');
    }
  };

  const handleDetectGps = async () => {
    if (isLocationLocked) return;
    setError('');
    setSyncNotice('');
    setDetectingGps(true);
    try {
      const res = await detectDeviceLocation(location.minute_offset);
      if (!res.ok || !res.location) {
        setError(res.error || 'Gagal mendeteksi lokasi GPS.');
        return;
      }
      saveDevicePrayerLocation(res.location);
      setLocation(res.location);
      setShowCityPicker(false);
      onLocationChanged?.(res.location);
      await commitPrefsAndReschedule(prefs, res.location);
    } finally {
      setDetectingGps(false);
    }
  };

  const handlePickCity = async (loc: PrayerLocationConfig) => {
    if (isLocationLocked) return;
    setError('');
    setSyncNotice('');
    saveDevicePrayerLocation(loc);
    setLocation(loc);
    setShowCityPicker(false);
    onLocationChanged?.(loc);
    await commitPrefsAndReschedule(prefs, loc);
  };

  const handleToggleMaster = async () => {
    if (isSantri) return;
    await commitPrefsAndReschedule({ ...prefs, enabled: !prefs.enabled });
  };

  const handleToggleSlot = async (slot: PrayerNotifSlotKey) => {
    if (isSantri) return;
    await commitPrefsAndReschedule({
      ...prefs,
      slots: {
        ...prefs.slots,
        [slot]: !prefs.slots[slot],
      },
    });
  };

  const handleSoundModeChange = async (mode: PrayerNotificationSoundMode) => {
    if (isSantri && mode === 'silent') return;
    await commitPrefsAndReschedule({ ...prefs, soundMode: mode });
  };

  const handlePreviewAudio = (kind: 'adzan' | 'subuh' | 'chime') => {
    if (playingKind === kind) {
      stopAdzanAudio();
      return;
    }
    void playAdzanAudio(kind);
  };

  const getSlotTimeText = (slot: PrayerNotifSlotKey): string => {
    switch (slot) {
      case 'subuh':
        return formatMinutesToHHMM(todayPrayer.subuh);
      case 'dhuha':
        return formatMinutesToHHMM(todayPrayer.dhuhaStart);
      case 'dzuhur':
        return formatMinutesToHHMM(todayPrayer.dzuhur);
      case 'ashar':
        return formatMinutesToHHMM(todayPrayer.ashar);
      case 'maghrib':
        return formatMinutesToHHMM(todayPrayer.maghrib);
      case 'isya':
        return formatMinutesToHHMM(todayPrayer.isya);
    }
  };

  const soundModes: { value: PrayerNotificationSoundMode; label: string; desc: string }[] = isSantri
    ? [
        { value: 'adzan', label: 'Suara Adzan', desc: 'Adzan untuk 5 waktu + nada lembut Dhuha' },
        { value: 'chime', label: 'Nada Pengingat', desc: 'Nada lembut untuk semua waktu sholat' },
      ]
    : [
        { value: 'adzan', label: 'Suara Adzan', desc: 'Adzan 5 waktu + nada lembut Dhuha' },
        { value: 'chime', label: 'Nada Ringan', desc: 'Nada pengingat singkat' },
        { value: 'silent', label: 'Senyap', desc: 'Notifikasi teks tanpa suara' },
      ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-safe-modal sm:p-4">
      <div className="flex max-h-full sm:max-h-[92dvh] w-full max-w-xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                isSantri && isHaidActive
                  ? 'bg-rose-50 text-rose-700'
                  : prefs.enabled
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-500'
              }`}
            >
              {isSantri && isHaidActive ? (
                <Droplets className="h-4 w-4" />
              ) : prefs.enabled ? (
                <Bell className="h-4 w-4" />
              ) : (
                <BellOff className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                Pengingat Waktu Sholat &amp; Adzan
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {location.city_name} ({tzLabel}) · Standar Kemenag RI
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup pengingat sholat"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Role Status / Master Toggle */}
          {isSantri ? (
            isHaidActive ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
                <div className="flex items-center gap-2 font-bold">
                  <Droplets className="h-4 w-4 text-rose-600 shrink-0" />
                  <span>Pengingat Dijeda Otomatis (Mode Haid)</span>
                </div>
                <p className="mt-1 text-rose-800/90 leading-relaxed">
                  Semua notifikasi dan suara adzan otomatis berhenti selama Anda dalam status Udzur
                  Haid, dan akan aktif kembali otomatis saat Anda menandai Sudah Suci.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
                <div className="flex items-center gap-2 font-bold text-emerald-900">
                  <Lock className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                  <span>Aktif Permanen — Wajib Santri</span>
                </div>
                <p className="mt-1 text-emerald-900/80 leading-relaxed">
                  Pengingat waktu sholat aktif otomatis untuk Subuh, Dhuha, Dzuhur, Ashar, Maghrib,
                  dan Isya. Hanya berhenti otomatis saat Mode Haid aktif.
                </p>
              </div>
            )
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900">
                  Aktifkan Pengingat Sholat
                </div>
                <div className="text-xs text-slate-500">
                  Admin leluasa mengaktifkan atau menonaktifkan pengingat Adzan
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.enabled}
                onClick={handleToggleMaster}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                  prefs.enabled ? 'bg-emerald-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                    prefs.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}

          {/* Permission prompt if not granted */}
          {permission !== 'granted' && permission !== 'unsupported' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div className="min-w-0 flex-1">
                <div className="font-bold">Izin Notifikasi Belum Aktif</div>
                <div className="mt-0.5 text-amber-900/85">
                  {permission === 'denied'
                    ? 'Izin notifikasi diblokir. Aktifkan di Pengaturan HP / Browser agar Adzan dapat muncul.'
                    : 'Izinkan notifikasi agar pengingat masuk waktu sholat dapat tampil otomatis.'}
                </div>
              </div>
              {permission !== 'denied' && (
                <button
                  type="button"
                  onClick={handleRequestPermission}
                  className="min-h-[44px] shrink-0 rounded-xl bg-amber-600 px-3.5 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  Izinkan Notifikasi
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {syncNotice && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{syncNotice}</span>
            </div>
          )}

          {/* Device Location Selector */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  {isLocationLockedByPesantren ? (
                    <>
                      <Lock className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      <span>Mode Pesantren (Jadwal Seragam)</span>
                    </>
                  ) : isLocationLockedToday ? (
                    <>
                      <Lock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                      <span>Lokasi Hari Ini Terkunci</span>
                    </>
                  ) : (
                    <>
                      <MapPin className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      <span>
                        {isSantri ? 'Lokasi Daerah (Mode Luar Daerah)' : 'Lokasi Daerah Perangkat Ini'}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-0.5 text-sm font-bold text-slate-900">
                  {location.city_name}
                  {location.province ? `, ${location.province}` : ''}
                </div>
                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                  Zona {tzLabel} ·{' '}
                  {isLocationLockedByPesantren
                    ? 'Mengikuti Pesantren'
                    : location.source === 'gps'
                      ? 'Deteksi GPS'
                      : 'Pilihan Kota'}
                </div>
              </div>

              {!isLocationLocked && !isSantri && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDetectGps}
                    disabled={detectingGps}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {detectingGps ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Compass className="h-3.5 w-3.5" />
                    )}
                    <span>GPS</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCityPicker((prev) => !prev)}
                    className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {showCityPicker ? 'Tutup' : 'Pilih Kota'}
                  </button>
                </div>
              )}
            </div>

            {isLocationLockedByPesantren && (
              <p className="text-[11px] text-slate-500 leading-relaxed border-t border-slate-100 pt-2.5">
                Jadwal sholat &amp; laporan mengikuti lokasi pesantren dari Ustadzah.
              </p>
            )}

            {isLocationLockedToday && (
              <p className="text-[11px] text-amber-800 leading-relaxed border-t border-slate-100 pt-2.5">
                Terkunci setelah laporan pertama hari ini. Lokasi dapat diperbarui kembali besok.
              </p>
            )}

            {!isLocationLocked && isSantri && (
              <div className="border-t border-slate-100 pt-3 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDetectGps}
                    disabled={detectingGps}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {detectingGps ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Compass className="h-3.5 w-3.5" />
                    )}
                    <span>Deteksi GPS Asli</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCityPicker((prev) => !prev)}
                    className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    {showCityPicker ? 'Tutup' : 'Pilih Kota (Fallback)'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Prioritaskan GPS asli. Ganti kota manual dibatasi 1x per 24 jam.
                </p>
              </div>
            )}

            {!isLocationLocked && showCityPicker && (
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={cityQuery}
                    onChange={(e) => setCityQuery(e.target.value)}
                    placeholder="Cari nama kota / provinsi..."
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {filteredCities.map((city) => {
                    const active =
                      location.city_name === city.name && location.province === city.province;
                    return (
                      <button
                        key={city.id}
                        type="button"
                        onClick={() =>
                          void handlePickCity(buildLocationFromCity(city, location.minute_offset))
                        }
                        className={`w-full min-h-[44px] px-3 py-2 flex items-center justify-between text-left text-xs ${
                          active
                            ? 'bg-emerald-50 font-semibold text-emerald-900'
                            : 'bg-white text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        <span>
                          {city.name} <span className="text-slate-400">· {city.province}</span>
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatTzLabel(city.tzOffsetHours)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Sound Mode & Audio Preview */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
            <div className="text-xs font-bold text-slate-900">Mode Suara Pengingat</div>
            <div className={`grid gap-2 ${isSantri ? 'grid-cols-2' : 'grid-cols-3'}`}>
              {soundModes.map((opt) => {
                const selected = prefs.soundMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={!isSantri && !prefs.enabled}
                    onClick={() => void handleSoundModeChange(opt.value)}
                    className={`min-h-[48px] rounded-xl border px-3 py-2 text-left transition-colors disabled:opacity-45 ${
                      selected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.label}</div>
                    <div className="text-[10px] text-slate-500 leading-tight mt-0.5">
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-slate-100 pt-2.5 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-slate-500 mr-1">Tes Suara:</span>
              {(
                [
                  { kind: 'adzan', label: 'Adzan' },
                  { kind: 'subuh', label: 'Adzan Subuh' },
                  { kind: 'chime', label: 'Nada Dhuha' },
                ] as const
              ).map((btn) => {
                const isPlaying = playingKind === btn.kind;
                return (
                  <button
                    key={btn.kind}
                    type="button"
                    onClick={() => handlePreviewAudio(btn.kind)}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                      isPlaying
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {isPlaying ? (
                      <Square className="h-3 w-3 fill-current" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5 text-emerald-600" />
                    )}
                    <span>{isPlaying ? 'Stop' : btn.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 6 Prayer Notification Slots (Tahajud explicitly excluded) */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-900">
                Jadwal Pengingat Hari Ini ({localClock.tanggal})
              </h3>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">{tzLabel}</span>
            </div>

            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
              {PRAYER_NOTIF_SLOTS.map((slot) => {
                const isSlotOn = isSantri ? !isHaidActive : prefs.enabled && prefs.slots[slot];
                return (
                  <div
                    key={slot}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900">
                        {SHOLAT_LABEL_MAP[slot]}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {slot === 'dhuha'
                          ? 'Pengingat Dhuha (tetap 07:00)'
                          : 'Masuk waktu sholat'}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-xs font-semibold text-slate-800 tabular-nums">
                        {getSlotTimeText(slot)}
                      </span>

                      {isSantri ? (
                        <span
                          className={`text-[11px] font-semibold ${
                            isHaidActive ? 'text-rose-600' : 'text-emerald-700'
                          }`}
                        >
                          {isHaidActive ? 'Dijeda Haid' : 'Aktif'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          role="switch"
                          aria-label={`Pengingat ${SHOLAT_LABEL_MAP[slot]}`}
                          aria-checked={isSlotOn}
                          disabled={!prefs.enabled}
                          onClick={() => void handleToggleSlot(slot)}
                          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-40 ${
                            isSlotOn ? 'bg-emerald-600' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                              isSlotOn ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Waktu Tahajud (01:00 – Subuh) tidak memicu notifikasi atau suara adzan.{' '}
              {!isNative &&
                'Pada mode browser/web, suara adzan berbunyi saat aplikasi sedang terbuka; pada aplikasi Android (APK), pengingat tetap berbunyi otomatis di latar belakang.'}
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 px-5 py-3.5 flex items-center justify-end">
          <button
            type="button"
            onClick={handleClose}
            className="min-h-[44px] rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
};
