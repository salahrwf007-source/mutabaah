import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Languages,
  Loader2,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Sun,
} from 'lucide-react';
import { renderArabicWithPlainDigits } from '../lib/arabicText';

export interface QasidahBait {
  id: number;
  shatr_1: string;
  shatr_2: string;
  shatr_3?: string;
  translation?: string;
  repeat_count?: number;
  is_reff?: boolean;
}

export interface QasidahStanza {
  id: number;
  title_ar?: string;
  title_latin?: string;
  baits: QasidahBait[];
}

export interface QasidahData {
  id: string;
  title_ar: string;
  title_latin: string;
  author_ar?: string;
  author_latin?: string;
  stanzas: QasidahStanza[];
}

interface QasidahPrefs {
  theme: 'light' | 'dark';
  fontSize: number;
  showTranslation: boolean;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

interface QasidahReaderViewProps {
  qasidahId: string;
  dataUrl: string;
  initialStanzaId?: number | null;
}

const PREFS_STORAGE_KEY = 'mutabaah_qasidah_prefs_v1';
const MIN_FONT_SIZE = 16;
const MAX_FONT_SIZE = 34;
const DEFAULT_FONT_SIZE = 21;
const qasidahCache = new Map<string, QasidahData>();

function readPrefs(): QasidahPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return { theme: 'light', fontSize: DEFAULT_FONT_SIZE, showTranslation: true };
    }
    const parsed = JSON.parse(raw) as Partial<QasidahPrefs>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      fontSize:
        typeof parsed.fontSize === 'number'
          ? Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(parsed.fontSize)))
          : DEFAULT_FONT_SIZE,
      showTranslation: parsed.showTranslation !== false,
    };
  } catch {
    return { theme: 'light', fontSize: DEFAULT_FONT_SIZE, showTranslation: true };
  }
}

