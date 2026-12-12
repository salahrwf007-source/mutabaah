import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, Loader2 } from 'lucide-react';

interface PullToRefreshProps {
  onRefresh: () => Promise<void> | void;
  disabled?: boolean;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  className?: string;
  children: React.ReactNode;
}

const TRIGGER_THRESHOLD_PX = 64;
const MAX_PULL_PX = 104;

function isInteractiveInput(target: EventTarget | null, isMouse: boolean): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select, option, [contenteditable="true"]')) {
    return true;
  }
  if (isMouse && target.closest('button, a, label')) {
    return true;
  }
  return false;
}

function isAtTopOfScrollAncestors(
  target: EventTarget | null,
  boundaryEl: HTMLElement | null
): boolean {
  let el: HTMLElement | null = target instanceof HTMLElement ? target : null;
  while (el) {
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    const isScrollable =
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      el.scrollHeight > el.clientHeight + 2;
    if (isScrollable && el.scrollTop > 1) {
      return false;
    }
    if (boundaryEl && el === boundaryEl) {
      break;
    }
    el = el.parentElement;
  }

  if (boundaryEl) {
    return boundaryEl.scrollTop <= 1;
  }

  const docTop = document.scrollingElement?.scrollTop ?? window.scrollY ?? 0;
  return docTop <= 1;
}

export const PullToRefresh: React.FC<PullToRefreshProps> = ({
  onRefresh,
  disabled = false,
  scrollContainerRef,
  className = '',
  children,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const stateRef = useRef({
    tracking: false,
    pulling: false,
    startX: 0,
    startY: 0,
    currentPull: 0,
    isMouse: false,
  });

  const runRefresh = useCallback(async () => {
    setRefreshing(true);
    setPullDistance(52);
    try {
      await Promise.resolve(onRefreshRef.current());
    } finally {
      setRefreshing(false);
      setPullDistance(0);
    }
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const resetGesture = () => {
      stateRef.current.tracking = false;
      stateRef.current.pulling = false;
      stateRef.current.currentPull = 0;
    };

    const startGesture = (clientX: number, clientY: number, target: EventTarget | null, isMouse: boolean) => {
      if (disabled || refreshing) return;
      if (isInteractiveInput(target, isMouse)) return;
      const boundary = scrollContainerRef?.current ?? null;
      if (!isAtTopOfScrollAncestors(target, boundary)) return;

      stateRef.current = {
        tracking: true,
        pulling: false,
        startX: clientX,
        startY: clientY,
        currentPull: 0,
        isMouse,
      };
    };

    const moveGesture = (clientX: number, clientY: number, preventDefault?: () => void) => {
      const s = stateRef.current;
      if (!s.tracking || disabled || refreshing) return;

      const dx = clientX - s.startX;
      const dy = clientY - s.startY;

      if (!s.pulling) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        // Abort if swiping horizontally (e.g. monthly calendar) or scrolling upward
        if (dy <= 0 || Math.abs(dx) * 1.35 >= dy) {
          resetGesture();
          return;
        }
        s.pulling = true;
      }

      if (dy <= 0) {
        s.currentPull = 0;
        setPullDistance(0);
        return;
      }

      preventDefault?.();
      const eased = Math.min(MAX_PULL_PX, Math.round(dy * 0.48));
      s.currentPull = eased;
      setPullDistance(eased);
    };

    const finishGesture = () => {
      const s = stateRef.current;
      if (!s.tracking) return;
      const pulledEnough = s.pulling && s.currentPull >= TRIGGER_THRESHOLD_PX;
      resetGesture();

      if (pulledEnough && !disabled && !refreshing) {
        void runRefresh();
      } else {
        setPullDistance(0);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        resetGesture();
        return;
      }
      startGesture(e.touches[0].clientX, e.touches[0].clientY, e.target, false);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      moveGesture(e.touches[0].clientX, e.touches[0].clientY, () => {
        if (e.cancelable) e.preventDefault();
      });
    };

    const onTouchEnd = () => {
      finishGesture();
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      startGesture(e.clientX, e.clientY, e.target, true);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!stateRef.current.tracking || !stateRef.current.isMouse) return;
      moveGesture(e.clientX, e.clientY);
    };

    const onMouseUp = () => {
      if (!stateRef.current.isMouse) return;
      finishGesture();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });

    el.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);

      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [disabled, refreshing, runRefresh, scrollContainerRef]);

  const isReady = pullDistance >= TRIGGER_THRESHOLD_PX;
  const indicatorHeight = refreshing ? 48 : pullDistance;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {/* Collapsible pull indicator */}
      <div
        aria-live="polite"
        style={{
          height: `${indicatorHeight}px`,
          transition: stateRef.current.pulling ? 'none' : 'height 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="overflow-hidden flex items-center justify-center pointer-events-none select-none"
      >
        {(pullDistance > 8 || refreshing) && (
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3.5 py-1.5 text-[11px] font-semibold text-slate-700 shadow-xs">
            {refreshing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                <span>Memperbarui data...</span>
              </>
            ) : (
              <>
                <ArrowDown
                  className={`h-3.5 w-3.5 text-emerald-600 transition-transform duration-200 ${
                    isReady ? 'rotate-180' : ''
                  }`}
                />
                <span>
                  {isReady ? 'Lepaskan untuk memperbarui' : 'Tarik ke bawah untuk memperbarui'}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {children}
    </div>
  );
};
