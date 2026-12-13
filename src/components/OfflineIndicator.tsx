import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(4.5rem+max(env(safe-area-inset-bottom,0px),var(--safe-area-inset-bottom,0px)))] left-3 right-3 sm:left-auto sm:right-6 sm:bottom-[max(1.5rem,env(safe-area-inset-bottom,0px),var(--safe-area-inset-bottom,0px))] z-50 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-[11px] sm:text-xs font-medium text-amber-900 shadow-lg"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
      <span>Mode Offline — Bacaan tersedia &amp; laporan sholat disimpan ke antrian lokal (terkirim otomatis saat online).</span>
    </div>
  );
};
