import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Loader2,
  Moon,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { SurahHeaderOrnament } from './SurahHeaderOrnament';

interface SurahAyah {
  ayah: number;
  page: number;
  mushaf_page: number;
  juz: number;
  text_uthmani: string;
}

interface SurahData {
  surah: number;
  name_ar: string;
  name_latin: string;
  ayah_count: number;
  total_pages: number;
  ayahs: SurahAyah[];
}

interface SurahPrefs {
  theme: 'light' | 'dark';
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

interface WordToken {
  key: string;
  text: string;
  ayahEndLabel?: string;
  ayah: number;
  juz: number;
  mushafPage: number;
}

interface PaginatedLine {
  tokens: WordToken[];
  justify: boolean;
}

interface PaginatedPage {
  pageNumber: number;
  isFirstPage: boolean;
  juz: number;
  mushafPage: number;
  lines: PaginatedLine[];
}

export interface SurahReaderViewProps {
  dataUrl?: string;
  surahLabel?: string;
  arabicHeader?: string;
}

const PREFS_STORAGE_KEY = 'mutabaah_yasin_prefs_v1';
const BISMILLAH_UTHMANI = 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ';
const ARABIC_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

// Standard Mushaf 15-baris layout:
// - Halaman 1: Ornamen Judul (2 baris) + Bismillah (1 baris) + 12 baris ayat = 15 baris
// - Halaman 2..N-1: 15 baris ayat penuh
// - Halaman terakhir: sisa baris ayat
const LINES_PER_PAGE = 15;
const HEADER_SLOT_LINES = 2;
const BISMILLAH_SLOT_LINES = 1;
const PAGE_ONE_VERSE_LINES = LINES_PER_PAGE - HEADER_SLOT_LINES - BISMILLAH_SLOT_LINES; // 12

const cachedSurahMap = new Map<string, SurahData>();

function toArabicIndic(num: number): string {
  return String(num)
    .split('')
    .map((ch) => {
      const idx = Number(ch);
      return Number.isInteger(idx) && idx >= 0 && idx <= 9 ? ARABIC_INDIC_DIGITS[idx] : ch;
    })
    .join('');
}

function readPrefs(): SurahPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { theme: 'light' };
    const parsed = JSON.parse(raw) as Partial<SurahPrefs>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
    };
  } catch {
    return { theme: 'light' };
  }
}

