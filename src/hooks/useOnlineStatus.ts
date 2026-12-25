import { useEffect, useRef, useState } from 'react';
import { buildApiUrl, isRelayServerAvailable } from '../lib/serverEndpoint';

export const SELO_NETWORK_ONLINE_EVENT = 'selo:network-online';
export const SELO_NETWORK_OFFLINE_EVENT = 'selo:network-offline';

// Monitor ativo e ultrarrápido de conexão de internet e sinal de rede
export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  });
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;

  useEffect(() => {
    let active = true;
    let probeTimer: number | null = null;
    let isProbing = false;

    const notifyStatus = (status: boolean) => {
      if (!active) return;
      isOnlineRef.current = status;
      setIsOnline((prev) => {
        if (prev !== status) {
          window.dispatchEvent(
            new CustomEvent(status ? SELO_NETWORK_ONLINE_EVENT : SELO_NETWORK_OFFLINE_EVENT)
          );
        }
        return status;
      });
    };

    const scheduleNextProbe = (ms: number) => {
      if (probeTimer) window.clearTimeout(probeTimer);
      if (!active) return;
      probeTimer = window.setTimeout(() => {
        void probeConnection();
      }, ms);
    };

    // Sonda rápida e real de conectividade (ignora falso-negativo de navigator.onLine após reconexão de VPN)
    const probeConnection = async () => {
      if (isProbing || !active) return;

      isProbing = true;
      try {
        const pingUrl = isRelayServerAvailable()
          ? buildApiUrl('/api/health')
          : '/favicon.ico';

        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 2500);

        const res = await fetch(pingUrl, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        }).finally(() => window.clearTimeout(timeoutId));

        if (active) {
          notifyStatus(res.ok || res.status < 500);
        }
      } catch {
        if (active && typeof navigator !== 'undefined' && !navigator.onLine) {
          notifyStatus(false);
        }
      } finally {
        isProbing = false;
        if (active) {
          scheduleNextProbe(isOnlineRef.current ? 12000 : 1500);
        }
      }
    };

    const handleImmediateOnline = () => {
      notifyStatus(true);
      void probeConnection();
    };

    const handleImmediateOffline = () => {
      notifyStatus(false);
      scheduleNextProbe(1500);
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

    const navConn = (navigator as unknown as { connection?: EventTarget })?.connection;
    if (navConn && typeof navConn.addEventListener === 'function') {
      navConn.addEventListener('change', handleResumeOrFocus);
    }

    scheduleNextProbe(350);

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
  }, []);

  return isOnline;
}
