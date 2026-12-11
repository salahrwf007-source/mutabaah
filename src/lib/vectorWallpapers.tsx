import React, { useId } from 'react';

export type VectorWallpaperId = 'masjid' | 'geometri' | 'mihrab' | 'daun' | 'hilal';

export interface VectorWallpaperOption {
  id: VectorWallpaperId;
  label: string;
  description: string;
}

export const VECTOR_WALLPAPERS: VectorWallpaperOption[] = [
  {
    id: 'masjid',
    label: 'Siluet Masjid',
    description: 'Kubah & menara di ufuk tenang',
  },
  {
    id: 'geometri',
    label: 'Geometri Islami',
    description: 'Pola bintang delapan klasik',
  },
  {
    id: 'mihrab',
    label: 'Lentera Mihrab',
    description: 'Lengkungan arch & lentera gantung',
  },
  {
    id: 'daun',
    label: 'Ranting Zaitun',
    description: 'Siluet daun lembut di sudut',
  },
  {
    id: 'hilal',
    label: 'Langit Hilal',
    description: 'Bulan sabit & ombak malam',
  },
];

interface VectorWallpaperSvgProps {
  id: VectorWallpaperId;
  isDark: boolean;
  className?: string;
}

export const VectorWallpaperSvg: React.FC<VectorWallpaperSvgProps> = ({
  id,
  isDark,
  className = 'w-full h-full',
}) => {
  const uid = useId().replace(/:/g, '');
  const primary = isDark ? 'var(--color-emerald-400, #34d399)' : 'var(--color-emerald-700, #047857)';
  const mid = isDark ? 'var(--color-emerald-500, #10b981)' : 'var(--color-emerald-600, #059669)';
  const soft = isDark ? 'var(--color-emerald-700, #047857)' : 'var(--color-emerald-200, #a7f3d0)';
  const highlight = isDark ? '#fde68a' : 'var(--color-emerald-500, #10b981)';

  switch (id) {
    case 'masjid':
      return (
        <svg
          viewBox="0 0 1200 900"
          preserveAspectRatio="xMidYMax slice"
          className={className}
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={`vg-masjid-glow-${uid}`} cx="78%" cy="18%" r="42%">
              <stop offset="0%" stopColor={highlight} stopOpacity="0.32" />
              <stop offset="100%" stopColor={highlight} stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`vg-masjid-hill1-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={soft} stopOpacity="0.45" />
              <stop offset="100%" stopColor={mid} stopOpacity="0.18" />
            </linearGradient>
            <linearGradient id={`vg-masjid-body-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={primary} stopOpacity="0.52" />
              <stop offset="100%" stopColor={primary} stopOpacity="0.82" />
            </linearGradient>
          </defs>

          {/* Soft glow */}
          <rect width="1200" height="900" fill={`url(#vg-masjid-glow-${uid})`} />

          {/* Crescent moon */}
          <path
            d="M930 125 A46 46 0 1 0 982 188 A36 36 0 1 1 930 125 Z"
            fill={highlight}
            opacity="0.72"
          />

          {/* Subtle stars */}
          <g fill={highlight} opacity="0.55">
            <circle cx="195" cy="145" r="2.5" />
            <circle cx="340" cy="95" r="2" />
            <circle cx="480" cy="170" r="2.2" />
            <circle cx="740" cy="110" r="2.5" />
            <circle cx="1055" cy="215" r="2" />
            <path d="M845 148 L848 156 L856 159 L848 162 L845 170 L842 162 L834 159 L842 156 Z" />
            <path d="M265 182 L267 188 L273 190 L267 192 L265 198 L263 192 L257 190 L263 188 Z" />
          </g>

          {/* Distant rolling hills */}
          <path
            d="M0 710 Q260 630 560 695 T1200 665 L1200 900 L0 900 Z"
            fill={`url(#vg-masjid-hill1-${uid})`}
          />
          <path
            d="M0 765 Q380 715 740 760 T1200 735 L1200 900 L0 900 Z"
            fill={mid}
            opacity="0.22"
          />

          {/* Mosque silhouette */}
          <g fill={`url(#vg-masjid-body-${uid})`}>
            {/* Left minaret */}
            <rect x="255" y="505" width="26" height="265" rx="3" />
            <rect x="249" y="555" width="38" height="8" rx="2" />
            <rect x="251" y="500" width="34" height="8" rx="2" />
            <path d="M254 500 Q268 462 282 500 Z" />
            <rect x="267" y="452" width="2" height="16" />

            {/* Right minaret */}
            <rect x="919" y="505" width="26" height="265" rx="3" />
            <rect x="913" y="555" width="38" height="8" rx="2" />
            <rect x="915" y="500" width="34" height="8" rx="2" />
            <path d="M918 500 Q932 462 946 500 Z" />
            <rect x="931" y="452" width="2" height="16" />

            {/* Side domes */}
            <path d="M375 685 C375 615 475 615 475 685 Z" />
            <rect x="424" y="608" width="2" height="14" />
            <path d="M725 685 C725 615 825 615 825 685 Z" />
            <rect x="774" y="608" width="2" height="14" />

            {/* Main grand dome */}
            <path d="M485 680 C485 520 715 520 715 680 Z" />
            <rect x="599" y="514" width="3" height="22" />
            <circle cx="600.5" cy="512" r="5" />

            {/* Mosque base & horizon */}
            <rect x="235" y="680" width="730" height="220" rx="4" />
            <path d="M0 785 Q600 760 1200 785 L1200 900 L0 900 Z" />
          </g>

          {/* Subtle arched windows on base */}
          <g fill={soft} opacity="0.45">
            <path d="M582 770 L582 732 Q600 708 618 732 L618 770 Z" />
            <path d="M510 770 L510 740 Q522 722 534 740 L534 770 Z" />
            <path d="M666 770 L666 740 Q678 722 690 740 L690 770 Z" />
            <path d="M412 770 L412 742 Q424 724 436 742 L436 770 Z" />
            <path d="M764 770 L764 742 Q776 724 788 742 L788 770 Z" />
          </g>
        </svg>
      );

    case 'geometri':
      return (
        <svg viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
          <defs>
            <pattern id={`vg-girih-tile-${uid}`} width="160" height="160" patternUnits="userSpaceOnUse">
              {/* Outer 8-point star */}
              <polygon
                points="80,14 99,61 146,80 99,99 80,146 61,99 14,80 61,61"
                fill="none"
                stroke={primary}
                strokeWidth="1.3"
                strokeOpacity="0.42"
              />
              {/* Rotated square */}
              <rect
                x="33"
                y="33"
                width="94"
                height="94"
                fill="none"
                stroke={mid}
                strokeWidth="1.1"
                strokeOpacity="0.34"
              />
              <rect
                x="33"
                y="33"
                width="94"
                height="94"
                transform="rotate(45 80 80)"
                fill="none"
                stroke={mid}
                strokeWidth="1.1"
                strokeOpacity="0.34"
              />
              {/* Inner octagon & dot */}
              <circle
                cx="80"
                cy="80"
                r="18"
                fill={soft}
                fillOpacity="0.28"
                stroke={primary}
                strokeWidth="1"
                strokeOpacity="0.38"
              />
              <circle cx="80" cy="80" r="4" fill={primary} fillOpacity="0.45" />
              {/* Corner connectors */}
              <circle cx="0" cy="0" r="14" fill="none" stroke={primary} strokeWidth="1" strokeOpacity="0.28" />
              <circle cx="160" cy="0" r="14" fill="none" stroke={primary} strokeWidth="1" strokeOpacity="0.28" />
              <circle cx="0" cy="160" r="14" fill="none" stroke={primary} strokeWidth="1" strokeOpacity="0.28" />
              <circle cx="160" cy="160" r="14" fill="none" stroke={primary} strokeWidth="1" strokeOpacity="0.28" />
            </pattern>
            <radialGradient id={`vg-girih-vignette-${uid}`} cx="50%" cy="45%" r="65%">
              <stop offset="0%" stopColor={soft} stopOpacity="0.25" />
              <stop offset="100%" stopColor={primary} stopOpacity="0.14" />
            </radialGradient>
          </defs>
          <rect width="1200" height="900" fill={`url(#vg-girih-vignette-${uid})`} />
          <rect width="1200" height="900" fill={`url(#vg-girih-tile-${uid})`} />
        </svg>
      );

    case 'mihrab':
      return (
        <svg viewBox="0 0 1200 900" preserveAspectRatio="xMidYMin slice" className={className} aria-hidden="true">
          <defs>
            <radialGradient id={`vg-lamp-glow-1-${uid}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={highlight} stopOpacity="0.45" />
              <stop offset="100%" stopColor={highlight} stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Architectural Islamic pointed arch frame */}
          <path
            d="M0 0 L1200 0 L1200 900 L1060 900 L1060 360 C1060 190 830 115 600 48 C370 115 140 190 140 360 L140 900 L0 900 Z"
            fill={soft}
            fillOpacity="0.36"
          />
          <path
            d="M168 900 L168 370 C168 212 382 142 600 82 C818 142 1032 212 1032 370 L1032 900"
            fill="none"
            stroke={primary}
            strokeWidth="2.5"
            strokeOpacity="0.4"
          />
          <path
            d="M196 900 L196 382 C196 238 396 172 600 114 C804 172 1004 238 1004 382 L1004 900"
            fill="none"
            stroke={mid}
            strokeWidth="1.4"
            strokeDasharray="8 6"
            strokeOpacity="0.38"
          />

          {/* Left lantern */}
          <g>
            <circle cx="310" cy="305" r="78" fill={`url(#vg-lamp-glow-1-${uid})`} />
            <line x1="310" y1="0" x2="310" y2="255" stroke={primary} strokeWidth="2" strokeOpacity="0.5" />
            <path d="M294 265 Q310 245 326 265 L334 295 L322 332 L298 332 L286 295 Z" fill={primary} fillOpacity="0.6" />
            <path d="M302 276 L318 276 L321 318 L299 318 Z" fill={highlight} fillOpacity="0.85" />
            <path d="M304 332 L316 332 L310 348 Z" fill={primary} fillOpacity="0.6" />
          </g>

          {/* Right lantern */}
          <g>
            <circle cx="890" cy="275" r="88" fill={`url(#vg-lamp-glow-1-${uid})`} />
            <line x1="890" y1="0" x2="890" y2="220" stroke={primary} strokeWidth="2" strokeOpacity="0.5" />
            <path d="M872 232 Q890 210 908 232 L918 266 L904 306 L876 306 L862 266 Z" fill={primary} fillOpacity="0.6" />
            <path d="M881 245 L899 245 L902 292 L878 292 Z" fill={highlight} fillOpacity="0.85" />
            <path d="M884 306 L896 306 L890 324 Z" fill={primary} fillOpacity="0.6" />
          </g>

          {/* Center small lantern */}
          <g>
            <circle cx="600" cy="205" r="68" fill={`url(#vg-lamp-glow-1-${uid})`} />
            <line x1="600" y1="82" x2="600" y2="165" stroke={primary} strokeWidth="1.8" strokeOpacity="0.45" />
            <path d="M588 175 Q600 160 612 175 L618 198 L609 224 L591 224 L582 198 Z" fill={primary} fillOpacity="0.55" />
            <path d="M594 184 L606 184 L608 214 L592 214 Z" fill={highlight} fillOpacity="0.82" />
          </g>
        </svg>
      );

    case 'daun':
      return (
        <svg viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
          <defs>
            <radialGradient id={`vg-leaf-aura1-${uid}`} cx="15%" cy="15%" r="55%">
              <stop offset="0%" stopColor={soft} stopOpacity="0.55" />
              <stop offset="100%" stopColor={soft} stopOpacity="0" />
            </radialGradient>
            <radialGradient id={`vg-leaf-aura2-${uid}`} cx="88%" cy="85%" r="55%">
              <stop offset="0%" stopColor={soft} stopOpacity="0.5" />
              <stop offset="100%" stopColor={soft} stopOpacity="0" />
            </radialGradient>
          </defs>

          <rect width="1200" height="900" fill={`url(#vg-leaf-aura1-${uid})`} />
          <rect width="1200" height="900" fill={`url(#vg-leaf-aura2-${uid})`} />

          {/* Top-left olive branch */}
          <g fill="none" stroke={primary} strokeLinecap="round">
            <path d="M-20 40 C90 95 190 155 290 250" strokeWidth="3" strokeOpacity="0.45" />
            <path d="M70 88 C60 40 95 22 115 65 C102 88 85 92 70 88 Z" fill={mid} fillOpacity="0.34" strokeWidth="1.4" strokeOpacity="0.4" />
            <path d="M115 114 C155 85 182 108 158 140 C138 136 122 128 115 114 Z" fill={primary} fillOpacity="0.28" strokeWidth="1.4" strokeOpacity="0.4" />
            <path d="M168 150 C162 102 198 92 214 134 C198 154 182 156 168 150 Z" fill={mid} fillOpacity="0.32" strokeWidth="1.4" strokeOpacity="0.4" />
            <path d="M210 184 C252 162 276 186 246 216 C226 210 214 198 210 184 Z" fill={primary} fillOpacity="0.28" strokeWidth="1.4" strokeOpacity="0.4" />
            <path d="M254 220 C268 184 300 186 296 226 C278 236 264 232 254 220 Z" fill={mid} fillOpacity="0.36" strokeWidth="1.4" strokeOpacity="0.4" />
            <path d="M54 102 C18 115 14 150 56 154 C68 134 66 116 54 102 Z" fill={primary} fillOpacity="0.26" strokeWidth="1.4" strokeOpacity="0.38" />
          </g>

          {/* Bottom-right olive branch */}
          <g fill="none" stroke={primary} strokeLinecap="round" transform="translate(1200,900) rotate(180)">
            <path d="M-20 40 C95 100 205 168 310 265" strokeWidth="3" strokeOpacity="0.45" />
            <path d="M72 90 C62 42 98 24 118 68 C104 90 86 94 72 90 Z" fill={mid} fillOpacity="0.34" strokeWidth="1.4" strokeOpacity="0.4" />
            <path d="M120 118 C160 88 188 112 162 144 C142 140 126 132 120 118 Z" fill={primary} fillOpacity="0.28" strokeWidth="1.4" strokeOpacity="0.4" />
            <path d="M174 156 C168 108 205 98 220 140 C204 160 188 162 174 156 Z" fill={mid} fillOpacity="0.32" strokeWidth="1.4" strokeOpacity="0.4" />
            <path d="M220 192 C262 170 286 194 256 224 C236 218 224 206 220 192 Z" fill={primary} fillOpacity="0.28" strokeWidth="1.4" strokeOpacity="0.4" />
            <path d="M266 230 C282 194 314 196 310 236 C292 246 276 242 266 230 Z" fill={mid} fillOpacity="0.36" strokeWidth="1.4" strokeOpacity="0.4" />
          </g>

          {/* Soft floating organic rings */}
          <circle cx="960" cy="180" r="85" fill="none" stroke={mid} strokeWidth="1.2" strokeOpacity="0.22" />
          <circle cx="960" cy="180" r="52" fill="none" stroke={mid} strokeWidth="1" strokeOpacity="0.18" />
          <circle cx="190" cy="720" r="95" fill="none" stroke={mid} strokeWidth="1.2" strokeOpacity="0.2" />
        </svg>
      );

    case 'hilal':
      return (
        <svg viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
          <defs>
            <radialGradient id={`vg-hilal-glow-${uid}`} cx="24%" cy="22%" r="48%">
              <stop offset="0%" stopColor={highlight} stopOpacity="0.36" />
              <stop offset="100%" stopColor={highlight} stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`vg-hilal-wave1-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={soft} stopOpacity="0.45" />
              <stop offset="100%" stopColor={mid} stopOpacity="0.2" />
            </linearGradient>
          </defs>

          <rect width="1200" height="900" fill={`url(#vg-hilal-glow-${uid})`} />

          {/* Large elegant crescent moon */}
          <path
            d="M275 110 A95 95 0 1 0 385 245 A76 76 0 1 1 275 110 Z"
            fill={highlight}
            fillOpacity="0.78"
          />

          {/* Orbit rings & subtle constellations */}
          <circle cx="290" cy="195" r="155" fill="none" stroke={primary} strokeWidth="1.2" strokeDasharray="5 8" strokeOpacity="0.28" />
          <circle cx="290" cy="195" r="230" fill="none" stroke={mid} strokeWidth="1" strokeOpacity="0.18" />

          <g fill={highlight} opacity="0.7">
            <path d="M410 132 L414 143 L425 147 L414 151 L410 162 L406 151 L395 147 L406 143 Z" />
            <path d="M915 170 L918 179 L927 182 L918 185 L915 194 L912 185 L903 182 L912 179 Z" />
            <path d="M750 112 L752 118 L758 120 L752 122 L750 128 L748 122 L742 120 L748 118 Z" />
            <circle cx="585" cy="155" r="3" />
            <circle cx="670" cy="215" r="2.2" />
            <circle cx="1030" cy="130" r="2.8" />
            <circle cx="1060" cy="275" r="2.2" />
            <circle cx="135" cy="340" r="2.5" />
          </g>

          {/* Serene flowing bottom waves */}
          <path
            d="M0 645 C240 590 420 710 680 650 C920 595 1060 660 1200 620 L1200 900 L0 900 Z"
            fill={`url(#vg-hilal-wave1-${uid})`}
          />
          <path
            d="M0 725 C280 685 520 795 810 735 C1010 695 1120 740 1200 720 L1200 900 L0 900 Z"
            fill={mid}
            fillOpacity="0.26"
          />
          <path
            d="M0 795 C320 770 590 845 920 800 C1060 780 1140 805 1200 795 L1200 900 L0 900 Z"
            fill={primary}
            fillOpacity="0.36"
          />
        </svg>
      );
  }
};
