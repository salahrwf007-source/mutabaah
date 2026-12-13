import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { VECTOR_WALLPAPERS, VectorWallpaperSvg } from './vectorWallpapers';
import type { VectorWallpaperId } from './vectorWallpapers';

export type ThemeMode = 'light' | 'dark';

export interface AppThemeConfig {
  mode: ThemeMode;
  accentColor: string;
  lightBgColor: string;
  darkBgColor: string;
  bgVectorId: VectorWallpaperId | null;
  bgImageDataUrl: string | null;
  bgImageOpacity: number; // 0..100
}

export interface ColorPreset {
  label: string;
  value: string;
}

export const ACCENT_PRESETS: ColorPreset[] = [
  { label: 'Zamrud', value: '#059669' },
  { label: 'Safir', value: '#2563eb' },
  { label: 'Nila', value: '#4f46e5' },
  { label: 'Toska', value: '#0d9488' },
  { label: 'Ungu', value: '#7c3aed' },
  { label: 'Mawar', value: '#e11d48' },
  { label: 'Emas', value: '#d97706' },
];

export const LIGHT_BG_PRESETS: ColorPreset[] = [
  { label: 'Abu Lembut', value: '#f8fafc' },
  { label: 'Putih Bersih', value: '#ffffff' },
  { label: 'Krem Hangat', value: '#faf6ee' },
  { label: 'Mint Lembut', value: '#f0fdf4' },
  { label: 'Biru Langit', value: '#f0f9ff' },
  { label: 'Lavender', value: '#f5f3ff' },
];

export const DARK_BG_PRESETS: ColorPreset[] = [
  { label: 'Biru Malam', value: '#0f172a' },
  { label: 'Hitam Pekat', value: '#09090b' },
  { label: 'Zamrud Gelap', value: '#061a14' },
  { label: 'Abu Arang', value: '#18181b' },
  { label: 'Cokelat Malam', value: '#1c1512' },
  { label: 'Nila Gelap', value: '#121329' },
];

export const DEFAULT_THEME: AppThemeConfig = {
  mode: 'light',
  accentColor: '#059669',
  lightBgColor: '#f8fafc',
  darkBgColor: '#0f172a',
  bgVectorId: null,
  bgImageDataUrl: null,
  bgImageOpacity: 45,
};

const THEME_STORAGE_KEY = 'mutabaah_app_theme_v1';
const READER_PREF_KEYS = [
  'mutabaah_qasidah_prefs_v1',
  'mutabaah_wirid_prefs_v1',
  'mutabaah_yasin_prefs_v1',
];

function isValidHex(hex: unknown): hex is string {
  return typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex);
}

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }

  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

function buildAccentScale(hex: string): Record<string, string> {
  const { h, s, l } = hexToHsl(hex);
  const clamped600L = Math.min(44, Math.max(32, l));
  const softS = Math.min(s, 88);

  return {
    '50': `hsl(${h} ${Math.min(100, softS)}% 96%)`,
    '100': `hsl(${h} ${Math.min(95, softS)}% 91%)`,
    '200': `hsl(${h} ${Math.min(92, softS)}% 82%)`,
    '300': `hsl(${h} ${Math.min(90, softS)}% 70%)`,
    '400': `hsl(${h} ${Math.min(90, s)}% 58%)`,
    '500': `hsl(${h} ${s}% 48%)`,
    '600': `hsl(${h} ${s}% ${clamped600L}%)`,
    '700': `hsl(${h} ${s}% ${Math.max(24, clamped600L - 7)}%)`,
    '800': `hsl(${h} ${Math.min(95, s)}% ${Math.max(19, clamped600L - 13)}%)`,
    '900': `hsl(${h} ${Math.min(95, s)}% ${Math.max(14, clamped600L - 19)}%)`,
    '950': `hsl(${h} ${Math.min(95, s)}% 10%)`,
  };
}

function isValidVectorId(val: unknown): val is VectorWallpaperId {
  return typeof val === 'string' && VECTOR_WALLPAPERS.some((v) => v.id === val);
}

function readStoredTheme(): AppThemeConfig {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return DEFAULT_THEME;
    const parsed = JSON.parse(raw) as Partial<AppThemeConfig>;
    const bgImageDataUrl =
      typeof parsed.bgImageDataUrl === 'string' && parsed.bgImageDataUrl.startsWith('data:image/')
        ? parsed.bgImageDataUrl
        : null;
    const bgVectorId = !bgImageDataUrl && isValidVectorId(parsed.bgVectorId) ? parsed.bgVectorId : null;
    return {
      mode: parsed.mode === 'dark' ? 'dark' : 'light',
      accentColor: isValidHex(parsed.accentColor) ? parsed.accentColor : DEFAULT_THEME.accentColor,
      lightBgColor: isValidHex(parsed.lightBgColor) ? parsed.lightBgColor : DEFAULT_THEME.lightBgColor,
      darkBgColor: isValidHex(parsed.darkBgColor) ? parsed.darkBgColor : DEFAULT_THEME.darkBgColor,
      bgVectorId,
      bgImageDataUrl,
      bgImageOpacity:
        typeof parsed.bgImageOpacity === 'number'
          ? Math.min(100, Math.max(0, Math.round(parsed.bgImageOpacity)))
          : DEFAULT_THEME.bgImageOpacity,
    };
  } catch {
    return DEFAULT_THEME;
  }
}

function persistTheme(theme: AppThemeConfig): boolean {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(theme));
    return true;
  } catch {
    return false;
  }
}

function syncReaderModePrefs(mode: ThemeMode) {
  for (const key of READER_PREF_KEYS) {
    try {
      const raw = window.localStorage.getItem(key);
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      parsed.theme = mode;
      window.localStorage.setItem(key, JSON.stringify(parsed));
    } catch {
      // Ignore storage errors
    }
  }
}