function savePrefs(prefs: SurahPrefs) {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Computes ONE patented, uniform Mushaf font size and line height for the entire surah
 * based on the current reading viewport dimensions so all 15 lines fit without scrolling
 * and every page has 100% identical letter size.
 */
function computeFixedTypography(innerWidth: number, innerHeight: number): {
  fontSize: number;
  lineHeightPx: number;
  minWordGapPx: number;
  compactGapPx: number;
} {
  const safeW = Math.max(260, innerWidth);
  const safeH = Math.max(360, innerHeight);
  const maxLineHeight = Math.floor(safeH / LINES_PER_PAGE);

  // Calibrate font size (+2px larger for comfortable reading) while never colliding vertically across 15 lines.
  const baseHeightDriven = maxLineHeight / 1.84;
  const baseWidthDriven = safeW / 16.4;
  const baseSize = Math.max(15, Math.min(23, baseHeightDriven, baseWidthDriven));
  const maxSafeForHeight = maxLineHeight / 1.68;
  const fontSize = Math.round(Math.min(25, maxSafeForHeight, baseSize + 2) * 2) / 2;

  // Keep vertical rhythm tight & crisp like a printed 15-line Mushaf
  const idealLineHeight = Math.round(fontSize * 1.82);
  const lineHeightPx = Math.max(24, Math.min(maxLineHeight, idealLineHeight));

  // Tight inter-word minimum spacing so words stay compact and evenly balanced
  const minWordGapPx = Math.max(2, Number((fontSize * 0.11).toFixed(2)));
  const compactGapPx = Math.max(3, Number((fontSize * 0.18).toFixed(2)));

  return { fontSize, lineHeightPx, minWordGapPx, compactGapPx };
}

function tokenizeSurah(data: SurahData): WordToken[] {
  const tokens: WordToken[] = [];
  for (const ay of data.ayahs) {
    const words = ay.text_uthmani.trim().split(/\s+/).filter(Boolean);
    const ayahLabel = toArabicIndic(ay.ayah);
    for (let i = 0; i < words.length; i += 1) {
      const isLast = i === words.length - 1;
      tokens.push({
        key: `${ay.ayah}-${i}`,
        text: words[i],
        ayahEndLabel: isLast ? ayahLabel : undefined,
        ayah: ay.ayah,
        juz: ay.juz,
        mushafPage: ay.mushaf_page,
      });
    }
  }
  return tokens;
}

/**
 * Measures each Arabic Uthmani word token using the browser's actual HarfBuzz shaping
 * with UthmanicHafs_v12.otf, then runs balanced DP line-breaking (Knuth-Plass style)
 * so every full line has tight, even word spacing and zero horizontal overflow.
 */
function paginateTokensWithDomMeasurement(
  tokens: WordToken[],
  maxWidth: number,
  fontSize: number,
  minWordGapPx: number
): PaginatedPage[] {
  if (tokens.length === 0 || maxWidth <= 60) return [];

  // 1. Measure exact shaped width of every word token in one single DOM pass
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.setAttribute('dir', 'rtl');
  host.setAttribute('lang', 'ar');
  host.className = 'font-uthmani font-normal';
  host.style.position = 'fixed';
  host.style.top = '-99999px';
  host.style.left = '-99999px';
  host.style.visibility = 'hidden';
  host.style.pointerEvents = 'none';
  host.style.whiteSpace = 'nowrap';
  host.style.fontSize = `${fontSize}px`;
  host.style.lineHeight = '1.5';

  const frag = document.createDocumentFragment();
  const spanList: HTMLSpanElement[] = new Array(tokens.length);

  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    const sp = document.createElement('span');
    sp.style.display = 'inline-block';
    sp.style.whiteSpace = 'nowrap';
    sp.textContent = t.ayahEndLabel ? `${t.text}\u2009${t.ayahEndLabel}` : t.text;
    spanList[i] = sp;
    frag.appendChild(sp);
  }

  host.appendChild(frag);
  document.body.appendChild(host);

  const widths = new Float64Array(tokens.length);
  for (let i = 0; i < spanList.length; i += 1) {
    widths[i] = spanList[i].getBoundingClientRect().width;
  }

  document.body.removeChild(host);

  // 2. Optimal balanced line-breaking DP to prevent loose/sparse lines
  const n = tokens.length;
  const dp = new Float64Array(n + 1);
  const nextBreak = new Int32Array(n + 1);
  dp.fill(Number.POSITIVE_INFINITY);
  dp[n] = 0;

  // Small safety margin (0.5px) against subpixel rounding overflow
  const usableWidth = Math.max(60, maxWidth - 0.5);

  for (let i = n - 1; i >= 0; i -= 1) {
    let wordsWidth = 0;
    for (let j = i; j < n; j += 1) {
      wordsWidth += widths[j];
      const count = j - i + 1;
      const minTotal = wordsWidth + minWordGapPx * (count - 1);

      if (count > 1 && minTotal > usableWidth) {
        break;
      }

      const isLastLine = j === n - 1;
      let penalty = 0;
      if (!isLastLine) {
        const slack = Math.max(0, usableWidth - minTotal);
        if (count === 1) {
          penalty = 1e8 + slack * slack;
        } else {
          // Penalize average extra gap per space cubed so lines stay tight & even
          const avgExtraGap = slack / (count - 1);
          penalty = avgExtraGap * avgExtraGap * avgExtraGap + slack * 0.25;
        }
      }

      const candidate = penalty + dp[j + 1];
      if (candidate < dp[i]) {
        dp[i] = candidate;
        nextBreak[i] = j + 1;
      }
    }
  }

  // 3. Reconstruct lines from DP table
  const allLines: PaginatedLine[] = [];
  let idx = 0;
  while (idx < n) {
    const end = nextBreak[idx] > idx ? nextBreak[idx] : idx + 1;
    const lineTokens = tokens.slice(idx, end);
    const isSurahLastLine = end >= n;

    let sumW = 0;
    for (let k = idx; k < end; k += 1) sumW += widths[k];
    const minTotal = sumW + minWordGapPx * Math.max(0, lineTokens.length - 1);

    // Every full line is justified edge-to-edge; the very last line of the surah
    // is justified only if it naturally fills >= 78% of the line width.
    const justify =
      lineTokens.length > 1 && (!isSurahLastLine || minTotal >= usableWidth * 0.78);

    allLines.push({ tokens: lineTokens, justify });
    idx = end;
  }

  // 4. Slice lines strictly into 15-baris pages (Page 1: 12 verse lines + 3 header/bismillah slots)
  const pages: PaginatedPage[] = [];
  let cursor = 0;
  let pageNum = 1;

  while (cursor < allLines.length) {
    const limit = pageNum === 1 ? PAGE_ONE_VERSE_LINES : LINES_PER_PAGE;
    const pageLines = allLines.slice(cursor, cursor + limit);
    const firstToken = pageLines[0]?.tokens[0];

    pages.push({
      pageNumber: pageNum,
      isFirstPage: pageNum === 1,
      juz: firstToken?.juz || 1,
      mushafPage: firstToken?.mushafPage || pageNum,
      lines: pageLines,
    });

    cursor += pageLines.length;
    pageNum += 1;
  }

  return pages;
}

