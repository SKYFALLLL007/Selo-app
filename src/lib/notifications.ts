// Device notification helpers + Zero-Knowledge Blind Web Push (VAPID) + Native Android Bridge

import { computeRelayAuthProof } from './crypto';
import { buildApiUrl, getConfiguredServerBaseUrl } from './serverEndpoint';
import type { PrivateKeyJwk, PublicKeyJwk } from '../types';

export type PushTargetCredentialMap = Record<
  string,
  { publicKeyJwk: PublicKeyJwk; privateKeyJwk: PrivateKeyJwk }
>;

const NOTIF_ENABLED_KEY = 'selo_notifications_enabled_v1';
const BLIND_PUSH_ENABLED_KEY = 'selo_blind_push_enabled_v1';

export type SeloNotificationPermission = NotificationPermission | 'unsupported';

interface SeloAndroidNativeBridge {
  isAvailable: () => boolean;
  getNotificationPermission: () => string;
  requestNotificationPermission: () => void;
  showBlindNotification: (title: string, body: string) => void;
  resetPendingBadge: () => void;
  syncBlindConfig: (serverUrl: string, targetsJson: string, enabled: boolean) => void;
  syncRevokedFilterConfig?: (revokedIdsJson: string, identitiesJson: string) => void;
  setBlindPollToken?: (token: string) => void;
  consumePollTokenInvalidFlag?: () => boolean;
  getFcmToken?: () => string;
  setFcmAutoInitEnabled?: (enabled: boolean) => void;
  setVoiceCallAudioMode?: (active: boolean) => void;
  setVoiceCallSpeakerphone?: (enabled: boolean) => void;
  reassertVoiceCallAudioRouting?: () => void;
  hasRecordAudioPermission?: () => boolean;
  requestRecordAudioPermission?: () => void;
  hasCameraAndAudioPermission?: () => boolean;
  requestCameraAndAudioPermission?: () => void;
  isNativeVoiceEngineAvailable?: () => boolean;
  startNativeVoiceCall?: (
    callId: string,
    isOfferer: boolean,
    remoteOfferSdp: string,
    iceServersJson: string
  ) => boolean;
  handleNativeVoiceCallAnswer?: (callId: string, answerSdp: string) => void;
  addNativeVoiceCallIceCandidate?: (
    callId: string,
    sdpMid: string,
    sdpMLineIndex: number,
    candidateSdp: string
  ) => void;
  setNativeVoiceCallMuted?: (muted: boolean) => void;
  endNativeVoiceCall?: (callId: string) => void;
}

export type NativeVoiceCallEvent =
  | { type: 'offer'; callId: string; sdp: string }
  | { type: 'answer'; callId: string; sdp: string }
  | {
      type: 'ice';
      callId: string;
      candidate: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null };
    }
  | { type: 'connected'; callId: string }
  | { type: 'failed'; callId: string; reason?: string };

function getNativeAndroidBridge(): SeloAndroidNativeBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { SeloAndroid?: SeloAndroidNativeBridge }).SeloAndroid;
  if (!candidate) return null;
  try {
    return typeof candidate.isAvailable === 'function' && candidate.isAvailable() ? candidate : null;
  } catch {
    return null;
  }
}

export function hasNativeAndroidNotifications(): boolean {
  return getNativeAndroidBridge() !== null;
}

export function resetNativePendingBadge(): void {
  try {
    getNativeAndroidBridge()?.resetPendingBadge();
  } catch {
    // Ignore native bridge error
  }
}

export function consumeNativePollTokenInvalid(): boolean {
  try {
    return Boolean(getNativeAndroidBridge()?.consumePollTokenInvalidFlag?.());
  } catch {
    return false;
  }
}

export interface RevokedFilterIdentityEntry {
  routingIds: string[];
  privateKeyJwk: PrivateKeyJwk;
  pqSecretKeyB64?: string;
}

