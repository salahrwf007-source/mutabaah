import React, { useId } from 'react';

export type MenuCardCategory =
  | 'wirid'
  | 'yasin'
  | 'tahlil'
  | 'qasidah'
  | 'sholat'
  | 'santri';

interface MenuCardIllustrationProps {
  category: MenuCardCategory;
  isDark: boolean;
  className?: string;
}

export const MenuCardIllustration: React.FC<MenuCardIllustrationProps> = ({
  category,
  isDark,
  className = 'h-full w-full',
}) => {
  const uid = useId().replace(/:/g, '');

  const primary = isDark
    ? 'var(--color-emerald-400, #34d399)'
    : 'var(--color-emerald-600, #059669)';
  const deep = isDark
    ? 'var(--color-emerald-500, #10b981)'
    : 'var(--color-emerald-800, #065f46)';
  const soft = isDark
    ? 'var(--color-emerald-700, #047857)'
    : 'var(--color-emerald-200, #a7f3d0)';
  const pale = isDark
    ? 'var(--color-emerald-900, #064e3b)'
    : 'var(--color-emerald-50, #ecfdf5)';
  const paper = isDark ? '#1e293b' : '#ffffff';
  const paperAlt = isDark ? '#334155' : '#f8fafc';
  const inkMuted = isDark ? '#94a3b8' : '#64748b';
  const gold = isDark ? '#fbbf24' : '#d97706';
  const goldSoft = isDark ? '#fde68a' : '#fef3c7';

  switch (category) {
    /* 01. WIRID & BACAAN — Kitab Terbuka, Tasbih Melingkar & Cahaya Doa */
    case 'wirid':
      return (
        <svg
          viewBox="0 0 240 180"
          preserveAspectRatio="xMaxYMid meet"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={`mc-wirid-aura-${uid}`} cx="68%" cy="42%" r="54%">
              <stop offset="0%" stopColor={primary} stopOpacity={isDark ? 0.28 : 0.2} />
              <stop offset="100%" stopColor={primary} stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`mc-wirid-cover-${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={primary} />
              <stop offset="100%" stopColor={deep} />
            </linearGradient>
          </defs>

          <rect width="240" height="180" fill={`url(#mc-wirid-aura-${uid})`} />

          {/* Geometric 8-point subtle watermark behind kitab */}
          <g transform="translate(178 46)" opacity={isDark ? 0.24 : 0.18}>
            <rect
              x="-24"
              y="-24"
              width="48"
              height="48"
              rx="4"
              stroke={primary}
              strokeWidth="1.4"
            />
            <rect
              x="-24"
              y="-24"
              width="48"
              height="48"
              rx="4"
              transform="rotate(45)"
              stroke={primary}
              strokeWidth="1.4"
            />
          </g>

          {/* Subtle ascending dua arcs */}
          <path
            d="M116 56 C134 38 164 34 186 44"
            stroke={gold}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeDasharray="3 4"
            opacity="0.65"
          />

          {/* Open Kitab */}
          <g transform="translate(88 52) rotate(-5 62 46)">
            {/* Hardcover base */}
            <rect
              x="6"
              y="18"
              width="116"
              height="74"
              rx="8"
              fill={`url(#mc-wirid-cover-${uid})`}
              opacity="0.95"
            />
            {/* Left page */}
            <path
              d="M12 16 C28 11 48 12 64 20 L64 84 C48 78 28 77 12 82 Z"
              fill={paper}
              stroke={soft}
              strokeWidth="1.2"
            />
            {/* Right page */}
            <path
              d="M116 16 C100 11 80 12 64 20 L64 84 C80 78 100 77 116 82 Z"
              fill={paperAlt}
              stroke={soft}
              strokeWidth="1.2"
            />
            {/* Spine crease */}
            <line x1="64" y1="20" x2="64" y2="85" stroke={deep} strokeWidth="1.6" opacity="0.55" />

            {/* Stylized page lines (RTL feel) */}
            <g stroke={inkMuted} strokeWidth="1.8" strokeLinecap="round" opacity="0.48">
              <line x1="22" y1="31" x2="54" y2="33" />
              <line x1="22" y1="41" x2="54" y2="43" />
              <line x1="25" y1="51" x2="54" y2="53" />
              <line x1="22" y1="61" x2="50" y2="63" />

              <line x1="74" y1="33" x2="106" y2="31" />
              <line x1="74" y1="43" x2="106" y2="41" />
              <line x1="74" y1="53" x2="103" y2="51" />
              <line x1="78" y1="63" x2="106" y2="61" />
            </g>

            {/* Bookmark ribbon */}
            <path
              d="M68 78 L68 102 L74 96 L80 102 L80 78 Z"
              fill={gold}
              opacity="0.92"
            />
          </g>

          {/* Curved Tasbih Beads */}
          <g>
            <path
              d="M110 132 C136 154 196 152 214 114 C224 93 218 68 202 58"
              stroke={gold}
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0.65"
            />
            {[
              [116, 136, 4.6],
              [129, 143, 4.8],
              [143, 147, 5],
              [158, 148, 5],
              [173, 146, 5],
              [187, 140, 5],
              [199, 131, 4.8],
              [209, 119, 4.8],
              [215, 105, 4.6],
              [216, 90, 4.6],
              [212, 76, 4.4],
            ].map(([cx, cy, r], i) => (
              <circle
                key={i}
                cx={cx}
                cy={cy}
                r={r}
                fill={i % 3 === 0 ? gold : primary}
                stroke={paper}
                strokeWidth="1.1"
              />
            ))}
            {/* Imam bead & tassel */}
            <rect
              x="201"
              y="53"
              width="7"
              height="13"
              rx="3.5"
              transform="rotate(-28 204.5 59.5)"
              fill={gold}
            />
            <path
              d="M201 51 L194 39 M203 50 L200 37 M205 50 L206 38"
              stroke={gold}
              strokeWidth="1.4"
              strokeLinecap="round"
              opacity="0.85"
            />
          </g>
        </svg>
      );

    /* 02. SURAH YASIN — Mushaf Al-Qur'an di atas Rehal & Medallion Kaligrafi يس */
    case 'yasin':
      return (
        <svg
          viewBox="0 0 240 180"
          preserveAspectRatio="xMaxYMid meet"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={`mc-yasin-aura-${uid}`} cx="66%" cy="40%" r="54%">
              <stop offset="0%" stopColor={gold} stopOpacity={isDark ? 0.24 : 0.18} />
              <stop offset="65%" stopColor={primary} stopOpacity={isDark ? 0.16 : 0.1} />
              <stop offset="100%" stopColor={primary} stopOpacity="0" />
            </radialGradient>
          </defs>

          <rect width="240" height="180" fill={`url(#mc-yasin-aura-${uid})`} />

          {/* Subtle pointed mihrab frame */}
          <path
            d="M104 162 L104 72 C104 44 134 26 164 16 C194 26 224 44 224 72 L224 162"
            stroke={soft}
            strokeWidth="1.4"
            strokeDasharray="4 4"
            opacity="0.7"
          />

          {/* Floating Rub el-Hizb Medallion with Calligraphy يس */}
          <g transform="translate(164 48)">
            <circle cx="0" cy="0" r="27" fill={pale} stroke={gold} strokeWidth="1.2" opacity="0.92" />
            <rect
              x="-19"
              y="-19"
              width="38"
              height="38"
              rx="3"
              fill={paper}
              fillOpacity="0.88"
              stroke={gold}
              strokeWidth="1.3"
            />
            <rect
              x="-19"
              y="-19"
              width="38"
              height="38"
              rx="3"
              transform="rotate(45)"
              fill="none"
              stroke={primary}
              strokeWidth="1.2"
            />
            {/* Stylized modern calligraphic 'Ya-Sin' (يس) */}
            <g stroke={deep} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              {/* Sin teeth + bowl (left) */}
              <path d="M-2 -4 L-4 0 L-7 -4 L-9 0 L-12 -3 C-15 2 -14 10 -7 10 C-2 10 0 6 0 2" />
              {/* Ya stroke (right) */}
              <path d="M9 -5 C11 -2 10 3 6 4 C2 5 3 10 9 10 C13 10 15 7 15 4" />
              {/* Dots below Ya */}
              <circle cx="7" cy="13.5" r="1.2" fill={gold} stroke="none" />
              <circle cx="11" cy="13.5" r="1.2" fill={gold} stroke="none" />
            </g>
          </g>

          {/* Rehal (X-Stand) */}
          <g strokeLinecap="round" strokeLinejoin="round">
            <path
              d="M114 148 L158 106 L214 148"
              stroke={deep}
              strokeWidth="6"
              opacity="0.82"
            />
            <path
              d="M214 148 L170 106 L114 148"
              stroke={primary}
              strokeWidth="5"
              opacity="0.9"
            />
            <circle cx="164" cy="126" r="3" fill={gold} />
          </g>

          {/* Open Mushaf resting on Rehal */}
          <g>
            {/* Cover wings */}
            <path
              d="M100 88 L164 110 L228 88 L224 114 L164 128 L104 114 Z"
              fill={deep}
              opacity="0.92"
            />
            {/* Left page */}
            <path
              d="M103 82 C122 76 144 82 164 98 L164 122 C144 110 122 106 105 110 Z"
              fill={paper}
              stroke={gold}
              strokeWidth="1"
            />
            {/* Right page */}
            <path
              d="M225 82 C206 76 184 82 164 98 L164 122 C184 110 206 106 223 110 Z"
              fill={paperAlt}
              stroke={gold}
              strokeWidth="1"
            />
            {/* Illuminated surah header bar & ayah rosettes */}
            <line x1="115" y1="90" x2="152" y2="98" stroke={gold} strokeWidth="2.4" strokeLinecap="round" opacity="0.85" />
            <line x1="176" y1="98" x2="213" y2="90" stroke={gold} strokeWidth="2.4" strokeLinecap="round" opacity="0.85" />
            <line x1="114" y1="98" x2="152" y2="106" stroke={inkMuted} strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
            <line x1="176" y1="106" x2="214" y2="98" stroke={inkMuted} strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
          </g>

          {/* Small ayah rosette accents */}
          <circle cx="98" cy="54" r="3.5" fill={goldSoft} stroke={gold} strokeWidth="1.2" />
          <circle cx="220" cy="40" r="2.5" fill={gold} opacity="0.7" />
        </svg>
      );

    /* 03. TAHLIL — Lentera Mihrab Bercahaya, Lingkaran Dzikir & Ranting Zaitun */
    case 'tahlil':
      return (
        <svg
          viewBox="0 0 240 180"
          preserveAspectRatio="xMaxYMid meet"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={`mc-tahlil-glow-${uid}`} cx="67%" cy="52%" r="45%">
              <stop offset="0%" stopColor={gold} stopOpacity={isDark ? 0.34 : 0.24} />
              <stop offset="55%" stopColor={primary} stopOpacity={isDark ? 0.16 : 0.1} />
              <stop offset="100%" stopColor={primary} stopOpacity="0" />
            </radialGradient>
          </defs>

          <rect width="240" height="180" fill={`url(#mc-tahlil-glow-${uid})`} />

          {/* Concentric dhikr ripples */}
          <circle
            cx="162"
            cy="92"
            r="56"
            stroke={soft}
            strokeWidth="1.2"
            strokeDasharray="5 5"
            opacity="0.7"
          />
          <circle
            cx="162"
            cy="92"
            r="38"
            stroke={gold}
            strokeWidth="1"
            opacity="0.45"
          />

          {/* Crescent moon */}
          <path
            d="M114 34 A15 15 0 1 0 131 53 A11.5 11.5 0 1 1 114 34 Z"
            fill={gold}
            opacity="0.85"
          />

          {/* Hanging Fanous Lantern */}
          <g>
            {/* Chain */}
            <line x1="162" y1="6" x2="162" y2="42" stroke={deep} strokeWidth="1.8" />
            <circle cx="162" cy="44" r="4" stroke={deep} strokeWidth="1.6" fill={paper} />

            {/* Dome cap */}
            <path
              d="M146 66 C146 52 178 52 178 66 Z"
              fill={deep}
            />
            <rect x="142" y="66" width="40" height="5" rx="2.5" fill={primary} />

            {/* Lantern glass body */}
            <path
              d="M145 71 L179 71 L184 106 L172 126 L152 126 L140 106 Z"
              fill={primary}
              fillOpacity={isDark ? 0.35 : 0.22}
              stroke={deep}
              strokeWidth="1.8"
            />
            {/* Warm glowing core */}
            <path
              d="M153 77 L171 77 L174 104 L166 118 L158 118 L150 104 Z"
              fill={goldSoft}
              stroke={gold}
              strokeWidth="1.2"
            />
            {/* Flame droplet */}
            <path
              d="M162 85 C166 91 167 97 162 103 C157 97 158 91 162 85 Z"
              fill={gold}
            />
            {/* Finial */}
            <path d="M156 126 L168 126 L162 138 Z" fill={deep} />
          </g>

          {/* Serene olive branch curving from bottom-right */}
          <g stroke={primary} strokeLinecap="round" opacity="0.85">
            <path d="M126 154 C156 156 190 144 218 114" strokeWidth="1.8" />
            <path d="M154 152 C148 139 160 133 166 144 C162 150 158 152 154 152 Z" fill={soft} strokeWidth="1.1" />
            <path d="M178 143 C186 130 198 134 191 146 C185 147 180 145 178 143 Z" fill={primary} fillOpacity="0.45" strokeWidth="1.1" />
            <path d="M198 130 C194 117 207 113 211 124 C206 129 202 131 198 130 Z" fill={soft} strokeWidth="1.1" />
          </g>
        </svg>
      );

    /* 04. QASIDAH — Gulungan Syair Arab, Pena Bulu Qalam & Irama Gelombang */
    case 'qasidah':
      return (
        <svg
          viewBox="0 0 240 180"
          preserveAspectRatio="xMaxYMid meet"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={`mc-qasidah-aura-${uid}`} cx="68%" cy="44%" r="54%">
              <stop offset="0%" stopColor={primary} stopOpacity={isDark ? 0.25 : 0.18} />
              <stop offset="100%" stopColor={primary} stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`mc-qasidah-quill-${uid}`} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor={deep} />
              <stop offset="60%" stopColor={primary} />
              <stop offset="100%" stopColor={gold} />
            </linearGradient>
          </defs>

          <rect width="240" height="180" fill={`url(#mc-qasidah-aura-${uid})`} />

          {/* Melodic wave arcs */}
          <path
            d="M92 64 Q122 44 152 60 T216 54"
            stroke={soft}
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.75"
          />
          <path
            d="M98 76 Q128 56 158 72 T222 66"
            stroke={gold}
            strokeWidth="1.1"
            strokeLinecap="round"
            strokeDasharray="3 4"
            opacity="0.65"
          />

          {/* Unfurling poetic scroll */}
          <g transform="translate(100 50)">
            {/* Back curls */}
            <rect x="0" y="0" width="94" height="14" rx="7" fill={deep} opacity="0.88" />
            <rect x="12" y="76" width="96" height="14" rx="7" fill={primary} opacity="0.92" />

            {/* Parchment body */}
            <path
              d="M8 12 L90 12 C94 34 100 56 102 78 L18 78 C16 56 12 34 8 12 Z"
              fill={paper}
              stroke={soft}
              strokeWidth="1.4"
            />
            {/* Paired hemistich (syathr) poetic verse lines */}
            <g stroke={inkMuted} strokeWidth="2" strokeLinecap="round" opacity="0.52">
              <line x1="22" y1="28" x2="50" y2="28" />
              <line x1="58" y1="28" x2="84" y2="28" />

              <line x1="24" y1="41" x2="51" y2="41" />
              <line x1="59" y1="41" x2="86" y2="41" />

              <line x1="26" y1="54" x2="53" y2="54" />
              <line x1="61" y1="54" x2="88" y2="54" />

              <line x1="28" y1="66" x2="54" y2="66" stroke={gold} opacity="0.9" />
              <line x1="62" y1="66" x2="88" y2="66" stroke={gold} opacity="0.9" />
            </g>
          </g>

          {/* Modern Feather Quill / Qalam */}
          <g transform="translate(174 26)">
            {/* Feather silhouette */}
            <path
              d="M42 2 C22 10 8 34 4 64 L0 88 L20 74 C38 56 48 28 42 2 Z"
              fill={`url(#mc-qasidah-quill-${uid})`}
              opacity="0.94"
            />
            {/* Feather notches */}
            <path
              d="M28 24 L18 28 M34 38 L22 42 M25 54 L14 57"
              stroke={paper}
              strokeWidth="1.3"
              strokeLinecap="round"
              opacity="0.7"
            />
            {/* Quill shaft */}
            <path
              d="M39 8 C26 36 12 64 -4 96"
              stroke={paper}
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0.9"
            />
            {/* Nib tip */}
            <path d="M-1 88 L-7 102 L4 94 Z" fill={gold} />
            <circle cx="-8" cy="105" r="2.2" fill={gold} opacity="0.85" />
          </g>

          {/* 4-point poetic star accent */}
          <path
            d="M116 32 L118 38 L124 40 L118 42 L116 48 L114 42 L108 40 L114 38 Z"
            fill={gold}
            opacity="0.85"
          />
        </svg>
      );

    /* 05. LAPORAN SHOLAT — Masjid, Sajadah Mihrab & Busur 5 Waktu */
    case 'sholat':
      return (
        <svg
          viewBox="0 0 240 180"
          preserveAspectRatio="xMaxYMid meet"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={`mc-sholat-aura-${uid}`} cx="68%" cy="40%" r="55%">
              <stop offset="0%" stopColor={gold} stopOpacity={isDark ? 0.24 : 0.18} />
              <stop offset="60%" stopColor={primary} stopOpacity={isDark ? 0.2 : 0.12} />
              <stop offset="100%" stopColor={primary} stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`mc-sholat-dome-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={primary} />
              <stop offset="100%" stopColor={deep} />
            </linearGradient>
          </defs>

          <rect width="240" height="180" fill={`url(#mc-sholat-aura-${uid})`} />

          {/* Prayer Time Celestial Arc */}
          <path
            d="M94 82 A70 64 0 0 1 224 82"
            stroke={gold}
            strokeWidth="1.3"
            strokeDasharray="4 4"
            opacity="0.68"
          />
          {[
            [102, 58],
            [126, 33],
            [159, 21],
            [192, 33],
            [216, 58],
          ].map(([cx, cy], idx) => (
            <circle
              key={idx}
              cx={cx}
              cy={cy}
              r={idx === 2 ? 4.2 : 3}
              fill={idx === 2 ? gold : primary}
              stroke={paper}
              strokeWidth="1.2"
            />
          ))}

          {/* Modern Mosque Dome & Minaret */}
          <g>
            {/* Right minaret */}
            <rect x="200" y="64" width="12" height="72" rx="2" fill={deep} opacity="0.88" />
            <rect x="197" y="76" width="18" height="4" rx="1.5" fill={gold} />
            <path d="M199 64 Q206 50 213 64 Z" fill={primary} />
            <line x1="206" y1="45" x2="206" y2="53" stroke={gold} strokeWidth="1.5" />

            {/* Side small dome */}
            <path d="M104 114 C104 94 134 94 134 114 Z" fill={soft} />

            {/* Grand central dome */}
            <path
              d="M126 114 C126 68 192 68 192 114 Z"
              fill={`url(#mc-sholat-dome-${uid})`}
            />
            <line x1="159" y1="54" x2="159" y2="70" stroke={gold} strokeWidth="2" />
            <path
              d="M159 46 A6 6 0 1 0 165 54 A4.5 4.5 0 1 1 159 46 Z"
              fill={gold}
            />

            {/* Mosque base */}
            <rect x="98" y="114" width="118" height="28" rx="4" fill={deep} opacity="0.92" />

            {/* Illuminated mihrab doorway */}
            <path
              d="M150 142 L150 125 Q159 116 168 125 L168 142 Z"
              fill={goldSoft}
            />
            <path
              d="M128 142 L128 129 Q133 122 138 129 L138 142 Z"
              fill={soft}
              opacity="0.7"
            />
            <path
              d="M180 142 L180 129 Q185 122 190 129 L190 142 Z"
              fill={soft}
              opacity="0.7"
            />
          </g>

          {/* Sajadah Foreground Accent */}
          <g transform="translate(122 132)">
            <path
              d="M8 2 L66 2 L74 28 L0 28 Z"
              fill={primary}
              stroke={paper}
              strokeWidth="1.4"
            />
            <path
              d="M18 24 L22 10 Q37 4 52 10 L56 24 Z"
              fill={goldSoft}
              fillOpacity="0.9"
            />
          </g>
        </svg>
      );

    /* 06. KELOLA SANTRI — Gerbang Pondok, Siluet Santri & Buku Mutabaah */
    case 'santri':
      return (
        <svg
          viewBox="0 0 240 180"
          preserveAspectRatio="xMaxYMid meet"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={`mc-santri-aura-${uid}`} cx="68%" cy="46%" r="54%">
              <stop offset="0%" stopColor={primary} stopOpacity={isDark ? 0.26 : 0.18} />
              <stop offset="100%" stopColor={primary} stopOpacity="0" />
            </radialGradient>
          </defs>

          <rect width="240" height="180" fill={`url(#mc-santri-aura-${uid})`} />

          {/* Architectural Pesantren Arch Frame */}
          <path
            d="M104 150 L104 72 C104 42 134 24 162 14 C190 24 220 42 220 72 L220 150 Z"
            fill={pale}
            stroke={soft}
            strokeWidth="1.6"
          />

          {/* Santri Putri (Hijab silhouette) */}
          <g transform="translate(154 48)">
            <path
              d="M24 16 C12 16 4 27 4 42 L4 66 L44 66 L44 42 C44 27 36 16 24 16 Z"
              fill={primary}
              opacity="0.9"
            />
            <circle cx="24" cy="30" r="9.5" fill={goldSoft} stroke={paper} strokeWidth="1.2" />
            <path
              d="M13 30 C13 20 35 20 35 30 C35 24 28 21 24 21 C20 21 13 24 13 30 Z"
              fill={deep}
            />
          </g>

          {/* Santri Putra (Peci / Kopiah silhouette) */}
          <g transform="translate(114 44)">
            {/* Shoulders */}
            <path
              d="M6 74 C6 55 18 48 30 48 C42 48 54 55 54 74 Z"
              fill={deep}
            />
            {/* Collar */}
            <path d="M23 49 L30 58 L37 49" stroke={gold} strokeWidth="1.6" fill="none" />
            {/* Face */}
            <circle cx="30" cy="30" r="11" fill={goldSoft} stroke={paper} strokeWidth="1.4" />
            {/* Peci / Kopiah */}
            <path
              d="M18 24 C18 16 21 13 30 13 C39 13 42 16 42 24 Z"
              fill={deep}
              stroke={gold}
              strokeWidth="1"
            />
          </g>

          {/* Modern Mutabaah Checklist Card overlapping bottom-right */}
          <g transform="translate(148 96)">
            <rect
              x="0"
              y="0"
              width="72"
              height="56"
              rx="10"
              fill={paper}
              stroke={soft}
              strokeWidth="1.5"
            />
            {/* Check badge */}
            <circle cx="15" cy="17" r="6" fill={primary} />
            <path
              d="M12.2 17 L14.2 19 L18 15"
              stroke="#ffffff"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <line x1="27" y1="17" x2="60" y2="17" stroke={inkMuted} strokeWidth="2" strokeLinecap="round" opacity="0.6" />

            <circle cx="15" cy="34" r="6" fill={gold} />
            <path
              d="M12.2 34 L14.2 36 L18 32"
              stroke="#ffffff"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <line x1="27" y1="34" x2="56" y2="34" stroke={inkMuted} strokeWidth="2" strokeLinecap="round" opacity="0.6" />

            <line x1="12" y1="47" x2="48" y2="47" stroke={soft} strokeWidth="2" strokeLinecap="round" />
          </g>
        </svg>
      );
  }
};
