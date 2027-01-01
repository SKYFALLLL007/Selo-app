import { useCallback, useEffect, useRef, useState } from 'react';
import { computeRelayAuthProof, isValidPublicKeyJwk } from '../lib/crypto';
import { seloSentinelAI } from '../lib/seloSentinelAI';
import { seloMotorTelemetry } from '../lib/seloMotorTelemetry';
import {
  buildRelayWsUrl,
  isNativeCapacitorRuntime,
  isRelayKeepAliveActive,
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
  silent?: boolean;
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
  const connectStartedAtRef = useRef<number>(0);
  const anonConnectStartedAtRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const anonReconnectTimerRef = useRef<number | null>(null);
  const connectTimeoutTimerRef = useRef<number | null>(null);
  const anonConnectTimeoutTimerRef = useRef<number | null>(null);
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
    !isRelayKeepAliveActive() &&
    !(window as unknown as { __seloActiveVideoCall?: boolean }).__seloActiveVideoCall;

  // Anonymous unregistered WebSocket dedicated exclusively to sending Sealed Sender packets
  const connectAnonSender = useCallback(() => {
    if (!identityRef.current) return;
    if (!isRelayServerAvailable()) return;
    if (isNativeHiddenWithoutCall()) return;
    if (anonReconnectTimerRef.current) {
      window.clearTimeout(anonReconnectTimerRef.current);
      anonReconnectTimerRef.current = null;
    }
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
      if (!isNativeHiddenWithoutCall()) {
        anonReconnectTimerRef.current = window.setTimeout(() => {
          anonReconnectTimerRef.current = null;
          if (identityRef.current && !isNativeHiddenWithoutCall()) connectAnonSender();
        }, 1500);
      }
      return;
    }
    anonWsRef.current = anonSocket;
    anonReadyRef.current = false;
    anonConnectStartedAtRef.current = Date.now();
    if (anonConnectTimeoutTimerRef.current) window.clearTimeout(anonConnectTimeoutTimerRef.current);
    anonConnectTimeoutTimerRef.current = window.setTimeout(() => {
      anonConnectTimeoutTimerRef.current = null;
      if (anonWsRef.current === anonSocket && !anonReadyRef.current) {
        try {
          anonSocket.close();
        } catch {
          // Ignore
        }
      }
    }, 8000);

    anonSocket.onmessage = (event) => {
      if (anonConnectTimeoutTimerRef.current) {
        window.clearTimeout(anonConnectTimeoutTimerRef.current);
        anonConnectTimeoutTimerRef.current = null;
      }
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
      if (anonConnectTimeoutTimerRef.current) {
        window.clearTimeout(anonConnectTimeoutTimerRef.current);
        anonConnectTimeoutTimerRef.current = null;
      }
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
          anonReconnectTimerRef.current = null;
          if (identityRef.current && !isNativeHiddenWithoutCall()) connectAnonSender();
        }, 1400);
      }
    };

    anonSocket.onerror = () => {
      try {
        anonSocket.close();
      } catch {
        // Ignore
      }
    };
  }, []);

  const connect = useCallback(() => {
    const id = identityRef.current;
    if (!id) return;
    if (isNativeHiddenWithoutCall()) return;
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (!isRelayServerAvailable()) {
      setConnectionState('disconnected');
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        if (identityRef.current && !isNativeHiddenWithoutCall()) {
          connect();
        }
      }, 2500);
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
      if (!isNativeHiddenWithoutCall()) {
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          if (identityRef.current && !isNativeHiddenWithoutCall()) connect();
        }, 1200);
      }
      return;
    }

    wsRef.current = socket;
    challengeRef.current = null;
    registeredSocketRef.current = null;
    connectStartedAtRef.current = Date.now();
    if (connectTimeoutTimerRef.current) window.clearTimeout(connectTimeoutTimerRef.current);
    connectTimeoutTimerRef.current = window.setTimeout(() => {
      connectTimeoutTimerRef.current = null;
      if (wsRef.current === socket && registeredSocketRef.current !== socket) {
        try {
          socket.close();
        } catch {
          // Ignore
        }
        if (wsRef.current === socket) {
          wsRef.current = null;
          challengeRef.current = null;
          registeredSocketRef.current = null;
          setConnectionState('disconnected');
          if (!isNativeHiddenWithoutCall()) connect();
        }
      }
    }, 8000);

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
          if (connectTimeoutTimerRef.current) {
            window.clearTimeout(connectTimeoutTimerRef.current);
            connectTimeoutTimerRef.current = null;
          }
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
            ...(data.silent === true || data.type === 'relay:accept' ? { silent: true } : {}),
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
            toTargetId: typeof data.toTargetId === 'string' ? data.toTargetId : undefined,
            sealedPayload: typeof data.sealedPayload === 'string' ? data.sealedPayload : undefined,
            fromPeerId: typeof data.fromPeerId === 'string' && data.fromPeerId ? data.fromPeerId : undefined,
            signalType: data.signalType as CallSignalKind,
            sdp: typeof data.sdp === 'string' ? data.sdp : undefined,
            candidate:
              data.candidate && typeof data.candidate === 'object'
                ? (data.candidate as IncomingCallSignal['candidate'])
                : undefined,
            frameData: typeof data.frameData === 'string' ? data.frameData : undefined,
            camOn: typeof data.camOn === 'boolean' ? data.camOn : undefined,
            serverOffline: data.serverOffline === true,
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
      if (connectTimeoutTimerRef.current) {
        window.clearTimeout(connectTimeoutTimerRef.current);
        connectTimeoutTimerRef.current = null;
      }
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
          reconnectTimerRef.current = null;
          if (identityRef.current && !isNativeHiddenWithoutCall()) connect();
        }, 1000);
      }
    };

    socket.onerror = () => {
      try {
        socket.close();
      } catch {
        // Ignore
      }
    };
  }, [buildAuthenticatedMailboxPayload, connectAnonSender]);

  useEffect(() => {
    if (!identity) {
      wsRef.current?.close();
      anonWsRef.current?.close();
      return;
    }
    connect();

    const verifyOrReconnect = (forceStaleConnect = false) => {
      if (isNativeHiddenWithoutCall()) return;
      if (bgCloseTimerRef.current) {
        window.clearTimeout(bgCloseTimerRef.current);
        bgCloseTimerRef.current = null;
      }
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (anonReconnectTimerRef.current) {
        window.clearTimeout(anonReconnectTimerRef.current);
        anonReconnectTimerRef.current = null;
      }

      const now = Date.now();
      const socket = wsRef.current;
      const isHungConnecting = Boolean(
        socket &&
          (socket.readyState === WebSocket.CONNECTING ||
            (socket.readyState === WebSocket.OPEN && registeredSocketRef.current !== socket)) &&
          (now - connectStartedAtRef.current >= (forceStaleConnect ? 4000 : 2500))
      );

      if (
        !socket ||
        socket.readyState === WebSocket.CLOSED ||
        socket.readyState === WebSocket.CLOSING ||
        isHungConnecting
      ) {
        if (socket && isHungConnecting) {
          try {
            socket.close();
          } catch {
            // Ignore
          }
          if (wsRef.current === socket) {
            wsRef.current = null;
            registeredSocketRef.current = null;
            challengeRef.current = null;
          }
        }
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
              try {
                socket.close();
              } catch {
                // Ignore
              }
              wsRef.current = null;
              registeredSocketRef.current = null;
              setConnectionState('disconnected');
              connect();
            }
          }, 4000);
        } catch {
          try {
            socket.close();
          } catch {
            // Ignore
          }
          wsRef.current = null;
          registeredSocketRef.current = null;
          connect();
        }
      }

      const anonSocket = anonWsRef.current;
      const isHungAnon = Boolean(
        anonSocket &&
          anonSocket.readyState === WebSocket.CONNECTING &&
          (forceStaleConnect || now - anonConnectStartedAtRef.current >= 1500)
      );
      if (
        !anonSocket ||
        anonSocket.readyState === WebSocket.CLOSED ||
        anonSocket.readyState === WebSocket.CLOSING ||
        isHungAnon
      ) {
        if (anonSocket && isHungAnon) {
          try {
            anonSocket.close();
          } catch {
            // Ignore
          }
          if (anonWsRef.current === anonSocket) {
            anonWsRef.current = null;
            anonReadyRef.current = false;
          }
        }
        connectAnonSender();
      } else if (anonSocket.readyState === WebSocket.OPEN) {
        try {
          anonSocket.send(JSON.stringify({ type: 'ping' }));
          if (anonPongTimerRef.current) window.clearTimeout(anonPongTimerRef.current);
          anonPongTimerRef.current = window.setTimeout(() => {
            anonPongTimerRef.current = null;
            if (anonWsRef.current === anonSocket) {
              anonReadyRef.current = false;
              try {
                anonSocket.close();
              } catch {
                // Ignore
              }
              anonWsRef.current = null;
              connectAnonSender();
            }
          }, 4000);
        } catch {
          anonReadyRef.current = false;
          try {
            anonSocket.close();
          } catch {
            // Ignore
          }
          anonWsRef.current = null;
          connectAnonSender();
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        verifyOrReconnect(true);
        return;
      }
      if (isNativeCapacitorRuntime()) {
        if (bgCloseTimerRef.current) window.clearTimeout(bgCloseTimerRef.current);
        bgCloseTimerRef.current = window.setTimeout(() => {
          bgCloseTimerRef.current = null;
          if (!isNativeHiddenWithoutCall()) return;
          if (reconnectTimerRef.current) {
            window.clearTimeout(reconnectTimerRef.current);
            reconnectTimerRef.current = null;
          }
          if (anonReconnectTimerRef.current) {
            window.clearTimeout(anonReconnectTimerRef.current);
            anonReconnectTimerRef.current = null;
          }
          if (connectTimeoutTimerRef.current) {
            window.clearTimeout(connectTimeoutTimerRef.current);
            connectTimeoutTimerRef.current = null;
          }
          if (anonConnectTimeoutTimerRef.current) {
            window.clearTimeout(anonConnectTimeoutTimerRef.current);
            anonConnectTimeoutTimerRef.current = null;
          }
          if (pongTimerRef.current) {
            window.clearTimeout(pongTimerRef.current);
            pongTimerRef.current = null;
          }
          if (anonPongTimerRef.current) {
            window.clearTimeout(anonPongTimerRef.current);
            anonPongTimerRef.current = null;
          }
          wsRef.current?.close();
          wsRef.current = null;
          registeredSocketRef.current = null;
          anonReadyRef.current = false;
          anonWsRef.current?.close();
          anonWsRef.current = null;
          setConnectionState('disconnected');
        }, 3000);
      }
    };

    const handleNetworkRestored = () => verifyOrReconnect(true);
    const handleResumeCheck = () => verifyOrReconnect(false);
    const handleOffline = () => {
      // Do not permanently tear down — allow watchdog/reconnect loop to probe immediately if VPN switches interfaces
      verifyOrReconnect(false);
    };

    let lastPingSentAt = 0;
    const pingInterval = window.setInterval(() => {
      if (isNativeHiddenWithoutCall()) return;
      const inCall = Boolean((window as unknown as { __seloActiveVideoCall?: boolean }).__seloActiveVideoCall);
      const now = Date.now();

      const socket = wsRef.current;
      if (
        !socket ||
        socket.readyState === WebSocket.CLOSED ||
        socket.readyState === WebSocket.CLOSING
      ) {
        if (!reconnectTimerRef.current) {
          connect();
        }
        return;
      }

      if (
        (socket.readyState === WebSocket.CONNECTING ||
          (socket.readyState === WebSocket.OPEN && registeredSocketRef.current !== socket)) &&
        now - connectStartedAtRef.current > 8500
      ) {
        verifyOrReconnect(true);
        return;
      }

      const intervalMs = inCall ? 5000 : 7_000;
      if (now - lastPingSentAt < intervalMs - 150) return;
      lastPingSentAt = now;

      if (socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(JSON.stringify({ type: 'ping' }));
          if (pongTimerRef.current) window.clearTimeout(pongTimerRef.current);
          pongTimerRef.current = window.setTimeout(() => {
            pongTimerRef.current = null;
            if (wsRef.current === socket) {
              try {
                socket.close();
              } catch {
                // Ignore
              }
              wsRef.current = null;
              registeredSocketRef.current = null;
              setConnectionState('disconnected');
              connect();
            }
          }, inCall ? 6500 : 2800);
        } catch {
          wsRef.current = null;
          registeredSocketRef.current = null;
          connect();
        }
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
              try {
                anonSocket.close();
              } catch {
                // Ignore
              }
              anonWsRef.current = null;
              connectAnonSender();
            }
          }, 3500);
        } catch {
          anonReadyRef.current = false;
          anonSocket.close();
          anonWsRef.current = null;
        }
      }
    }, 1500);

    const handleEndpointChanged = () => {
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (anonReconnectTimerRef.current) {
        window.clearTimeout(anonReconnectTimerRef.current);
        anonReconnectTimerRef.current = null;
      }
      if (connectTimeoutTimerRef.current) {
        window.clearTimeout(connectTimeoutTimerRef.current);
        connectTimeoutTimerRef.current = null;
      }
      if (anonConnectTimeoutTimerRef.current) {
        window.clearTimeout(anonConnectTimeoutTimerRef.current);
        anonConnectTimeoutTimerRef.current = null;
      }
      if (pongTimerRef.current) {
        window.clearTimeout(pongTimerRef.current);
        pongTimerRef.current = null;
      }
      if (anonPongTimerRef.current) {
        window.clearTimeout(anonPongTimerRef.current);
        anonPongTimerRef.current = null;
      }
      wsRef.current?.close();
      wsRef.current = null;
      registeredSocketRef.current = null;
      anonReadyRef.current = false;
      anonWsRef.current?.close();
      anonWsRef.current = null;
      setConnectionState('disconnected');
      connect();
    };

    const navConn = (navigator as unknown as { connection?: EventTarget })?.connection;
    if (navConn && typeof navConn.addEventListener === 'function') {
      navConn.addEventListener('change', handleNetworkRestored);
    }

    window.addEventListener('online', handleNetworkRestored);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('selo:network-online', handleNetworkRestored);
    window.addEventListener('selo:network-offline', handleOffline);
    window.addEventListener('focus', handleResumeCheck);
    window.addEventListener('pageshow', handleResumeCheck);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener(SERVER_ENDPOINT_CHANGED_EVENT, handleEndpointChanged);

    return () => {
      window.clearInterval(pingInterval);
      if (navConn && typeof navConn.removeEventListener === 'function') {
        navConn.removeEventListener('change', handleNetworkRestored);
      }
      window.removeEventListener('online', handleNetworkRestored);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('selo:network-online', handleNetworkRestored);
      window.removeEventListener('selo:network-offline', handleOffline);
      window.removeEventListener('focus', handleResumeCheck);
      window.removeEventListener('pageshow', handleResumeCheck);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener(SERVER_ENDPOINT_CHANGED_EVENT, handleEndpointChanged);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (anonReconnectTimerRef.current) window.clearTimeout(anonReconnectTimerRef.current);
      if (connectTimeoutTimerRef.current) window.clearTimeout(connectTimeoutTimerRef.current);
      if (anonConnectTimeoutTimerRef.current) window.clearTimeout(anonConnectTimeoutTimerRef.current);
      if (pongTimerRef.current) window.clearTimeout(pongTimerRef.current);
      if (anonPongTimerRef.current) window.clearTimeout(anonPongTimerRef.current);
      if (bgCloseTimerRef.current) window.clearTimeout(bgCloseTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
      registeredSocketRef.current = null;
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
    (type: 'relay:request' | 'relay:accept', toPeerId: string, silent?: boolean): boolean => {
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(
        JSON.stringify({
          type,
          toPeerId,
          requestId: crypto.randomUUID(),
          ...(silent || type === 'relay:accept' ? { silent: true } : {}),
        })
      );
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
      silent?: boolean;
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
      silent?: boolean;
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
    const anonSocket = anonWsRef.current;
    if (anonSocket && anonSocket.readyState === WebSocket.OPEN && anonReadyRef.current) {
      return anonSocket.bufferedAmount;
    }
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return 0;
    return socket.bufferedAmount;
  }, []);

  const sendCallSignal = useCallback(
    (payload: {
      callId: string;
      toPeerId: string;
      fallbackToPeerId?: string;
      signalType: CallSignalKind;
      sealedPayload?: string;
      frameData?: string;
    }): boolean => {
      const serialized = JSON.stringify({
        type: 'relay:call',
        ...payload,
      });

      const anonSocket = anonWsRef.current;
      if (anonSocket && anonSocket.readyState === WebSocket.OPEN && anonReadyRef.current) {
        if (payload.signalType === 'vcall:frame' && anonSocket.bufferedAmount > 140_000) {
          // Drop stale video frame so chat text/audio messages stay instant
          return false;
        }
        try {
          anonSocket.send(serialized);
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
      if (payload.signalType === 'vcall:frame' && socket.bufferedAmount > 140_000) {
        return false;
      }
      try {
        socket.send(serialized);
        return true;
      } catch {
        return false;
      }
    },
    [connectAnonSender]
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
