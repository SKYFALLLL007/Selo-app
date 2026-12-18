import { computeRelayAuthProof } from './crypto';
import { buildApiUrl, isRelayServerAvailable } from './serverEndpoint';
import type { PrivateKeyJwk, PublicKeyJwk } from '../types';

export interface NameCheckResult {
  available: boolean;
  displayName: string;
  suggestion?: string;
  reason?: string;
  offline?: boolean;
}

export async function checkUniqueNameAvailability(
  rawName: string,
  peerId?: string
): Promise<NameCheckResult> {
  const clean = rawName.trim().slice(0, 32);
  if (clean.length < 2) {
    return {
      available: false,
      displayName: clean,
      reason: 'Digite pelo menos 2 caracteres.',
    };
  }
  if (!isRelayServerAvailable() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { available: true, displayName: clean, offline: true };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const params = new URLSearchParams({ name: clean });
    if (peerId) params.set('peerId', peerId);

    const res = await fetch(buildApiUrl(`/api/names/check?${params.toString()}`), {
      cache: 'no-store',
      signal: controller.signal,
    }).finally(() => window.clearTimeout(timer));

    if (!res.ok) {
      return { available: true, displayName: clean, offline: true };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      available?: boolean;
      displayName?: string;
      suggestion?: string;
      reason?: string;
    };
    return {
      available: data.available !== false,
      displayName: data.displayName || clean,
      suggestion: data.suggestion,
      reason: data.reason,
    };
  } catch {
    return { available: true, displayName: clean, offline: true };
  }
}

export async function registerUniqueNameOnServer(params: {
  peerId: string;
  displayName: string;
  publicKeyJwk: PublicKeyJwk;
  privateKeyJwk: PrivateKeyJwk;
}): Promise<
  | { ok: true; displayName: string; offline?: boolean }
  | { ok: false; error: string; suggestion?: string; networkUnavailable?: boolean }
> {
  const clean = params.displayName.trim().slice(0, 32);
  if (clean.length < 2) {
    return { ok: false, error: 'Digite um nome com pelo menos 2 caracteres.' };
  }
  if (!isRelayServerAvailable() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { ok: true, displayName: clean, offline: true };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);

    const chRes = await fetch(buildApiUrl('/api/auth/challenge'), {
      cache: 'no-store',
      signal: controller.signal,
    });
    const chData = (await chRes.json().catch(() => ({}))) as {
      ok?: boolean;
      nonce?: string;
      serverPublicKeyJwk?: PublicKeyJwk;
    };
    if (!chRes.ok || !chData.ok || !chData.nonce || !chData.serverPublicKeyJwk) {
      window.clearTimeout(timer);
      return {
        ok: false,
        error: 'Não foi possível validar o desafio de segurança no servidor agora.',
        networkUnavailable: true,
      };
    }

    const authProof = await computeRelayAuthProof(
      params.privateKeyJwk,
      chData.serverPublicKeyJwk,
      chData.nonce,
      params.peerId
    );

    const res = await fetch(buildApiUrl('/api/names/register'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        peerId: params.peerId,
        displayName: clean,
        publicKeyJwk: params.publicKeyJwk,
        nonce: chData.nonce,
        authProof,
      }),
      signal: controller.signal,
    }).finally(() => window.clearTimeout(timer));

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      displayName?: string;
      error?: string;
      suggestion?: string;
    };

    if (res.status === 409 || res.status === 400 || res.status === 403) {
      return {
        ok: false,
        error: data.error || `O nome "${clean}" já está registrado no servidor.`,
        suggestion: data.suggestion,
      };
    }

    if (!res.ok || !data.ok) {
      return {
        ok: false,
        error: 'Não foi possível validar o nome no servidor agora.',
        networkUnavailable: true,
      };
    }

    return { ok: true, displayName: data.displayName || clean };
  } catch {
    return {
      ok: false,
      error: 'Servidor indisponível no momento.',
      networkUnavailable: true,
    };
  }
}