export function syncNativeRevokedFilterConfig(
  revokedPeerIds: string[],
  identities: RevokedFilterIdentityEntry[]
): void {
  try {
    const bridge = getNativeAndroidBridge();
    if (!bridge || typeof bridge.syncRevokedFilterConfig !== 'function') return;
    const cleanRevoked = Array.from(
      new Set(revokedPeerIds.filter((id) => typeof id === 'string' && id.trim().length > 0))
    ).slice(-200);
    const cleanIdentities = identities
      .filter((entry) => entry && entry.privateKeyJwk && Array.isArray(entry.routingIds) && entry.routingIds.length > 0)
      .slice(0, 120)
      .map((entry) => ({
        routingIds: Array.from(new Set(entry.routingIds.filter((id) => typeof id === 'string' && id.trim().length > 0))).slice(0, 8),
        d: entry.privateKeyJwk.d,
        x: entry.privateKeyJwk.x,
        y: entry.privateKeyJwk.y,
        ...(typeof entry.pqSecretKeyB64 === 'string' && entry.pqSecretKeyB64.length > 0
          ? { pqSk: entry.pqSecretKeyB64 }
          : {}),
      }));
    bridge.syncRevokedFilterConfig(JSON.stringify(cleanRevoked), JSON.stringify(cleanIdentities));
  } catch {
    // Ignore if running on older APK without revoked filter bridge
  }
}

export function setNativeVoiceCallAudioMode(active: boolean): void {
  try {
    getNativeAndroidBridge()?.setVoiceCallAudioMode?.(active);
  } catch {
    // Ignore native bridge error
  }
}

export function setNativeVoiceCallSpeakerphone(enabled: boolean): void {
  try {
    getNativeAndroidBridge()?.setVoiceCallSpeakerphone?.(enabled);
  } catch {
    // Ignore native bridge error
  }
}

export function reassertNativeVoiceCallAudioRouting(): void {
  try {
    getNativeAndroidBridge()?.reassertVoiceCallAudioRouting?.();
  } catch {
    // Ignore native bridge error
  }
}

export function hasNativeVoiceEngine(): boolean {
  try {
    const bridge = getNativeAndroidBridge();
    return Boolean(bridge?.isNativeVoiceEngineAvailable?.());
  } catch {
    return false;
  }
}

export function ensureNativeRecordAudioPermission(): Promise<boolean> {
  const bridge = getNativeAndroidBridge();
  if (!bridge || typeof bridge.hasRecordAudioPermission !== 'function') {
    return Promise.resolve(false);
  }
  try {
    if (bridge.hasRecordAudioPermission()) {
      return Promise.resolve(true);
    }
  } catch {
    return Promise.resolve(false);
  }
  if (typeof bridge.requestRecordAudioPermission !== 'function') {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (granted: boolean) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('selo:native-audio-perm', onResult);
      window.clearTimeout(timer);
      resolve(granted);
    };
    const onResult = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      finish(detail === 'granted');
    };
    const timer = window.setTimeout(() => finish(false), 30_000);
    window.addEventListener('selo:native-audio-perm', onResult);
    try {
      bridge.requestRecordAudioPermission?.();
    } catch {
      finish(false);
    }
  });
}

export function ensureNativeCameraAndAudioPermission(): Promise<boolean> {
  const bridge = getNativeAndroidBridge();
  if (!bridge || typeof bridge.hasCameraAndAudioPermission !== 'function') {
    return Promise.resolve(true);
  }
  try {
    if (bridge.hasCameraAndAudioPermission()) {
      return Promise.resolve(true);
    }
  } catch {
    return Promise.resolve(true);
  }
  if (typeof bridge.requestCameraAndAudioPermission !== 'function') {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (granted: boolean) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('selo:native-camera-audio-perm', onResult);
      window.clearTimeout(timer);
      resolve(granted);
    };
    const onResult = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      finish(detail === 'granted');
    };
    const timer = window.setTimeout(() => finish(false), 30_000);
    window.addEventListener('selo:native-camera-audio-perm', onResult);
    try {
      bridge.requestCameraAndAudioPermission?.();
    } catch {
      finish(false);
    }
  });
}

export function startNativeVoiceCall(
  callId: string,
  isOfferer: boolean,
  remoteOfferSdp: string,
  iceServers: RTCIceServer[]
): boolean {
  try {
    const bridge = getNativeAndroidBridge();
    if (!bridge?.startNativeVoiceCall) return false;
    return bridge.startNativeVoiceCall(callId, isOfferer, remoteOfferSdp || '', JSON.stringify(iceServers || []));
  } catch {
    return false;
  }
}

