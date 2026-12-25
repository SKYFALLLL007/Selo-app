import { useEffect, useState } from 'react';
import { buildApiUrl, isRelayServerAvailable } from '../lib/serverEndpoint';

export const SELO_NETWORK_ONLINE_EVENT = 'selo:network-online';
export const SELO_NETWORK_OFFLINE_EVENT = 'selo:network-offline';

// Monitor ativo e ultrarrápido de conexão de internet e sinal de rede
export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  });

  useEffect(() => {
    let active = true;
    let probeTimer: number | null = null;
    let isProbing = false;

    const notifyStatus = (status: boolean) => {
      if (!active) return;
      setIsOnline((prev) => {
        if (prev !== status) {
          window.dispatchEvent(
            new CustomEvent(status ? SELO_NETWORK_ONLINE_EVENT : SELO_NETWORK_OFFLINE_EVENT)
          );
        }
        return status;
      });
    };

    // Sonda rápida e não-bloqueante de sinal de rede
    const probeConnection = async () => {
      if (isProbing || !active) return;
      // Se o sistema operacional já declarou offline, aceita na hora sem atraso
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        notifyStatus(false);
        scheduleNextProbe(2000);
        return;
      }

      isProbing = true;
      try {
        const pingUrl = isRelayServerAvailable()
          ? buildApiUrl('/api/health')
          : '/favicon.ico';

        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 1400);

        const res = await fetch(pingUrl, {
          method: 'HEAD',
          cache: 'no-store',
          signal: controller.signal,
        }).finally(() => window.clearTimeout(timeoutId));

        if (active) {
          notifyStatus(res.ok || res.status < 500);
        }
      } catch {
        if (active) {
          // Se falhou o ping e estamos sem rede, marca offline sem travar
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            notifyStatus(false);
          }
        }
      } finally {
        isProbing = false;
        if (active) {
          scheduleNextProbe(isOnline ? 12000 : 2500);
        }
      }
    };

    const scheduleNextProbe = (ms: number) => {
      if (probeTimer) window.clearTimeout(probeTimer);
      if (!active) return;
      probeTimer = window.setTimeout(probeConnection, ms);
    };

    const handleImmediateOnline = () => {
      notifyStatus(true);
      void probeConnection();
    };

    const handleImmediateOffline = () => {
      notifyStatus(false);
      scheduleNextProbe(2000);
    };

    const handleResumeOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void probeConnection();
      }
    };

    window.addEventListener('online', handleImmediateOnline);
    window.addEventListener('offline', handleImmediateOffline);
    window.addEventListener('focus', handleResumeOrFocus);
    window.addEventListener('pageshow', handleResumeOrFocus);
    document.addEventListener('visibilitychange', handleResumeOrFocus);

    // Network Information API no Android Chrome / WebView
    const navConn = (navigator as unknown as { connection?: EventTarget })?.connection;
    if (navConn && typeof navConn.addEventListener === 'function') {
      navConn.addEventListener('change', handleResumeOrFocus);
    }

    // Primeira checagem rápida após renderizar
    scheduleNextProbe(600);

    return () => {
      active = false;
      if (probeTimer) window.clearTimeout(probeTimer);
      window.removeEventListener('online', handleImmediateOnline);
      window.removeEventListener('offline', handleImmediateOffline);
      window.removeEventListener('focus', handleResumeOrFocus);
      window.removeEventListener('pageshow', handleResumeOrFocus);
      document.removeEventListener('visibilitychange', handleResumeOrFocus);
      if (navConn && typeof navConn.removeEventListener === 'function') {
        navConn.removeEventListener('change', handleResumeOrFocus);
      }
    };
  }, [isOnline]);

  return isOnline;
}
