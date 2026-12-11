import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Loader2,
  Moon,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';

interface YasinAyah {
  ayah: number;
  page: number; // 1..6
  mushaf_page: number; // 440..445
  juz: number; // 22 or 23
  text_uthmani: string;
}

interface YasinData {
  surah: number;
  name_ar: string;
  name_latin: string;
  ayah_count: number;
  total_pages: number;
  ayahs: YasinAyah[];
}

interface YasinPrefs {
  page: number;
  theme: 'light' | 'dark';
  fontSize: number;
  highlightedAyah: number | null;
}

interface YasinReaderViewProps {
  onExit: () => void;
  backLabel?: string;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

const PREFS_STORAGE_KEY = 'mutabaah_yasin_prefs_v1';
const BISMILLAH_UTHMANI = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ';
const ARABIC_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

let cachedYasinData: YasinData | null = null;

function toArabicIndic(num: number): string {
  return String(num)
    .split('')
    .map((ch) => {
      const idx = Number(ch);
      return Number.isInteger(idx) && idx >= 0 && idx <= 9 ? ARABIC_INDIC_DIGITS[idx] : ch;
    })
    .join('');
}

function readPrefs(): YasinPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return { page: 1, theme: 'light', fontSize: 26, highlightedAyah: null };
    }
    const parsed = JSON.parse(raw) as Partial<YasinPrefs>;
    return {
      page:
        typeof parsed.page === 'number'
          ? Math.min(6, Math.max(1, Math.round(parsed.page)))
          : 1,
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      fontSize:
        typeof parsed.fontSize === 'number'
          ? Math.min(36, Math.max(18, Math.round(parsed.fontSize)))
          : 26,
      highlightedAyah:
        typeof parsed.highlightedAyah === 'number' ? parsed.highlightedAyah : null,
    };
  } catch {
    return { page: 1, theme: 'light', fontSize: 26, highlightedAyah: null };
  }
}

