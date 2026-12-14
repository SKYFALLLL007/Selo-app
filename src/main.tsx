import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { applyAppearancePreferences, loadAppearancePreferences } from './lib/preferences';
import { isNativeCapacitorRuntime } from './lib/serverEndpoint';

applyAppearancePreferences(loadAppearancePreferences());

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (isNativeCapacitorRuntime()) {
    // Inside Capacitor APK, files are loaded locally and updated via SeloOtaManager;
    // unregister any legacy SW so updated OTA bundles never get stuck behind Workbox caches.
    window.addEventListener('load', () => {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    });
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
