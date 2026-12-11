import React, { useState } from 'react';
import { ArrowLeft, ChevronRight, Feather, ScrollText } from 'lucide-react';
import { QasidahReaderView } from './QasidahReaderView';
import { renderArabicWithPlainDigits } from '../lib/arabicText';

export type QasidahAuthorId = 'al_haddad' | 'al_habsyi' | 'bin_thahir' | 'al_adani';

export interface QasidahEntry {
  id: string;
  title: string;
  arabicTitle?: string;
  subtitle?: string;
  dataUrl?: string;
}

export interface QasidahAuthorCollection {
  id: QasidahAuthorId;
  number: string;
  arabicName: string;
  latinName: string;
  deathYearLatin: string;
  subtitle: string;
  qasidahs: QasidahEntry[];
}

export const QASIDAH_AUTHORS: QasidahAuthorCollection[] = [
  {
    id: 'al_haddad',
    number: '01',
    arabicName: 'الإمام عبد الله بن علوي الحداد (ت ١١٣٢هـ)',
    latinName: 'Al-Imam Abdullah bin Alawi Al-Haddad',
    deathYearLatin: 'w. 1132 H',
    subtitle: 'Kumpulan karya qasidah Al-Imam Abdullah Al-Haddad',
    qasidahs: [
      {
        id: 'qasidah_haddad_nafhah',
        title: "An-Nafhatul 'Anbariyyah fis-Sa'atis Sahariyyah",
        arabicTitle: 'النَّفْحَةُ الْعَنْبَرِيَّةُ فِي السَّاعَةِ السَّحَرِيَّةِ',
        subtitle: "Ya 'Alimas Sirri Minna · Dilengkapi terjemah",
        dataUrl: '/data/qasidah_haddad_nafhah.json',
      },
      {
        id: 'qasidah_haddad_qad_kafani',
        title: "Qad Kafani 'Ilmu Rabbi",
        arabicTitle: 'قَدْ كَفَانِي عِلْمُ رَبِّي',
        subtitle: '5 Bait dengan Reff · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_haddad_qad_kafani.json',
      },
      {
        id: 'qasidah_haddad_basyir',
        title: "Basyir Fu'adaka bin-Nashibil Wafi",
        arabicTitle: 'بَشِّرْ فُؤَادَكَ بِالنَّصِيبِ الْوَافِيْ',
        subtitle: '15 Bait · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_haddad_basyir.json',
      },
      {
        id: 'qasidah_haddad_salamun',
        title: 'Salamun Salamun ka-Miskil Khitam',
        arabicTitle: 'سَلَامٌ سَلَامٌ كَمِسْكِ الْخِتَامْ',
        subtitle: '18 Bait · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_haddad_salamun.json',
      },
      {
        id: 'qasidah_haddad_laila',
        title: 'Ana Masyghulun bi-Laila',
        arabicTitle: 'أَنَا مَشْغُولٌ بِلَيْلَى',
        subtitle: '16 Bait · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_haddad_laila.json',
      },
    ],
  },
  {
    id: 'al_habsyi',
    number: '02',
    arabicName: 'الحبيب علي بن محمد الحبشي (ت ١٣٣٣هـ)',
    latinName: 'Al-Habib Ali bin Muhammad Al-Habsyi',
    deathYearLatin: 'w. 1333 H',
    subtitle: 'Kumpulan karya qasidah Al-Habib Ali Al-Habsyi',
    qasidahs: [
      {
        id: 'qasidah_habsyi_qad_tamma',
        title: 'Qad Tammallahu Maqashidna',
        arabicTitle: 'قَدْ تَمَّ اللهُ مَقَاصِدْنَا',
        subtitle: '16 Bait · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_habsyi_qad_tamma.json',
      },
      {
        id: 'qasidah_habsyi_saaltullaha',
        title: "Sa'altullaha Barina",
        arabicTitle: 'سَأَلْتُ اللهَ بَارِينَا',
        subtitle: '20 Bait dengan Reff · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_habsyi_saaltullaha.json',
      },
      {
        id: 'qasidah_habsyi_fi_huraidhah',
        title: 'Fi Huraidhah Qad Hadharna',
        arabicTitle: 'فِي حُرَيْضَهْ قَدْ حَضَرْنَا',
        subtitle: '25 Bait · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_habsyi_fi_huraidhah.json',
      },
      {
        id: 'qasidah_habsyi_masyi',
        title: "Ma Syi Kama Majma'ul Maulid Yujallil Kurub",
        arabicTitle: 'مَا شِي كَمَا مَجْمَعْ الْمَوْلِدْ يُجَلِّي الْكُرُوبْ',
        subtitle: '15 Bait dengan Reff · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_habsyi_masyi.json',
      },
      {
        id: 'qasidah_habsyi_mana_farah',
        title: "Ma'na Farah bin-Nabi 'Asa 'Alaina Yadum",
        arabicTitle: 'مَعْنَا فَرَحْ بِالنَّبِي عَسَى عَلَيْنَا يَدُومْ',
        subtitle: '16 Bait dengan Reff · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_habsyi_mana_farah.json',
      },
    ],
  },
  {
    id: 'bin_thahir',
    number: '03',
    arabicName: 'الحبيب عبد الله بن حسين بن طاهر (ت ١٢٧٢هـ)',
    latinName: 'Al-Habib Abdullah bin Husain bin Thahir',
    deathYearLatin: 'w. 1272 H',
    subtitle: 'Kumpulan karya qasidah Al-Habib Abdullah bin Husain bin Thahir',
    qasidahs: [
      {
        id: 'qasidah_thahir_ya_rabbu',
        title: 'Ya Rabbu Ya Karimu Ya Hayyu Ya Qayyum',
        arabicTitle: 'يَا رَبُّ يَا كَرِيمُ يَا حَيُّ يَا قَيُّومُ',
        subtitle: '17 Bait · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_thahir_ya_rabbu.json',
      },
      {
        id: 'qasidah_thahir_ya_arhamar',
        title: 'Ya Arhamar Rahimin',
        arabicTitle: 'يَا أَرْحَمَ الرَّاحِمِينْ',
        subtitle: '36 Bait · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_thahir_ya_arhamar.json',
      },
      {
        id: 'qasidah_thahir_salamullahi',
        title: 'Salamullahi Ya Sadah',
        arabicTitle: 'سَلَامُ اللهِ يَا سَادَةْ',
        subtitle: '15 Bait · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_thahir_salamullahi.json',
      },
    ],
  },
  {
    id: 'al_adani',
    number: '04',
    arabicName: 'الحبيب أبو بكر بن عبد الله العيدروس العدني (ت ٩١٤هـ)',
    latinName: 'Al-Habib Abu Bakar bin Abdullah Al-Idrus Al-Adani',
    deathYearLatin: 'w. 914 H',
    subtitle: 'Kumpulan karya qasidah Al-Habib Abu Bakar Al-Idrus Al-Adani',
    qasidahs: [
      {
        id: 'qasidah_adani_ya_man',
        title: "Ya Man 'Awwadunal Wafa",
        arabicTitle: 'يَا مَنْ عَوَّدُونَا الْوَفَا',
        subtitle: '18 Bait · Dilengkapi terjemah',
        dataUrl: '/data/qasidah_adani_ya_man.json',
      },
    ],
  },
];