function savePrefs(prefs: YasinPrefs) {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function computeLineHeight(fontSize: number): number {
  const ratio = Math.max(0, Math.min(1, (fontSize - 11) / 16));
  return Number((1.58 + ratio * 0.34).toFixed(3));
}

const AyahEndMedallion: React.FC<{
  ayahNumber: number;
  isHighlighted: boolean;
}> = ({ ayahNumber, isHighlighted }) => {
  const digits = toArabicIndic(ayahNumber);
  const digitScale =
    digits.length >= 3 ? 'text-[0.38em]' : digits.length === 2 ? 'text-[0.46em]' : 'text-[0.52em]';

  return (
    <span
      aria-label={`Ayat ${ayahNumber}`}
      className="relative inline-flex items-center justify-center align-middle mx-[0.2em] select-none"
      style={{ width: '1.18em', height: '1.18em', verticalAlign: '-0.12em' }}
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <circle
          cx="20"
          cy="20"
          r="17.5"
          fill={isHighlighted ? 'rgba(217, 119, 6, 0.2)' : 'rgba(15, 118, 110, 0.08)'}
          stroke="currentColor"
          strokeOpacity="0.45"
          strokeWidth="1.6"
        />
        <circle
          cx="20"
          cy="20"
          r="13.5"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.28"
          strokeWidth="1"
          strokeDasharray="2.2 2"
        />
      </svg>
      <span
        className={`relative z-10 font-uthmani leading-none font-normal text-slate-800 dark:text-amber-200 ${digitScale}`}
      >
        {digits}
      </span>
    </span>
  );
};

interface YasinPageCanvasProps {
  page: number;
  totalPages: number;
  ayahs: YasinAyah[];
  preferredFontSize: number;
  highlightedAyah: number | null;
  suppressTapRef: React.MutableRefObject<boolean>;
  onTapAyah: (ayahNumber: number) => void;
  onToggleControls: () => void;
}

const YasinPageCanvas: React.FC<YasinPageCanvasProps> = ({
  page,
  totalPages,
  ayahs,
  preferredFontSize,
  highlightedAyah,
  suppressTapRef,
  onTapAyah,
  onToggleControls,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [resizeTick, setResizeTick] = useState(0);
  const [fittedFont, setFittedFont] = useState<{ size: number; lineHeight: number }>({
    size: preferredFontSize,
    lineHeight: computeLineHeight(preferredFontSize),
  });

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setResizeTick((t) => t + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const containerEl = viewportRef.current;
    const contentEl = contentRef.current;
    if (!containerEl || !contentEl || ayahs.length === 0) return;

    const availableH = containerEl.clientHeight;
    if (availableH <= 40) return;

    const minFont = 11;
    const maxFont = Math.max(minFont, preferredFontSize);

    let lo = minFont;
    let hi = maxFont;
    let best = minFont;

    for (let i = 0; i < 11; i += 1) {
      const mid = (lo + hi) / 2;
      const lh = computeLineHeight(mid);
      contentEl.style.fontSize = `${mid}px`;
      contentEl.style.lineHeight = `${lh}`;

      if (contentEl.scrollHeight <= availableH - 2) {
        best = mid;
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const finalSize = Number(best.toFixed(2));
    const finalLh = computeLineHeight(finalSize);
    contentEl.style.fontSize = `${finalSize}px`;
    contentEl.style.lineHeight = `${finalLh}`;
    setFittedFont({ size: finalSize, lineHeight: finalLh });
  }, [page, ayahs, preferredFontSize, resizeTick]);

  const mushafPage = ayahs[0]?.mushaf_page || 439 + page;

  return (
    <div
      onClick={() => {
        if (suppressTapRef.current) return;
        onToggleControls();
      }}
      className="flex h-full w-full flex-col items-center justify-between overflow-hidden bg-white dark:bg-[#11151A] text-slate-900 dark:text-[#ECE5D8] select-none"
    >
      <div className="flex w-full max-w-[560px] flex-1 min-h-0 flex-col px-4 sm:px-7 pt-2 pb-1">
        <div ref={viewportRef} className="flex-1 min-h-0 overflow-hidden flex flex-col justify-start">
          <div
            ref={contentRef}
            style={{
              fontSize: `${fittedFont.size}px`,
              lineHeight: `${fittedFont.lineHeight}`,
            }}
            className="w-full"
          >
            {page === 1 && (
              <>
                <div
                  dir="rtl"
                  className="relative my-[0.28em] w-full rounded-lg border border-slate-300 dark:border-amber-500/45 bg-slate-50 dark:bg-amber-950/30 px-[0.75em] py-[0.22em] text-center"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 h-[1.15em] w-[1.15em] text-emerald-700/75 dark:text-amber-400/75"
                    aria-hidden="true"
                  >
                    <path
                      d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2Z"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <circle cx="12" cy="12" r="2.2" fill="currentColor" fillOpacity="0.55" />
                  </svg>
                  <svg
                    viewBox="0 0 24 24"
                    className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 h-[1.15em] w-[1.15em] text-emerald-700/75 dark:text-amber-400/75"
                    aria-hidden="true"
                  >
                    <path
                      d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2Z"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <circle cx="12" cy="12" r="2.2" fill="currentColor" fillOpacity="0.55" />
                  </svg>
                  <span
                    lang="ar"
                    className="font-uthmani text-[0.95em] leading-[1.4] text-slate-900 dark:text-amber-100"
                  >
                    سُورَةُ يس
                  </span>
                </div>

                <div
                  dir="rtl"
                  lang="ar"
                  className="text-center font-uthmani text-[0.94em] leading-[1.6] text-slate-900 dark:text-[#EFE8DA] my-[0.14em]"
                >
                  {BISMILLAH_UTHMANI}
                </div>
              </>
            )}

            <p
              dir="rtl"
              lang="ar"
              style={{
                textAlign: 'justify',
                textAlignLast: 'right',
              }}
              className="font-uthmani text-slate-950 dark:text-[#EFE9DC] break-words"
            >
              {ayahs.map((ay, idx) => {
                const isHighlighted = highlightedAyah === ay.ayah;
                return (
                  <React.Fragment key={ay.ayah}>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (suppressTapRef.current) return;
                        onTapAyah(ay.ayah);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          onTapAyah(ay.ayah);
                        }
                      }}
                      className={`cursor-pointer rounded-[4px] transition-colors duration-150 ${
                        isHighlighted
                          ? 'bg-amber-200/70 dark:bg-amber-500/30 ring-1 ring-amber-500/40'
                          : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      {ay.text_uthmani}
                      <AyahEndMedallion ayahNumber={ay.ayah} isHighlighted={isHighlighted} />
                    </span>
                    {idx < ayahs.length - 1 ? ' ' : ''}
                  </React.Fragment>
                );
              })}
            </p>
          </div>
        </div>

        {/* Quiet Bottom Page Number Strip */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (suppressTapRef.current) return;
            onToggleControls();
          }}
          aria-label={`Halaman ${page} dari ${totalPages}, ketuk untuk kontrol halaman`}
          className="flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
        >
          <span>
            {mushafPage} · ({page}/{totalPages})
          </span>
        </button>
      </div>
    </div>
  );
};

export const YasinReaderView: React.FC<YasinReaderViewProps> = ({
  onExit,
  backLabel = 'Menu',
}) => {
  const initialPrefs = useMemo(() => readPrefs(), []);
  const [data, setData] = useState<YasinData | null>(cachedYasinData);
  const [loading, setLoading] = useState(!cachedYasinData);
  const [error, setError] = useState('');

  const [currentPage, setCurrentPage] = useState(initialPrefs.page);
  const [theme, setTheme] = useState<'light' | 'dark'>(initialPrefs.theme);
  const [fontSize, setFontSize] = useState(initialPrefs.fontSize);
  const [highlightedAyah, setHighlightedAyah] = useState<number | null>(
    initialPrefs.highlightedAyah
  );

  const [controlsVisible, setControlsVisible] = useState(false);
  const hideTimerRef = useRef<number | null>(null);
  const isScrubbingRef = useRef(false);

  // Horizontal Arabic Mushaf RTL Swipe State
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [snapState, setSnapState] = useState<{
    active: boolean;
    targetShift: -1 | 0 | 1;
  }>({ active: false, targetShift: 0 });
  const pointerStartRef = useRef<{
    id: number;
    x: number;
    y: number;
    time: number;
    axis: 'none' | 'horizontal' | 'vertical';
  } | null>(null);
  const suppressTapRef = useRef(false);
  const snapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (cachedYasinData) return;
    let active = true;

    fetch('/data/yasin.json')
      .then((res) => {
        if (!res.ok) throw new Error(`Gagal memuat Surah Yasin (HTTP ${res.status}).`);
        return res.json() as Promise<YasinData>;
      })
      .then((json) => {
        cachedYasinData = json;
        if (!active) return;
        setData(json);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Gagal memuat Surah Yasin.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Persist local preferences
  useEffect(() => {
    savePrefs({
      page: currentPage,
      theme,
      fontSize,
      highlightedAyah,
    });
  }, [currentPage, theme, fontSize, highlightedAyah]);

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

  const totalPages = data?.total_pages || 6;

  const pagesMap = useMemo(() => {
    const map = new Map<number, YasinAyah[]>();
    if (!data) return map;
    for (const ay of data.ayahs) {
      const list = map.get(ay.page) || [];
      list.push(ay);
      map.set(ay.page, list);
    }
    return map;
  }, [data]);

  const scheduleHideControls = useCallback(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (!isScrubbingRef.current) setControlsVisible(false);
    }, 4500);
  }, []);

  const toggleControls = useCallback(() => {
    setControlsVisible((prev) => {
      const next = !prev;
      if (next) scheduleHideControls();
      else if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      return next;
    });
  }, [scheduleHideControls]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
    };
  }, []);

  // Keyboard navigation (RTL Mushaf: ArrowLeft = next page towards left, ArrowRight = previous page towards right)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && currentPage < totalPages) {
        e.preventDefault();
        setCurrentPage((p) => Math.min(totalPages, p + 1));
      } else if (e.key === 'ArrowRight' && currentPage > 1) {
        e.preventDefault();
        setCurrentPage((p) => Math.max(1, p - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentPage, totalPages]);

  /* ------------------------------------------------------------------------ */
  /* Arabic Mushaf RTL Swipe Physics                                          */
  /* Page 1 sits on the RIGHT, Page 2..6 sit to the LEFT.                     */
  /* Dragging finger LEFT -> RIGHT (dx > 0) pulls NEXT PAGE from the LEFT!    */
  /* Dragging finger RIGHT -> LEFT (dx < 0) pulls PREV PAGE from the RIGHT!   */
  /* ------------------------------------------------------------------------ */
  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || snapState.active) return;
    pointerStartRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      time: performance.now(),
      axis: 'none',
    };
    suppressTapRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const start = pointerStartRef.current;
    if (!start || start.id !== e.pointerId) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    if (start.axis === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.15) {
        start.axis = 'vertical';
        return;
      }
      start.axis = 'horizontal';
      suppressTapRef.current = true;
    }

    if (start.axis === 'horizontal') {
      // Boundary resistance: at Page 1 cannot drag left (dx < 0); at Last Page cannot drag right (dx > 0)
      if ((currentPage === 1 && dx < 0) || (currentPage === totalPages && dx > 0)) {
        setDragOffsetPx(dx * 0.22);
      } else {
        setDragOffsetPx(dx);
      }
    }
  };

  const finishDrag = (clientX: number) => {
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (!start || start.axis !== 'horizontal') {
      setDragOffsetPx(0);
      return;
    }

    const dx = clientX - start.x;
    const dt = Math.max(1, performance.now() - start.time);
    const velocity = Math.abs(dx) / dt;
    const width = viewportRef.current?.clientWidth || 380;
    const threshold = Math.min(72, width * 0.16);

    // Physical Al-Qur'an Mushaf:
    // Swipe RIGHT (dx > 0) => NEXT PAGE (+1)
    // Swipe LEFT (dx < 0)  => PREV PAGE (-1)
    let shift: -1 | 0 | 1 = 0;
    if ((dx > threshold || (dx > 22 && velocity > 0.35)) && currentPage < totalPages) {
      shift = 1;
    } else if ((dx < -threshold || (dx < -22 && velocity > 0.35)) && currentPage > 1) {
      shift = -1;
    }

    setSnapState({ active: true, targetShift: shift });
    setDragOffsetPx(0);

    if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
    snapTimerRef.current = window.setTimeout(() => {
      if (shift !== 0) {
        setCurrentPage((p) => Math.min(totalPages, Math.max(1, p + shift)));
      }
      setSnapState({ active: false, targetShift: 0 });
      window.setTimeout(() => {
        suppressTapRef.current = false;
      }, 40);
    }, 185);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (pointerStartRef.current?.id !== e.pointerId) return;
    finishDrag(e.clientX);
  };

  const handlePointerCancel = (e: React.PointerEvent) => {
    if (pointerStartRef.current?.id !== e.pointerId) return;
    pointerStartRef.current = null;
    setDragOffsetPx(0);
    setSnapState({ active: false, targetShift: 0 });
    suppressTapRef.current = false;
  };

  const rootThemeClass = theme === 'dark' ? 'dark' : '';
  const currentAyahs = pagesMap.get(currentPage) || [];
  const activeJuz = currentAyahs[0]?.juz || (currentPage <= 2 ? 22 : 23);

  // Strip slots: [Slot 0: page + 1 (NEXT on left)] | [Slot 1: page] | [Slot 2: page - 1 (PREV on right)]
  const basePercent = -33.333333;
  const targetPercent =
    snapState.targetShift === 1
      ? 0 // move strip right to show Slot 0 (next page)
      : snapState.targetShift === -1
        ? -66.666667 // move strip left to show Slot 2 (prev page)
        : basePercent;

  const stripTransform = snapState.active
    ? `translate3d(${targetPercent}%, 0, 0)`
    : `translate3d(calc(${basePercent}% + ${dragOffsetPx}px), 0, 0)`;

  return (
    <div className={rootThemeClass}>
      <div className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-white dark:bg-[#11151A] text-slate-900 dark:text-[#ECE5D8]">
        {/* Thin Top Toolbar + 2px Separator */}
        <header className="shrink-0 border-b-2 border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11151A] pt-safe">
          <div className="mx-auto flex h-12 max-w-[680px] items-center justify-between gap-1 px-1.5 sm:px-3">
            <button
              type="button"
              onClick={onExit}
              aria-label={`Kembali ke ${backLabel}`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>{backLabel}</span>
            </button>

            <div
              dir="rtl"
              className="min-w-0 flex-1 text-center text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate px-1"
            >
              Juz {activeJuz} · سُورَةُ يس
            </div>

            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={toggleControls}
                aria-label="Pengaturan halaman & ukuran huruf"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <SlidersHorizontal className="h-4.5 w-4.5" />
              </button>

              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                aria-label="Ubah mode gelap atau terang"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4.5 w-4.5 text-amber-400" />
                ) : (
                  <Moon className="h-4.5 w-4.5" />
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main
          ref={viewportRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          className="relative flex-1 min-h-0 overflow-hidden touch-pan-y"
        >
          {loading ? (
            <div className="flex h-full flex-col items-center justify-center text-slate-500 dark:text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-700 dark:text-emerald-400" />
              <span className="mt-2.5 text-xs">Memuat Surah Yasin...</span>
            </div>
          ) : error || !data ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-rose-700 dark:text-rose-400">
              <p>{error || 'Data Surah Yasin tidak tersedia.'}</p>
              <button
                type="button"
                onClick={onExit}
                className="mt-4 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 text-xs font-semibold text-slate-900 dark:text-slate-100"
              >
                Kembali
              </button>
            </div>
          ) : (
            <div
              style={{
                width: '300%',
                transform: stripTransform,
                transition: snapState.active
                  ? 'transform 185ms cubic-bezier(0.16, 1, 0.3, 1)'
                  : 'none',
              }}
              className="flex h-full will-change-transform"
            >
              {/* Slot 0 (Left): Next Page (page + 1) -> revealed by swiping LEFT -> RIGHT */}
              <div className="h-full w-1/3 shrink-0">
                {currentPage < totalPages ? (
                  <YasinPageCanvas
                    page={currentPage + 1}
                    totalPages={totalPages}
                    ayahs={pagesMap.get(currentPage + 1) || []}
                    preferredFontSize={fontSize}
                    highlightedAyah={highlightedAyah}
                    suppressTapRef={suppressTapRef}
                    onTapAyah={() => {}}
                    onToggleControls={toggleControls}
                  />
                ) : (
                  <div className="h-full w-full bg-white dark:bg-[#11151A]" />
                )}
              </div>

              {/* Slot 1 (Center): Current Active Page */}
              <div className="h-full w-1/3 shrink-0">
                <YasinPageCanvas
                  page={currentPage}
                  totalPages={totalPages}
                  ayahs={currentAyahs}
                  preferredFontSize={fontSize}
                  highlightedAyah={highlightedAyah}
                  suppressTapRef={suppressTapRef}
                  onTapAyah={(ayNum) =>
                    setHighlightedAyah((prev) => (prev === ayNum ? null : ayNum))
                  }
                  onToggleControls={toggleControls}
                />
              </div>

              {/* Slot 2 (Right): Previous Page (page - 1) -> revealed by swiping RIGHT -> LEFT */}
              <div className="h-full w-1/3 shrink-0">
                {currentPage > 1 ? (
                  <YasinPageCanvas
                    page={currentPage - 1}
                    totalPages={totalPages}
                    ayahs={pagesMap.get(currentPage - 1) || []}
                    preferredFontSize={fontSize}
                    highlightedAyah={highlightedAyah}
                    suppressTapRef={suppressTapRef}
                    onTapAyah={() => {}}
                    onToggleControls={toggleControls}
                  />
                ) : (
                  <div className="h-full w-full bg-white dark:bg-[#11151A]" />
                )}
              </div>
            </div>
          )}

          {/* Auto-Hiding Bottom Overlay Controls */}
          <div
            className={`pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-3 pb-safe transition-all duration-200 ${
              controlsVisible ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
            }`}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`${
                controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
              } w-full max-w-[540px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-4 py-3 shadow-xl backdrop-blur-md space-y-2.5`}
            >
              {/* Page Seek Bar (RTL: Hal 1 on right -> Hal 6 on left) */}
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                  <span className="font-mono tabular-nums">
                    Halaman {currentPage} / {totalPages}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Mushaf Hal. {439 + currentPage} · Juz {activeJuz}
                  </span>
                </div>
                <input
                  type="range"
                  dir="rtl"
                  min={1}
                  max={totalPages}
                  step={1}
                  value={currentPage}
                  onPointerDown={() => {
                    isScrubbingRef.current = true;
                    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
                  }}
                  onChange={(e) => {
                    setCurrentPage(Number(e.target.value));
                    if (!isScrubbingRef.current) scheduleHideControls();
                  }}
                  onPointerUp={() => {
                    isScrubbingRef.current = false;
                    scheduleHideControls();
                  }}
                  onTouchEnd={() => {
                    isScrubbingRef.current = false;
                    scheduleHideControls();
                  }}
                  aria-label="Pilih halaman Surah Yasin 1 sampai 6"
                  className="w-full min-h-[44px] accent-emerald-700 cursor-pointer"
                />
              </div>

              {/* Font Size Slider */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Ukuran Huruf Arab
                  </span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {fontSize}px
                  </span>
                </div>
                <input
                  type="range"
                  min={18}
                  max={36}
                  step={1}
                  value={fontSize}
                  onPointerDown={() => {
                    isScrubbingRef.current = true;
                    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
                  }}
                  onChange={(e) => {
                    setFontSize(Number(e.target.value));
                    if (!isScrubbingRef.current) scheduleHideControls();
                  }}
                  onPointerUp={() => {
                    isScrubbingRef.current = false;
                    scheduleHideControls();
                  }}
                  onTouchEnd={() => {
                    isScrubbingRef.current = false;
                    scheduleHideControls();
                  }}
                  aria-label="Ukuran huruf Arab"
                  className="w-full min-h-[44px] accent-emerald-700 cursor-pointer"
                />
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};
