import React, { useState } from 'react';
import {
  ArrowLeft,
  BookMarked,
  BookOpen,
  ChevronRight,
  CircleDot,
  Sparkles,
  Sunrise,
} from 'lucide-react';
import { TasbihDigitalView } from './TasbihDigitalView';
import { WiridReaderView } from './WiridReaderView';

export type WiridItemKey =
  | 'doa_fajr'
  | 'wirdul_lathif'
  | 'rotibul_athos'
  | 'rotibul_hadad'
  | 'tasbih_digital';

interface WiridItem {
  id: WiridItemKey;
  number: string;
  title: string;
  arabicTitle: string;
  subtitle: string;
  description: string;
  dataUrl?: string;
  icon: React.ComponentType<{ className?: string }>;
}

const WIRID_ITEMS: WiridItem[] = [
  {
    id: 'doa_fajr',
    number: '01',
    title: "Do'a Fajr",
    arabicTitle: 'دعاء الفجر',
    subtitle: 'Doa & dzikir waktu fajar',
    description: "Bacaan lengkap Do'a Fajr",
    dataUrl: '/data/doa_fajr.json',
    icon: Sunrise,
  },
  {
    id: 'wirdul_lathif',
    number: '02',
    title: 'Wirdul Lathif',
    arabicTitle: 'الورد اللطيف',
    subtitle: 'Al-Habib Abdullah bin Alawi Al-Haddad',
    description: 'Bacaan lengkap Wirdul Lathif (pagi & petang)',
    dataUrl: '/data/wirdul_lathif.json',
    icon: Sparkles,
  },
  {
    id: 'rotibul_athos',
    number: '03',
    title: 'Rotibul Athos',
    arabicTitle: 'راتب العطاس',
    subtitle: 'Al-Habib Umar bin Abdurrahman Al-Athos',
    description: 'Bacaan lengkap Rotibul Athos',
    dataUrl: '/data/rotibul_athos.json',
    icon: BookOpen,
  },
  {
    id: 'rotibul_hadad',
    number: '04',
    title: 'Rotibul Hadad',
    arabicTitle: 'راتب الحداد',
    subtitle: 'Al-Habib Abdullah bin Alawi Al-Haddad',
    description: 'Bacaan lengkap Rotibul Hadad',
    dataUrl: '/data/rotibul_hadad.json',
    icon: BookMarked,
  },
  {
    id: 'tasbih_digital',
    number: '05',
    title: 'Tasbih Digital',
    arabicTitle: 'التسبيح',
    subtitle: 'Penghitung dzikir · Reset manual',
    description: 'Tasbih digital tanpa reset otomatis',
    icon: CircleDot,
  },
];

interface WiridBacaanViewProps {
  backLabel: string;
  onBack: () => void;
}

export const WiridBacaanView: React.FC<WiridBacaanViewProps> = ({
  backLabel,
  onBack,
}) => {
  const [selectedKey, setSelectedKey] = useState<WiridItemKey | null>(null);

  const selectedItem = selectedKey
    ? WIRID_ITEMS.find((item) => item.id === selectedKey) || null
    : null;

  if (selectedItem) {
    if (selectedItem.id === 'tasbih_digital') {
      return <TasbihDigitalView onBack={() => setSelectedKey(null)} />;
    }

    if (selectedItem.dataUrl) {
      return (
        <WiridReaderView
          wiridId={selectedItem.id}
          dataUrl={selectedItem.dataUrl}
          backLabel="Wirid & Bacaan"
          onExit={() => setSelectedKey(null)}
        />
      );
    }

    const Icon = selectedItem.icon;
    return (
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <button
              type="button"
              onClick={() => setSelectedKey(null)}
              className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Wirid &amp; Bacaan
            </button>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              {selectedItem.title}
            </h1>
            <p className="text-xs text-slate-500">{selectedItem.subtitle}</p>
          </div>
          <span
            dir="rtl"
            lang="ar"
            className="font-uthmani text-xl sm:text-2xl text-emerald-800 leading-none"
          >
            {selectedItem.arabicTitle}
          </span>
        </div>

        <div className="flex min-h-[54dvh] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
            <Icon className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-bold text-slate-900">
            {selectedItem.title}
          </h2>
          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-500">
            {selectedItem.description} sudah siap dan masih dikosongkan untuk diisi pada tahap berikutnya.
          </p>
          <button
            type="button"
            onClick={() => setSelectedKey(null)}
            className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Daftar Wirid &amp; Bacaan
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Wirid &amp; Bacaan
          </h1>
          <p className="text-xs text-slate-500">
            Pilih ratib, wirid, doa harian, atau tasbih digital
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {backLabel}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        {WIRID_ITEMS.map((item) => {
          const Icon = item.icon;
          const isTasbih = item.id === 'tasbih_digital';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedKey(item.id)}
              className={`group flex flex-col justify-between rounded-2xl border bg-white p-4 sm:p-5 text-left transition-all duration-150 hover:border-emerald-300 hover:shadow-sm active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                isTasbih
                  ? 'sm:col-span-2 border-emerald-200'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex w-full items-start justify-between gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                    isTasbih
                      ? 'bg-emerald-600 text-white'
                      : 'bg-emerald-50 text-emerald-700 group-hover:bg-emerald-600 group-hover:text-white'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <span className="font-mono text-[11px] font-medium text-slate-400 tabular-nums">
                  {item.number}
                </span>
              </div>

              <div className="mt-4 flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 leading-snug">
                    {item.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 line-clamp-1">
                    {item.subtitle}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    dir="rtl"
                    lang="ar"
                    className="font-uthmani text-lg text-emerald-800 leading-none"
                  >
                    {item.arabicTitle}
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-600" />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
