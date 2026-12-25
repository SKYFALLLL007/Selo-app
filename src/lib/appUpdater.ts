import {
  SELO_APK_VERSION_CODE,
  SELO_APP_VERSION,
  SELO_GITHUB_RELEASES_URL,
} from './appVersion';
import { buildApiUrl, getConfiguredServerBaseUrl } from './serverEndpoint';

export interface ApkLatestInfo {
  versionCode: number;
  versionName: string;
  sizeBytes: number | null;
  sha256: string | null;
  builtAt: string | null;
  directDownloadReady: boolean;
  downloadUrl: string;
  fallbackUrl: string;
  needsRepoPublicOrToken: boolean;
}

export interface InstalledApkInfo {
  versionCode: number;
  versionName: string;
  otaIndexSha256: string;
  otaActive: boolean;
  canInstallPackages: boolean;
}

export interface OtaStatusDetail {
  status: 'checking' | 'downloading' | 'ready' | 'up_to_date' | 'error';
  versionName?: string;
  bundleHash?: string;
  error?: string;
}

export interface ApkUpdateStatusDetail {
  status: 'downloading' | 'installing' | 'installer_opened' | 'permission_needed' | 'error';
  percent?: number;
  error?: string;
}

interface SeloAndroidUpdaterBridge {
  isAvailable?: () => boolean;
  getAppVersionJson?: () => string;
  checkOtaUpdate?: (serverUrl: string) => void;
  applyOtaUpdateNow?: () => void;
  downloadAndInstallApk?: (downloadUrl: string, expectedSha256: string) => void;
  canInstallApkPackages?: () => boolean;
}

function getBridge(): SeloAndroidUpdaterBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { SeloAndroid?: SeloAndroidUpdaterBridge }).SeloAndroid;
  if (!candidate) return null;
  try {
    return typeof candidate.isAvailable === 'function' && candidate.isAvailable() ? candidate : null;
  } catch {
    return null;
  }
}

export function getInstalledApkInfo(): InstalledApkInfo {
  const bridge = getBridge();
  if (bridge && typeof bridge.getAppVersionJson === 'function') {
    try {
      const parsed = JSON.parse(bridge.getAppVersionJson()) as Partial<InstalledApkInfo>;
      return {
        versionCode:
          typeof parsed.versionCode === 'number' ? parsed.versionCode : SELO_APK_VERSION_CODE,
        versionName:
          typeof parsed.versionName === 'string' && parsed.versionName
            ? parsed.versionName
            : SELO_APP_VERSION,
        otaIndexSha256: typeof parsed.otaIndexSha256 === 'string' ? parsed.otaIndexSha256 : '',
        otaActive: Boolean(parsed.otaActive),
        canInstallPackages: Boolean(parsed.canInstallPackages),
      };
    } catch {
      // Fallback below
    }
  }

  return {
    versionCode: SELO_APK_VERSION_CODE,
    versionName: SELO_APP_VERSION,
    otaIndexSha256: '',
    otaActive: false,
    canInstallPackages: false,
  };
}

export async function fetchLatestApkInfo(): Promise<ApkLatestInfo | null> {
  try {
    const res = await fetch(buildApiUrl('/api/apk/latest'), {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3000),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return null;
    }
    const data = (await res.json()) as Partial<ApkLatestInfo>;
    return {
      versionCode: typeof data.versionCode === 'number' ? data.versionCode : SELO_APK_VERSION_CODE,
      versionName:
        typeof data.versionName === 'string' && data.versionName
          ? data.versionName
          : SELO_APP_VERSION,
      sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : null,
      sha256: typeof data.sha256 === 'string' ? data.sha256 : null,
      builtAt: typeof data.builtAt === 'string' ? data.builtAt : null,
      directDownloadReady: Boolean(data.directDownloadReady),
      downloadUrl: typeof data.downloadUrl === 'string' ? data.downloadUrl : '',
      fallbackUrl:
        typeof data.fallbackUrl === 'string' && data.fallbackUrl
          ? data.fallbackUrl
          : SELO_GITHUB_RELEASES_URL,
      needsRepoPublicOrToken: Boolean(data.needsRepoPublicOrToken),
    };
  } catch {
    return null;
  }
}

export function triggerNativeOtaCheck(): boolean {
  const bridge = getBridge();
  if (!bridge || typeof bridge.checkOtaUpdate !== 'function') return false;
  try {
    bridge.checkOtaUpdate(getConfiguredServerBaseUrl());
    return true;
  } catch {
    return false;
  }
}

export function applyReadyOtaUpdateNow(): boolean {
  const bridge = getBridge();
  if (!bridge || typeof bridge.applyOtaUpdateNow !== 'function') return false;
  try {
    bridge.applyOtaUpdateNow();
    return true;
  } catch {
    return false;
  }
}

export function triggerNativeApkInstall(
  downloadUrl: string,
  expectedSha256?: string | null
): boolean {
  const bridge = getBridge();
  if (!bridge || typeof bridge.downloadAndInstallApk !== 'function') return false;
  try {
    const absUrl = downloadUrl.startsWith('/') ? buildApiUrl(downloadUrl) : downloadUrl;
    bridge.downloadAndInstallApk(absUrl, expectedSha256 || '');
    return true;
  } catch {
    return false;
  }
}

export function formatApkSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}

export function getApkDownloadHref(info: ApkLatestInfo | null): string {
  if (info?.fallbackUrl && /^https?:\/\//i.test(info.fallbackUrl) && info.fallbackUrl.includes('.apk')) {
    return info.fallbackUrl;
  }
  if (info?.downloadUrl && /^https?:\/\//i.test(info.downloadUrl)) {
    return info.downloadUrl;
  }
  return SELO_GITHUB_RELEASES_URL;
}
