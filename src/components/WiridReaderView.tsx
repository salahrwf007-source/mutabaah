import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  Loader2,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Sun,
} from 'lucide-react';

export type WiridEntryType =
  | 'intro'
  | 'quran'
  | 'dhikr'
  | 'fatihah_tawassul'
  | 'heading'
  | 'dua';

export interface WiridEntryItem {
  id: number;
  type: WiridEntryType;
  text_ar: string;
  repeat_count?: number;
}

export interface WiridData {
  id: string;
  title_ar: string;
  title_latin: string;
  author_latin?: string;
  items: WiridEntryItem[];
}

interface WiridPrefs {
  theme: 'light' | 'dark';
  fontSize: number;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

interface WiridReaderViewProps {
  wiridId: string;
  dataUrl: string;
  backLabel?: string;
  onExit: () => void;
}

const PREFS_STORAGE_KEY = 'mutabaah_wirid_prefs_v2';
const MIN_FONT_SIZE = 16;
const MAX_FONT_SIZE = 34;
const DEFAULT_FONT_SIZE = 21;
const wiridCache = new Map<string, WiridData>();

function readPrefs(): WiridPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { theme: 'light', fontSize: DEFAULT_FONT_SIZE };
    const parsed = JSON.parse(raw) as Partial<WiridPrefs>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      fontSize:
        typeof parsed.fontSize === 'number'
          ? Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(parsed.fontSize)))
          : DEFAULT_FONT_SIZE,
    };
  } catch {
    return { theme: 'light', fontSize: DEFAULT_FONT_SIZE };
  }
}