export function handleNativeVoiceCallAnswer(callId: string, answerSdp: string): void {
  try {
    getNativeAndroidBridge()?.handleNativeVoiceCallAnswer?.(callId, answerSdp);
  } catch {
    // Ignore native bridge error
  }
}

export function addNativeVoiceCallIceCandidate(
  callId: string,
  candidate: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null }
): void {
  try {
    getNativeAndroidBridge()?.addNativeVoiceCallIceCandidate?.(
      callId,
      candidate.sdpMid ?? '0',
      typeof candidate.sdpMLineIndex === 'number' ? candidate.sdpMLineIndex : 0,
      candidate.candidate
    );
  } catch {
    // Ignore native bridge error
  }
}

export function setNativeVoiceCallMuted(muted: boolean): void {
  try {
    getNativeAndroidBridge()?.setNativeVoiceCallMuted?.(muted);
  } catch {
    // Ignore native bridge error
  }
}

export function endNativeVoiceCall(callId: string): void {
  try {
    getNativeAndroidBridge()?.endNativeVoiceCall?.(callId);
  } catch {
    // Ignore native bridge error
  }
}

export function isNotificationSupported(): boolean {
  if (getNativeAndroidBridge()) return true;
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return (
    /iphone|ipad|ipod/i.test(ua) ||
    (/macintosh/i.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1)
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isBlindPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (getNativeAndroidBridge()) return true;
  if (!window.isSecureContext || isRunningInIframe()) return false;
  if (!isNotificationSupported() || !('serviceWorker' in navigator)) return false;
  return (
    'PushManager' in window ||
    (typeof ServiceWorkerRegistration !== 'undefined' &&
      'pushManager' in ServiceWorkerRegistration.prototype)
  );
}

export function getBlindPushDiagnosticHint(): string {
  if (typeof window === 'undefined') {
    return 'Indisponível neste ambiente.';
  }
  if (getNativeAndroidBridge()) {
    return 'Toque em Ativar para permitir notificações do Selo no seu Android.';
  }
  if (isRunningInIframe()) {
    return 'Na janela de pré-visualização incorporada, o navegador bloqueia notificações Push. Abra o Selo em uma nova aba ou pelo app instalado.';
  }
  if (!window.isSecureContext) {
    return 'Alertas em segundo plano exigem conexão HTTPS segura.';
  }
  if (isIosDevice() && !isStandalonePwa()) {
    return 'No iPhone/iPad, abra no Safari, toque em Compartilhar → Adicionar à Tela de Início e depois abra o Selo pelo ícone instalado.';
  }
  if (isIosDevice() && isStandalonePwa()) {
    return 'No iPhone, o Push exige iOS 16.4 ou superior, adicionado à Tela de Início pelo Safari (e sem Modo de Isolamento ativado).';
  }
  if (!('serviceWorker' in navigator)) {
    return 'Service Worker desativado neste modo (saia da aba anônima ou use Chrome/Safari padrão).';
  }
  return 'Este navegador não libera Web Push (use Chrome, Edge ou Safari instalado na Tela de Início, fora da guia anônima).';
}

export function getNotificationPermission(): SeloNotificationPermission {
  const nativeBridge = getNativeAndroidBridge();
  if (nativeBridge) {
    try {
      const status = nativeBridge.getNotificationPermission();
      if (status === 'granted' || status === 'denied' || status === 'default') {
        return status;
      }
      return 'default';
    } catch {
      return 'default';
    }
  }
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function loadNotificationsEnabled(): boolean {
  try {
    return localStorage.getItem(NOTIF_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveNotificationsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(NOTIF_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage restriction
  }
}

export function loadBlindPushEnabled(): boolean {
  try {
    return localStorage.getItem(BLIND_PUSH_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveBlindPushEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(BLIND_PUSH_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage restriction
  }
}

export async function requestSeloNotificationPermission(): Promise<SeloNotificationPermission> {
  const nativeBridge = getNativeAndroidBridge();
  if (nativeBridge) {
    const current = getNotificationPermission();
    if (current === 'granted') return 'granted';

    return await new Promise<SeloNotificationPermission>((resolve) => {
      let settled = false;
      const finish = (status: SeloNotificationPermission) => {
        if (settled) return;
        settled = true;
        window.removeEventListener('selo:native-notif-perm', onPermEvent as EventListener);
        window.clearTimeout(timer);
        resolve(status);
      };

      const onPermEvent = (ev: CustomEvent<string>) => {
        const next = ev?.detail === 'granted' ? 'granted' : 'denied';
        finish(next);
      };

      const timer = window.setTimeout(() => {
        finish(getNotificationPermission());
      }, 15_000);

      window.addEventListener('selo:native-notif-perm', onPermEvent as EventListener);
      try {
        nativeBridge.requestNotificationPermission();
      } catch {
        finish('denied');
      }
    });
  }

  if (!isNotificationSupported()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  const result = await Notification.requestPermission();
  return result;
}

export async function showSeloNotification(options: {
  title: string;
  body: string;
  tag?: string;
}): Promise<boolean> {
  const nativeBridge = getNativeAndroidBridge();
  if (nativeBridge) {
    if (getNotificationPermission() !== 'granted') return false;
    try {
      nativeBridge.showBlindNotification(options.title, options.body);
      return true;
    } catch {
      return false;
    }
  }

  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  const payload: NotificationOptions = {
    body: options.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: options.tag || 'selo-message',
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(options.title, payload);
        return true;
      }
    }
  } catch {
    // Fallback to direct Notification constructor below
  }

  try {
    const n = new Notification(options.title, payload);
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getReadyServiceWorker(timeoutMs = 5000): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing?.active) return existing;
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
    ]);
  } catch {
    return null;
  }
}

async function fetchVapidPublicKey(): Promise<string> {
  const res = await fetch(buildApiUrl('/api/push/vapid-public-key'), {
    cache: 'no-store',
    signal: AbortSignal.timeout(3500),
  });
  if (!res.ok) {
    throw new Error('Não foi possível obter a chave pública Push do servidor.');
  }
  const data = (await res.json()) as { publicKey?: string };
  if (!data.publicKey || typeof data.publicKey !== 'string') {
    throw new Error('Chave pública Push ausente.');
  }
  return data.publicKey;
}

async function buildPushTargetProofs(
  targets: string[],
  targetCredentials?: PushTargetCredentialMap
): Promise<{
  nonce?: string;
  targetProofs?: Record<string, { publicKeyJwk: PublicKeyJwk; proof: string }>;
}> {
  const seloTargets = targets.filter((t) => t.startsWith('selo_') && Boolean(targetCredentials?.[t]));
  if (seloTargets.length === 0 || !targetCredentials) return {};

  const chRes = await fetch(buildApiUrl('/api/auth/challenge'), {
    cache: 'no-store',
    signal: AbortSignal.timeout(3500),
  });
  const chData = (await chRes.json().catch(() => ({}))) as {
    ok?: boolean;
    nonce?: string;
    serverPublicKeyJwk?: PublicKeyJwk;
  };
  if (!chRes.ok || !chData.ok || !chData.nonce || !chData.serverPublicKeyJwk) {
    throw new Error('Não foi possível autenticar os identificadores de entrega.');
  }

  const targetProofs: Record<string, { publicKeyJwk: PublicKeyJwk; proof: string }> = {};
  await Promise.all(
    seloTargets.map(async (id) => {
      const cred = targetCredentials[id];
      if (!cred) return;
      const proof = await computeRelayAuthProof(
        cred.privateKeyJwk,
        chData.serverPublicKeyJwk!,
        chData.nonce!,
        id
      );
      targetProofs[id] = { publicKeyJwk: cred.publicKeyJwk, proof };
    })
  );

  return { nonce: chData.nonce, targetProofs };
}

async function syncNativePollToken(
  nativeBridge: SeloAndroidNativeBridge,
  targets: string[],
  targetCredentials?: PushTargetCredentialMap
): Promise<void> {
  if (typeof nativeBridge.setBlindPollToken !== 'function') return;
  const slicedTargets = targets.slice(0, 200);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, attempt * 1200));
    }
    try {
      const proofPayload = await buildPushTargetProofs(slicedTargets, targetCredentials);
      if (!proofPayload.nonce) return;
      const res = await fetch(buildApiUrl('/api/relay/poll-token'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targets: slicedTargets,
          ...proofPayload,
        }),
        signal: AbortSignal.timeout(3500),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; pollToken?: string };
      if (res.ok && data.ok && typeof data.pollToken === 'string') {
        nativeBridge.setBlindPollToken(data.pollToken);
        return;
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 403 && res.status !== 429) {
        return;
      }
    } catch {
      // Retry on transient network failure
    }
  }
}