function savePrefs(prefs: QasidahPrefs) {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export const QasidahReaderView: React.FC<QasidahReaderViewProps> = ({
  qasidahId,
  dataUrl,
  initialStanzaId = null,
}) => {
  const initialPrefs = useMemo(() => readPrefs(), []);
  const cached = qasidahCache.get(qasidahId) || null;

  const [data, setData] = useState<QasidahData | null>(cached);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState('');

  const [theme, setTheme] = useState<'light' | 'dark'>(initialPrefs.theme);
  const [fontSize, setFontSize] = useState<number>(initialPrefs.fontSize);
  const [showTranslation, setShowTranslation] = useState<boolean>(initialPrefs.showTranslation);
  const [showFontPanel, setShowFontPanel] = useState(false);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [activeStanzaId, setActiveStanzaId] = useState<number | null>(initialStanzaId);

  const mainScrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setActiveStanzaId(initialStanzaId);
  }, [initialStanzaId, qasidahId]);

  useEffect(() => {
    const existing = qasidahCache.get(qasidahId);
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
        if (!res.ok) throw new Error(`Gagal memuat qasidah (HTTP ${res.status}).`);
        return res.json() as Promise<QasidahData>;
      })
      .then((json) => {
        qasidahCache.set(qasidahId, json);
        if (!active) return;
        setData(json);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (!existing) {
          setError(err instanceof Error ? err.message : 'Gagal memuat qasidah.');
        }
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [qasidahId, dataUrl]);

  useEffect(() => {
    savePrefs({ theme, fontSize, showTranslation });
  }, [theme, fontSize, showTranslation]);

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

  const handleIncrement = (baitId: number, target: number) => {
    setCounts((prev) => {
      const current = prev[baitId] || 0;
      if (current >= target) return prev;
      return { ...prev, [baitId]: current + 1 };
    });
  };

  const handleResetBait = (baitId: number) => {
    setCounts((prev) => {
      if (!prev[baitId]) return prev;
      const next = { ...prev };
      delete next[baitId];
      return next;
    });
  };

  const rootThemeClass = theme === 'dark' ? 'dark' : '';
  const lineHeight = useMemo(() => {
    const ratio = (fontSize - MIN_FONT_SIZE) / (MAX_FONT_SIZE - MIN_FONT_SIZE);
    return Number((1.9 - ratio * 0.14).toFixed(2));
  }, [fontSize]);

  const stanzasList = data?.stanzas ?? [];
  const hasNamedStanzas = stanzasList.some((s) => Boolean(s.title_ar || s.title_latin));
  const activeStanzaIndex =
    activeStanzaId !== null ? stanzasList.findIndex((s) => s.id === activeStanzaId) : -1;
  const activeStanza = activeStanzaIndex >= 0 ? stanzasList[activeStanzaIndex] : null;
  const visibleStanzas = activeStanza ? [activeStanza] : stanzasList;
  const prevStanza = activeStanzaIndex > 0 ? stanzasList[activeStanzaIndex - 1] : null;
  const nextStanza =
    activeStanzaIndex >= 0 && activeStanzaIndex < stanzasList.length - 1
      ? stanzasList[activeStanzaIndex + 1]
      : null;

  const handleSwitchStanza = (nextId: number | null) => {
    setActiveStanzaId(nextId);
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return createPortal(
    <div className={rootThemeClass}>
      <div className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-slate-50 dark:bg-[#11151A] text-slate-900 dark:text-[#ECE5D8]">
        {/* Top Toolbar */}
        <header className="shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#11151A]/95 backdrop-blur-sm pt-safe">
          <div className="mx-auto flex h-13 max-w-[760px] items-center justify-between gap-2 px-3 sm:px-4">
            <div className="min-w-0 flex-1 text-left">
              <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                {data?.title_latin || 'Memuat...'}
                {activeStanza ? ` · Fashl ${activeStanza.id}` : ''}
              </div>
              {data?.author_latin && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeStanza?.title_latin || data.author_latin}
                </div>
              )}
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              {hasAnyCount && (
                <button
                  type="button"
                  onClick={() => setCounts({})}
                  aria-label="Reset semua hitungan"
                  title="Reset semua hitungan"
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowTranslation((v) => !v)}
                aria-label="Tampilkan atau sembunyikan terjemah"
                aria-pressed={showTranslation}
                className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition-colors ${
                  showTranslation
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Languages className="h-3.5 w-3.5" />
                <span className="hidden xs:inline sm:inline">Terjemah</span>
              </button>

              <button
                type="button"
                onClick={() => setShowFontPanel((v) => !v)}
                aria-label="Atur ukuran huruf Arab"
                aria-expanded={showFontPanel}
                className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl px-2 text-xs font-bold transition-colors ${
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
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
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
              <div className="mx-auto flex max-w-[720px] items-center gap-2 sm:gap-3">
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
        <main ref={mainScrollRef} className="flex-1 min-h-0 overflow-y-auto px-2.5 sm:px-5 py-3 sm:py-4 pb-safe">
          {loading ? (
            <div className="flex h-full min-h-[50dvh] flex-col items-center justify-center text-slate-500 dark:text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-700 dark:text-emerald-400" />
              <span className="mt-2.5 text-xs">Memuat qasidah...</span>
            </div>
          ) : error || !data ? (
            <div className="mx-auto flex max-w-md flex-col items-center justify-center rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-white dark:bg-slate-900 p-6 text-center text-xs text-rose-700 dark:text-rose-400">
              <p>{error || 'Data qasidah tidak tersedia.'}</p>
            </div>
          ) : (
            <div className="mx-auto max-w-[740px] space-y-2.5 sm:space-y-3 pb-8">
              {/* Ornamental Title Banner */}
              <div
                dir="rtl"
                lang="ar"
                className="rounded-xl sm:rounded-2xl border border-emerald-200/80 dark:border-amber-500/35 bg-white dark:bg-[#171C23] px-4 py-3.5 text-center shadow-xs"
              >
                <h1 className="font-uthmani text-xl sm:text-2xl leading-[1.55] text-emerald-900 dark:text-amber-100">
                  {renderArabicWithPlainDigits(data.title_ar)}
                </h1>
                {data.author_ar && (
                  <p className="font-uthmani mt-0.5 text-base sm:text-lg text-emerald-700 dark:text-amber-300/90">
                    {renderArabicWithPlainDigits(data.author_ar)}
                  </p>
                )}
                {data.author_latin && (
                  <p dir="ltr" className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {data.author_latin}
                  </p>
                )}
              </div>

              {/* Stanzas */}
              {visibleStanzas.map((stanza) => (
                <section
                  key={stanza.id}
                  className="rounded-xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#171C23] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800/80"
                >
                  {(stanza.title_ar || stanza.title_latin) && (
                    <div className="bg-emerald-50/75 dark:bg-emerald-950/35 px-4 py-3 text-center">
                      {stanza.title_ar && (
                        <h2
                          dir="rtl"
                          lang="ar"
                          className="font-uthmani text-lg sm:text-xl leading-relaxed text-emerald-900 dark:text-amber-200"
                        >
                          {renderArabicWithPlainDigits(stanza.title_ar)}
                        </h2>
                      )}
                      {stanza.title_latin && (
                        <p className="mt-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {stanza.title_latin}
                        </p>
                      )}
                    </div>
                  )}
                  {stanza.baits.map((bait) => {
                    const targetRepeat =
                      typeof bait.repeat_count === 'number' && bait.repeat_count > 1
                        ? bait.repeat_count
                        : 0;
                    const currentCount = counts[bait.id] || 0;
                    const isDone = targetRepeat > 0 && currentCount >= targetRepeat;

                    return (
                      <div
                        key={bait.id}
                        className={`px-3.5 sm:px-5 py-3 sm:py-3.5 transition-colors ${
                          isDone
                            ? 'bg-emerald-50/45 dark:bg-emerald-950/20'
                            : bait.is_reff
                              ? 'bg-emerald-50/30 dark:bg-emerald-950/15 border-r-4 border-r-emerald-600/70 dark:border-r-emerald-500/60'
                              : ''
                        }`}
                      >
                        {bait.is_reff && (
                          <div className="mb-1 flex items-center justify-between">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                              Reff
                            </span>
                          </div>
                        )}

                        {/* Classic 2-Hemistich Bait Layout (with optional 3rd line or single-line refrain) */}
                        {bait.shatr_2 ? (
                          <div
                            dir="rtl"
                            lang="ar"
                            style={{ fontSize: `${fontSize}px`, lineHeight }}
                            className="font-uthmani text-slate-900 dark:text-[#EFE9DC]"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-0.5 sm:gap-6">
                              <div className="text-right break-words">{bait.shatr_1}</div>
                              <div className="text-left sm:text-right break-words">{bait.shatr_2}</div>
                            </div>
                            {bait.shatr_3 && (
                              <div className="mt-0.5 text-center break-words text-emerald-900 dark:text-amber-100">
                                {bait.shatr_3}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div
                            dir="rtl"
                            lang="ar"
                            style={{ fontSize: `${fontSize}px`, lineHeight }}
                            className="font-uthmani text-center break-words text-slate-900 dark:text-[#EFE9DC]"
                          >
                            {bait.shatr_1}
                          </div>
                        )}

                        {showTranslation && bait.translation && (
                          <p className="mt-1.5 text-xs sm:text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
                            {bait.translation}
                          </p>
                        )}

                        {targetRepeat > 0 && (
                          <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/70 flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-semibold text-slate-400 dark:text-slate-500 tabular-nums">
                              {targetRepeat}×
                            </span>

                            <div className="flex items-center gap-2">
                              {currentCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleResetBait(bait.id)}
                                  aria-label="Ulangi hitungan bait ini"
                                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleIncrement(bait.id, targetRepeat)}
                                aria-label={`Hitung bacaan ${currentCount} dari ${targetRepeat}`}
                                className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 text-xs font-bold tabular-nums transition-all active:scale-95 ${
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
                      </div>
                    );
                  })}
                </section>
              ))}

              {hasNamedStanzas && activeStanza && (
                <div className="flex items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    disabled={!prevStanza}
                    onClick={() => prevStanza && handleSwitchStanza(prevStanza.id)}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#171C23] px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>{prevStanza ? `Fashl ${prevStanza.id}` : 'Awal'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!nextStanza}
                    onClick={() => nextStanza && handleSwitchStanza(nextStanza.id)}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                  >
                    <span>{nextStanza ? `Fashl ${nextStanza.id}` : 'Selesai'}</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>,
    document.body
  );
};
