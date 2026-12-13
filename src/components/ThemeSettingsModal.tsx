import React, { useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  Loader2,
  LogOut,
  Minus,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  ACCENT_PRESETS,
  DARK_BG_PRESETS,
  LIGHT_BG_PRESETS,
  compressBackgroundImage,
  useAppTheme,
} from '../lib/theme';
import { useBackHandler } from '../lib/backNavigation';
import { VECTOR_WALLPAPERS, VectorWallpaperSvg } from '../lib/vectorWallpapers';

interface ThemeSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLogout?: () => void;
}

export const ThemeSettingsModal: React.FC<ThemeSettingsModalProps> = ({
  isOpen,
  onClose,
  onLogout,
}) => {
  const {
    theme,
    storageError,
    setMode,
    setAccentColor,
    setBgColor,
    setBgVectorId,
    setBgImage,
    setBgImageOpacity,
    resetTheme,
    clearStorageError,
  } = useAppTheme();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processingImage, setProcessingImage] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [confirmLogout, setConfirmLogout] = useState(false);

  const handleClose = () => {
    setConfirmLogout(false);
    onClose();
  };

  useBackHandler(isOpen, handleClose);

  if (!isOpen) return null;

  const isDark = theme.mode === 'dark';
  const activeBgColor = isDark ? theme.darkBgColor : theme.lightBgColor;
  const bgPresets = isDark ? DARK_BG_PRESETS : LIGHT_BG_PRESETS;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError('');
    clearStorageError();
    if (!file.type.startsWith('image/')) {
      setUploadError('Pilih file gambar (JPG, PNG, atau WebP).');
      return;
    }

    setProcessingImage(true);
    try {
      const compressed = await compressBackgroundImage(file);
      setBgImage(compressed);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal memproses foto.');
    } finally {
      setProcessingImage(false);
    }
  };

  return (
    <div
      className="app-shell fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-safe-modal sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="theme-settings-title"
    >
      <div className="theme-modal-surface flex max-h-full sm:max-h-[90dvh] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Settings className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 id="theme-settings-title" className="text-base font-bold text-slate-900">
                Pengaturan Tema
              </h2>
              <p className="text-[11px] text-slate-500">
                Mode gelap/terang, warna aplikasi, &amp; foto background
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup pengaturan tema"
            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* 1. Mode Terang / Gelap */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Mode Tampilan
              </h3>
              <span className="text-[11px] text-slate-500">
                {isDark ? 'Mode Gelap · Tulisan terang' : 'Mode Terang'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setMode('light')}
                className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-all ${
                  !isDark
                    ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Sun className="h-4 w-4" />
                <span>Terang</span>
              </button>

              <button
                type="button"
                onClick={() => setMode('dark')}
                className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-all ${
                  isDark
                    ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Moon className="h-4 w-4" />
                <span>Gelap</span>
              </button>
            </div>
          </section>

          {/* 2. Warna Aplikasi (Aksen) */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Palette className="h-3.5 w-3.5" />
                Warna Aplikasi
              </h3>
              <span className="font-mono text-[11px] text-slate-500 uppercase">
                {theme.accentColor}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {ACCENT_PRESETS.map((preset) => {
                const active = theme.accentColor.toLowerCase() === preset.value.toLowerCase();
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setAccentColor(preset.value)}
                    title={preset.label}
                    aria-label={`Warna aplikasi ${preset.label}`}
                    className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition-transform active:scale-95 ${
                      active ? 'border-slate-900 scale-105' : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: preset.value }}
                  >
                    {active && <Check className="h-4 w-4 text-white drop-shadow-xs" />}
                  </button>
                );
              })}

              <label
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-100"
                title="Pilih warna aplikasi kustom"
              >
                <input
                  type="color"
                  value={theme.accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                  aria-label="Pilih warna aplikasi kustom"
                />
                <span>Kustom</span>
              </label>
            </div>
          </section>

          {/* 3. Warna Background */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Warna Background ({isDark ? 'Mode Gelap' : 'Mode Terang'})
              </h3>
              <span className="font-mono text-[11px] text-slate-500 uppercase">
                {activeBgColor}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {bgPresets.map((preset) => {
                const active = activeBgColor.toLowerCase() === preset.value.toLowerCase();
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setBgColor(preset.value)}
                    title={preset.label}
                    aria-label={`Background ${preset.label}`}
                    className={`flex h-9 w-9 items-center justify-center rounded-full border-2 transition-transform active:scale-95 ${
                      active
                        ? 'border-emerald-600 scale-105'
                        : 'border-slate-300 hover:scale-105'
                    }`}
                    style={{ backgroundColor: preset.value }}
                  >
                    {active && (
                      <Check
                        className={`h-4 w-4 ${isDark ? 'text-white' : 'text-emerald-700'}`}
                      />
                    )}
                  </button>
                );
              })}

              <label
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-100"
                title="Pilih warna background kustom"
              >
                <input
                  type="color"
                  value={activeBgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                  aria-label="Pilih warna background kustom"
                />
                <span>Kustom</span>
              </label>
            </div>
          </section>

          {/* 4. Ilustrasi Vektor Estetik */}
          <section className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                  Ilustrasi Vektor Estetik
                </h3>
                <p className="text-[11px] text-slate-500">
                  Pilih ilustrasi vektor yang tajam &amp; menyatu dengan warna tema
                </p>
              </div>
              {theme.bgVectorId && (
                <button
                  type="button"
                  onClick={() => setBgVectorId(null)}
                  className="inline-flex min-h-[30px] items-center rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Matikan
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setBgVectorId(null);
                  setBgImage(null);
                }}
                className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                  !theme.bgVectorId && !theme.bgImageDataUrl
                    ? 'border-emerald-600 ring-2 ring-emerald-600/20'
                    : 'border-slate-200 hover:border-emerald-300'
                }`}
              >
                <div
                  className="flex h-14 w-full items-center justify-center text-[10px] font-medium text-slate-400"
                  style={{ backgroundColor: activeBgColor }}
                >
                  Polos
                </div>
                <div className="w-full bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 truncate">
                  Tanpa Gambar
                </div>
              </button>

              {VECTOR_WALLPAPERS.map((vw) => {
                const active = theme.bgVectorId === vw.id;
                return (
                  <button
                    key={vw.id}
                    type="button"
                    onClick={() => setBgVectorId(vw.id)}
                    className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                      active
                        ? 'border-emerald-600 ring-2 ring-emerald-600/20'
                        : 'border-slate-200 hover:border-emerald-300'
                    }`}
                  >
                    <div
                      className="relative h-14 w-full overflow-hidden"
                      style={{ backgroundColor: activeBgColor }}
                    >
                      <VectorWallpaperSvg id={vw.id} isDark={isDark} className="h-full w-full" />
                      {active && (
                        <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white shadow-xs">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <div className="w-full bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 truncate">
                      {vw.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 5. Foto Background Sendiri & Pengatur Opasitas */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Foto Background Sendiri
                </h3>
                <p className="text-[11px] text-slate-500">
                  Opsional jika ingin memakai foto dari perangkat
                </p>
              </div>
              {theme.bgImageDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setUploadError('');
                    clearStorageError();
                    setBgImage(null);
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 hover:opacity-90"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus
                </button>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />

            {theme.bgImageDataUrl ? (
              <div
                className="relative h-24 w-full overflow-hidden rounded-xl border border-slate-200"
                style={{ backgroundColor: activeBgColor }}
              >
                <div
                  className="absolute inset-0 bg-cover bg-center"
                  style={{
                    backgroundImage: `url("${theme.bgImageDataUrl}")`,
                    opacity: theme.bgImageOpacity / 100,
                  }}
                />
                <div className="relative z-10 flex h-full items-end justify-between p-2.5">
                  <span className="rounded-lg bg-slate-900/70 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs">
                    Foto Aktif · {theme.bgImageOpacity}%
                  </span>
                  <button
                    type="button"
                    disabled={processingImage}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-white/95 px-3 text-xs font-semibold text-slate-800 shadow-xs hover:bg-white"
                  >
                    {processingImage ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" />
                    )}
                    Ganti Foto
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={processingImage}
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full min-h-[52px] items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:border-emerald-400 hover:bg-emerald-50/40 transition-colors"
              >
                {processingImage ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                    <span>Memproses foto...</span>
                  </>
                ) : (
                  <>
                    <ImagePlus className="h-4 w-4 text-emerald-600" />
                    <span>Pilih Foto dari Perangkat</span>
                  </>
                )}
              </button>
            )}

            {(theme.bgVectorId || theme.bgImageDataUrl) && (
              <div className="space-y-1.5 pt-1 border-t border-slate-200/80">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    {theme.bgVectorId ? 'Opasitas Ilustrasi Vektor' : 'Opasitas Foto'}
                  </span>
                  <span className="font-mono font-bold text-emerald-700 tabular-nums">
                    {theme.bgImageOpacity}%
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBgImageOpacity(theme.bgImageOpacity - 5)}
                    disabled={theme.bgImageOpacity <= 0}
                    aria-label="Kurangi opasitas"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={theme.bgImageOpacity}
                    onChange={(e) => setBgImageOpacity(Number(e.target.value))}
                    aria-label="Atur opasitas background"
                    className="flex-1 accent-emerald-600 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => setBgImageOpacity(theme.bgImageOpacity + 5)}
                    disabled={theme.bgImageOpacity >= 100}
                    aria-label="Tambah opasitas"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {(uploadError || storageError) && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-medium text-red-700">
                {uploadError || storageError}
              </p>
            )}
          </section>

          {onLogout && (
            <section className="pt-2 border-t border-slate-200/80 space-y-2">
              {!confirmLogout ? (
                <button
                  type="button"
                  onClick={() => setConfirmLogout(true)}
                  className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50/70 px-4 text-xs font-semibold text-red-700 hover:bg-red-100/80 transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Keluar Akun</span>
                </button>
              ) : (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 space-y-2.5">
                  <p className="text-xs font-medium text-red-800 text-center">
                    Yakin ingin keluar dari akun saat ini?
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmLogout(false)}
                      className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmLogout(false);
                        onClose();
                        onLogout();
                      }}
                      className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Ya, Keluar</span>
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-5 py-3.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setUploadError('');
              resetTheme();
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Default
          </button>

          <button
            type="button"
            onClick={handleClose}
            className="min-h-[40px] rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
};