let lastSyncedFcmSignature = '';
let lastFcmRegisterAt = 0;
let fcmSyncRunId = 0;

async function syncNativeFcmToken(
  nativeBridge: SeloAndroidNativeBridge,
  targets: string[],
  targetCredentials?: PushTargetCredentialMap,
  force = false
): Promise<void> {
  if (typeof nativeBridge.getFcmToken !== 'function') return;
  const runId = ++fcmSyncRunId;
  const slicedTargets = targets.slice(0, 200);
  const baseUrl = getConfiguredServerBaseUrl();

  try {
    nativeBridge.setFcmAutoInitEnabled?.(true);
    const waitDelays = [0, 700, 1500, 3000, 5000];
    let token = '';
    for (const delay of waitDelays) {
      if (runId !== fcmSyncRunId) return;
      if (delay > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, delay));
        if (runId !== fcmSyncRunId) return;
      }
      token = (nativeBridge.getFcmToken() || '').trim();
      if (token.length >= 32 && token.length <= 4096) break;
      token = '';
    }
    if (!token) return;

    const sig = `${baseUrl}|${token}|${slicedTargets.join(',')}`;
    const staleRegistration = Date.now() - lastFcmRegisterAt > 5 * 60_000;
    if (!force && !staleRegistration && sig === lastSyncedFcmSignature) return;

    for (let attempt = 0; attempt < 3; attempt++) {
      if (runId !== fcmSyncRunId) return;
      if (attempt > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, attempt * 1500));
        if (runId !== fcmSyncRunId) return;
      }
      try {
        const proofPayload = await buildPushTargetProofs(slicedTargets, targetCredentials);
        const res = await fetch(buildApiUrl('/api/push/fcm/register'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token,
            targets: slicedTargets,
            ...proofPayload,
          }),
          signal: AbortSignal.timeout(3500),
        });
        if (res.ok) {
          lastSyncedFcmSignature = sig;
          lastFcmRegisterAt = Date.now();
          return;
        }
        if (res.status >= 400 && res.status < 500 && res.status !== 403 && res.status !== 429) {
          return;
        }
      } catch {
        // Retry on transient network failure
      }
    }
  } catch {
    // Silent retry next sync or selo:fcm-token event
  }
}

