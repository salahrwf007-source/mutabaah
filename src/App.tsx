/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SantriWorkspace } from './components/SantriWorkspace';
import { UstadzahDashboard } from './components/UstadzahDashboard';
import { MutabaahSyncProvider } from './hooks/useMutabaahSync';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  ApiError,
  fetchCurrentSession,
  fetchServerStatus,
  logoutSession,
} from './lib/api';
import { BackExitPromptToast } from './lib/backNavigation';
import { AppThemeBackdrop, ThemeProvider } from './lib/theme';
import type { AuthResponse, AuthSessionUser, ServerClockInfo } from './types/ibadah';

const SESSION_PROFILE_KEY = 'mutabaah_session_profile_v1';
const SESSION_TOKEN_KEY = 'mutabaah_session_token_v1';
const SUPABASE_ACCESS_TOKEN_KEY = 'mutabaah_supabase_access_token_v1';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="relative z-10 min-h-dvh flex items-center justify-center p-safe-modal bg-slate-50 text-slate-900">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-lg space-y-3">
            <h2 className="text-base font-bold text-slate-900">Terjadi Gangguan Tampilan</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Tampilan mengalami kendala sementara. Ketuk tombol di bawah untuk memulihkan halaman.
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
              }}
              className="w-full min-h-[44px] rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Pulihkan Tampilan
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function readCachedUserProfile(): AuthSessionUser | null {
  try {
    const raw = window.localStorage.getItem(SESSION_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSessionUser;
    if (parsed && (parsed.role === 'ustadzah' || parsed.role === 'santri') && parsed.id && parsed.nama) {
      return parsed;
    }
  } catch {
    // Ignore storage corruption
  }
  return null;
}

function writeCachedUserProfile(profile: AuthSessionUser | null) {
  try {
    if (!profile) {
      window.localStorage.removeItem(SESSION_PROFILE_KEY);
    } else {
      window.localStorage.setItem(SESSION_PROFILE_KEY, JSON.stringify(profile));
    }
  } catch {
    // Ignore storage errors
  }
}

function readCachedToken(key = SESSION_TOKEN_KEY): string | null {
  try {
    const t = window.localStorage.getItem(key);
    return t && t.includes('.') ? t : null;
  } catch {
    return null;
  }
}

function writeCachedToken(token: string | null, key = SESSION_TOKEN_KEY) {
  try {
    if (!token) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, token);
    }
  } catch {
    // Ignore storage errors
  }
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [token, setToken] = useState<string | null>(() => readCachedToken());
  const [supabaseAccessToken, setSupabaseAccessToken] = useState<string | null>(() =>
    readCachedToken(SUPABASE_ACCESS_TOKEN_KEY)
  );
  const [user, setUser] = useState<AuthSessionUser | null>(() => readCachedUserProfile());
  const [serverInfo, setServerInfo] = useState<ServerClockInfo | null>(null);

  const loadServerInfo = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const info = await fetchServerStatus();
      setServerInfo(info);
    } catch {
      // Ignore if offline on cold boot
    }
  }, []);

  const verifyPersistedSession = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (!token) {
      setUser(null);
      writeCachedUserProfile(null);
      return;
    }
    try {
      const res = await fetchCurrentSession(token);
      setUser(res.user);
      writeCachedUserProfile(res.user);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setToken(null);
        setSupabaseAccessToken(null);
        setUser(null);
        writeCachedToken(null);
        writeCachedToken(null, SUPABASE_ACCESS_TOKEN_KEY);
        writeCachedUserProfile(null);
      }
      // On transient network/offline error, keep cached profile so offline reading works
    }
  }, [token]);

  useEffect(() => {
    if (isOnline) {
      loadServerInfo();
      verifyPersistedSession();
    }
  }, [isOnline, loadServerInfo, verifyPersistedSession]);

  const handleAuthenticated = (auth: AuthResponse) => {
    setToken(auth.token);
    setUser(auth.user);
    writeCachedToken(auth.token);
    writeCachedUserProfile(auth.user);
    if (auth.supabase_access_token) {
      setSupabaseAccessToken(auth.supabase_access_token);
      writeCachedToken(auth.supabase_access_token, SUPABASE_ACCESS_TOKEN_KEY);
    } else if (auth.user.role === 'santri') {
      setSupabaseAccessToken(null);
      writeCachedToken(null, SUPABASE_ACCESS_TOKEN_KEY);
    }
  };

  const handleLogout = () => {
    const currentToken = token;
    setToken(null);
    setSupabaseAccessToken(null);
    setUser(null);
    writeCachedToken(null);
    writeCachedToken(null, SUPABASE_ACCESS_TOKEN_KEY);
    writeCachedUserProfile(null);
    logoutSession(currentToken);
  };

  return (
    <ThemeProvider>
      <AppThemeBackdrop />
      <AppErrorBoundary>
        {!user ? (
          <AuthScreen
            serverInfo={serverInfo}
            onAuthenticated={handleAuthenticated}
            onRefreshServerInfo={loadServerInfo}
          />
        ) : (
          <MutabaahSyncProvider
            token={token}
            supabaseAccessToken={supabaseAccessToken}
            user={user}
            initialTanggalWib={serverInfo?.tanggal_wib}
          >
            {user.role === 'santri' ? (
              <SantriWorkspace
                token={token}
                user={user}
                onLogout={handleLogout}
              />
            ) : (
              <UstadzahDashboard
                token={token}
                user={user}
                initialTanggalWib={serverInfo?.tanggal_wib || new Date().toISOString().slice(0, 10)}
                serverInfo={serverInfo}
                onLogout={handleLogout}
              />
            )}
          </MutabaahSyncProvider>
        )}
      </AppErrorBoundary>

      <OfflineIndicator />
      <BackExitPromptToast />
    </ThemeProvider>
  );
}
