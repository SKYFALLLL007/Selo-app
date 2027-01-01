// Early polyfills for older Android WebViews, iOS Safari < 15.4, and LAN HTTP origins
if (typeof globalThis !== 'undefined') {
  const cryptoObj = globalThis.crypto as (Crypto & { randomUUID?: () => string }) | undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID !== 'function') {
    cryptoObj.randomUUID = () => {
      const bytes = new Uint8Array(16);
      if (typeof cryptoObj.getRandomValues === 'function') {
        cryptoObj.getRandomValues(bytes);
      } else {
        for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    };
  }
}

if (typeof Object.hasOwn !== 'function') {
  Object.hasOwn = (obj: object, prop: PropertyKey) =>
    Object.prototype.hasOwnProperty.call(obj, prop);
}

if (typeof Array.prototype.at !== 'function') {
  // eslint-disable-next-line no-extend-native
  Array.prototype.at = function <T>(this: T[], index: number): T | undefined {
    const len = this.length;
    const rel = Math.trunc(index) || 0;
    const k = rel >= 0 ? rel : len + rel;
    return k >= 0 && k < len ? this[k] : undefined;
  };
}

if (typeof String.prototype.at !== 'function') {
  // eslint-disable-next-line no-extend-native
  String.prototype.at = function (this: string, index: number): string | undefined {
    const len = this.length;
    const rel = Math.trunc(index) || 0;
    const k = rel >= 0 ? rel : len + rel;
    return k >= 0 && k < len ? this.charAt(k) : undefined;
  };
}

if (typeof String.prototype.replaceAll !== 'function') {
  // eslint-disable-next-line no-extend-native
  String.prototype.replaceAll = function (
    this: string,
    search: string | RegExp,
    replaceValue: string | ((substring: string, ...args: unknown[]) => string)
  ): string {
    if (search instanceof RegExp) {
      if (!search.global) {
        throw new TypeError('replaceAll requires global RegExp');
      }
      return this.replace(search, replaceValue as string);
    }
    return this.split(search).join(
      typeof replaceValue === 'function' ? replaceValue(search) : replaceValue
    );
  };
}

import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { applyAppearancePreferences, loadAppearancePreferences } from './lib/preferences';
import { hydrateSecureLocalStore } from './lib/secureLocalStore';
import { seloSentinelAI } from './lib/seloSentinelAI';
import { isNativeCapacitorRuntime, warmUpRelayServer } from './lib/serverEndpoint';

applyAppearancePreferences(loadAppearancePreferences());

// Enforce incognito / no-suggestions / no-personalized-learning across all inputs & keyboards
if (typeof document !== 'undefined') {
  const NON_TEXT_INPUT_TYPES = new Set([
    'checkbox',
    'radio',
    'file',
    'submit',
    'button',
    'reset',
    'image',
    'hidden',
    'range',
    'color',
  ]);
  const enforceIncognitoKeyboard = (el: Element | null) => {
    if (!el) return;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      const input = el as HTMLInputElement | HTMLTextAreaElement;
      const inputType = el.tagName === 'INPUT' ? ((el as HTMLInputElement).type || 'text').toLowerCase() : 'textarea';
      if (el.tagName === 'INPUT' && NON_TEXT_INPUT_TYPES.has(inputType)) return;
      input.setAttribute('inputmode', 'none');
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('autocorrect', 'off');
      input.setAttribute('autocapitalize', 'off');
      input.setAttribute('spellcheck', 'false');
      input.setAttribute('data-form-type', 'other');
      input.setAttribute('data-lpignore', 'true');
    }
  };

  document.addEventListener('pointerdown', (e) => enforceIncognitoKeyboard(e.target as Element), true);
  document.addEventListener('focusin', (e) => enforceIncognitoKeyboard(e.target as Element), true);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      document.querySelectorAll('input, textarea').forEach(enforceIncognitoKeyboard);
    });
  } else {
    document.querySelectorAll('input, textarea').forEach(enforceIncognitoKeyboard);
  }
}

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

async function bootstrap() {
  // Start DNS/TCP/TLS and server wake-up immediately while the splash overlay is visible
  warmUpRelayServer();
  try {
    await Promise.race([
      hydrateSecureLocalStore(),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);
    seloSentinelAI.reloadFromSecureStore();
  } catch {
    // Safe fallback so UI always renders
  }
  createRoot(document.getElementById('root')!).render(<App />);
  try {
    const bridge = (window as unknown as { SeloAndroid?: { notifyAppReady?: () => void } })
      .SeloAndroid;
    if (bridge && typeof bridge.notifyAppReady === 'function') {
      requestAnimationFrame(() => {
        setTimeout(() => {
          try {
            bridge.notifyAppReady?.();
          } catch {
            // Ignore bridge errors
          }
        }, 40);
      });
    }
  } catch {
    // Ignore outside Android APK
  }
}

void bootstrap();
