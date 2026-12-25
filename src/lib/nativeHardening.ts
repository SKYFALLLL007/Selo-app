// Reads real native security hardening flags exposed by the Android APK bridge.
// Returns safe defaults on Web/PWA where Android-specific protections do not apply.

export interface NativeHardeningStatus {
  isNativeAndroid: boolean;
  keystore: boolean;
  webviewHardened: boolean;
  otaSignaturePinned: boolean;
  flagSecure: boolean;
  incognitoKeyboard: boolean;
}

interface SeloAndroidHardeningBridge {
  isAvailable?: () => boolean;
  getHardeningStatusJson?: () => string;
  secureStorageAvailable?: () => boolean;
}

export function getNativeHardeningStatus(): NativeHardeningStatus {
  if (typeof window === 'undefined') {
    return {
      isNativeAndroid: false,
      keystore: false,
      webviewHardened: false,
      otaSignaturePinned: false,
      flagSecure: false,
      incognitoKeyboard: false,
    };
  }

  const bridge = (window as unknown as { SeloAndroid?: SeloAndroidHardeningBridge }).SeloAndroid;
  if (!bridge || (typeof bridge.isAvailable === 'function' && !bridge.isAvailable())) {
    return {
      isNativeAndroid: false,
      keystore: false,
      webviewHardened: false,
      otaSignaturePinned: false,
      flagSecure: false,
      incognitoKeyboard: false,
    };
  }

  if (typeof bridge.getHardeningStatusJson === 'function') {
    try {
      const parsed = JSON.parse(bridge.getHardeningStatusJson()) as Partial<NativeHardeningStatus>;
      return {
        isNativeAndroid: true,
        keystore: Boolean(parsed.keystore),
        webviewHardened: Boolean(parsed.webviewHardened),
        otaSignaturePinned: Boolean(parsed.otaSignaturePinned),
        flagSecure: Boolean(parsed.flagSecure),
        incognitoKeyboard: parsed.incognitoKeyboard !== false,
      };
    } catch {
      // Fallback below if older APK doesn't parse cleanly
    }
  }

  return {
    isNativeAndroid: true,
    keystore:
      typeof bridge.secureStorageAvailable === 'function'
        ? Boolean(bridge.secureStorageAvailable())
        : false,
    webviewHardened: false,
    otaSignaturePinned: false,
    flagSecure: true,
    incognitoKeyboard: false,
  };
}