function savePrefs(prefs: WiridPrefs) {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export const WiridReaderView: React.FC<WiridReaderViewProps> = ({
  wiridId,
  dataUrl,
  backLabel = 'Wirid & Bacaan',
  onExit,
}) => {
  const initialPrefs = useMemo(() => readPrefs(), []);
  const cached = wiridCache.get(wiridId) || null;

  const [data, setData] = useState<WiridData | null>(cached);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState('');

  const [theme, setTheme] = useState<'light' | 'dark'>(initialPrefs.theme);
  const [fontSize, setFontSize] = useState<number>(initialPrefs.fontSize);
  const [showFontPanel, setShowFontPanel] = useState(false);
  const [counts, setCounts] = useState<Record<number, number>>({});

  useEffect(() => {
    const existing = wiridCache.get(wiridId);
    if (existing) {
      setData(existing);
      setLoading(false);
    } else {
      setLoading(true);
    }

    let active = true;
    setError('');

    fetch(dataUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`Gagal memuat bacaan (HTTP ${res.status}).`);
        return res.json() as Promise<WiridData>;
      })
      .then((json) => {
        wiridCache.set(wiridId, json);
        if (!active) return;
        setData(json);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (!existing) {
          setError(err instanceof Error ? err.message : 'Gagal memuat bacaan.');
        }
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [wiridId, dataUrl]);

  useEffect(() => {
    savePrefs({ theme, fontSize });
  }, [theme, fontSize]);

  // Keep screen awake while reading
  useEffect(() => {
    let sentinel: WakeLockSentinelLike | null = null;
    let disposed = false;

    const acquireWakeLock = async () => {
      if (disposed || document.visibilityState !== 'visible') return;
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (!nav.wakeLock?.request) return;
      try {
        sentinel = await nav.wakeLock.request('screen');
      } catch {
        // Ignore unsupported browsers
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void acquireWakeLock();
    };

    void acquireWakeLock();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, []);

  const hasAnyCount = useMemo(
    () => Object.values(counts).some((value) => value > 0),
    [counts]
  );

  const handleIncrement = (itemId: number, target: number) => {
    setCounts((prev) => {
      const current = prev[itemId] || 0;
      if (current >= target) return prev;
      return { ...prev, [itemId]: current + 1 };
    });
  };

  const handleResetItem = (itemId: number) => {
    setCounts((prev) => {
      if (!prev[itemId]) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  };

  const handleResetAll = () => {
    setCounts({});
  };

  const rootThemeClass = theme === 'dark' ? 'dark' : '';
  const lineHeight = useMemo(() => {
    const ratio = (fontSize - MIN_FONT_SIZE) / (MAX_FONT_SIZE - MIN_FONT_SIZE);
    return Number((1.92 - ratio * 0.14).toFixed(2));
  }, [fontSize]);

  return createPortal(
    <div className={rootThemeClass}>
      <div className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-slate-50 dark:bg-[#11151A] text-slate-900 dark:text-[#ECE5D8]">
        {/* Top Toolbar */}
        <header className="shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#11151A]/95 backdrop-blur-sm pt-safe">
          <div className="mx-auto flex h-13 max-w-[740px] items-center justify-between gap-1 px-2 sm:px-4">
            <button
              type="button"
              onClick={onExit}
              aria-label={`Kembali ke ${backLabel}`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden xs:inline sm:inline">{backLabel}</span>
            </button>

            <div className="min-w-0 flex-1 text-center px-1">
              <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                {data?.title_latin || 'Memuat...'}
              </div>
              {data?.author_latin && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {data.author_latin}
                </div>
              )}
            </div>

            <div className="flex items-center shrink-0">
              {hasAnyCount && (
                <button
                  type="button"
                  onClick={handleResetAll}
                  aria-label="Reset semua hitungan dzikir"
                  title="Reset semua hitungan"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowFontPanel((v) => !v)}
                aria-label="Atur ukuran huruf Arab"
                aria-expanded={showFontPanel}
                className={`inline-flex min-h-[40px] items-center gap-1 rounded-xl px-2.5 text-xs font-bold transition-colors ${
                  showFontPanel
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>Aa</span>
                <span className="font-mono text-[10px] font-medium opacity-75 tabular-nums">
                  {fontSize}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                aria-label="Ubah mode gelap atau terang"
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4.5 w-4.5 text-amber-400" />
                ) : (
                  <Moon className="h-4.5 w-4.5" />
                )}
              </button>
            </div>
          </div>

          {showFontPanel && (
            <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#151A21] px-3 sm:px-4 py-2.5">
              <div className="mx-auto flex max-w-[680px] items-center gap-2 sm:gap-3">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  Ukuran
                </span>
                <button
                  type="button"
                  onClick={() => setFontSize((s) => Math.max(MIN_FONT_SIZE, s - 1))}
                  disabled={fontSize <= MIN_FONT_SIZE}
                  aria-label="Perkecil huruf"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="range"
                  min={MIN_FONT_SIZE}
                  max={MAX_FONT_SIZE}
                  step={1}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                  aria-label="Ukuran huruf Arab"
                  className="flex-1 accent-emerald-700 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setFontSize((s) => Math.min(MAX_FONT_SIZE, s + 1))}
                  disabled={fontSize >= MAX_FONT_SIZE}
                  aria-label="Perbesar huruf"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums w-10 text-right">
                  {fontSize}px
                </span>
              </div>
            </div>
          )}
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 min-h-0 overflow-y-auto px-2.5 sm:px-5 py-3 sm:py-4 pb-safe">
          {loading ? (
            <div className="flex h-full min-h-[50dvh] flex-col items-center justify-center text-slate-500 dark:text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-700 dark:text-emerald-400" />
              <span className="mt-2.5 text-xs">Memuat bacaan...</span>
            </div>
          ) : error || !data ? (
            <div className="mx-auto flex max-w-md flex-col items-center justify-center rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-white dark:bg-slate-900 p-6 text-center text-xs text-rose-700 dark:text-rose-400">
              <p>{error || 'Data bacaan tidak tersedia.'}</p>
              <button
                type="button"
                onClick={onExit}
                className="mt-4 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 text-xs font-semibold text-slate-900 dark:text-slate-100"
              >
                Kembali
              </button>
            </div>
          ) : (
            <div className="mx-auto max-w-[700px] space-y-2 sm:space-y-2.5 pb-8">
              {/* Ornamental Arabic Title Banner */}
              <div
                dir="rtl"
                lang="ar"
                className="rounded-xl sm:rounded-2xl border border-emerald-200/80 dark:border-amber-500/35 bg-white dark:bg-[#171C23] px-4 py-3 sm:py-3.5 text-center shadow-xs"
              >
                <h1 className="font-uthmani text-xl sm:text-2xl leading-[1.55] text-emerald-900 dark:text-amber-100">
                  {data.title_ar}
                </h1>
                {data.author_latin && (
                  <p dir="ltr" className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {data.author_latin}
                  </p>
                )}
              </div>

              {/* Entries */}
              {data.items.map((item) => {
                if (item.type === 'heading') {
                  return (
                    <div
                      key={item.id}
                      dir="rtl"
                      lang="ar"
                      className="flex items-center gap-3 pt-2 pb-0.5 px-1"
                    >
                      <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                      <span className="font-uthmani text-base sm:text-lg font-normal text-emerald-800 dark:text-amber-300">
                        {item.text_ar}
                      </span>
                      <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                    </div>
                  );
                }

                const targetRepeat =
                  typeof item.repeat_count === 'number' && item.repeat_count > 1
                    ? item.repeat_count
                    : 0;
                const currentCount = counts[item.id] || 0;
                const isDone = targetRepeat > 0 && currentCount >= targetRepeat;

                const cardAccentClass =
                  item.type === 'fatihah_tawassul'
                    ? 'border-r-4 border-r-emerald-600/70 dark:border-r-emerald-500/60'
                    : item.type === 'dua'
                      ? 'border-r-4 border-r-amber-500/70 dark:border-r-amber-400/60'
                      : '';

                return (
                  <article
                    key={item.id}
                    className={`rounded-xl sm:rounded-2xl border transition-colors px-3.5 sm:px-5 py-2.5 sm:py-3.5 ${cardAccentClass} ${
                      isDone
                        ? 'border-emerald-300 dark:border-emerald-700/70 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171C23]'
                    }`}
                  >
                    <div className="space-y-2.5">
                      {item.text_ar.split('\n').map((paragraph, pIdx) => (
                        <p
                          key={pIdx}
                          dir="rtl"
                          lang="ar"
                          style={{
                            fontSize: `${fontSize}px`,
                            lineHeight,
                          }}
                          className="font-uthmani text-right text-slate-900 dark:text-[#EFE9DC] break-words"
                        >
                          {paragraph}
                        </p>
                      ))}
                    </div>

                    {targetRepeat > 0 && (
                      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                          {targetRepeat}×
                        </span>

                        <div className="flex items-center gap-2">
                          {currentCount > 0 && (
                            <button
                              type="button"
                              onClick={() => handleResetItem(item.id)}
                              aria-label="Ulangi hitungan item ini"
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleIncrement(item.id, targetRepeat)}
                            aria-label={`Hitung bacaan ${currentCount} dari ${targetRepeat}`}
                            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-bold tabular-nums transition-all active:scale-95 ${
                              isDone
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                            }`}
                          >
                            {isDone ? (
                              <>
                                <Check className="h-3.5 w-3.5" />
                                <span>
                                  Selesai ({currentCount}/{targetRepeat})
                                </span>
                              </>
                            ) : (
                              <span>
                                Hitung: {currentCount} / {targetRepeat}
                              </span>
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </main>
      </div>
    </div>,
    document.body
  );
};
