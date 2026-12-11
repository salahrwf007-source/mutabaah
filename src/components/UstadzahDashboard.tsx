import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpenCheck,
  ClipboardCheck,
  Download,
  LogOut,
  Settings,
  UserPlus,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  fetchLogAuditHistory,
  formatWibDate,
  formatWibTime,
} from '../lib/api';
import { downloadDailyLogCardPng } from '../lib/pngCards';
import { MenuCardIllustration } from '../lib/menuCardIllustrations';
import { useAppTheme } from '../lib/theme';
import { SHOLAT_LIST } from '../types/ibadah';
import type { AuditHistoryItem, AuthSessionUser, ServerClockInfo, UstadzahDailyLogView } from '../types/ibadah';
import { AdminCalendarReportView } from './AdminCalendarReportView';
import { AdminTimeWindowModal } from './AdminTimeWindowModal';
import { BACAAN_MENU_ITEMS, BacaanPlaceholderView, isBacaanKey } from './BacaanPlaceholderView';
import type { BacaanKey } from './BacaanPlaceholderView';
import { PWAInstallButton } from './PWAInstallButton';
import { QasidahView } from './QasidahView';
import { SantriManagementView } from './SantriManagementView';
import { ThemeSettingsModal } from './ThemeSettingsModal';
import { WiridBacaanView } from './WiridBacaanView';
import { WiridReaderView } from './WiridReaderView';
import { YasinReaderView } from './YasinReaderView';

interface UstadzahDashboardProps {
  token: string | null;
  user: AuthSessionUser;
  initialTanggalWib: string;
  serverInfo?: ServerClockInfo | null;
  onLogout: () => void;
}

type AdminSection = 'home' | BacaanKey | 'monitor' | 'santri';

