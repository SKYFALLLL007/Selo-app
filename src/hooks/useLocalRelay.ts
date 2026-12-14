import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildRelayWsUrl,
  isRelayServerAvailable,
  SERVER_ENDPOINT_CHANGED_EVENT,
} from '../lib/serverEndpoint';
import type {
  CallSignalKind,
  DirectoryPeer,
  IncomingCallSignal,
  NearbyPeer,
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

interface UseLocalRelayOptions {
  identity: UserIdentity | null;
  discoverable: boolean;
  searchable: boolean;
  watchedPeerIds: string[];
  mailboxIds?: string[];
  onIncomingMessage: (msg: IncomingRelayMessage) => void;
  onIncomingSealedMessage?: (msg: IncomingSealedRelayMessage) => void;
  onIncomingHandshake: (req: IncomingRelayRequest) => void;
  onDeliveryAck: (messageId: string, status: 'delivered' | 'queued' | 'peer_offline') => void;
  onIncomingCallSignal?: (signal: IncomingCallSignal) => void;
}

export function useLocalRelay({
  identity,
  discoverable,
  searchable,
  watchedPeerIds,
  mailboxIds = [],
  onIncomingMessage,
  onIncomingSealedMessage,
  onIncomingHandshake,
  onDeliveryAck,
  onIncomingCallSignal,
}: UseLocalRelayOptions) {
  const [connectionState, setConnectionState] = useState<RelayConnectionState>('disconnected');
  const [nearbyPeers, setNearbyPeers] = useState<NearbyPeer[]>([]);
  const [onlinePeers, setOnlinePeers] = useState<Record<string, boolean>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const anonWsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const anonReconnectTimerRef = useRef<number | null>(null);
  const searchResolversRef = useRef<Map<string, (results: DirectoryPeer[]) => void>>(new Map());
  const identityRef = useRef(identity);
  const discoverableRef = useRef(discoverable);
  const searchableRef = useRef(searchable);
  const watchedPeerIdsRef = useRef(watchedPeerIds);
  const mailboxIdsRef = useRef(mailboxIds);
  const callbacksRef = useRef({
    onIncomingMessage,
    onIncomingSealedMessage,
    onIncomingHandshake,
    onDeliveryAck,
    onIncomingCallSignal,
  });

  identityRef.current = identity;
  discoverableRef.current = discoverable;
  searchableRef.current = searchable;
  watchedPeerIdsRef.current = watchedPeerIds;
  mailboxIdsRef.current = mailboxIds;
  callbacksRef.current = {
    onIncomingMessage,
    onIncomingSealedMessage,
    onIncomingHandshake,
    onDeliveryAck,
    onIncomingCallSignal,
  };

  // Anonymous unregistered WebSocket dedicated exclusively to sending Sealed Sender packets
  const connectAnonSender = useCallback(() => {
    if (!identityRef.current) return;
    if (!isRelayServerAvailable()) return;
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

    anonSocket.onmessage = (event) => {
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
      if (anonWsRef.current === anonSocket) {
        anonWsRef.current = null;
      }
      if (anonReconnectTimerRef.current) window.clearTimeout(anonReconnectTimerRef.current);
      anonReconnectTimerRef.current = window.setTimeout(() => {
        if (identityRef.current) connectAnonSender();
      }, 6000);
    };

    anonSocket.onerror = () => {
      anonSocket.close();
    };
  }, []);

  const connect = useCallback(() => {
    const id = identityRef.current;
    if (!id) return;
    if (!isRelayServerAvailable() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setConnectionState('disconnected');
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

    socket.onopen = () => {
      setConnectionState('connected');
      const currentId = identityRef.current;
      if (currentId) {
        socket.send(
          JSON.stringify({
            type: 'peer:register',
            peerId: currentId.peerId,
            displayName: currentId.displayName,
            publicKeyJwk: currentId.publicKeyJwk,
            discoverable: discoverableRef.current,
            searchable: searchableRef.current,
          })
        );
        if (mailboxIdsRef.current.length > 0) {
          socket.send(
            JSON.stringify({
              type: 'peer:mailboxes',
              mailboxIds: mailboxIdsRef.current,
            })
          );
        }
        socket.send(
          JSON.stringify({
            type: 'peers:watch',
            peerIds: watchedPeerIdsRef.current,
          })
        );
      }
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as Record<string, unknown>;
        if (data.type === 'peers:list' && Array.isArray(data.peers)) {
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
          callbacksRef.current.onIncomingSealedMessage?.({
            id: String(data.id),
            toTargetId: String(data.toTargetId || ''),
            sealedEnvelope: String(data.sealedEnvelope || ''),
            timestamp: Number(data.timestamp) || Date.now(),
          });
        } else if (data.type === 'relay:message') {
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
        }
      } catch {
        // Ignore malformed packets
      }
    };

    socket.onclose = () => {
      wsRef.current = null;
      setConnectionState('disconnected');
      setNearbyPeers([]);
      setOnlinePeers({});
      for (const resolver of searchResolversRef.current.values()) {
        resolver([]);
      }
      searchResolversRef.current.clear();
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = window.setTimeout(() => {
        if (identityRef.current) connect();
      }, 4000);
    };

    socket.onerror = () => {
      socket.close();
    };
  }, [connectAnonSender]);

  useEffect(() => {
    if (!identity) {
      wsRef.current?.close();
      anonWsRef.current?.close();
      return;
    }
    connect();

    const handleOnline = () => connect();
    const handleOffline = () => {
      wsRef.current?.close();
      anonWsRef.current?.close();
      setConnectionState('disconnected');
    };

    const pingInterval = window.setInterval(() => {
      const socket = wsRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'ping' }));
      }
      const anonSocket = anonWsRef.current;
      if (anonSocket && anonSocket.readyState === WebSocket.OPEN) {
        anonSocket.send(JSON.stringify({ type: 'ping' }));
      }
    }, 20_000);

    const handleEndpointChanged = () => {
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (anonReconnectTimerRef.current) window.clearTimeout(anonReconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
      anonWsRef.current?.close();
      anonWsRef.current = null;
      setConnectionState('disconnected');
      connect();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener(SERVER_ENDPOINT_CHANGED_EVENT, handleEndpointChanged);

    return () => {
      window.clearInterval(pingInterval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener(SERVER_ENDPOINT_CHANGED_EVENT, handleEndpointChanged);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (anonReconnectTimerRef.current) window.clearTimeout(anonReconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
      anonWsRef.current?.close();
      anonWsRef.current = null;
    };
  }, [identity, connect]);

  useEffect(() => {
    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN && identity) {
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

  const watchedKey = watchedPeerIds.join('|');
  useEffect(() => {
    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN && identity && connectionState === 'connected') {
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
    if (socket && socket.readyState === WebSocket.OPEN && identity && connectionState === 'connected') {
      socket.send(
        JSON.stringify({
          type: 'peer:mailboxes',
          mailboxIds: mailboxIdsRef.current,
        })
      );
    }
  }, [mailboxesKey, identity, connectionState]);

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
      if (anonSocket && anonSocket.readyState === WebSocket.OPEN) {
        anonSocket.send(
          JSON.stringify({
            type: 'relay:sealed',
            ...payload,
          })
        );
        return true;
      }
      connectAnonSender();
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(
        JSON.stringify({
          type: 'relay:sealed',
          ...payload,
        })
      );
      return true;
    },
    [connectAnonSender]
  );

  const sendCallSignal = useCallback(
    (payload: {
      callId: string;
      toPeerId: string;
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

  return {
    connectionState,
    nearbyPeers,
    onlinePeers,
    sendRelayHandshake,
    sendEncryptedMessage,
    sendSealedMessage,
    sendCallSignal,
    searchDirectory,
    reconnect: connect,
  };
}