interface SurahPageCanvasProps {
  pageData: PaginatedPage;
  totalPages: number;
  surahHeaderAr: string;
  isDark: boolean;
  fontSize: number;
  lineHeightPx: number;
  compactGapPx: number;
  highlightedAyah: number | null;
  suppressTapRef: React.MutableRefObject<boolean>;
  onTapAyah: (ayahNumber: number) => void;
  onToggleControls: () => void;
}

const SurahPageCanvas: React.FC<SurahPageCanvasProps> = ({
  pageData,
  totalPages,
  surahHeaderAr,
  isDark,
  fontSize,
  lineHeightPx,
  compactGapPx,
  highlightedAyah,
  suppressTapRef,
  onTapAyah,
  onToggleControls,
}) => {
  const pageBlockHeight = LINES_PER_PAGE * lineHeightPx;

  return (
    <div
      onClick={() => {
        if (suppressTapRef.current) return;
        onToggleControls();
      }}
      className="flex h-full w-full flex-col items-center justify-between overflow-hidden bg-white dark:bg-[#11151A] text-slate-900 dark:text-[#ECE5D8] select-none"
    >
      <div className="flex w-full max-w-[540px] flex-1 min-h-0 flex-col px-3.5 sm:px-6 pt-2 pb-0.5">
        {/* Centered Fixed-Height 15-Line Mushaf Frame */}
        <div className="flex-1 min-h-0 flex flex-col justify-center overflow-hidden">
          <div
            style={{ height: `${pageBlockHeight}px` }}
            className="w-full flex flex-col justify-start"
          >
            {pageData.isFirstPage && (
              <>
                <SurahHeaderOrnament
                  titleAr={surahHeaderAr}
                  isDark={isDark}
                  slotHeightPx={HEADER_SLOT_LINES * lineHeightPx}
                  fontSizePx={fontSize}
                />

                <div
                  dir="rtl"
                  lang="ar"
                  style={{
                    height: `${BISMILLAH_SLOT_LINES * lineHeightPx}px`,
                    lineHeight: `${BISMILLAH_SLOT_LINES * lineHeightPx}px`,
                    fontSize: `${fontSize}px`,
                  }}
                  className="w-full shrink-0 text-center font-uthmani font-normal text-slate-900 dark:text-[#EFE8DA] whitespace-nowrap"
                >
                  {BISMILLAH_UTHMANI}
                </div>
              </>
            )}

            {pageData.lines.map((line, lineIdx) => (
              <div
                key={`${pageData.pageNumber}-${lineIdx}`}
                dir="rtl"
                lang="ar"
                style={{
                  height: `${lineHeightPx}px`,
                  lineHeight: `${lineHeightPx}px`,
                  fontSize: `${fontSize}px`,
                  ...(line.justify ? {} : { columnGap: `${compactGapPx}px` }),
                }}
                className={`flex w-full shrink-0 flex-row items-baseline font-uthmani font-normal text-slate-950 dark:text-[#EFE9DC] whitespace-nowrap ${
                  line.justify ? 'justify-between' : 'justify-start'
                }`}
              >
                {line.tokens.map((tok) => {
                  const isHighlighted = highlightedAyah === tok.ayah;
                  return (
                    <span
                      key={tok.key}
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (suppressTapRef.current) return;
                        onTapAyah(tok.ayah);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          onTapAyah(tok.ayah);
                        }
                      }}
                      className={`inline-block cursor-pointer rounded-[3px] transition-colors duration-150 ${
                        isHighlighted
                          ? 'bg-amber-200/75 dark:bg-amber-500/30'
                          : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.04]'
                      }`}
                    >
                      {tok.ayahEndLabel ? (
                        <>
                          {tok.text}
                          <span
                            aria-label={`Ayat ${tok.ayah}`}
                            className="font-uthmani font-normal"
                          >
                            {'\u2009'}
                            {tok.ayahEndLabel}
                          </span>
                        </>
                      ) : (
                        tok.text
                      )}
                    </span>
                  );
                })}
              </div>
            ))}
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
          aria-label={`Halaman ${pageData.pageNumber} dari ${totalPages}, ketuk untuk kontrol halaman`}
          className="flex min-h-[36px] w-full shrink-0 items-center justify-center gap-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
        >
          <span>
            {pageData.pageNumber} / {totalPages}
          </span>
        </button>
      </div>
    </div>
  );
};

