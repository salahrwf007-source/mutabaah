import React, { useState } from 'react';
import { ChevronRight, ScrollText } from 'lucide-react';
import { useBackHandler } from '../lib/backNavigation';
import { SurahReaderView } from './YasinReaderView';

export type SurahItemKey =
  | 'hud'
  | 'al_kahf'
  | 'yasin'
  | 'al_waqiah'
  | 'al_mulk';

interface SurahItem {
  id: SurahItemKey;
  orderLabel: string;
  surahNumber: number;
  title: string;
  arabicTitle: string;
  arabicHeader: string;
  subtitle: string;
  dataUrl: string;
}

const SURAH_ITEMS: SurahItem[] = [
  {
    id: 'hud',
    orderLabel: '01',
    surahNumber: 11,
    title: 'Surah Hud',
    arabicTitle: 'هُودٍ',
    arabicHeader: 'سُورَةُ هُودٍ',
    subtitle: '123 Ayat · Juz 11–12',
    dataUrl: '/data/surah_hud.json',
  },
  {
    id: 'al_kahf',
    orderLabel: '02',
    surahNumber: 18,
    title: 'Surah Al-Kahf',
    arabicTitle: 'الْكَهْفِ',
    arabicHeader: 'سُورَةُ الْكَهْفِ',
    subtitle: '110 Ayat · Juz 15–16',
    dataUrl: '/data/surah_al_kahf.json',
  },
  {
    id: 'yasin',
    orderLabel: '03',
    surahNumber: 36,
    title: 'Surah Yasin',
    arabicTitle: 'يس',
    arabicHeader: 'سُورَةُ يس',
    subtitle: '83 Ayat · Juz 22–23',
    dataUrl: '/data/yasin.json',
  },
  {
    id: 'al_waqiah',
    orderLabel: '04',
    surahNumber: 56,
    title: 'Surah Al-Waqiah',
    arabicTitle: 'الْوَاقِعَةِ',
    arabicHeader: 'سُورَةُ الْوَاقِعَةِ',
    subtitle: '96 Ayat · Juz 27',
    dataUrl: '/data/surah_al_waqiah.json',
  },
  {
    id: 'al_mulk',
    orderLabel: '05',
    surahNumber: 67,
    title: 'Surah Al-Mulk',
    arabicTitle: 'الْمُلْكِ',
    arabicHeader: 'سُورَةُ الْمُلْكِ',
    subtitle: '30 Ayat · Juz 29',
    dataUrl: '/data/surah_al_mulk.json',
  },
];

export const SurahPilihanView: React.FC = () => {
  const [selectedKey, setSelectedKey] = useState<SurahItemKey | null>(null);

  useBackHandler(selectedKey !== null, () => setSelectedKey(null));

  const selectedSurah = selectedKey
    ? SURAH_ITEMS.find((item) => item.id === selectedKey) || null
    : null;

  if (selectedSurah) {
    return (
      <SurahReaderView
        dataUrl={selectedSurah.dataUrl}
        surahLabel={selectedSurah.title}
        arabicHeader={selectedSurah.arabicHeader}
      />
    );
  }

  return (
    <section className="space-y-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
          Surah Pilihan
        </h1>
        <p className="text-xs text-slate-500">
          Pilih surah untuk membuka bacaan Mushaf Al-Qur&apos;an
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {SURAH_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSelectedKey(item.id)}
            className="group flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 text-left transition-all duration-150 hover:border-emerald-300 hover:shadow-sm active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 transition-colors group-hover:bg-emerald-600 group-hover:text-white">
                <ScrollText className="h-5 w-5" />
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] font-semibold text-emerald-700 tabular-nums">
                    {item.orderLabel}
                  </span>
                  <h2 className="text-base font-bold text-slate-900 leading-snug truncate">
                    {item.title}
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 line-clamp-1">
                  {item.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                dir="rtl"
                lang="ar"
                className="font-uthmani text-xl sm:text-2xl text-emerald-800 leading-none"
              >
                {item.arabicHeader}
              </span>
              <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-600" />
            </div>
          </button>
        ))}
      </div>
    </section>
  );
};
