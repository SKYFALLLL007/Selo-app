import React, { useEffect, useState } from 'react';
import { Server, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  isNativeCapacitorRuntime,
  isRelayServerAvailable,
  SERVER_ENDPOINT_CHANGED_EVENT,
} from '../lib/serverEndpoint';

interface OfflineIndicatorProps {
  onOpenSettings?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ onOpenSettings }) => {
  const isOnline = useOnlineStatus();
  const [serverAvailable, setServerAvailable] = useState(() => isRelayServerAvailable());

  useEffect(() => {
    const syncAvailability = () => setServerAvailable(isRelayServerAvailable());
    window.addEventListener(SERVER_ENDPOINT_CHANGED_EVENT, syncAvailability);
    return () => window.removeEventListener(SERVER_ENDPOINT_CHANGED_EVENT, syncAvailability);
  }, []);

  const apkNeedsServer = isNativeCapacitorRuntime() && !serverAvailable;

  if (isOnline && !apkNeedsServer) return null;

  if (apkNeedsServer && onOpenSettings) {
    return (
      <button
        type="button"
        onClick={onOpenSettings}
        className="fixed bottom-20 md:bottom-4 left-4 z-40 flex items-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-700 dark:bg-amber-700 dark:hover:bg-amber-600 dark:border dark:border-amber-400/50 px-3.5 py-2 text-xs font-medium text-white shadow-lg cursor-pointer transition-colors"
      >
        <Server className="w-3.5 h-3.5 shrink-0" />
        <span>APK offline — Toque para configurar o servidor online</span>
      </button>
    );
  }

  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 z-40 flex items-center gap-2 rounded-xl bg-amber-600 dark:bg-amber-700 dark:border dark:border-amber-400/50 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Modo Offline — Use pacotes cifrados, arquivos .key ou .msg</span>
    </div>
  );
};