export const SurahReaderView: React.FC<SurahReaderViewProps> = ({
  dataUrl = '/data/yasin.json',
  surahLabel = 'Surah Yasin',
  arabicHeader,
}) => {
  const initialPrefs = useMemo(() => readPrefs(), []);
  const cachedInitial = cachedSurahMap.get(dataUrl) || null;
  const [data, setData] = useState<SurahData | null>(cachedInitial);
  const [loading, setLoading] = useState(!cachedInitial);
  const [error, setError] = useState('');

  const [currentPage, setCurrentPage] = useState(1);
  const [theme, setTheme] = useState<'light' | 'dark'>(initialPrefs.theme);
  const [highlightedAyah, setHighlightedAyah] = useState<number | null>(null);

  const [controlsVisible, setControlsVisible] = useState(false);
  const hideTimerRef = useRef<number | null>(null);
  const isScrubbingRef = useRef(false);

  // Viewport measurement for fixed uniform typography + exact 15-line pagination
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [fontReadyTick, setFontReadyTick] = useState(0);
  const [pages, setPages] = useState<PaginatedPage[]>([]);

  // Horizontal Arabic Mushaf RTL Swipe State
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

  // Track viewport size cleanly via ResizeObserver
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateDims = () => {
      const rect = el.getBoundingClientRect();
      setViewportDims((prev) =>
        Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
          ? prev
          : { width: rect.width, height: rect.height }
      );
    };

    updateDims();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateDims);
      return () => window.removeEventListener('resize', updateDims);
    }

    const ro = new ResizeObserver(updateDims);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-measure once UthmanicHafs webfont finishes loading
  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document)) return;
    let active = true;
    void document.fonts.ready.then(() => {
      if (active) setFontReadyTick((t) => t + 1);
    });
    const onLoadingDone = () => {
      if (active) setFontReadyTick((t) => t + 1);
    };
    document.fonts.addEventListener?.('loadingdone', onLoadingDone);
    return () => {
      active = false;
      document.fonts.removeEventListener?.('loadingdone', onLoadingDone);
    };
  }, []);

  // Load Surah JSON
  useEffect(() => {
    setCurrentPage(1);
    setHighlightedAyah(null);
    setDragOffsetPx(0);
    setSnapState({ active: false, targetShift: 0 });
    setError('');

    const cached = cachedSurahMap.get(dataUrl);
    if (cached) {
      setData(cached);
      setLoading(false);
      return;
    }

    let active = true;
    setData(null);
    setLoading(true);

    fetch(dataUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`Gagal memuat ${surahLabel} (HTTP ${res.status}).`);
        return res.json() as Promise<SurahData>;
      })
      .then((json) => {
        cachedSurahMap.set(dataUrl, json);
        if (!active) return;
        setData(json);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : `Gagal memuat ${surahLabel}.`);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [dataUrl, surahLabel]);

  // Persist theme preference
  useEffect(() => {
    savePrefs({ theme });
  }, [theme]);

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

  // Compute exact inner text column width & height matching SurahPageCanvas padding
  const layoutMetrics = useMemo(() => {
    const horizontalPad = viewportDims.width >= 640 ? 48 : 28; // sm:px-6 (48px) / px-3.5 (28px)
    const columnOuterW = Math.min(540, viewportDims.width || 360);
    const innerWidth = Math.max(240, columnOuterW - horizontalPad);
    // Reserve bottom page strip (36px) + top/bottom padding (12px)
    const innerHeight = Math.max(360, (viewportDims.height || 640) - 48);
    const typography = computeFixedTypography(innerWidth, innerHeight);
    return { innerWidth, innerHeight, ...typography };
  }, [viewportDims.width, viewportDims.height]);

  const tokens = useMemo(() => (data ? tokenizeSurah(data) : []), [data]);

  // Run exact HarfBuzz DOM measurement & balanced 15-baris pagination
  useLayoutEffect(() => {
    if (!data || tokens.length === 0 || viewportDims.width <= 0 || viewportDims.height <= 0) {
      setPages([]);
      return;
    }

    const computed = paginateTokensWithDomMeasurement(
      tokens,
      layoutMetrics.innerWidth,
      layoutMetrics.fontSize,
      layoutMetrics.minWordGapPx
    );
    setPages(computed);
    setCurrentPage((p) => Math.min(Math.max(1, computed.length), Math.max(1, p)));
  }, [
    data,
    tokens,
    viewportDims.width,
    viewportDims.height,
    layoutMetrics.innerWidth,
    layoutMetrics.fontSize,
    layoutMetrics.minWordGapPx,
    fontReadyTick,
  ]);

  const totalPages = Math.max(1, pages.length);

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
  /* Page 1 sits on the RIGHT, subsequent pages sit to the LEFT.              */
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
  const currentPageData = pages[currentPage - 1] || null;
  const nextPageData = currentPage < totalPages ? pages[currentPage] || null : null;
  const prevPageData = currentPage > 1 ? pages[currentPage - 2] || null : null;

  const activeJuz = currentPageData?.juz || data?.ayahs[0]?.juz || 1;
  const activeMushafPage = currentPageData?.mushafPage || data?.ayahs[0]?.mushaf_page || 1;
  const resolvedArabicHeader =
    arabicHeader || (data?.name_ar ? `سُورَةُ ${data.name_ar}` : 'سُورَةُ يس');

  // Strip slots: [Slot 0: page + 1 (NEXT on left)] | [Slot 1: page] | [Slot 2: page - 1 (PREV on right)]
  const basePercent = -33.333333;
  const targetPercent =
    snapState.targetShift === 1
      ? 0
      : snapState.targetShift === -1
        ? -66.666667
        : basePercent;

  const stripTransform = snapState.active
    ? `translate3d(${targetPercent}%, 0, 0)`
    : `translate3d(calc(${basePercent}% + ${dragOffsetPx}px), 0, 0)`;

  return createPortal(
    <div className={rootThemeClass}>
      <div className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-white dark:bg-[#11151A] text-slate-900 dark:text-[#ECE5D8]">
        {/* Thin Top Toolbar + 2px Separator */}
        <header className="shrink-0 border-b-2 border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11151A] pt-safe">
          <div className="mx-auto flex h-12 max-w-[680px] items-center justify-between gap-1 px-1.5 sm:px-3">
            <div className="w-[88px] shrink-0" aria-hidden="true" />

            <div
              dir="rtl"
              className="min-w-0 flex-1 text-center text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate px-1"
            >
              Juz {activeJuz} ·{' '}
              <span className="font-uthmani font-normal text-base">{resolvedArabicHeader}</span>
            </div>

            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={toggleControls}
                aria-label="Navigasi halaman"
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
          {loading || (!error && data && pages.length === 0) ? (
            <div className="flex h-full flex-col items-center justify-center text-slate-500 dark:text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-700 dark:text-emerald-400" />
              <span className="mt-2.5 text-xs">Memuat {surahLabel}...</span>
            </div>
          ) : error || !data || !currentPageData ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-rose-700 dark:text-rose-400">
              <p>{error || `Data ${surahLabel} tidak tersedia.`}</p>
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
                {nextPageData ? (
                  <SurahPageCanvas
                    pageData={nextPageData}
                    totalPages={totalPages}
                    surahHeaderAr={resolvedArabicHeader}
                    isDark={theme === 'dark'}
                    fontSize={layoutMetrics.fontSize}
                    lineHeightPx={layoutMetrics.lineHeightPx}
                    compactGapPx={layoutMetrics.compactGapPx}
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
                <SurahPageCanvas
                  pageData={currentPageData}
                  totalPages={totalPages}
                  surahHeaderAr={resolvedArabicHeader}
                  isDark={theme === 'dark'}
                  fontSize={layoutMetrics.fontSize}
                  lineHeightPx={layoutMetrics.lineHeightPx}
                  compactGapPx={layoutMetrics.compactGapPx}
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
                {prevPageData ? (
                  <SurahPageCanvas
                    pageData={prevPageData}
                    totalPages={totalPages}
                    surahHeaderAr={resolvedArabicHeader}
                    isDark={theme === 'dark'}
                    fontSize={layoutMetrics.fontSize}
                    lineHeightPx={layoutMetrics.lineHeightPx}
                    compactGapPx={layoutMetrics.compactGapPx}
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

          {/* Auto-Hiding Bottom Overlay Controls (Page Seek Bar Only — Font Size Patented) */}
          <div
            className={`pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-3 pb-safe transition-all duration-200 ${
              controlsVisible ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
            }`}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`${
                controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
              } w-full max-w-[540px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-4 py-3 shadow-xl backdrop-blur-md`}
            >
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                  <span className="font-mono tabular-nums">
                    Halaman {currentPage} / {totalPages}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Mushaf Hal. {activeMushafPage} · Juz {activeJuz}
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
                  aria-label={`Pilih halaman ${surahLabel} 1 sampai ${totalPages}`}
                  className="w-full min-h-[44px] accent-emerald-700 cursor-pointer"
                />
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>,
    document.body
  );
};

export const YasinReaderView: React.FC = () => (
  <SurahReaderView
    dataUrl="/data/yasin.json"
    surahLabel="Surah Yasin"
    arabicHeader="سُورَةُ يس"
  />
);