export async function enableAndSyncBlindPush(
  targets: string[],
  targetCredentials?: PushTargetCredentialMap
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const nativeBridge = getNativeAndroidBridge();
  if (nativeBridge) {
    if (targets.length === 0) {
      return {
        ok: false,
        reason: 'Crie sua identidade local antes de ativar os alertas em segundo plano.',
      };
    }

    const perm = await requestSeloNotificationPermission();
    if (perm !== 'granted') {
      return {
        ok: false,
        reason: 'Permissão de notificações não concedida no Android. Libere nas Configurações do aparelho.',
      };
    }

    try {
      const baseUrl = getConfiguredServerBaseUrl();
      const sliced = targets.slice(0, 200);
      nativeBridge.syncBlindConfig(baseUrl, JSON.stringify(sliced), true);
      void syncNativePollToken(nativeBridge, sliced, targetCredentials);
      void syncNativeFcmToken(nativeBridge, sliced, targetCredentials);
      saveBlindPushEnabled(true);
      return { ok: true };
    } catch {
      return {
        ok: false,
        reason: 'Não foi possível iniciar o serviço de alertas do Selo no Android.',
      };
    }
  }

  if (isIosDevice() && !isStandalonePwa()) {
    return {
      ok: false,
      reason: getBlindPushDiagnosticHint(),
    };
  }

  if (!isBlindPushSupported()) {
    return {
      ok: false,
      reason: getBlindPushDiagnosticHint(),
    };
  }

  if (targets.length === 0) {
    return {
      ok: false,
      reason: 'Crie sua identidade local antes de ativar o Push em segundo plano.',
    };
  }

  const perm = await requestSeloNotificationPermission();
  if (perm !== 'granted') {
    return {
      ok: false,
      reason: 'Permissão de notificações não concedida no navegador.',
    };
  }

  const reg = await getReadyServiceWorker();
  if (!reg || !('pushManager' in reg)) {
    return {
      ok: false,
      reason: 'Service Worker ainda está iniciando. Recarregue a página e tente novamente.',
    };
  }

  try {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const publicKey = await fetchVapidPublicKey();
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const proofPayload = await buildPushTargetProofs(targets.slice(0, 200), targetCredentials);
    const res = await fetch(buildApiUrl('/api/push/subscribe'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: sub.toJSON(),
        targets: targets.slice(0, 200),
        ...proofPayload,
      }),
      signal: AbortSignal.timeout(3500),
    });

    if (!res.ok) {
      throw new Error('Falha ao registrar caixas de entrega para Push Cego.');
    }

    saveBlindPushEnabled(true);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason:
        err instanceof Error
          ? err.message
          : 'Não foi possível ativar notificações em segundo plano.',
    };
  }
}

