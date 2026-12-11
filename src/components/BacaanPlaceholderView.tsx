import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  Feather,
  HeartHandshake,
  ScrollText,
} from 'lucide-react';

export type BacaanKey = 'wirid' | 'yasin' | 'tahlil' | 'qasidah';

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
    id: 'wirid',
    number: '01',
    title: 'Wirid & Bacaan',
    subtitle: 'Ratib, Wirdul Lathif & Doa',
    placeholderSubtitle: 'Kumpulan wirid, ratib, dan doa harian',
    icon: BookOpen,
  },
  {
    id: 'yasin',
    number: '02',
    title: 'Surah Yasin',
    subtitle: '83 Ayat · 6 Halaman',
    placeholderSubtitle: 'Bacaan Surah Yasin Mushaf',
    icon: ScrollText,
  },
  {
    id: 'tahlil',
    number: '03',
    title: 'Tahlil',
    subtitle: 'Bacaan tahlil & doa lengkap',
    placeholderSubtitle: 'Bacaan tahlil & doa lengkap',
    icon: HeartHandshake,
  },
  {
    id: 'qasidah',
    number: '04',
    title: 'Qasidah',
    subtitle: 'Karya per pengarang',
    placeholderSubtitle: 'Wadah kumpulan qasidah berdasarkan pengarang',
    icon: Feather,
  },
];

export function isBacaanKey(value: string): value is BacaanKey {
  return (
    value === 'wirid' ||
    value === 'yasin' ||
    value === 'tahlil' ||
    value === 'qasidah'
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
