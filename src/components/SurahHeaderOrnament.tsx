import React, { useId } from 'react';

interface SurahHeaderOrnamentProps {
  titleAr: string;
  isDark?: boolean;
  slotHeightPx?: number;
  fontSizePx?: number;
}

/**
 * Illuminated Mushaf-style Surah header cartouche (Sarlawh / Ithar Surah).
 * Symmetrical scalloped ogee central medallion flanked by 8-pointed Khatam rosettes,
 * arabesque scrollwork, and double-ruled manuscript framing in Light & Dark modes.
 */
export const SurahHeaderOrnament: React.FC<SurahHeaderOrnamentProps> = ({
  titleAr,
  isDark = false,
  slotHeightPx,
  fontSizePx,
}) => {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `surah-bg-${uid}`;
  const cartoucheGradId = `surah-cart-${uid}`;
  const goldGradId = `surah-gold-${uid}`;

  return (
    <div
      dir="rtl"
      style={slotHeightPx ? { height: `${slotHeightPx}px` } : undefined}
      className="relative w-full shrink-0 flex items-center justify-center"
    >
      <div
        style={slotHeightPx ? { maxHeight: `${Math.max(40, slotHeightPx - 6)}px` } : undefined}
        className="relative w-full aspect-[600/96] flex items-center justify-center"
      >
        <svg
          viewBox="0 0 600 96"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          preserveAspectRatio="xMidYMid meet"
          aria-hidden="true"
          className="h-full w-full block"
        >
          <defs>
            <linearGradient id={bgGradId} x1="0" y1="0" x2="600" y2="96" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={isDark ? '#15221E' : '#ECF5F0'} />
              <stop offset="50%" stopColor={isDark ? '#1F1B14' : '#FAF5E8'} />
              <stop offset="100%" stopColor={isDark ? '#15221E' : '#ECF5F0'} />
            </linearGradient>

            <linearGradient id={cartoucheGradId} x1="300" y1="14" x2="300" y2="82" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={isDark ? '#181E24' : '#FFFFFF'} />
              <stop offset="100%" stopColor={isDark ? '#12171D' : '#FCF8EE'} />
            </linearGradient>

            <linearGradient id={goldGradId} x1="0" y1="0" x2="600" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={isDark ? '#C59A45' : '#0F6A4A'} />
              <stop offset="28%" stopColor={isDark ? '#E7C675' : '#B5862A'} />
              <stop offset="50%" stopColor={isDark ? '#F3DA97' : '#C99B3B'} />
              <stop offset="72%" stopColor={isDark ? '#E7C675' : '#B5862A'} />
              <stop offset="100%" stopColor={isDark ? '#C59A45' : '#0F6A4A'} />
            </linearGradient>

            {/* Reusable symmetric Left Wing (rosette + arabesque scrolls + corner filigree) */}
            <g id={`wing-${uid}`}>
              {/* Outer stepped corner bracket */}
              <path
                d="M12 24 C18 24 22 19 22 12 L12 12 Z"
                className="fill-emerald-800/15 dark:fill-amber-400/15"
              />
              <path
                d="M12 72 C18 72 22 77 22 84 L12 84 Z"
                className="fill-emerald-800/15 dark:fill-amber-400/15"
              />
              <path
                d="M12 24 C19 24 23 19 23 12 M12 72 C19 72 23 77 23 84"
                stroke={`url(#${goldGradId})`}
                strokeWidth="1.2"
                strokeLinecap="round"
              />
              <circle cx="16.5" cy="16.5" r="1.5" className="fill-amber-600/80 dark:fill-amber-300/80" />
              <circle cx="16.5" cy="79.5" r="1.5" className="fill-amber-600/80 dark:fill-amber-300/80" />

              {/* Left pointed palmette finial at outer edge */}
              <path
                d="M15 48 C21 41 28 38 35 38 C32 43 32 53 35 58 C28 58 21 55 15 48 Z"
                className="fill-emerald-700/12 dark:fill-amber-400/12"
                stroke={`url(#${goldGradId})`}
                strokeWidth="1.15"
                strokeLinejoin="round"
              />
              <circle cx="25.5" cy="48" r="1.6" className="fill-emerald-700 dark:fill-amber-300" />

              {/* Classic 8-Pointed Khatam (Rub el Hizb) Rosette centered at (66, 48) */}
              <g transform="translate(66 48)">
                {/* Soft halo behind star */}
                <circle r="24" className="fill-white/85 dark:fill-[#141A1F]/90" />
                <circle
                  r="23.5"
                  stroke={`url(#${goldGradId})`}
                  strokeWidth="1.1"
                  strokeDasharray="2.2 2.2"
                  opacity="0.7"
                />
                {/* Outer Square 1 */}
                <rect
                  x="-14.5"
                  y="-14.5"
                  width="29"
                  height="29"
                  rx="1.5"
                  className="fill-emerald-700/10 dark:fill-amber-400/12"
                  stroke={`url(#${goldGradId})`}
                  strokeWidth="1.3"
                />
                {/* Outer Square 2 rotated 45 deg */}
                <rect
                  x="-14.5"
                  y="-14.5"
                  width="29"
                  height="29"
                  rx="1.5"
                  transform="rotate(45)"
                  className="fill-emerald-700/10 dark:fill-amber-400/12"
                  stroke={`url(#${goldGradId})`}
                  strokeWidth="1.3"
                />
                {/* Inner octagon ring */}
                <circle
                  r="9.8"
                  className="fill-[#FCF9F0] dark:fill-[#151B21]"
                  stroke={`url(#${goldGradId})`}
                  strokeWidth="1.1"
                />
                {/* 8 delicate floral petals inside rosette */}
                <path
                  d="M0 -8 C2 -4 2 -2 0 0 C-2 -2 -2 -4 0 -8 Z
                     M0 8 C2 4 2 2 0 0 C-2 2 -2 4 0 8 Z
                     M-8 0 C-4 -2 -2 -2 0 0 C-2 2 -4 2 -8 0 Z
                     M8 0 C4 -2 2 -2 0 0 C2 2 4 2 8 0 Z"
                  className="fill-emerald-700/65 dark:fill-amber-300/75"
                />
                <path
                  d="M0 -8 C2 -4 2 -2 0 0 C-2 -2 -2 -4 0 -8 Z
                     M0 8 C2 4 2 2 0 0 C-2 2 -2 4 0 8 Z
                     M-8 0 C-4 -2 -2 -2 0 0 C-2 2 -4 2 -8 0 Z
                     M8 0 C4 -2 2 -2 0 0 C2 2 4 2 8 0 Z"
                  transform="rotate(45)"
                  className="fill-amber-600/55 dark:fill-emerald-400/55"
                />
                <circle r="2.3" className="fill-amber-600 dark:fill-amber-200" />
              </g>

              {/* Flowing Islimi Arabesque Scrollwork connecting Rosette -> Central Cartouche */}
              {/* Upper S-vine & leaf bud */}
              <path
                d="M92 38 C105 20 126 17 146 25 C154 28 162 29 170 25"
                stroke={`url(#${goldGradId})`}
                strokeWidth="1.25"
                strokeLinecap="round"
              />
              <path
                d="M104 28 C111 19 124 20 128 29 C121 31 111 32 104 28 Z"
                className="fill-emerald-700/18 dark:fill-amber-400/20"
                stroke={`url(#${goldGradId})`}
                strokeWidth="0.95"
              />
              {/* Lower S-vine & leaf bud */}
              <path
                d="M92 58 C105 76 126 79 146 71 C154 68 162 67 170 71"
                stroke={`url(#${goldGradId})`}
                strokeWidth="1.25"
                strokeLinecap="round"
              />
              <path
                d="M104 68 C111 77 124 76 128 67 C121 65 111 64 104 68 Z"
                className="fill-emerald-700/18 dark:fill-amber-400/20"
                stroke={`url(#${goldGradId})`}
                strokeWidth="0.95"
              />

              {/* Central connecting lance / lotus finial pointing into the cartouche */}
              <path
                d="M94 48 C104 40 116 40 128 48 C116 56 104 56 94 48 Z"
                className="fill-amber-500/18 dark:fill-amber-400/18"
                stroke={`url(#${goldGradId})`}
                strokeWidth="1.15"
                strokeLinejoin="round"
              />
              <path
                d="M128 48 L149 48"
                stroke={`url(#${goldGradId})`}
                strokeWidth="1.2"
                strokeLinecap="round"
              />
              <circle cx="111" cy="48" r="2" className="fill-emerald-700 dark:fill-amber-300" />
              <circle cx="137" cy="48" r="1.6" className="fill-amber-600 dark:fill-amber-200" />
              <circle cx="144" cy="36" r="1.35" className="fill-emerald-700/70 dark:fill-amber-300/70" />
              <circle cx="144" cy="60" r="1.35" className="fill-emerald-700/70 dark:fill-amber-300/70" />
            </g>
          </defs>

          {/* Outer Manuscript Illuminated Frame */}
          <rect
            x="4"
            y="4"
            width="592"
            height="88"
            rx="11"
            fill={`url(#${bgGradId})`}
            stroke={`url(#${goldGradId})`}
            strokeWidth="1.8"
          />

          {/* Inner Fine Double Rule */}
          <rect
            x="10"
            y="10"
            width="580"
            height="76"
            rx="7"
            stroke={`url(#${goldGradId})`}
            strokeWidth="0.9"
            opacity="0.78"
          />

          {/* Subtle ornamental top & bottom hairline bands */}
          <line
            x1="158"
            y1="14.5"
            x2="442"
            y2="14.5"
            stroke={`url(#${goldGradId})`}
            strokeWidth="0.7"
            opacity="0.45"
          />
          <line
            x1="158"
            y1="81.5"
            x2="442"
            y2="81.5"
            stroke={`url(#${goldGradId})`}
            strokeWidth="0.7"
            opacity="0.45"
          />

          {/* Left Ornamental Wing */}
          <use href={`#wing-${uid}`} />

          {/* Right Ornamental Wing (Perfect horizontal mirror) */}
          <use href={`#wing-${uid}`} transform="translate(600 0) scale(-1 1)" />

          {/* Central Sculpted Ogee Cartouche (Outer Halo) */}
          <path
            d="M150 48
               C164 43 171 33 179 25
               C187 17 200 15 216 15
               L384 15
               C400 15 413 17 421 25
               C429 33 436 43 450 48
               C436 53 429 63 421 71
               C413 79 400 81 384 81
               L216 81
               C200 81 187 79 179 71
               C171 63 164 53 150 48 Z"
            fill={`url(#${cartoucheGradId})`}
            stroke={`url(#${goldGradId})`}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />

          {/* Central Sculpted Ogee Cartouche (Inner Delicate Filigree Rule) */}
          <path
            d="M161 48
               C172 44 178 36 185 29
               C191 22.5 202 20.5 216 20.5
               L384 20.5
               C398 20.5 409 22.5 415 29
               C422 36 428 44 439 48
               C428 52 422 60 415 67
               C409 73.5 398 75.5 384 75.5
               L216 75.5
               C202 75.5 191 73.5 185 67
               C178 60 172 52 161 48 Z"
            stroke={`url(#${goldGradId})`}
            strokeWidth="0.9"
            opacity="0.72"
            strokeLinejoin="round"
          />

          {/* Top & Bottom Center Crown Diamonds */}
          <path
            d="M300 9.5 L304.5 15 L300 20.5 L295.5 15 Z"
            className="fill-emerald-700 dark:fill-amber-300"
          />
          <circle cx="288" cy="15" r="1.4" className="fill-amber-600/80 dark:fill-amber-200/80" />
          <circle cx="312" cy="15" r="1.4" className="fill-amber-600/80 dark:fill-amber-200/80" />

          <path
            d="M300 75.5 L304.5 81 L300 86.5 L295.5 81 Z"
            className="fill-emerald-700 dark:fill-amber-300"
          />
          <circle cx="288" cy="81" r="1.4" className="fill-amber-600/80 dark:fill-amber-200/80" />
          <circle cx="312" cy="81" r="1.4" className="fill-amber-600/80 dark:fill-amber-200/80" />

          {/* Tiny jewel accent dots at inner cartouche tips */}
          <circle cx="171" cy="48" r="1.8" className="fill-emerald-700/80 dark:fill-amber-300/85" />
          <circle cx="429" cy="48" r="1.8" className="fill-emerald-700/80 dark:fill-amber-300/85" />
        </svg>

        {/* Crisp Uthmani Arabic Surah Title centered inside the sculpted cartouche */}
        <span
          lang="ar"
          style={fontSizePx ? { fontSize: `${Math.round(fontSizePx * 0.94)}px` } : undefined}
          className="pointer-events-none absolute inset-0 flex items-center justify-center px-[28%] text-center font-uthmani font-normal text-[0.96em] leading-none text-slate-900 dark:text-[#F6E7C8] drop-shadow-[0_1px_0_rgba(255,255,255,0.65)] dark:drop-shadow-none"
        >
          {titleAr}
        </span>
      </div>
    </div>
  );
};