export async function syncBlindPushTargets(
  targets: string[],
  targetCredentials?: PushTargetCredentialMap
): Promise<void> {
  if (!loadBlindPushEnabled()) return;
  if (targets.length === 0) return;

  const nativeBridge = getNativeAndroidBridge();
  if (nativeBridge) {
    if (getNotificationPermission() !== 'granted') return;
    try {
      const sliced = targets.slice(0, 200);
      nativeBridge.syncBlindConfig(
        getConfiguredServerBaseUrl(),
        JSON.stringify(sliced),
        true
      );
      nativeBridge.consumePollTokenInvalidFlag?.();
      void syncNativePollToken(nativeBridge, sliced, targetCredentials);
      void syncNativeFcmToken(nativeBridge, sliced, targetCredentials);
    } catch {
      // Ignore native bridge error
    }
    return;
  }

  if (!isBlindPushSupported() || Notification.permission !== 'granted') return;

  try {
    const reg = await getReadyServiceWorker(3000);
    if (!reg || !('pushManager' in reg)) return;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const publicKey = await fetchVapidPublicKey();
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const proofPayload = await buildPushTargetProofs(targets.slice(0, 200), targetCredentials);
    await fetch(buildApiUrl('/api/push/subscribe'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: sub.toJSON(),
        targets: targets.slice(0, 200),
        ...proofPayload,
      }),
      signal: AbortSignal.timeout(3500),
    });
  } catch {
    // Silent background retry next cycle
  }
}

export async function disableBlindPush(): Promise<void> {
  saveBlindPushEnabled(false);
  lastSyncedFcmSignature = '';
  lastFcmRegisterAt = 0;
  fcmSyncRunId += 1;

  const nativeBridge = getNativeAndroidBridge();
  if (nativeBridge) {
    try {
      const token = nativeBridge.getFcmToken?.().trim() || '';
      nativeBridge.setFcmAutoInitEnabled?.(false);
      nativeBridge.syncBlindConfig(getConfiguredServerBaseUrl(), '[]', false);
      nativeBridge.syncRevokedFilterConfig?.('[]', '[]');
      if (token.length >= 32 && token.length <= 4096) {
        await fetch(buildApiUrl('/api/push/fcm/unregister'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        }).catch(() => {});
      }
    } catch {
      // Ignore native bridge error
    }
    return;
  }

  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || !('pushManager' in reg)) return;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;

    await fetch(buildApiUrl('/api/push/unsubscribe'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    }).catch(() => {});

    await sub.unsubscribe().catch(() => {});
  } catch {
    // Ignore errors when cleaning up push subscription
  }
}
