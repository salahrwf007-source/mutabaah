/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SantriWorkspace } from './components/SantriWorkspace';
import { UstadzahDashboard } from './components/UstadzahDashboard';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  ApiError,
  fetchCurrentSession,
  fetchServerStatus,
  logoutSession,
} from './lib/api';
import { AppThemeBackdrop, ThemeProvider } from './lib/theme';
import type { AuthResponse, AuthSessionUser, ServerClockInfo } from './types/ibadah';

// Only non-secret UI display profile is stored so the app reopens offline without re-login;
// actual authentication relies on the HttpOnly server-signed session cookie.
const SESSION_PROFILE_KEY = 'mutabaah_session_profile_v1';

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

export default function App() {
  const isOnline = useOnlineStatus();
  // In-memory Bearer token for immediate post-login requests; persistent reopen uses HttpOnly cookie
  const [token, setToken] = useState<string | null>(null);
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
    try {
      const res = await fetchCurrentSession(token);
      setUser(res.user);
      writeCachedUserProfile(res.user);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setToken(null);
        setUser(null);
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
    writeCachedUserProfile(auth.user);
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    writeCachedUserProfile(null);
    logoutSession();
  };

  return (
    <ThemeProvider>
      <AppThemeBackdrop />
      {!user ? (
        <AuthScreen
          serverInfo={serverInfo}
          onAuthenticated={handleAuthenticated}
          onRefreshServerInfo={loadServerInfo}
        />
      ) : user.role === 'santri' ? (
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

      <OfflineIndicator />
    </ThemeProvider>
  );
}