interface AdminMenuCard {
  id: Exclude<AdminSection, 'home'>;
  number: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ADMIN_MENU_CARDS: AdminMenuCard[] = [
  ...BACAAN_MENU_ITEMS.map((item) => ({
    id: item.id,
    number: item.number,
    title: item.title,
    subtitle: item.subtitle,
    icon: item.icon,
  })),
  {
    id: 'monitor',
    number: '05',
    title: 'Laporan Sholat',
    subtitle: 'Sholat wajib, Dhuha & Tahajud',
    icon: ClipboardCheck,
  },
  {
    id: 'santri',
    number: '06',
    title: 'Kelola Santri',
    subtitle: 'Daftarkan santri baru',
    icon: UserPlus,
  },
];

export const UstadzahDashboard: React.FC<UstadzahDashboardProps> = ({
  token,
  user,
  initialTanggalWib,
  serverInfo,
  onLogout,
}) => {
  const isOnline = useOnlineStatus();
  const { theme } = useAppTheme();
  const isDark = theme.mode === 'dark';
  const [navTab, setNavTab] = useState<AdminSection>('home');

  const [showTimeWindowModal, setShowTimeWindowModal] = useState(false);
  const [showThemeSettings, setShowThemeSettings] = useState(false);

  const [selectedLog, setSelectedLog] = useState<UstadzahDailyLogView | null>(null);
  const [auditItems, setAuditItems] = useState<AuditHistoryItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');

  const handleOpenDetail = async (log: UstadzahDailyLogView) => {
    setSelectedLog(log);
    setAuditItems([]);
    setAuditError('');
    if (!navigator.onLine) {
      setAuditLoading(false);
      setAuditError('Sedang offline — riwayat edit detail memerlukan koneksi internet.');
      return;
    }
    setAuditLoading(true);
    try {
      const res = await fetchLogAuditHistory(token, log.id);
      setAuditItems(res.items);
    } catch (err) {
      setAuditItems([]);
      setAuditError(err instanceof Error ? err.message : 'Gagal memuat riwayat edit.');
    } finally {
      setAuditLoading(false);
    }
  };

  const isPlaceholder = isBacaanKey(navTab);

  return (
    <div className="app-shell relative z-10 min-h-dvh flex flex-col bg-transparent">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md no-print">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            {navTab !== 'home' ? (
              <button
                type="button"
                onClick={() => setNavTab('home')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2 -ml-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-4 w-4 text-emerald-600" />
                <span>Menu Admin</span>
              </button>
            ) : (
              <>
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
                  <BookOpenCheck className="h-4 w-4" />
                </div>
                <span className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap truncate">
                  Mutabaah
                </span>
              </>
            )}
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setNavTab('home')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 ${
                navTab === 'home' ? 'font-semibold text-emerald-700' : ''
              }`}
            >
              Menu Utama
            </button>
            <button
              type="button"
              onClick={() => setNavTab('monitor')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 ${
                navTab === 'monitor' ? 'font-semibold text-emerald-700' : ''
              }`}
            >
              Laporan Sholat
            </button>
            <button
              type="button"
              onClick={() => setNavTab('santri')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 ${
                navTab === 'santri' ? 'font-semibold text-emerald-700' : ''
              }`}
            >
              Kelola Santri
            </button>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setShowThemeSettings(true)}
              aria-label="Pengaturan Tema"
              title="Pengaturan Tema"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 sm:px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Settings className="h-3.5 w-3.5 text-emerald-600" />
              <span className="hidden sm:inline">Pengaturan</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      {navTab === 'home' ? (
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-3.5 py-3 sm:px-6 sm:py-6">
          <div className="mb-2.5 sm:mb-5 flex items-baseline justify-between gap-2 shrink-0">
            <div>
              <h1 className="text-base sm:text-xl font-bold text-slate-900">Portal Admin</h1>
              <p className="text-[11px] sm:text-xs text-slate-500">
                {user.nama} · Pilih menu di bawah
              </p>
            </div>
          </div>

          {serverInfo && (serverInfo.mode !== 'supabase' || serverInfo.supabase_tables_ready === false) && (
            <div className="mb-3 sm:mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
              <div>
                {serverInfo.mode !== 'supabase' ? (
                  <>
                    <span className="font-semibold">Penyimpanan Cloud Supabase belum aktif: </span>
                    <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> belum dipasang di environment server. Data santri &amp; jadwal saat ini tersimpan di penyimpanan lokal server (tidak sinkron ke Supabase Cloud / APK).
                  </>
                ) : (
                  <>
                    <span className="font-semibold">Tabel Supabase belum dibuat: </span>
                    Jalankan skrip <code className="font-mono">supabase/migrations/001_init.sql</code> di SQL Editor Supabase agar data santri &amp; jadwal tersimpan di Cloud.
                  </>
                )}
              </div>
            </div>
          )}

          <section
            aria-label="Menu Utama Admin"
            className="grid flex-1 grid-cols-2 grid-rows-3 gap-2.5 sm:gap-4 md:grid-cols-3 md:grid-rows-2 md:flex-none md:min-h-[430px]"
          >
            {ADMIN_MENU_CARDS.map((card) => {
              const Icon = card.icon;
              const category = card.id === 'monitor' ? 'sholat' : card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setNavTab(card.id)}
                  className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-1 top-1.5 bottom-0 w-[80%] sm:w-[74%] opacity-95 transition-transform duration-300 ease-out group-hover:scale-[1.05]"
                  >
                    <MenuCardIllustration category={category} isDark={isDark} />
                  </div>

                  <div
                    aria-hidden="true"
                    className="menu-card-scrim pointer-events-none absolute inset-0"
                  />

                  <div className="relative z-10 flex w-full items-start justify-start">
                    <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70 transition-colors group-hover:bg-emerald-600 group-hover:text-white group-hover:ring-emerald-600">
                      <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                    </div>
                  </div>

                  <div className="relative z-10 mt-6 sm:mt-8 min-w-0 max-w-[90%] sm:max-w-[80%]">
                    <span className="font-mono text-[10px] font-semibold tracking-wider text-emerald-700/80 tabular-nums">
                      {card.number}
                    </span>
                    <h2 className="mt-0.5 text-sm sm:text-base font-bold text-slate-900 leading-snug line-clamp-2">
                      {card.title}
                    </h2>
                    <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500 line-clamp-1">
                      {card.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </section>
        </main>
      ) : (
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 space-y-6">
          {navTab === 'yasin' ? (
            <YasinReaderView
              backLabel="Menu"
              onExit={() => setNavTab('home')}
            />
          ) : navTab === 'wirid' ? (
            <WiridBacaanView
              backLabel="Kembali ke Menu Admin"
              onBack={() => setNavTab('home')}
            />
          ) : navTab === 'tahlil' ? (
            <WiridReaderView
              wiridId="tahlil"
              dataUrl="/data/tahlil.json"
              backLabel="Menu"
              onExit={() => setNavTab('home')}
            />
          ) : navTab === 'qasidah' ? (
            <QasidahView
              backLabel="Kembali ke Menu Admin"
              onBack={() => setNavTab('home')}
            />
          ) : isPlaceholder ? (
            <BacaanPlaceholderView
              bacaanKey={navTab as BacaanKey}
              backLabel="Kembali ke Menu Admin"
              onBack={() => setNavTab('home')}
            />
          ) : (
            <>
              <h1 className="text-base sm:text-lg font-bold text-slate-900">
                {navTab === 'monitor'
                  ? 'Laporan Sholat Santri'
                  : 'Kelola & Daftarkan Santri Baru'}
              </h1>

              {navTab === 'santri' ? (
                <SantriManagementView
                  token={token}
                  userId={user.id}
                  onSantriChanged={(removedSantriId) => {
                    if (removedSantriId && selectedLog?.santri_id === removedSantriId) {
                      setSelectedLog(null);
                    }
                  }}
                />
              ) : (
                <AdminCalendarReportView
                  token={token}
                  userId={user.id}
                  initialTanggalWib={initialTanggalWib}
                  isOnline={isOnline}
                  onOpenDetail={handleOpenDetail}
                  onOpenTimeSettings={() => setShowTimeWindowModal(true)}
                  onOpenSantriManagement={() => setNavTab('santri')}
                />
              )}
            </>
          )}
        </main>
      )}

      <AdminTimeWindowModal
        isOpen={showTimeWindowModal}
        token={token}
        isOnline={isOnline}
        onClose={() => setShowTimeWindowModal(false)}
      />

      {/* Detail Log + Lazy-Loaded Audit Trail Modal */}
      {selectedLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">{selectedLog.nama_lengkap}</h2>
                <p className="text-xs text-slate-500">
                  {selectedLog.kelas_kamar} · {formatWibDate(selectedLog.tanggal)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-6 space-y-5 text-xs">
              {Array.isArray(selectedLog.anomaly_flags) && selectedLog.anomaly_flags.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-1">
                  <div className="font-semibold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" />
                    Catatan Sistem Deteksi Pola
                  </div>
                  <p className="text-amber-800">{selectedLog.anomaly_flags.join(' · ')}</p>
                </div>
              )}

              <div>
                <h3 className="font-semibold text-slate-900 mb-2">Rincian Sholat (Waktu Server WIB)</h3>
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {SHOLAT_LIST.map((slot) => {
                    const entry = selectedLog.sholat_data[slot.key];
                    return (
                      <div key={slot.key} className="flex items-center justify-between px-3.5 py-2.5">
                        <span className="font-medium text-slate-900">{slot.label}</span>
                        {entry ? (
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-800">{entry.status}</span>
                            <span className="font-mono text-slate-500 tabular-nums">
                              {formatWibTime(entry.reported_at)}
                            </span>
                            {entry.is_late_report && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                Terlambat Lapor
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">Belum dilaporkan</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-semibold text-slate-900">
                    Riwayat Edit (Audit Trail · {selectedLog.edit_count}x perubahan)
                  </h3>
                  <span className="font-mono text-[11px] text-slate-500">
                    Submit pertama: {formatWibTime(selectedLog.submitted_at)}
                  </span>
                </div>

                {auditLoading ? (
                  <div className="rounded-xl border border-slate-200 p-4 text-center text-slate-500">
                    Memuat log audit...
                  </div>
                ) : auditError ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center text-amber-800">
                    {auditError}
                  </div>
                ) : auditItems.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 p-4 text-center text-slate-500">
                    Tidak ada perubahan setelah laporan pertama dikirim.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {auditItems.map((aud) => (
                      <div key={aud.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <div>
                          <span className="font-mono font-semibold text-slate-800">{aud.field_changed}</span>
                          <span className="text-slate-500 mx-1.5">:</span>
                          <span className="line-through text-slate-400">{aud.old_value || '(kosong)'}</span>
                          <span className="mx-1.5 text-slate-400">→</span>
                          <span className="font-semibold text-emerald-700">{aud.new_value}</span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                          {formatWibTime(aud.changed_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="border-t border-slate-200 px-6 py-3.5 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => downloadDailyLogCardPng(selectedLog, auditItems)}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh PNG
              </button>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="min-h-[42px] rounded-xl bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
      <ThemeSettingsModal
        isOpen={showThemeSettings}
        onClose={() => setShowThemeSettings(false)}
      />
    </div>
  );
};
