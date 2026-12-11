import React from 'react';
import {
  ArrowLeft,
  BookMarked,
  BookOpen,
  HeartHandshake,
  ScrollText,
} from 'lucide-react';

export type BacaanKey = 'rotibul_athos' | 'rotibul_hadad' | 'yasin' | 'tahlil';

export interface BacaanMenuItem {
  id: BacaanKey;
  number: string;
  title: string;
  subtitle: string;
  placeholderSubtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const BACAAN_MENU_ITEMS: BacaanMenuItem[] = [
  {
    id: 'rotibul_athos',
    number: '01',
    title: 'Rotibul Athos',
    subtitle: 'Wirid & bacaan',
    placeholderSubtitle: 'Wadah bacaan Rotibul Athos',
    icon: BookOpen,
  },
  {
    id: 'rotibul_hadad',
    number: '02',
    title: 'Rotibul Hadad',
    subtitle: 'Wirid & bacaan',
    placeholderSubtitle: 'Wadah bacaan Rotibul Hadad',
    icon: BookMarked,
  },
  {
    id: 'yasin',
    number: '03',
    title: 'Surah Yasin',
    subtitle: '83 Ayat · 6 Halaman',
    placeholderSubtitle: 'Bacaan Surah Yasin Mushaf',
    icon: ScrollText,
  },
  {
    id: 'tahlil',
    number: '04',
    title: 'Tahlil',
    subtitle: 'Doa & dzikir',
    placeholderSubtitle: 'Wadah bacaan & doa Tahlil',
    icon: HeartHandshake,
  },
];

export function isBacaanKey(value: string): value is BacaanKey {
  return (
    value === 'rotibul_athos' ||
    value === 'rotibul_hadad' ||
    value === 'yasin' ||
    value === 'tahlil'
  );
}

interface BacaanPlaceholderViewProps {
  bacaanKey: BacaanKey;
  backLabel: string;
  onBack: () => void;
}

export const BacaanPlaceholderView: React.FC<BacaanPlaceholderViewProps> = ({
  bacaanKey,
  backLabel,
  onBack,
}) => {
  const item = BACAAN_MENU_ITEMS.find((b) => b.id === bacaanKey) || BACAAN_MENU_ITEMS[0];
  const Icon = item.icon;

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{item.title}</h1>
          <p className="text-xs text-slate-500">{item.placeholderSubtitle}</p>
        </div>
      </div>

      <div className="flex min-h-[58dvh] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
          <Icon className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-base font-bold text-slate-900">{item.title}</h2>
        <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-500">
          Wadah halaman {item.title} sudah siap dan masih dikosongkan untuk diisi pada tahap berikutnya.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          {backLabel}
        </button>
      </div>
    </section>
  );
};
