import React, { useEffect, useState } from 'react';
import { ArrowLeft, Minus, RotateCcw } from 'lucide-react';

type MilestoneTarget = 0 | 33 | 99 | 100;

const MILESTONE_OPTIONS: { value: MilestoneTarget; label: string }[] = [
  { value: 33, label: '33' },
  { value: 99, label: '99' },
  { value: 100, label: '100' },
  { value: 0, label: '∞' },
];

interface StoredTasbihState {
  count: number;
  milestone: MilestoneTarget;
}

const TASBIH_STORAGE_KEY = 'mutabaah_tasbih_digital_v1';

function readStoredTasbih(): StoredTasbihState {
  try {
    const raw = window.localStorage.getItem(TASBIH_STORAGE_KEY);
    if (!raw) {
      return { count: 0, milestone: 33 };
    }
    const parsed = JSON.parse(raw) as Partial<StoredTasbihState>;
    const count =
      typeof parsed.count === 'number' && Number.isFinite(parsed.count) && parsed.count >= 0
        ? Math.floor(parsed.count)
        : 0;
    const milestone: MilestoneTarget =
      parsed.milestone === 0 || parsed.milestone === 33 || parsed.milestone === 99 || parsed.milestone === 100
        ? parsed.milestone
        : 33;
    return { count, milestone };
  } catch {
    return { count: 0, milestone: 33 };
  }
}

interface TasbihDigitalViewProps {
  onBack: () => void;
}

export const TasbihDigitalView: React.FC<TasbihDigitalViewProps> = ({ onBack }) => {
  const [state, setState] = useState<StoredTasbihState>(() => readStoredTasbih());
  const [confirmReset, setConfirmReset] = useState(false);
  const [milestoneFlash, setMilestoneFlash] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(TASBIH_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  useEffect(() => {
    if (!milestoneFlash) return;
    const t = window.setTimeout(() => setMilestoneFlash(false), 600);
    return () => window.clearTimeout(t);
  }, [milestoneFlash]);

  const handleIncrement = () => {
    setConfirmReset(false);
    const nextCount = state.count + 1;
    const hitMilestone = state.milestone > 0 && nextCount % state.milestone === 0;

    if (hitMilestone) {
      setMilestoneFlash(true);
    }

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(hitMilestone ? [32, 45, 42] : 18);
    }

    setState((prev) => ({ ...prev, count: prev.count + 1 }));
  };

  const handleDecrement = () => {
    if (state.count <= 0) return;
    setConfirmReset(false);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(12);
    }
    setState((prev) => ({ ...prev, count: Math.max(0, prev.count - 1) }));
  };

  const handleReset = () => {
    setState((prev) => ({ ...prev, count: 0 }));
    setConfirmReset(false);
    setMilestoneFlash(false);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(24);
    }
  };

  const cycleProgress =
    state.milestone > 0
      ? state.count === 0
        ? 0
        : state.count % state.milestone === 0
          ? state.milestone
          : state.count % state.milestone
      : 0;

  const radius = 92;
  const circumference = 2 * Math.PI * radius;
  const progressRatio =
    state.milestone > 0 ? Math.min(1, cycleProgress / state.milestone) : 0;
  const strokeDashoffset = circumference * (1 - progressRatio);

  const beadAngles = Array.from({ length: 24 }, (_, idx) => (idx * 360) / 24);

  return (
    <section className="space-y-4">
      {/* Clean Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="mb-1 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Wirid &amp; Bacaan
          </button>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Tasbih Digital
          </h1>
        </div>

        <span
          dir="rtl"
          lang="ar"
          className="font-uthmani text-xl sm:text-2xl text-emerald-800 leading-none"
        >
          التسبيح
        </span>
      </div>

      {/* Main Clean Tasbih Surface */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-6">
        {/* Top Action Bar: Kurangi & Reset safely positioned ABOVE tap pad */}
        {!confirmReset ? (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDecrement}
              disabled={state.count === 0}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              <Minus className="h-4 w-4" />
              <span>Kurangi</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (state.count === 0) return;
                setConfirmReset(true);
              }}
              disabled={state.count === 0}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-4 text-xs font-semibold text-red-700 hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reset</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2">
            <span className="text-xs font-semibold text-red-800">
              Reset ke 0?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="min-h-[36px] rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700"
              >
                Ya, Reset
              </button>
            </div>
          </div>
        )}

        {/* Interactive Circular Bead Tap Pad */}
        <div className="flex flex-col items-center justify-center py-4 sm:py-6">
          <button
            type="button"
            onClick={handleIncrement}
            aria-label={`Hitung tasbih, saat ini ${state.count}`}
            className={`group relative flex h-[240px] w-[240px] sm:h-[264px] sm:w-[264px] select-none flex-col items-center justify-center rounded-full bg-slate-50/70 border transition-all duration-150 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-600/30 ${
              milestoneFlash
                ? 'border-emerald-500 ring-4 ring-emerald-500/20'
                : 'border-slate-200 hover:border-emerald-300'
            }`}
          >
            <svg
              viewBox="0 0 220 220"
              className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
              aria-hidden="true"
            >
              {beadAngles.map((deg, idx) => {
                const rad = (deg * Math.PI) / 180;
                const cx = 110 + 102 * Math.cos(rad);
                const cy = 110 + 102 * Math.sin(rad);
                const lit =
                  state.milestone > 0
                    ? idx / beadAngles.length < progressRatio
                    : idx < state.count % beadAngles.length;
                return (
                  <circle
                    key={idx}
                    cx={cx}
                    cy={cy}
                    r={lit ? 2.6 : 1.8}
                    className={lit ? 'fill-emerald-500' : 'fill-slate-300'}
                    opacity={lit ? 0.9 : 0.45}
                  />
                );
              })}

              <circle
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                strokeWidth="7"
                className="stroke-slate-300/50"
              />

              {state.milestone > 0 && (
                <circle
                  cx="110"
                  cy="110"
                  r={radius}
                  fill="none"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  className="stroke-emerald-600 transition-all duration-200 ease-out"
                />
              )}
            </svg>

            <div className="relative z-10 flex flex-col items-center text-center px-4">
              <span className="font-mono text-6xl font-bold tracking-tight text-slate-900 tabular-nums">
                {state.count}
              </span>
              {state.milestone > 0 && (
                <span className="mt-2 font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                  {cycleProgress}/{state.milestone}
                </span>
              )}
            </div>
          </button>
        </div>

        {/* Minimal Ring Selector */}
        <div className="flex justify-center">
          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1">
            {MILESTONE_OPTIONS.map((opt) => {
              const active = state.milestone === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    setState((prev) => ({ ...prev, milestone: opt.value }))
                  }
                  className={`min-h-[32px] min-w-[44px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-white text-emerald-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
