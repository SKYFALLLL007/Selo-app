import { useCallback, useEffect, useRef, useState } from 'react';
import { computeRelayAuthProof, isValidPublicKeyJwk } from '../lib/crypto';
import { seloSentinelAI } from '../lib/seloSentinelAI';
import { seloMotorTelemetry } from '../lib/seloMotorTelemetry';
import {
  buildRelayWsUrl,
  isNativeCapacitorRuntime,
  isRelayServerAvailable,
  SERVER_ENDPOINT_CHANGED_EVENT,
} from '../lib/serverEndpoint';
import type {
  CallSignalKind,
  DirectoryPeer,
  IncomingCallSignal,
  NearbyPeer,
  PrivateKeyJwk,
  PublicKeyJwk,
  UserIdentity,
} from '../types';

export type RelayConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface IncomingRelayMessage {
  id: string;
  fromPeerId: string;
  fromName: string;
  fromPublicKeyJwk: PublicKeyJwk;
  ciphertext: string;
  iv: string;
  timestamp: number;
}

export interface IncomingSealedRelayMessage {
  id: string;
  toTargetId: string;
  sealedEnvelope: string;
  timestamp: number;
}

export interface IncomingRelayRequest {
  type: 'relay:request' | 'relay:accept';
  fromPeerId: string;
  fromName: string;
  fromPublicKeyJwk: PublicKeyJwk;
  timestamp: number;
}

export interface IncomingLivePulse {
  id: string;
  toTargetId: string;
  envelope: string;
  timestamp: number;
}

export interface MailboxAuthCredential {
  publicKeyJwk: PublicKeyJwk;
  privateKeyJwk: PrivateKeyJwk;
}

interface UseLocalRelayOptions {
  identity: UserIdentity | null;
  discoverable: boolean;
  searchable: boolean;
  presenceVisible?: boolean;
  watchedPeerIds: string[];
  mailboxIds?: string[];
  mailboxCredentials?: Record<string, MailboxAuthCredential>;
  onIncomingMessage: (msg: IncomingRelayMessage) => void;
  onIncomingSealedMessage?: (msg: IncomingSealedRelayMessage) => void;
  onIncomingLivePulse?: (pulse: IncomingLivePulse) => void;
  onIncomingHandshake: (req: IncomingRelayRequest) => void;
  onDeliveryAck: (messageId: string, status: 'delivered' | 'queued' | 'peer_offline') => void;
  onIncomingCallSignal?: (signal: IncomingCallSignal) => void;
  onNameRejected?: (info: { requestedName: string; suggestedName: string; message: string }) => void;
}

