export interface PublicKeyJwk {
  kty: string;
  crv: string;
  x: string;
  y: string;
  ext?: boolean;
}

export interface PrivateKeyJwk extends PublicKeyJwk {
  d: string;
}

export interface UserIdentity {
  peerId: string;
  displayName: string;
  publicKeyJwk: PublicKeyJwk;
  privateKeyJwk: PrivateKeyJwk;
  fingerprint: string;
  createdAt: number;
  pqPublicKeyB64?: string;
  pqSecretKeyB64?: string;
  avatarDataUrl?: string;
}

export type ContactSource = 'key-code' | 'key-file' | 'local-network' | 'qr' | 'directory';

export interface RatchetKeyPair {
  privateKeyJwk: PrivateKeyJwk;
  publicRawB64: string;
}

export interface RatchetState {
  rootKeyB64: string;
  dhPair: RatchetKeyPair | null;
  theirDhPubB64: string | null;
  sendChainKeyB64: string | null;
  sendN: number;
  prevSendN: number;
  recvChainKeyB64: string | null;
  recvN: number;
  initialRootBackupB64: string | null;
  skippedKeys: Record<string, string>;
  totalRatchetSteps: number;
  pqHybrid?: boolean;
}

export type VoiceMaskPreset = 'off' | 'neutro' | 'grave' | 'agudo';

export interface PendingAliasRecord {
  peerId: string;
  mailboxId: string;
  displayName: string;
  publicKeyJwk: PublicKeyJwk;
  privateKeyJwk: PrivateKeyJwk;
  fingerprint: string;
  createdAt: number;
}

export interface Contact {
  peerId: string;
  displayName: string;
  publicKeyJwk: PublicKeyJwk;
  fingerprint: string;
  safetyDigits: string;
  safetySymbols: string[];
  verified: boolean;
  source: ContactSource;
  addedAt: number;
  lastMessageAt?: number;
  ratchet?: RatchetState;
  disappearAfterMs?: number;
  myLocalIdentity?: UserIdentity;
  myAliasId?: string;
  theirAliasId?: string;
  pqPublicKeyB64?: string;
  keyChangeBlocked?: boolean;
  pendingNewKeyFingerprint?: string;
  avatarDataUrl?: string;
  muted?: boolean;
}

export type MessageTransport = 'local-network' | 'offline-packet';
export type MessageDeliveryStatus =
  | 'local-only'
  | 'sending'
  | 'queued'
  | 'delivered'
  | 'peer_offline'
  | 'received'
  | 'read';

export interface MessageAttachmentMeta {
  name: string;
  mimeType: string;
  size: number;
  viewOnce?: boolean;
  isViewed?: boolean;
  viewedAt?: number;
  metadataStripped?: boolean;
  isVideoNote?: boolean;
}

export interface YouTubeShareMeta {
  videoId: string;
  title?: string;
}

export interface ReplyReference {
  id: string;
  senderName: string;
  text: string;
  isOutgoing?: boolean;
}

export interface ChatMessage {
  id: string;
  contactPeerId: string;
  direction: 'outgoing' | 'incoming';
  plaintext: string;
  timestamp: number;
  localSeq?: number;
  transport: MessageTransport;
  status: MessageDeliveryStatus;
  rawPacket?: string;
  ratchetStep?: number;
  attachment?: MessageAttachmentMeta;
  youtubeShare?: YouTubeShareMeta;
  replyTo?: ReplyReference;
  expiresAt?: number;
  viewOnce?: boolean;
  isViewed?: boolean;
}

export type ControlSyncEvent =
  | {
      action: 'disappear-timer';
      durationMs: number;
      sentAt: number;
    }
  | {
      action: 'media-viewed';
      messageId: string;
      sentAt: number;
    }
  | {
      action: 'alias-sync';
      mailboxId: string;
      sentAt: number;
    }
  | {
      action: 'messages-read';
      messageIds: string[];
      sentAt: number;
    }
  | {
      action: 'tactile-pulse';
      patternMs: number[];
      sentAt: number;
    }
  | {
      action: 'clear-history';
      sentAt: number;
    }
  | {
      action: 'profile-avatar';
      avatarDataUrl: string;
      sentAt: number;
    }
  | {
      action: 'ratchet-resync';
      epochTs: number;
      sentAt: number;
    }
  | {
      action: 'typing';
      isTyping: boolean;
      sentAt: number;
    }
  | {
      action: 'flash-post';
      flashId: string;
      mediaType: 'image' | 'video';
      mimeType: string;
      filePointer: GroupFilePointer;
      createdAt: number;
      expiresAt: number;
      sentAt: number;
    }
  | {
      action: 'flash-delete';
      flashId: string;
      sentAt: number;
    }
  | {
      action: 'flash-viewed';
      flashId: string;
      sentAt: number;
    }
  | {
      action: 'delete-message';
      messageId: string;
      sentAt: number;
    };

export interface FlashItem {
  id: string;
  ownerPeerId: string;
  ownerName: string;
  mediaType: 'image' | 'video';
  mimeType: string;
  filePointer: GroupFilePointer;
  createdAt: number;
  expiresAt: number;
  viewed?: boolean;
  viewReceiptSent?: boolean;
  /** Anonymous truncated SHA-256 hashes of (flashId + viewerPeerId) for deduplicated count only. Never stores identities. */
  viewerHashes?: string[];
}

export type CallSignalKind =
  | 'vcall:offer'
  | 'vcall:answer'
  | 'vcall:ice'
  | 'vcall:hangup'
  | 'vcall:reject'
  | 'vcall:busy'
  | 'vcall:relay-fallback'
  | 'vcall:frame'
  | 'vcall:cam-state';