function applyThemeToDocument(theme: AppThemeConfig) {
  const root = document.documentElement;
  const activeBg = theme.mode === 'dark' ? theme.darkBgColor : theme.lightBgColor;

  root.classList.toggle('app-dark', theme.mode === 'dark');
  root.classList.toggle('has-bg-image', Boolean(theme.bgImageDataUrl || theme.bgVectorId));

  root.style.setProperty('--app-bg', activeBg);

  const scale = buildAccentScale(theme.accentColor);
  for (const [shade, val] of Object.entries(scale)) {
    root.style.setProperty(`--color-emerald-${shade}`, val);
  }
  root.style.setProperty('--app-accent-base', scale['600']);
  root.style.setProperty('--app-accent-light', scale['400']);
  root.style.setProperty('--app-accent-pale', scale['200']);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme.mode === 'dark' ? activeBg : scale['600']);
  }

  if (typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform()) {
    void SystemBars.setStyle({
      style: theme.mode === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
    }).catch(() => {
      // Ignore if SystemBars plugin is unavailable in a given WebView wrapper
    });
  }
}

export async function compressBackgroundImage(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file gambar.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Format gambar tidak didukung.'));
    el.src = dataUrl;
  });

  const maxSide = 1440;
  let targetW = img.naturalWidth || img.width;
  let targetH = img.naturalHeight || img.height;

  if (targetW > maxSide || targetH > maxSide) {
    if (targetW >= targetH) {
      targetH = Math.round((targetH * maxSide) / targetW);
      targetW = maxSide;
    } else {
      targetW = Math.round((targetW * maxSide) / targetH);
      targetH = maxSide;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, targetW);
  canvas.height = Math.max(1, targetH);
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let compressed = canvas.toDataURL('image/jpeg', 0.8);
  if (compressed.length > 900_000) {
    compressed = canvas.toDataURL('image/jpeg', 0.62);
  }
  return compressed;
}

interface ThemeContextValue {
  theme: AppThemeConfig;
  storageError: string;
  setMode: (mode: ThemeMode) => void;
  setAccentColor: (hex: string) => void;
  setBgColor: (hex: string) => void;
  setBgVectorId: (id: VectorWallpaperId | null) => void;
  setBgImage: (dataUrl: string | null) => void;
  setBgImageOpacity: (opacity: number) => void;
  resetTheme: () => void;
  clearStorageError: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<AppThemeConfig>(() => {
    const initial = readStoredTheme();
    if (typeof document !== 'undefined') {
      applyThemeToDocument(initial);
    }
    return initial;
  });
  const [storageError, setStorageError] = useState('');

  useEffect(() => {
    applyThemeToDocument(theme);
    const saved = persistTheme(theme);
    if (!saved && theme.bgImageDataUrl) {
      setStorageError('Ukuran foto terlalu besar untuk disimpan di browser. Coba pilih foto yang lebih kecil.');
    }
  }, [theme]);

  const setMode = useCallback((mode: ThemeMode) => {
    setStorageError('');
    syncReaderModePrefs(mode);
    setTheme((prev) => ({ ...prev, mode }));
  }, []);

  const setAccentColor = useCallback((accentColor: string) => {
    if (!isValidHex(accentColor)) return;
    setTheme((prev) => ({ ...prev, accentColor }));
  }, []);

  const setBgColor = useCallback((hex: string) => {
    if (!isValidHex(hex)) return;
    setTheme((prev) =>
      prev.mode === 'dark' ? { ...prev, darkBgColor: hex } : { ...prev, lightBgColor: hex }
    );
  }, []);

  const setBgVectorId = useCallback((bgVectorId: VectorWallpaperId | null) => {
    setStorageError('');
    setTheme((prev) => ({
      ...prev,
      bgVectorId,
      bgImageDataUrl: bgVectorId ? null : prev.bgImageDataUrl,
    }));
  }, []);

  const setBgImage = useCallback((bgImageDataUrl: string | null) => {
    setStorageError('');
    setTheme((prev) => ({
      ...prev,
      bgImageDataUrl,
      bgVectorId: bgImageDataUrl ? null : prev.bgVectorId,
    }));
  }, []);

  const setBgImageOpacity = useCallback((opacity: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(opacity)));
    setTheme((prev) => ({ ...prev, bgImageOpacity: clamped }));
  }, []);

  const resetTheme = useCallback(() => {
    setStorageError('');
    syncReaderModePrefs(DEFAULT_THEME.mode);
    setTheme(DEFAULT_THEME);
  }, []);

  const clearStorageError = useCallback(() => setStorageError(''), []);

  return (
    <ThemeContext.Provider
      value={{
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
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export function useAppTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useAppTheme must be used within ThemeProvider');
  }
  return ctx;
}

export const AppThemeBackdrop: React.FC = () => {
  const { theme } = useAppTheme();
  const isDark = theme.mode === 'dark';
  const activeBg = isDark ? theme.darkBgColor : theme.lightBgColor;
  const layerOpacity = Math.min(1, Math.max(0, theme.bgImageOpacity / 100));

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden transition-colors duration-200"
      style={{ backgroundColor: activeBg }}
    >
      {theme.bgVectorId && (
        <div
          className="absolute inset-0 transition-opacity duration-150"
          style={{ opacity: layerOpacity }}
        >
          <VectorWallpaperSvg id={theme.bgVectorId} isDark={isDark} className="h-full w-full" />
        </div>
      )}
      {!theme.bgVectorId && theme.bgImageDataUrl && (
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat transition-opacity duration-150"
          style={{
            backgroundImage: `url("${theme.bgImageDataUrl}")`,
            opacity: layerOpacity,
          }}
        />
      )}
    </div>
  );
};