export function useLocalRelay({
  identity,
  discoverable,
  searchable,
  presenceVisible = true,
  watchedPeerIds,
  mailboxIds = [],
  mailboxCredentials = {},
  onIncomingMessage,
  onIncomingSealedMessage,
  onIncomingLivePulse,
  onIncomingHandshake,
  onDeliveryAck,
  onIncomingCallSignal,
  onNameRejected,
}: UseLocalRelayOptions) {
  const [connectionState, setConnectionState] = useState<RelayConnectionState>('disconnected');
  const [nearbyPeers, setNearbyPeers] = useState<NearbyPeer[]>([]);
  const [onlinePeers, setOnlinePeers] = useState<Record<string, boolean>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const anonWsRef = useRef<WebSocket | null>(null);
  const anonReadyRef = useRef<boolean>(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const anonReconnectTimerRef = useRef<number | null>(null);
  const pongTimerRef = useRef<number | null>(null);
  const anonPongTimerRef = useRef<number | null>(null);
  const bgCloseTimerRef = useRef<number | null>(null);
  const searchResolversRef = useRef<Map<string, (results: DirectoryPeer[]) => void>>(new Map());
  const identityRef = useRef(identity);
  const discoverableRef = useRef(discoverable);
  const searchableRef = useRef(searchable);
  const presenceVisibleRef = useRef(presenceVisible);
  const watchedPeerIdsRef = useRef(watchedPeerIds);
  const mailboxIdsRef = useRef(mailboxIds);
  const mailboxCredentialsRef = useRef(mailboxCredentials);
  const challengeRef = useRef<{ nonce: string; serverPublicKeyJwk: PublicKeyJwk } | null>(null);
  const registeredSocketRef = useRef<WebSocket | null>(null);
  const callbacksRef = useRef({
    onIncomingMessage,
    onIncomingSealedMessage,
    onIncomingLivePulse,
    onIncomingHandshake,
    onDeliveryAck,
    onIncomingCallSignal,
    onNameRejected,
  });

  identityRef.current = identity;
  discoverableRef.current = discoverable;
  searchableRef.current = searchable;
  presenceVisibleRef.current = presenceVisible;
  watchedPeerIdsRef.current = watchedPeerIds;
  mailboxIdsRef.current = mailboxIds;
  mailboxCredentialsRef.current = mailboxCredentials;
  callbacksRef.current = {
    onIncomingMessage,
    onIncomingSealedMessage,
    onIncomingLivePulse,
    onIncomingHandshake,
    onDeliveryAck,
    onIncomingCallSignal,
    onNameRejected,
  };

  const buildAuthenticatedMailboxPayload = useCallback(
    async (
      boxes: string[],
      challenge: { nonce: string; serverPublicKeyJwk: PublicKeyJwk } | null
    ) => {
      const creds = mailboxCredentialsRef.current;
      const proofs: Record<string, { publicKeyJwk: PublicKeyJwk; proof: string }> = {};
      if (challenge) {
        await Promise.all(
          boxes
            .filter((id) => id.startsWith('selo_') && Boolean(creds[id]))
            .map(async (id) => {
              const cred = creds[id];
              try {
                const proof = await computeRelayAuthProof(
                  cred.privateKeyJwk,
                  challenge.serverPublicKeyJwk,
                  challenge.nonce,
                  id
                );
                proofs[id] = { publicKeyJwk: cred.publicKeyJwk, proof };
              } catch {
                // Skip invalid credential
              }
            })
        );
      }
      return {
        type: 'peer:mailboxes',
        mailboxIds: boxes,
        mailboxProofs: proofs,
      };
    },
    []
  );

  const isNativeHiddenWithoutCall = () =>
    isNativeCapacitorRuntime() &&
    typeof document !== 'undefined' &&
    document.visibilityState === 'hidden' &&
    !(window as unknown as { __seloActiveVoiceCall?: boolean }).__seloActiveVoiceCall;

  // Anonymous unregistered WebSocket dedicated exclusively to sending Sealed Sender packets
  const connectAnonSender = useCallback(() => {
    if (!identityRef.current) return;
    if (!isRelayServerAvailable()) return;
    if (isNativeHiddenWithoutCall()) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (
      anonWsRef.current &&
      (anonWsRef.current.readyState === WebSocket.OPEN ||
        anonWsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const wsUrl = buildRelayWsUrl();

    let anonSocket: WebSocket;
    try {
      anonSocket = new WebSocket(wsUrl);
    } catch {
      return;
    }
    anonWsRef.current = anonSocket;
    anonReadyRef.current = false;

    anonSocket.onmessage = (event) => {
      if (anonPongTimerRef.current) {
        window.clearTimeout(anonPongTimerRef.current);
        anonPongTimerRef.current = null;
      }
      if (anonWsRef.current === anonSocket) {
        anonReadyRef.current = true;
      }
      try {
        const data = JSON.parse(event.data) as Record<string, unknown>;
        if (data.type === 'relay:ack' && typeof data.messageId === 'string') {
          const st =
            data.status === 'delivered'
              ? 'delivered'
              : data.status === 'queued'
              ? 'queued'
              : 'peer_offline';
          callbacksRef.current.onDeliveryAck(data.messageId, st);
        }
      } catch {
        // Ignore malformed packets
      }
    };

    anonSocket.onclose = () => {
      if (anonPongTimerRef.current) {
        window.clearTimeout(anonPongTimerRef.current);
        anonPongTimerRef.current = null;
      }
      if (anonWsRef.current === anonSocket) {
        anonWsRef.current = null;
        anonReadyRef.current = false;
      }
      if (anonReconnectTimerRef.current) window.clearTimeout(anonReconnectTimerRef.current);
      if (!isNativeHiddenWithoutCall()) {
        anonReconnectTimerRef.current = window.setTimeout(() => {
          if (identityRef.current && !isNativeHiddenWithoutCall()) connectAnonSender();
        }, 1800);
      }
    };

    anonSocket.onerror = () => {
      anonSocket.close();
    };
  }, []);

  const connect = useCallback(() => {
    const id = identityRef.current;
    if (!id) return;
    if (isNativeHiddenWithoutCall()) return;
    if (!isRelayServerAvailable() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setConnectionState('disconnected');
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (!isNativeHiddenWithoutCall()) {
        reconnectTimerRef.current = window.setTimeout(() => {
          if (identityRef.current && !isNativeHiddenWithoutCall()) {
            connect();
          }
        }, 2500);
      }
      return;
    }

    connectAnonSender();

    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const wsUrl = buildRelayWsUrl();

    setConnectionState('connecting');
    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl);
    } catch {
      setConnectionState('disconnected');
      return;
    }

    wsRef.current = socket;
    challengeRef.current = null;
    registeredSocketRef.current = null;

    socket.onopen = () => {
      // Wait for relay:challenge from server to authenticate peer:register before entering 'connected'
    };

    socket.onmessage = (event) => {
      if (pongTimerRef.current) {
        window.clearTimeout(pongTimerRef.current);
        pongTimerRef.current = null;
      }
      try {
        const data = JSON.parse(event.data) as Record<string, unknown>;
        if (data.type !== 'relay:call' && !seloSentinelAI.recordInboundFrame('Relé WebSocket')) {
          return;
        }
        if (
          data.type === 'relay:challenge' &&
          typeof data.nonce === 'string' &&
          isValidPublicKeyJwk(data.serverPublicKeyJwk)
        ) {
          const challenge = {
            nonce: data.nonce,
            serverPublicKeyJwk: data.serverPublicKeyJwk,
          };
          challengeRef.current = challenge;
          const currentId = identityRef.current;
          if (currentId) {
            void computeRelayAuthProof(
              currentId.privateKeyJwk,
              challenge.serverPublicKeyJwk,
              challenge.nonce,
              currentId.peerId
            )
              .then((authProof) => {
                if (socket.readyState !== WebSocket.OPEN || wsRef.current !== socket) return;
                socket.send(
                  JSON.stringify({
                    type: 'peer:register',
                    peerId: currentId.peerId,
                    displayName: currentId.displayName,
                    publicKeyJwk: currentId.publicKeyJwk,
                    discoverable: discoverableRef.current,
                    searchable: searchableRef.current,
                    presenceVisible: presenceVisibleRef.current,
                    authProof,
                  })
                );
              })
              .catch(() => {
                socket.close();
              });
          }
        } else if (data.type === 'peer:registered') {
          if (wsRef.current === socket) {
            registeredSocketRef.current = socket;
            setConnectionState('connected');
            seloMotorTelemetry.emit({
              module: 'relay',
              trace: 'sentinel-relay',
              traceDirection: 'reverse',
              direction: 'in',
              label: 'Relé autenticado e conectado',
              status: 'active',
            });
            if (mailboxIdsRef.current.length > 0) {
              void buildAuthenticatedMailboxPayload(mailboxIdsRef.current, challengeRef.current).then(
                (payload) => {
                  if (socket.readyState === WebSocket.OPEN && wsRef.current === socket) {
                    socket.send(JSON.stringify(payload));
                  }
                }
              );
            }
            socket.send(
              JSON.stringify({
                type: 'peers:watch',
                peerIds: watchedPeerIdsRef.current,
              })
            );
          }
        } else if (data.type === 'peers:list' && Array.isArray(data.peers)) {
          setNearbyPeers(data.peers as NearbyPeer[]);
        } else if (data.type === 'peers:search_results' && typeof data.requestId === 'string') {
          const resolver = searchResolversRef.current.get(data.requestId);
          if (resolver) {
            searchResolversRef.current.delete(data.requestId);
            resolver(Array.isArray(data.results) ? (data.results as DirectoryPeer[]) : []);
          }
        } else if (data.type === 'peers:status' && data.statuses && typeof data.statuses === 'object') {
          const nextStatuses: Record<string, boolean> = {};
          for (const [k, v] of Object.entries(data.statuses as Record<string, unknown>)) {
            nextStatuses[k] = Boolean(v);
          }
          setOnlinePeers(nextStatuses);
        } else if (data.type === 'peer:presence' && typeof data.peerId === 'string') {
          setOnlinePeers((prev) => ({
            ...prev,
            [String(data.peerId)]: Boolean(data.online),
          }));
        } else if (data.type === 'relay:sealed') {
          if (typeof data.id === 'string' && socket.readyState === WebSocket.OPEN) {
            try {
              socket.send(JSON.stringify({ type: 'relay:recv-ack', id: data.id }));
            } catch {
              // Ignore ack send error
            }
          }
          seloMotorTelemetry.emit({
            module: 'relay',
            trace: 'sealed-relay',
            traceDirection: 'reverse',
            direction: 'in',
            label: 'Pacote selado recebido via túnel WS',
            bytes: typeof event.data === 'string' ? event.data.length : undefined,
            status: 'active',
          });
          callbacksRef.current.onIncomingSealedMessage?.({
            id: String(data.id),
            toTargetId: String(data.toTargetId || ''),
            sealedEnvelope: String(data.sealedEnvelope || ''),
            timestamp: Number(data.timestamp) || Date.now(),
          });
        } else if (data.type === 'relay:live-pulse') {
          seloMotorTelemetry.emit({
            module: 'relay',
            trace: 'core-stealth',
            traceDirection: 'reverse',
            direction: 'in',
            label: 'Pulso ao vivo recebido via túnel WS',
            bytes: typeof event.data === 'string' ? event.data.length : undefined,
            status: 'active',
          });
          callbacksRef.current.onIncomingLivePulse?.({
            id: String(data.id),
            toTargetId: String(data.toTargetId || ''),
            envelope: String(data.envelope || ''),
            timestamp: Number(data.timestamp) || Date.now(),
          });
        } else if (data.type === 'relay:message') {
          if (typeof data.id === 'string' && socket.readyState === WebSocket.OPEN) {
            try {
              socket.send(JSON.stringify({ type: 'relay:recv-ack', id: data.id }));
            } catch {
              // Ignore ack send error
            }
          }
          seloMotorTelemetry.emit({
            module: 'relay',
            trace: 'sealed-relay',
            traceDirection: 'reverse',
            direction: 'in',
            label: 'Mensagem cifrada recebida via relé',
            bytes: typeof event.data === 'string' ? event.data.length : undefined,
            status: 'active',
          });
          callbacksRef.current.onIncomingMessage({
            id: String(data.id),
            fromPeerId: String(data.fromPeerId),
            fromName: String(data.fromName || 'Contato'),
            fromPublicKeyJwk: data.fromPublicKeyJwk as PublicKeyJwk,
            ciphertext: String(data.ciphertext),
            iv: String(data.iv),
            timestamp: Number(data.timestamp) || Date.now(),
          });
        } else if (data.type === 'relay:request' || data.type === 'relay:accept') {
          callbacksRef.current.onIncomingHandshake({
            type: data.type,
            fromPeerId: String(data.fromPeerId),
            fromName: String(data.fromName || 'Contato'),
            fromPublicKeyJwk: data.fromPublicKeyJwk as PublicKeyJwk,
            timestamp: Number(data.timestamp) || Date.now(),
          });
        } else if (data.type === 'relay:ack' && typeof data.messageId === 'string') {
          const st =
            data.status === 'delivered'
              ? 'delivered'
              : data.status === 'queued'
              ? 'queued'
              : 'peer_offline';
          seloMotorTelemetry.emit({
            module: 'relay',
            trace: 'sealed-relay',
            traceDirection: 'reverse',
            direction: 'in',
            label:
              st === 'delivered'
                ? 'Confirmação de entrega recebida'
                : st === 'queued'
                ? 'Pacote guardado na fila segura'
                : 'Destinatário offline no momento',
            status: st === 'delivered' ? 'active' : 'ok',
          });
          callbacksRef.current.onDeliveryAck(data.messageId, st);
        } else if (data.type === 'relay:call') {
          callbacksRef.current.onIncomingCallSignal?.({
            callId: String(data.callId || ''),
            fromPeerId: String(data.fromPeerId || ''),
            fromName: String(data.fromName || 'Contato'),
            signalType: data.signalType as CallSignalKind,
            sdp: typeof data.sdp === 'string' ? data.sdp : undefined,
            candidate:
              data.candidate && typeof data.candidate === 'object'
                ? (data.candidate as IncomingCallSignal['candidate'])
                : undefined,
            audioData: typeof data.audioData === 'string' ? data.audioData : undefined,
            timestamp: Number(data.timestamp) || Date.now(),
          });
        } else if (data.type === 'peer:name_rejected') {
          callbacksRef.current.onNameRejected?.({
            requestedName: String(data.requestedName || ''),
            suggestedName: String(data.suggestedName || ''),
            message: String(data.message || 'Esse nome já está registrado no servidor.'),
          });
        }
      } catch {
        seloSentinelAI.recordThreat({
          type: 'ANOMALY_DETECTED',
          severity: 'medium',
          source: 'Entrada WebSocket',
          description: 'Quadro WebSocket malformado ou fora do protocolo Selo interceptado.',
          mitigationAction: 'Pacote descartado com segurança antes do processamento.',
          dedupeKey: 'ws-malformed',
          dedupeMs: 10_000,
        });
      }
    };

    socket.onclose = () => {
      if (pongTimerRef.current) {
        window.clearTimeout(pongTimerRef.current);
        pongTimerRef.current = null;
      }
      if (wsRef.current === socket) {
        wsRef.current = null;
        registeredSocketRef.current = null;
        challengeRef.current = null;
      }
      setConnectionState('disconnected');
      setNearbyPeers([]);
      setOnlinePeers({});
      for (const resolver of searchResolversRef.current.values()) {
        resolver([]);
      }
      searchResolversRef.current.clear();
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (!isNativeHiddenWithoutCall()) {
        reconnectTimerRef.current = window.setTimeout(() => {
          if (identityRef.current && !isNativeHiddenWithoutCall()) connect();
        }, 1200);
      }
    };

    socket.onerror = () => {
      socket.close();
    };
  }, [buildAuthenticatedMailboxPayload, connectAnonSender]);

  useEffect(() => {
    if (!identity) {
      wsRef.current?.close();
      anonWsRef.current?.close();
      return;
    }
    connect();

    const verifyOrReconnect = () => {
      if (isNativeHiddenWithoutCall()) return;
      if (bgCloseTimerRef.current) {
        window.clearTimeout(bgCloseTimerRef.current);
        bgCloseTimerRef.current = null;
      }
      const socket = wsRef.current;
      if (!socket || socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) {
        connect();
        return;
      }
      if (socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(JSON.stringify({ type: 'ping' }));
          if (pongTimerRef.current) window.clearTimeout(pongTimerRef.current);
          pongTimerRef.current = window.setTimeout(() => {
            pongTimerRef.current = null;
            if (wsRef.current === socket) {
              socket.close();
              wsRef.current = null;
              setConnectionState('disconnected');
              connect();
            }
          }, 3500);
        } catch {
          socket.close();
          wsRef.current = null;
          connect();
        }
      }
      const anonSocket = anonWsRef.current;
      if (!anonSocket || anonSocket.readyState === WebSocket.CLOSED || anonSocket.readyState === WebSocket.CLOSING) {
        connectAnonSender();
      } else if (anonSocket.readyState === WebSocket.OPEN) {
        try {
          anonSocket.send(JSON.stringify({ type: 'ping' }));
          if (anonPongTimerRef.current) window.clearTimeout(anonPongTimerRef.current);
          anonPongTimerRef.current = window.setTimeout(() => {
            anonPongTimerRef.current = null;
            if (anonWsRef.current === anonSocket) {
              anonReadyRef.current = false;
              anonSocket.close();
              anonWsRef.current = null;
              connectAnonSender();
            }
          }, 3500);
        } catch {
          anonReadyRef.current = false;
          anonSocket.close();
          anonWsRef.current = null;
          connectAnonSender();
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        verifyOrReconnect();
        return;
      }
      if (isNativeCapacitorRuntime()) {
        if (bgCloseTimerRef.current) window.clearTimeout(bgCloseTimerRef.current);
        bgCloseTimerRef.current = window.setTimeout(() => {
          bgCloseTimerRef.current = null;
          if (!isNativeHiddenWithoutCall()) return;
          if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
          if (anonReconnectTimerRef.current) window.clearTimeout(anonReconnectTimerRef.current);
          if (pongTimerRef.current) window.clearTimeout(pongTimerRef.current);
          if (anonPongTimerRef.current) window.clearTimeout(anonPongTimerRef.current);
          wsRef.current?.close();
          wsRef.current = null;
          anonReadyRef.current = false;
          anonWsRef.current?.close();
          anonWsRef.current = null;
          setConnectionState('disconnected');
        }, 1500);
      }
    };

    const handleOnline = () => verifyOrReconnect();
    const handleOffline = () => {
      wsRef.current?.close();
      anonReadyRef.current = false;
      anonWsRef.current?.close();
      setConnectionState('disconnected');
    };

    let lastPingSentAt = 0;
    const pingInterval = window.setInterval(() => {
      if (isNativeHiddenWithoutCall()) return;
      const inCall = Boolean((window as unknown as { __seloActiveVoiceCall?: boolean }).__seloActiveVoiceCall);
      const now = Date.now();
      const intervalMs = inCall ? 5000 : 7_000;
      if (now - lastPingSentAt < intervalMs - 150) return;
      lastPingSentAt = now;

      const socket = wsRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'ping' }));
        if (pongTimerRef.current) window.clearTimeout(pongTimerRef.current);
        pongTimerRef.current = window.setTimeout(() => {
          pongTimerRef.current = null;
          if (wsRef.current === socket) {
            socket.close();
            wsRef.current = null;
            setConnectionState('disconnected');
            connect();
          }
        }, inCall ? 6500 : 3500);
      }
      const anonSocket = anonWsRef.current;
      if (!inCall && anonSocket && anonSocket.readyState === WebSocket.OPEN) {
        try {
          anonSocket.send(JSON.stringify({ type: 'ping' }));
          if (anonPongTimerRef.current) window.clearTimeout(anonPongTimerRef.current);
          anonPongTimerRef.current = window.setTimeout(() => {
            anonPongTimerRef.current = null;
            if (anonWsRef.current === anonSocket) {
              anonReadyRef.current = false;
              anonSocket.close();
              anonWsRef.current = null;
              connectAnonSender();
            }
          }, 4000);
        } catch {
          anonReadyRef.current = false;
          anonSocket.close();
          anonWsRef.current = null;
        }
      }
    }, 1750);

    const handleEndpointChanged = () => {
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (anonReconnectTimerRef.current) window.clearTimeout(anonReconnectTimerRef.current);
      if (pongTimerRef.current) window.clearTimeout(pongTimerRef.current);
      if (anonPongTimerRef.current) window.clearTimeout(anonPongTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
      anonReadyRef.current = false;
      anonWsRef.current?.close();
      anonWsRef.current = null;
      setConnectionState('disconnected');
      connect();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('selo:network-online', verifyOrReconnect);
    window.addEventListener('selo:network-offline', handleOffline);
    window.addEventListener('focus', verifyOrReconnect);
    window.addEventListener('pageshow', verifyOrReconnect);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener(SERVER_ENDPOINT_CHANGED_EVENT, handleEndpointChanged);

    return () => {
      window.clearInterval(pingInterval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('selo:network-online', verifyOrReconnect);
      window.removeEventListener('selo:network-offline', handleOffline);
      window.removeEventListener('focus', verifyOrReconnect);
      window.removeEventListener('pageshow', verifyOrReconnect);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener(SERVER_ENDPOINT_CHANGED_EVENT, handleEndpointChanged);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (anonReconnectTimerRef.current) window.clearTimeout(anonReconnectTimerRef.current);
      if (pongTimerRef.current) window.clearTimeout(pongTimerRef.current);
      if (anonPongTimerRef.current) window.clearTimeout(anonPongTimerRef.current);
      if (bgCloseTimerRef.current) window.clearTimeout(bgCloseTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
      anonReadyRef.current = false;
      anonWsRef.current?.close();
      anonWsRef.current = null;
    };
  }, [identity, connect, connectAnonSender]);

  useEffect(() => {
    const socket = wsRef.current;
    if (
      socket &&
      socket.readyState === WebSocket.OPEN &&
      registeredSocketRef.current === socket &&
      identity
    ) {
      socket.send(
        JSON.stringify({
          type: 'peer:discoverable',
          discoverable,
          searchable,
          displayName: identity.displayName,
        })
      );
    }
  }, [discoverable, searchable, identity]);

  useEffect(() => {
    const socket = wsRef.current;
    if (
      socket &&
      socket.readyState === WebSocket.OPEN &&
      registeredSocketRef.current === socket &&
      identity
    ) {
      socket.send(
        JSON.stringify({
          type: 'peer:presence-mode',
          presenceVisible,
        })
      );
    }
  }, [presenceVisible, identity]);

  const watchedKey = watchedPeerIds.join('|');
  useEffect(() => {
    const socket = wsRef.current;
    if (
      socket &&
      socket.readyState === WebSocket.OPEN &&
      registeredSocketRef.current === socket &&
      identity &&
      connectionState === 'connected'
    ) {
      socket.send(
        JSON.stringify({
          type: 'peers:watch',
          peerIds: watchedPeerIdsRef.current,
        })
      );
    }
  }, [watchedKey, identity, connectionState]);

  const mailboxesKey = mailboxIds.join('|');
  useEffect(() => {
    const socket = wsRef.current;
    if (
      socket &&
      socket.readyState === WebSocket.OPEN &&
      registeredSocketRef.current === socket &&
      identity &&
      connectionState === 'connected'
    ) {
      void buildAuthenticatedMailboxPayload(mailboxIdsRef.current, challengeRef.current).then(
        (payload) => {
          if (socket.readyState === WebSocket.OPEN && wsRef.current === socket) {
            socket.send(JSON.stringify(payload));
          }
        }
      );
    }
  }, [mailboxesKey, identity, connectionState, buildAuthenticatedMailboxPayload]);

  const sendRelayHandshake = useCallback(
    (type: 'relay:request' | 'relay:accept', toPeerId: string): boolean => {
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type, toPeerId, requestId: crypto.randomUUID() }));
      return true;
    },
    []
  );

  const sendEncryptedMessage = useCallback(
    (payload: {
      id: string;
      toPeerId: string;
      ciphertext: string;
      iv: string;
      timestamp: number;
      ephemeral?: boolean;
    }): boolean => {
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(
        JSON.stringify({
          type: 'relay:message',
          ...payload,
        })
      );
      return true;
    },
    []
  );

  const sendSealedMessage = useCallback(
    (payload: {
      id: string;
      toTargetId: string;
      sealedEnvelope: string;
      timestamp: number;
      ephemeral?: boolean;
    }): boolean => {
      const anonSocket = anonWsRef.current;
      if (anonSocket && anonSocket.readyState === WebSocket.OPEN && anonReadyRef.current) {
        try {
          const serialized = JSON.stringify({
            type: 'relay:sealed',
            ...payload,
          });
          anonSocket.send(serialized);
          seloMotorTelemetry.emit({
            module: 'relay',
            trace: 'sealed-relay',
            traceDirection: 'forward',
            direction: 'out',
            label: 'Enviado via canal anônimo WS',
            bytes: serialized.length,
            status: 'active',
          });
          return true;
        } catch {
          anonReadyRef.current = false;
          anonSocket.close();
          anonWsRef.current = null;
        }
      }
      connectAnonSender();
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;
      try {
        const serialized = JSON.stringify({
          type: 'relay:sealed',
          ...payload,
        });
        socket.send(serialized);
        seloMotorTelemetry.emit({
          module: 'relay',
          trace: 'sealed-relay',
          traceDirection: 'forward',
          direction: 'out',
          label: 'Enviado via túnel autenticado WS',
          bytes: serialized.length,
          status: 'active',
        });
        return true;
      } catch {
        return false;
      }
    },
    [connectAnonSender]
  );

  const getRelayBufferedAmount = useCallback((): number => {
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return 0;
    return socket.bufferedAmount;
  }, []);

  const sendCallSignal = useCallback(
    (payload: {
      callId: string;
      toPeerId: string;
      fallbackToPeerId?: string;
      fromAliasId?: string;
      signalType: CallSignalKind;
      sdp?: string;
      candidate?: {
        candidate: string;
        sdpMid: string | null;
        sdpMLineIndex: number | null;
      };
      audioData?: string;
    }): boolean => {
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;
      if (payload.signalType === 'call:audio' && socket.bufferedAmount > 22_000) {
        // Avoid TCP head-of-line backlog when mobile/long-distance link stalls briefly
        return false;
      }
      socket.send(
        JSON.stringify({
          type: 'relay:call',
          ...payload,
        })
      );
      return true;
    },
    []
  );

  const searchDirectory = useCallback((query: string): Promise<DirectoryPeer[]> => {
    const trimmed = query.trim();
    const socket = wsRef.current;
    if (trimmed.length < 2 || !socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.resolve([]);
    }
    const requestId = crypto.randomUUID();
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        if (searchResolversRef.current.has(requestId)) {
          searchResolversRef.current.delete(requestId);
          resolve([]);
        }
      }, 4000);

      searchResolversRef.current.set(requestId, (results) => {
        window.clearTimeout(timer);
        resolve(results);
      });

      socket.send(
        JSON.stringify({
          type: 'peers:search',
          requestId,
          query: trimmed.slice(0, 64),
        })
      );
    });
  }, []);

  const sendLivePulse = useCallback(
    (payload: {
      id: string;
      toTargetId: string;
      fallbackToTargetId?: string;
      envelope: string;
      timestamp: number;
      ephemeral?: boolean;
    }): boolean => {
      const anonSocket = anonWsRef.current;
      if (anonSocket && anonSocket.readyState === WebSocket.OPEN && anonReadyRef.current) {
        try {
          anonSocket.send(
            JSON.stringify({
              type: 'relay:live-pulse',
              ...payload,
            })
          );
          return true;
        } catch {
          anonReadyRef.current = false;
          anonSocket.close();
          anonWsRef.current = null;
        }
      }
      connectAnonSender();
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;
      try {
        socket.send(
          JSON.stringify({
            type: 'relay:live-pulse',
            ...payload,
          })
        );
        return true;
      } catch {
        return false;
      }
    },
    [connectAnonSender]
  );

  return {
    connectionState,
    nearbyPeers,
    onlinePeers,
    sendRelayHandshake,
    sendEncryptedMessage,
    sendSealedMessage,
    sendLivePulse,
    sendCallSignal,
    getRelayBufferedAmount,
    searchDirectory,
    reconnect: connect,
  };
}