export interface IncomingCallSignal {
  callId: string;
  toTargetId?: string;
  sealedPayload?: string;
  fromPeerId?: string;
  signalType: CallSignalKind;
  sdp?: string;
  candidate?: {
    candidate: string;
    sdpMid: string | null;
    sdpMLineIndex: number | null;
  };
  frameData?: string;
  camOn?: boolean;
  serverOffline?: boolean;
  timestamp: number;
}

export type YouTubeSyncAction = 'load' | 'play' | 'pause' | 'seek' | 'close';

export interface YouTubeSyncEvent {
  action: YouTubeSyncAction;
  videoId: string;
  time: number;
  sentAt: number;
  title?: string;
}

export type GameSyncAction =
  | 'invite'
  | 'accept'
  | 'decline'
  | 'move'
  | 'chat'
  | 'resign'
  | 'rematch'
  | 'close'
  | 'sync_req'
  | 'sync_resp'
  | 'move_ack';

export interface GameSyncEvent {
  game: 'checkers';
  gameId: string;
  action: GameSyncAction;
  from?: [number, number];
  to?: [number, number];
  seq?: number;
  text?: string;
  msgId?: string;
  sentAt: number;
  boardCompact?: string;
  turn?: 'light' | 'dark';
  winner?: 'light' | 'dark' | null;
  winReason?: 'no-pieces' | 'no-moves' | 'resign' | null;
  ackSeq?: number;
  audioDataUrl?: string;
  audioDurationSec?: number;
}

export interface NearbyPeer {
  peerId: string;
  displayName: string;
  publicKeyJwk: PublicKeyJwk;
  connectedAt: number;
}

export interface DirectoryPeer {
  peerId: string;
  displayName: string;
  publicKeyJwk: PublicKeyJwk;
  pqPublicKeyB64?: string;
  online: boolean;
  lastSeenAt: number;
}

export interface PendingConnectionRequest {
  fromPeerId: string;
  fromName: string;
  fromPublicKeyJwk: PublicKeyJwk;
  safetyDigits: string;
  safetySymbols: string[];
  timestamp: number;
}

export interface OfflineMessageEnvelope {
  v: 1;
  id: string;
  fromPeerId: string;
  fromName: string;
  toPeerId: string;
  ciphertext: string;
  iv: string;
  ts: number;
}

export const MAX_GROUP_MEMBERS = 20;

export interface GroupMember {
  peerId: string;
  displayName: string;
  publicKeyJwk?: PublicKeyJwk;
  pqPublicKeyB64?: string;
  joinedAt: number;
}

export interface SeloGroup {
  id: string;
  name: string;
  creatorPeerId: string;
  members: GroupMember[];
  pendingInvites?: GroupMember[];
  avatarDataUrl?: string;
  createdAt: number;
  updatedAt: number;
  lastMessageAt?: number;
  muted?: boolean;
}

export interface PendingGroupInvite {
  groupId: string;
  groupName: string;
  creatorPeerId: string;
  inviterPeerId: string;
  inviterName: string;
  memberCount: number;
  avatarDataUrl?: string;
  receivedAt: number;
}

export interface GroupMessage {
  id: string;
  groupId: string;
  senderPeerId: string;
  senderName: string;
  direction: 'outgoing' | 'incoming' | 'system';
  text: string;
  timestamp: number;
  localSeq?: number;
  status: 'sending' | 'sent' | 'received' | 'partial' | 'read';
  attachment?: MessageAttachmentMeta;
  replyTo?: ReplyReference;
  viewOnce?: boolean;
  isViewed?: boolean;
}

export type GroupSyncAction =
  | 'invite'
  | 'invite-accept'
  | 'invite-decline'
  | 'message'
  | 'file'
  | 'messages-read'
  | 'delete-message'
  | 'add-member'
  | 'remove-member'
  | 'leave'
  | 'rename'
  | 'avatar'
  | 'clear-history'
  | 'dissolve'
  | 'live-start'
  | 'live-join'
  | 'live-leave'
  | 'live-end'
  | 'live-cam-state';

export interface GroupLiveVideoState {
  callId: string;
  groupId: string;
  hostPeerId: string;
  hostName: string;
  role: 'host' | 'viewer';
  status: 'incoming' | 'connecting' | 'live';
  transportMode?: 'p2p' | 'relay';
  isCameraOn: boolean;
  facingMode: 'user' | 'environment';
  viewerCount: number;
  startedAt: number;
  hasRemoteFrame: boolean;
}

export type LeaveGroupOptions =
  | { mode: 'leave'; blockReinvites?: boolean }
  | { mode: 'transfer'; newCreatorPeerId?: string; blockReinvites?: boolean }
  | { mode: 'dissolve'; blockReinvites?: boolean };

export interface GroupFilePointer {
  id: string;
  keyB64: string;
  ivB64: string;
  sha256: string;
  deleteToken: string;
  cipherSize: number;
}

export interface GroupSyncEvent {
  action: GroupSyncAction;
  groupId: string;
  groupName?: string;
  creatorPeerId?: string;
  newCreatorPeerId?: string;
  members?: GroupMember[];
  memberCount?: number;
  targetPeerId?: string;
  targetName?: string;
  callId?: string;
  msgId?: string;
  messageIds?: string[];
  text?: string;
  senderName?: string;
  avatarDataUrl?: string;
  attachment?: MessageAttachmentMeta;
  filePointer?: GroupFilePointer;
  inlineFileB64?: string;
  replyTo?: ReplyReference;
  sentAt: number;
}

