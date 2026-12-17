import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BookOpenCheck,
  ClipboardCheck,
  Settings,
  UserPlus,
} from 'lucide-react';
import { useMutabaahSync } from '../hooks/useMutabaahSync';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useBackHandler } from '../lib/backNavigation';
import { MenuCardIllustration } from '../lib/menuCardIllustrations';
import {
  loadPrayerReminderPreferences,
  subscribeNotificationTap,
  syncPrayerNotifications,
} from '../lib/prayerNotifications';
import {
  DEFAULT_PRAYER_LOCATION,
  loadDevicePrayerLocation,
} from '../lib/prayerTimes';
import { useAppTheme } from '../lib/theme';
import type {
  AuthSessionUser,
  PrayerLocationConfig,
  PrayerReminderPreferences,
  ServerClockInfo,
} from '../types/ibadah';
import { AdminCalendarReportView } from './AdminCalendarReportView';
import { AdminTimeWindowModal } from './AdminTimeWindowModal';
import { BACAAN_MENU_ITEMS, BacaanPlaceholderView, isBacaanKey } from './BacaanPlaceholderView';
import type { BacaanKey } from './BacaanPlaceholderView';
import { PrayerReminderModal } from './PrayerReminderModal';
import { PWAInstallButton } from './PWAInstallButton';
import { PullToRefresh } from './PullToRefresh';
import { QasidahView } from './QasidahView';
import { SantriManagementView } from './SantriManagementView';
import { ThemeSettingsModal } from './ThemeSettingsModal';
import { WiridBacaanView } from './WiridBacaanView';
import { WiridReaderView } from './WiridReaderView';
import { SurahPilihanView } from './SurahPilihanView';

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
  const { snapshot, syncNow, getServerNowMs } = useMutabaahSync();
  const { theme } = useAppTheme();
  const isDark = theme.mode === 'dark';
  const [navTab, setNavTab] = useState<AdminSection>('home');

  const [showTimeWindowModal, setShowTimeWindowModal] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [showThemeSettings, setShowThemeSettings] = useState(false);

  const [deviceLocation, setDeviceLocation] = useState<PrayerLocationConfig | null>(() =>
    loadDevicePrayerLocation()
  );
  const [reminderPrefs, setReminderPrefs] = useState<PrayerReminderPreferences>(() =>
    loadPrayerReminderPreferences('ustadzah', user.id)
  );

  const activeReminderLocation =
    deviceLocation || snapshot.prayerLocation || DEFAULT_PRAYER_LOCATION;

  useBackHandler(navTab !== 'home', () => setNavTab('home'));

  useEffect(() => {
    void syncPrayerNotifications({
      role: 'ustadzah',
      userId: user.id,
      location: activeReminderLocation,
      preferences: reminderPrefs,
      isHaidActive: false,
      serverNowMs: getServerNowMs(),
    });
  }, [user.id, activeReminderLocation, reminderPrefs, getServerNowMs]);

  useEffect(() => {
    return subscribeNotificationTap(() => {
      setNavTab('monitor');
    });
  }, []);

  const handleHomePullRefresh = async () => {
    if (!isOnline) return;
    await syncNow({ bypassCooldown: true, manual: true });
  };

  const isPlaceholder = isBacaanKey(navTab);

  return (
    <div className="app-shell relative z-10 min-h-dvh flex flex-col bg-transparent pb-safe">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md pt-safe no-print">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <BookOpenCheck className="h-4 w-4" />
            </div>
            <span className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap truncate">
              Mutabaah
            </span>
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
              onClick={() => setShowReminderModal(true)}
              aria-label="Pengingat Waktu Sholat"
              title="Pengingat Waktu Sholat"
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 text-xs font-medium whitespace-nowrap ${
                reminderPrefs.enabled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
              }`}
            >
              {reminderPrefs.enabled ? (
                <Bell className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <BellOff className="h-3.5 w-3.5 text-slate-400" />
              )}
              <span className="hidden sm:inline">Adzan</span>
            </button>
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
          </div>
        </div>
      </header>

      {navTab === 'home' ? (
        <PullToRefresh onRefresh={handleHomePullRefresh} disabled={!isOnline} className="flex-1 flex flex-col">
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
                    <span className="font-semibold">Edge Function Supabase belum terhubung: </span>
                    Pastikan Edge Function <code className="font-mono">ibadah-api</code> sudah di-deploy ke Supabase dan <code className="font-mono">VITE_API_BASE_URL</code> / <code className="font-mono">VITE_SUPABASE_URL</code> mengarah ke proyek Supabase Anda.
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
        </PullToRefresh>
      ) : (
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 space-y-6">
          {navTab === 'yasin' ? (
            <SurahPilihanView />
          ) : navTab === 'wirid' ? (
            <WiridBacaanView />
          ) : navTab === 'tahlil' ? (
            <WiridReaderView
              wiridId="tahlil"
              dataUrl="/data/tahlil.json"
            />
          ) : navTab === 'qasidah' ? (
            <QasidahView />
          ) : isPlaceholder ? (
            <BacaanPlaceholderView bacaanKey={navTab as BacaanKey} />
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
                />
              ) : (
                <AdminCalendarReportView
                  token={token}
                  userId={user.id}
                  initialTanggalWib={initialTanggalWib}
                  isOnline={isOnline}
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

      <PrayerReminderModal
        isOpen={showReminderModal}
        role="ustadzah"
        userId={user.id}
        fallbackLocation={snapshot.prayerLocation}
        serverNowMs={getServerNowMs()}
        onClose={() => setShowReminderModal(false)}
        onLocationChanged={(loc) => setDeviceLocation(loc)}
        onPreferencesChanged={(next) => setReminderPrefs(next)}
      />

      <ThemeSettingsModal
        isOpen={showThemeSettings}
        onClose={() => setShowThemeSettings(false)}
        onLogout={onLogout}
      />
    </div>
  );
};