interface QasidahViewProps {
  backLabel: string;
  onBack: () => void;
}

export const QasidahView: React.FC<QasidahViewProps> = ({ backLabel, onBack }) => {
  const [selectedAuthorId, setSelectedAuthorId] = useState<QasidahAuthorId | null>(null);
  const [selectedQasidah, setSelectedQasidah] = useState<QasidahEntry | null>(null);

  const selectedAuthor = selectedAuthorId
    ? QASIDAH_AUTHORS.find((a) => a.id === selectedAuthorId) || null
    : null;

  if (selectedQasidah?.dataUrl) {
    return (
      <QasidahReaderView
        qasidahId={selectedQasidah.id}
        dataUrl={selectedQasidah.dataUrl}
        backLabel={selectedAuthor?.latinName || 'Daftar Qasidah'}
        onExit={() => setSelectedQasidah(null)}
      />
    );
  }

  if (selectedAuthor) {
    return (
      <section className="space-y-4">
        <div className="space-y-2">
          <div>
            <button
              type="button"
              onClick={() => setSelectedAuthorId(null)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Daftar Pengarang Qasidah
            </button>
          </div>
          <div className="text-center px-2">
            <h1
              dir="rtl"
              lang="ar"
              className="font-uthmani text-lg sm:text-xl font-normal text-slate-900 leading-relaxed text-center"
            >
              {renderArabicWithPlainDigits(selectedAuthor.arabicName)}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 text-center">
              {selectedAuthor.latinName} ({selectedAuthor.deathYearLatin})
            </p>
          </div>
        </div>

        {selectedAuthor.qasidahs.length === 0 ? (
          <div className="flex min-h-[54dvh] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
              <Feather className="h-6 w-6" />
            </div>
            <h2
              dir="rtl"
              lang="ar"
              className="mt-4 font-uthmani text-xl font-normal text-slate-900"
            >
              {renderArabicWithPlainDigits(selectedAuthor.arabicName)}
            </h2>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
              Wadah kumpulan qasidah karya <span className="font-semibold text-slate-700">{selectedAuthor.latinName}</span> sudah siap dan masih dikosongkan untuk diisi pada tahap berikutnya.
            </p>
            <button
              type="button"
              onClick={() => setSelectedAuthorId(null)}
              className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Pilih Pengarang Lain
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {selectedAuthor.qasidahs.map((q, idx) => (
              <button
                key={q.id}
                type="button"
                onClick={() => q.dataUrl && setSelectedQasidah(q)}
                className="group flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 text-left transition-all duration-150 hover:border-emerald-300 hover:shadow-sm active:scale-[0.99]"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 transition-colors group-hover:bg-emerald-600 group-hover:text-white">
                    <ScrollText className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-emerald-700 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="text-sm sm:text-base font-bold text-slate-900 truncate">
                        {q.title}
                      </span>
                    </div>
                    {q.subtitle && (
                      <p className="mt-0.5 text-xs text-slate-500 truncate">{q.subtitle}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                  {q.arabicTitle && (
                    <span
                      dir="rtl"
                      lang="ar"
                      className="font-uthmani text-lg sm:text-xl font-normal text-slate-800 text-right"
                    >
                      {q.arabicTitle}
                    </span>
                  )}
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-600" />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Qasidah</h1>
          <p className="text-xs text-slate-500">
            Pilih pengarang untuk membuka wadah kumpulan karya qasidah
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
        {QASIDAH_AUTHORS.map((author) => (
          <button
            key={author.id}
            type="button"
            onClick={() => setSelectedAuthorId(author.id)}
            className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 text-left transition-all duration-150 hover:border-emerald-300 hover:shadow-sm active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            <div className="flex w-full items-start justify-between gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 transition-colors group-hover:bg-emerald-600 group-hover:text-white">
                <Feather className="h-5 w-5" />
              </div>
              <span className="font-mono text-[11px] font-medium text-slate-400 tabular-nums">
                {author.number}
              </span>
            </div>

            <div className="mt-4 space-y-1.5">
              <div
                dir="rtl"
                lang="ar"
                className="font-uthmani text-xl sm:text-2xl font-bold text-slate-900 leading-relaxed text-right"
              >
                {renderArabicWithPlainDigits(author.arabicName)}
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-700 truncate">
                    {author.latinName}{' '}
                    <span className="font-normal text-slate-500">({author.deathYearLatin})</span>
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {author.qasidahs.length > 0
                      ? `${author.qasidahs.length} qasidah`
                      : 'Wadah karya siap diisi'}
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-emerald-600" />
              </div>
            </div>
          </button>
        ))}
      </div>

      <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">
        Setiap pengarang memiliki wadah karyanya masing-masing. Pengarang dan teks qasidah lainnya akan ditambahkan secara bertahap.
      </p>
    </section>
  );
};
