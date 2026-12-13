import React, { useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

interface BackHandlerEntry {
  id: number;
  onBack: () => void;
}

const handlerStack: BackHandlerEntry[] = [];
const poppedBySystemIds = new Set<number>();
let nextId = 1;
let ignoreNextPopCount = 0;
let initialized = false;
let lastRootBackMs = 0;
const rootToastListeners = new Set<(visible: boolean) => void>();
let rootToastTimer: number | null = null;

function notifyRootBackToast() {
  for (const listener of rootToastListeners) {
    listener(true);
  }
  if (rootToastTimer !== null) {
    window.clearTimeout(rootToastTimer);
  }
  rootToastTimer = window.setTimeout(() => {
    for (const listener of rootToastListeners) {
      listener(false);
    }
    rootToastTimer = null;
  }, 2000);
}

function isNativeAndroidOrCapacitor(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function initBackNavigation(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  // Browser / PWA hardware back & history support
  window.addEventListener('popstate', () => {
    if (ignoreNextPopCount > 0) {
      ignoreNextPopCount -= 1;
      return;
    }

    if (isNativeAndroidOrCapacitor()) {
      return;
    }

    const top = handlerStack.pop();
    if (top) {
      poppedBySystemIds.add(top.id);
      top.onBack();
    }
  });

  // Native Capacitor Android hardware back button support
  if (isNativeAndroidOrCapacitor()) {
    void CapApp.addListener('backButton', () => {
      const top = handlerStack.pop();
      if (top) {
        poppedBySystemIds.add(top.id);
        top.onBack();
        return;
      }

      // Already at root screen (Home or Login): require double-tap within 2s to exit
      const now = Date.now();
      if (now - lastRootBackMs < 2000) {
        void CapApp.exitApp();
      } else {
        lastRootBackMs = now;
        notifyRootBackToast();
      }
    });
  }
}

export function useBackHandler(active: boolean, onBack: () => void): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;

    initBackNavigation();

    const id = nextId++;
    const entry: BackHandlerEntry = {
      id,
      onBack: () => onBackRef.current(),
    };
    handlerStack.push(entry);

    const native = isNativeAndroidOrCapacitor();
    if (!native) {
      try {
        window.history.pushState({ mutabaahBackId: id }, '');
      } catch {
        // Ignore restricted history API contexts
      }
    }

    return () => {
      const idx = handlerStack.findIndex((item) => item.id === id);
      if (idx !== -1) {
        handlerStack.splice(idx, 1);
      }

      if (poppedBySystemIds.has(id)) {
        poppedBySystemIds.delete(id);
        return;
      }

      if (!native) {
        try {
          ignoreNextPopCount += 1;
          window.history.back();
        } catch {
          ignoreNextPopCount = Math.max(0, ignoreNextPopCount - 1);
        }
      }
    };
  }, [active]);
}

export const BackExitPromptToast: React.FC = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    initBackNavigation();
    rootToastListeners.add(setVisible);
    return () => {
      rootToastListeners.delete(setVisible);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed bottom-[max(1.5rem,env(safe-area-inset-bottom,0px),var(--safe-area-inset-bottom,0px))] left-1/2 z-[100] -translate-x-1/2 rounded-xl bg-slate-900/90 px-4 py-2.5 text-xs font-medium text-white shadow-lg backdrop-blur-sm"
    >
      Tekan kembali sekali lagi untuk keluar
    </div>
  );
};
