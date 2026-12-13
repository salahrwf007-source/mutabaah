import React, { useEffect, useState } from 'react';
import {
  BookOpenCheck,
  KeyRound,
  Loader2,
  Lock,
  Settings,
  User,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  loginSantri,
  loginUstadzah,
  registerUstadzah,
  setupInitialRegCode,
} from '../lib/api';
import { useBackHandler } from '../lib/backNavigation';
import type { AuthResponse, ServerClockInfo } from '../types/ibadah';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeSettingsModal } from './ThemeSettingsModal';

interface AuthScreenProps {
  serverInfo: ServerClockInfo | null;
  onAuthenticated: (auth: AuthResponse) => void;
  onRefreshServerInfo: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  serverInfo,
  onAuthenticated,
  onRefreshServerInfo,
}) => {
  const isOnline = useOnlineStatus();
  const [roleTab, setRoleTab] = useState<'santri' | 'admin'>('santri');

  // Santri login state (manual typed Name + PIN, no name picker)
  const [santriNama, setSantriNama] = useState('');
  const [santriPin, setSantriPin] = useState('');

  // Admin login state
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  // Separated Admin Registration Modal state
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [regNama, setRegNama] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regCode, setRegCode] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [regError, setRegError] = useState('');
  const [regNotice, setRegNotice] = useState('');
  const [regSubmitting, setRegSubmitting] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [showThemeSettings, setShowThemeSettings] = useState(false);

  useBackHandler(showRegisterModal, () => setShowRegisterModal(false));

  // Clean up any older cached directory list in localStorage
  useEffect(() => {
    try {
      window.localStorage.removeItem('mutabaah_santri_directory_v1');
    } catch {
      // Ignore storage failures
    }
  }, []);

  const handleSantriLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!isOnline) {
      setError('Koneksi internet wajib aktif untuk masuk ke aplikasi.');
      return;
    }
    const trimmedName = santriNama.trim();
    if (!trimmedName) {
      setError('Masukkan nama lengkap yang sudah didaftarkan Admin.');
      return;
    }
    if (!/^\d{4,6}$/.test(santriPin)) {
      setError('Masukkan PIN angka 4–6 digit.');
      return;
    }
    setSubmitting(true);
    try {
      const auth = await loginSantri(trimmedName, santriPin);
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nama atau PIN tidak sesuai.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!isOnline) {
      setError('Koneksi internet wajib aktif untuk masuk sebagai Admin.');
      return;
    }
    setSubmitting(true);
    try {
      const auth = await loginUstadzah(adminEmail, adminPassword);
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Email atau password salah.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    setRegNotice('');
    if (!isOnline) {
      setRegError('Koneksi internet wajib aktif untuk mendaftarkan akun Admin baru.');
      return;
    }
    setRegSubmitting(true);
    try {
      const result = await registerUstadzah({
        nama: regNama,
        email: regEmail,
        password: regPassword,
        regCode,
      });
      if ('requires_email_confirmation' in result) {
        setRegNotice(result.message);
        setRegPassword('');
        setAdminEmail(result.email);
        return;
      }
      setShowRegisterModal(false);
      onAuthenticated(result);
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Gagal mendaftarkan akun admin.');
    } finally {
      setRegSubmitting(false);
    }
  };

  const handleClaimRegCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    setRegSubmitting(true);
    try {
      await setupInitialRegCode(claimCode);
      setRegNotice('Kode kunci admin berhasil diaktifkan di server. Silakan lanjutkan daftar akun.');
      setRegCode(claimCode);
      setClaimCode('');
      onRefreshServerInfo();
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Gagal menyimpan kode kunci.');
    } finally {
      setRegSubmitting(false);
    }
  };

  return (
    <div className="app-shell relative z-10 min-h-dvh bg-transparent flex flex-col justify-between pt-safe pb-safe">
      <div className="flex justify-end px-4 pt-3 sm:px-6">
        <button
          type="button"
          onClick={() => setShowThemeSettings(true)}
          aria-label="Pengaturan Tema"
          title="Pengaturan Tema"
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 shadow-2xs transition-colors"
        >
          <Settings className="h-4 w-4 text-emerald-600" />
          <span>Tema</span>
        </button>
      </div>

      {/* Main Facebook-style Centered Split */}
      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-4 py-8 sm:px-6">
        <div className="grid w-full grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left: Clean Brand Identity */}
          <div className="lg:col-span-6 text-center lg:text-left space-y-2.5">
            <div className="inline-flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
                <BookOpenCheck className="h-6 w-6" />
              </div>
              <span className="text-3xl sm:text-4xl font-bold tracking-tight text-emerald-700">
                Mutabaah
              </span>
            </div>
            <p className="mx-auto lg:mx-0 max-w-sm text-sm sm:text-base text-slate-500 leading-relaxed [text-wrap:balance]">
              Jaga sholatmu, perbanyak tilawah, dan berbuat baiklah di mana pun berada.
            </p>
          </div>

          {/* Right: Focused Login Card */}
          <div className="lg:col-span-6 w-full max-w-[420px] mx-auto space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              {/* Role Toggle */}
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setRoleTab('santri');
                    setError('');
                  }}
                  className={`min-h-[42px] rounded-lg text-sm font-semibold transition-colors ${
                    roleTab === 'santri'
                      ? 'bg-white text-emerald-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Santri
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRoleTab('admin');
                    setError('');
                  }}
                  className={`min-h-[42px] rounded-lg text-sm font-semibold transition-colors ${
                    roleTab === 'admin'
                      ? 'bg-white text-emerald-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Admin
                </button>
              </div>

              {!isOnline && (
                <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
                  <WifiOff className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                  <span>Anda sedang offline. Login dan pendaftaran akun wajib tersambung ke internet.</span>
                </div>
              )}

              {roleTab === 'santri' ? (
                <form onSubmit={handleSantriLogin} className="mt-5 space-y-4">
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      autoComplete="off"
                      value={santriNama}
                      onChange={(e) => setSantriNama(e.target.value)}
                      placeholder="Nama Lengkap Santri"
                      className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      required
                    />
                  </div>

                  <div>
                    <input
                      type="password"
                      inputMode="numeric"
                      pattern="\d{4,6}"
                      maxLength={6}
                      value={santriPin}
                      onChange={(e) => setSantriPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="PIN Santri (4–6 digit)"
                      className="w-full min-h-[48px] rounded-xl border border-slate-300 px-4 font-mono text-base tracking-[0.25em] text-slate-900 placeholder:tracking-normal placeholder:font-sans placeholder:text-sm placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      required
                    />
                  </div>

                  {error && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !isOnline}
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    Masuk
                  </button>
                </form>
              ) : (
                <form onSubmit={handleAdminLogin} className="mt-5 space-y-4">
                  <input
                    type="email"
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="Email Admin"
                    className="w-full min-h-[48px] rounded-xl border border-slate-300 px-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    required
                  />
                  <input
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Password"
                    className="w-full min-h-[48px] rounded-xl border border-slate-300 px-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    required
                  />

                  {error && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !isOnline}
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    Masuk sebagai Admin
                  </button>
                </form>
              )}

              {/* Facebook-style Divider + Separated Admin Registration Button */}
              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-xs text-slate-400">atau</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <button
                type="button"
                onClick={() => {
                  setRegError('');
                  setRegNotice('');
                  setShowRegisterModal(true);
                }}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
              >
                <UserPlus className="h-4 w-4 text-emerald-700" />
                Daftar Akun Baru (Khusus Admin)
              </button>
            </div>

            {/* Subtle PWA install trigger below card if installable */}
            <div className="flex items-center justify-center">
              <PWAInstallButton />
            </div>
          </div>
        </div>
      </main>

      {/* Quiet Minimal Footer */}
      <footer className="py-4 text-center text-xs font-medium text-slate-400">
        Mutabaah
      </footer>

      {/* SEPARATED ADMIN REGISTRATION MODAL (Locked by Admin Key Code) */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-safe-modal sm:p-4">
          <div className="theme-modal-surface w-full max-w-md max-h-full overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Daftar Akun Admin Baru</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Khusus Admin · Dikunci dengan Kode Kunci Admin
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Tutup modal pendaftaran"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {serverInfo && !serverInfo.reg_code_configured && (
              serverInfo.mode === 'supabase' ? (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2">
                  <KeyRound className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
                  <span>
                    Kode kunci pendaftaran Admin (<code className="font-mono">USTADZAH_REG_CODE</code>) belum dipasang di Secrets Edge Function Supabase. Atur lewat{' '}
                    <code className="font-mono">supabase secrets set USTADZAH_REG_CODE=...</code> sebelum mendaftarkan Admin baru.
                  </span>
                </div>
              ) : (
                <form
                  onSubmit={handleClaimRegCode}
                  className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start gap-2 text-xs text-amber-900">
                    <KeyRound className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
                    <span>
                      Kode kunci server belum diatur di <code className="font-mono">.env</code>. Aktifkan kode kunci admin terlebih dahulu:
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={claimCode}
                      onChange={(e) => setClaimCode(e.target.value)}
                      placeholder="Masukkan kode kunci baru"
                      className="flex-1 min-h-[40px] rounded-lg border border-amber-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                      required
                    />
                    <button
                      type="submit"
                      disabled={regSubmitting}
                      className="min-h-[40px] rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap"
                    >
                      Aktifkan
                    </button>
                  </div>
                </form>
              )
            )}

            <form onSubmit={handleAdminRegister} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  value={regNama}
                  onChange={(e) => setRegNama(e.target.value)}
                  placeholder="Nama Lengkap Admin"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="admin@pesantren.id"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                <input
                  type="password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kode Kunci Admin
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="password"
                    value={regCode}
                    onChange={(e) => setRegCode(e.target.value)}
                    placeholder="Masukkan kode kunci pendaftaran"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 pl-10 pr-3.5 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                    required
                  />
                </div>
              </div>

              {regNotice && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                  {regNotice}
                </div>
              )}

              {regError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {regError}
                </div>
              )}

              <button
                type="submit"
                disabled={regSubmitting || !isOnline}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
              >
                {regSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Daftarkan Akun Admin
              </button>
            </form>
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
