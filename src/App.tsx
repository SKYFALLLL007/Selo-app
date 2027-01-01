import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  AudioWaveform,
  Bell,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileKey2,
  Flame,
  Gamepad2,
  Keyboard,
  Lock,
  LockOpen,
  MessageSquareLock,
  Mic,
  MoreVertical,
  PackageCheck,
  Paperclip,
  Play,
  Radio,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Square,
  Trash2,
  Tv,
  Unlink,
  User,
  UserPlus,
  Users,
  Video,
  Waves,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { SELO_APP_VERSION } from './lib/appVersion';
import {
  applyReadyOtaUpdateNow,
  fetchLatestApkInfo,
  formatApkSize,
  getApkDownloadHref,
  getInstalledApkInfo,
  triggerNativeApkInstall,
  triggerNativeOtaCheck,
  type ApkLatestInfo,
  type ApkUpdateStatusDetail,
  type InstalledApkInfo,
  type OtaStatusDetail,
} from './lib/appUpdater';
import {
  computeSafetyVerification,
  decryptMessageFromContact,
  derivePeerIdAndFingerprint,
  generateDisposableMailboxId,
  generateIdentity,
} from './lib/crypto';
import {
  acquireSilentVideoStream,
  DEFAULT_VIDEO_RTC_ICE_SERVERS,
  deriveSilentVideoCallKey,
  EncryptedSilentVideoRelay,
  tuneVideoSenderParams,
} from './lib/encryptedSilentVideo';
import { deleteAttachmentBlob, loadAttachmentBlob, saveAttachmentBlob } from './lib/fileStore';
import {
  GroupLiveBroadcaster,
  GroupLiveViewer,
  type GroupLiveViewerTarget,
} from './lib/groupLiveVideo';
import {
  decryptLivePulseEnvelope,
  deriveLivePulseKeyBase64,
  encryptLivePulseEnvelope,
} from './lib/livePulseCrypto';
import { sanitizeFileMetadata } from './lib/metadataSanitizer';
import {
  consumeNativePollTokenInvalid,
  syncNativeMutedDirectPeerIds,
  syncNativeNotificationFilterConfig,
  disableBlindPush,
  enableAndSyncBlindPush,
  ensureNativeCameraAndAudioPermission,
  getNotificationPermission,
  hasNativeAndroidNotifications,
  isBlindPushSupported,
  loadBlindPushEnabled,
  resetNativePendingBadge,
  showSeloNotification,
  syncBlindPushTargets,
  type SeloNotificationPermission,
} from './lib/notifications';
import {
  getPinSecurityStatus,
  loadPinLockConfig,
  type PinLockConfig,
} from './lib/pinLock';
import { getNativeHardeningStatus } from './lib/nativeHardening';
import { getSecureItem, removeSecureItem, setSecureItem } from './lib/secureLocalStore';
import { seloMotorTelemetry } from './lib/seloMotorTelemetry';
import {
  applyAppearancePreferences,
  loadAppearancePreferences,
  saveAppearancePreferences,
  type AppearancePreferences,
} from './lib/preferences';
import {
  parseRatchetTextPacket,
  ratchetDecryptBytes,
  ratchetEncryptBytes,
} from './lib/ratchet';
import { generatePqKeyPair } from './lib/postQuantum';
import {
  computeGroupMuteTag,
  OFFLINE_SEALED_ROUTING_ID,
  sealMessageForRecipient,
  unsealMessageEnvelope,
} from './lib/sealedSender';
import {
  buildApiUrl,
  isNativeCapacitorRuntime,
  isRelayServerAvailable,
  SERVER_ENDPOINT_CHANGED_EVENT,
  setRelayKeepAlive,
} from './lib/serverEndpoint';
import {
  loadRecipientSecretPhoto,
  playBase64AudioClip,
  playTactilePulse,
  syncNativeLiveSignalConfig,
  type TactilePlaybackHandle,
} from './lib/tactilePulse';
import {
  loadContacts,
  loadIdentity,
  loadMessages,
  loadGroupMessages,
  loadGroups,
  loadBlockedGroupIds,
  loadPendingGroupInvites,
  loadOutbox,
  loadPendingAliases,
  loadPendingOutboxHandshakes,
  loadRevokedPeers,
  loadSearchablePreference,
  saveBlockedGroupIds,
  saveContacts,
  saveGroupMessages,
  saveGroups,
  saveIdentity,
  saveMessages,
  saveOutbox,
  savePendingAliases,
  savePendingGroupInvites,
  savePendingOutboxHandshakes,
  saveRevokedPeers,
  saveSearchablePreference,
  wipeAllLocalData,
  type QueuedOutboxItem,
} from './lib/storage';
import {
  createVoiceMaskPipeline,
  VOICE_MASK_OPTIONS,
  type VoiceMaskPipeline,
} from './lib/voiceMasking';
import {
  deleteRemoteEncryptedAttachment,
  downloadAndDecryptAttachment,
  encryptAndUploadAttachment,
} from './lib/encryptedAttachment';
import {
  FLASH_TTL_MS,
  getFlashBlobKey,
  loadFlashes,
  computeFlashViewerHash,
  loadFlashPublishLog,
  loadFlashSyncMap,
  prepareFlashMedia,
  pruneExpiredFlashes,
  pruneFlashLog,
  saveFlashes,
  saveFlashPublishLog,
  saveFlashSyncMap,
} from './lib/flash';
import {
  decodeWirePayload,
  encodeControlWirePayload,
  encodeFileRefWirePayload,
  encodeFileWirePayload,
  encodeGameWirePayload,
  encodeGroupWirePayload,
  encodeReplyWirePayload,
  encodeTextWireBytes,
  encodeYouTubeWirePayload,
  isPreviewableImageMime,
  isValidSafeAvatarDataUrl,
  MAX_ATTACHMENT_BYTES,
  MAX_INLINE_ATTACHMENT_BYTES,
  padWirePayload,
  sanitizeFileName,
} from './lib/wirePayload';
import {
  applyCheckersMove,
  compactDecodeCheckersBoard,
  compactEncodeCheckersBoard,
  createInitialCheckersState,
  reconstructCheckersState,
} from './lib/checkersEngine';
import {
  useLocalRelay,
  type IncomingLivePulse,
  type IncomingRelayMessage,
  type IncomingRelayRequest,
  type IncomingSealedRelayMessage,
} from './hooks/useLocalRelay';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  MAX_GROUP_MEMBERS,
  type ChatMessage,
  type Contact,
  type DirectoryPeer,
  type GameSyncEvent,
  type GroupLiveVideoState,
  type GroupMember,
  type GroupMessage,
  type GroupSyncEvent,
  type IncomingCallSignal,
  type LeaveGroupOptions,
  type MessageTransport,
  type PendingAliasRecord,
  type FlashItem,
  type PendingConnectionRequest,
  type PendingGroupInvite,
  type RatchetState,
  type ReplyReference,
  type SeloGroup,
  type UserIdentity,
  type VoiceMaskPreset,
  type YouTubeSyncEvent,
} from './types';
import {
  AttachmentBubble,
  isSafeVideoAttachment,
  SAFE_AUDIO_MIMES,
} from './components/AttachmentBubble';
import { ContactManageModal, type ContactManageAction } from './components/ContactManageModal';
import { DecryptPacketPanel } from './components/DecryptPacketModal';
import { FlashViewerModal } from './components/FlashViewerModal';
import { MyKeyPanel } from './components/MyKeyModal';
import { PacketExportModal } from './components/PacketExportModal';
import { copyTextToClipboard } from './lib/clipboard';
import { PinLockScreen } from './components/PinLockScreen';
import { ProtectionSeal } from './components/ProtectionSeal';
import { SafetyVerifyModal } from './components/SafetyVerifyModal';
import { SettingsModal } from './components/SettingsModal';
import {
  TactilePulseModal,
  TactileVisualIndicator,
  type TactilePulseSendPayload,
} from './components/TactilePulseModal';
import {
  GamesSandboxModal,
  type OnlineCheckersSession,
} from './components/GamesSandboxModal';
import { VaultModal } from './components/VaultModal';
import { VaultSafeIcon } from './components/VaultSafeIcon';
import { CreateGroupModal } from './components/CreateGroupModal';
import { GroupThreadPanel, type GroupUploadProgress } from './components/GroupThreadPanel';
import { SeloSentinelModal } from './components/SeloSentinelModal';
import { SeloMotorDigitalModal } from './components/SeloMotorDigitalModal';
import {
  SilentVideoCallPanel,
  type SilentVideoCallStatus,
} from './components/SilentVideoCallPanel';
import { FullscreenVideoRecorder } from './components/FullscreenVideoRecorder';
import { YouTubeWatchPanel, type WatchTogetherState } from './components/YouTubeWatchPanel';
import { SeloAdvancedKeyboard } from './components/SeloAdvancedKeyboard';
import { GlobalSeloKeyboardHost } from './components/GlobalSeloKeyboardHost';
import { seloSpellEngine } from './lib/seloSpellEngine';
import {
  checkUniqueNameAvailability,
  registerUniqueNameOnServer,
  type NameCheckResult,
} from './lib/uniqueName';
import {
  AUTO_VAULT_CHANGED_EVENT,
  clearAutoVaultCredentials,
  fetchAndDecryptZkVault,
  loadAutoVaultCredentials,
  saveAutoVaultCredentials,
  saveZkVaultToCloud,
  ZK_MIN_PASSWORD_LENGTH,
  type AutoVaultCredentials,
  type SeloVaultPayload,
} from './lib/vault';
import { seloSentinelAI } from './lib/seloSentinelAI';
import { seloThreatDefense } from './lib/seloThreatDefense';

function foldSearchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

type WorkspaceView = 'chats' | 'my-key';

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sourceLabel(source: Contact['source']): string {
  if (source === 'key-file') return 'Chave importada';
  if (source === 'local-network') return 'Rede local';
  if (source === 'qr') return 'Contato adicionado';
  if (source === 'directory') return 'Busca por nome';
  return 'Código de contato';
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}





export default function App() {
  const [identity, setIdentity] = useState<UserIdentity | null>(() => loadIdentity());
  const [contacts, setContacts] = useState<Contact[]>(() => loadContacts());
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    loadMessages().filter((m) => m.expiresAt === undefined || m.expiresAt > Date.now())
  );
  const [groups, setGroups] = useState<SeloGroup[]>(() => loadGroups());
  const [groupMessages, setGroupMessages] = useState<GroupMessage[]>(() => loadGroupMessages());
  const [pendingGroupInvites, setPendingGroupInvites] = useState<PendingGroupInvite[]>(() =>
    loadPendingGroupInvites()
  );
  const [blockedGroupIds, setBlockedGroupIds] = useState<string[]>(() => loadBlockedGroupIds());
  const [blockInviteMap, setBlockInviteMap] = useState<Record<string, boolean>>({});
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [unreadByGroup, setUnreadByGroup] = useState<Record<string, number>>({});
  const [groupUploadProgress, setGroupUploadProgress] = useState<GroupUploadProgress | null>(null);
  const [groupComposerError, setGroupComposerError] = useState('');
  const [groupLiveState, setGroupLiveState] = useState<GroupLiveVideoState | null>(null);
  const [groupLiveLocalStream, setGroupLiveLocalStream] = useState<MediaStream | null>(null);
  const [groupLiveRemoteStream, setGroupLiveRemoteStream] = useState<MediaStream | null>(null);
  const [chatReplyTarget, setChatReplyTarget] = useState<ReplyReference | null>(null);
  const [highlightedChatMsgId, setHighlightedChatMsgId] = useState<string | null>(null);

  const [appearance, setAppearance] = useState<AppearancePreferences>(() =>
    loadAppearancePreferences()
  );
  const [pinConfig, setPinConfig] = useState<PinLockConfig | null>(() => loadPinLockConfig());
  const [isAppLocked, setIsAppLocked] = useState<boolean>(() =>
    Boolean(loadPinLockConfig()?.enabled)
  );
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const [onboardingMode, setOnboardingMode] = useState<'create' | 'restore'>('create');
  const [onboardingName, setOnboardingName] = useState('');
  const [onboardingBackupEnabled, setOnboardingBackupEnabled] = useState(true);
  const [onboardingPass, setOnboardingPass] = useState('');
  const [onboardingConfirmPass, setOnboardingConfirmPass] = useState('');
  const [onboardingError, setOnboardingError] = useState('');
  const [onboardingNameCheck, setOnboardingNameCheck] = useState<NameCheckResult | null>(null);
  const [checkingOnboardingName, setCheckingOnboardingName] = useState(false);
  const [creatingIdentity, setCreatingIdentity] = useState(false);
  const [restoreName, setRestoreName] = useState('');
  const [restorePass, setRestorePass] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [autoVaultCreds, setAutoVaultCreds] = useState<AutoVaultCredentials | null>(() =>
    loadAutoVaultCredentials()
  );
  const [onboardingKeyboardOpen, setOnboardingKeyboardOpen] = useState(false);
  const [activeOnboardingField, setActiveOnboardingField] = useState<
    'onboardingName' | 'onboardingPass' | 'onboardingConfirmPass' | 'restoreName' | 'restorePass'
  >('onboardingName');
  const [onboardingCursorPos, setOnboardingCursorPos] = useState(0);
  const onboardingFieldRefs = useRef<
    Record<
      'onboardingName' | 'onboardingPass' | 'onboardingConfirmPass' | 'restoreName' | 'restorePass',
      HTMLInputElement | null
    >
  >({
    onboardingName: null,
    onboardingPass: null,
    onboardingConfirmPass: null,
    restoreName: null,
    restorePass: null,
  });
  const handleCreateIdentityRef = useRef<((e?: React.FormEvent) => Promise<void>) | null>(null);
  const handleRestoreOnboardingRef = useRef<((e?: React.FormEvent) => Promise<void>) | null>(null);
  const onboardingMetaRef = useRef({
    mode: onboardingMode,
    backupEnabled: onboardingBackupEnabled,
    activeField: activeOnboardingField,
    onboardingName,
    onboardingPass,
    onboardingConfirmPass,
    restoreName,
    restorePass,
  });
  onboardingMetaRef.current = {
    mode: onboardingMode,
    backupEnabled: onboardingBackupEnabled,
    activeField: activeOnboardingField,
    onboardingName,
    onboardingPass,
    onboardingConfirmPass,
    restoreName,
    restorePass,
  };

  const [activeView, setActiveView] = useState<WorkspaceView>('chats');
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => {
    try {
      const raw = getSecureItem('selo_search_history_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed
            .filter((item): item is string => typeof item === 'string' && item.trim().length >= 2)
            .slice(0, 8)
        : [];
    } catch {
      return [];
    }
  });
  const saveSearchHistoryTerm = useCallback((term: string) => {
    const clean = term.trim().slice(0, 64);
    if (clean.length < 2) return;
    setSearchHistory((prev) => {
      const next = [
        clean,
        ...prev.filter((entry) => entry.toLowerCase() !== clean.toLowerCase()),
      ].slice(0, 8);
      try {
        setSecureItem('selo_search_history_v1', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);
  const removeSearchHistoryTerm = useCallback((term: string) => {
    setSearchHistory((prev) => {
      const next = prev.filter((entry) => entry !== term);
      try {
        if (next.length === 0) {
          removeSecureItem('selo_search_history_v1');
        } else {
          setSecureItem('selo_search_history_v1', JSON.stringify(next));
        }
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);
  const clearSearchHistory = useCallback(() => {
    setSearchHistory([]);
    setSearchQuery('');
    setDirectoryMatches([]);
    try {
      removeSecureItem('selo_search_history_v1');
    } catch {
      // Ignore storage errors
    }
  }, []);
  const [discoverable, setDiscoverable] = useState(false);
  const [searchable, setSearchable] = useState<boolean>(() => loadSearchablePreference());
  const [restingViewportHeight, setRestingViewportHeight] = useState<number | null>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? window.innerHeight : null
  );
  const lastViewportWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 0
  );

  const [pendingRequests, setPendingRequests] = useState<PendingConnectionRequest[]>([]);
  const [pendingAliases, setPendingAliases] = useState<PendingAliasRecord[]>(() =>
    loadPendingAliases()
  );
  const [revokedPeers, setRevokedPeers] = useState<string[]>(() => loadRevokedPeers());
  const [outbox, setOutbox] = useState<QueuedOutboxItem[]>(() => loadOutbox());
  const [outboxHandshakes, setOutboxHandshakes] = useState<string[]>(() =>
    loadPendingOutboxHandshakes()
  );
  const [directoryMatches, setDirectoryMatches] = useState<DirectoryPeer[]>([]);
  const [searchingDirectory, setSearchingDirectory] = useState(false);
  const [composerMode, setComposerMode] = useState<MessageTransport>('local-network');
  const [draftText, setDraftText] = useState('');
  const [showInAppKeyboard, setShowInAppKeyboard] = useState(false);
  const [keyboardCursorPos, setKeyboardCursorPos] = useState(0);
  const [showSearchKeyboard, setShowSearchKeyboard] = useState(false);
  const [searchCursorPos, setSearchCursorPos] = useState(0);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const handleSendMessageRef = useRef<((e?: React.FormEvent) => Promise<void>) | null>(null);
  const draftTextRef = useRef(draftText);
  draftTextRef.current = draftText;
  const searchQueryRef = useRef(searchQuery);
  searchQueryRef.current = searchQuery;
  const composerMetaRef = useRef<{
    composerMode: MessageTransport;
    peerId: string | null;
    hasError: boolean;
  }>({ composerMode, peerId: null, hasError: false });

  const [composerError, setComposerError] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    name: string;
    percent: number;
    phase: 'encrypting' | 'uploading';
  } | null>(null);

  const [showVaultModal, setShowVaultModal] = useState(false);
  const [showSentinelModal, setShowSentinelModal] = useState(false);
  const [showMotorDigitalModal, setShowMotorDigitalModal] = useState(false);
  const [showDecryptModal, setShowDecryptModal] = useState(false);
  const [viewOnceDraft, setViewOnceDraft] = useState(false);
  const [showChatManageMenu, setShowChatManageMenu] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [notifPermission, setNotifPermission] = useState<SeloNotificationPermission>(() =>
    getNotificationPermission()
  );
  const [blindPushEnabled, setBlindPushEnabled] = useState<boolean>(() => loadBlindPushEnabled());
  const [blindPushBusy, setBlindPushBusy] = useState(false);
  const [blindPushError, setBlindPushError] = useState('');
  const [youtubeOpenByPeer, setYoutubeOpenByPeer] = useState<Record<string, boolean>>({});
  const [watchSessions, setWatchSessions] = useState<Record<string, WatchTogetherState>>({});

  const [safetyModalPeerId, setSafetyModalPeerId] = useState<string | null>(null);
  const [manageModalState, setManageModalState] = useState<{
    peerId: string;
    action: ContactManageAction;
  } | null>(null);
  const [packetExportData, setPacketExportData] = useState<{
    recipientName: string;
    packet: string;
    messageId: string;
  } | null>(null);

  const [showTactileModal, setShowTactileModal] = useState(false);
  const [sendingTactile, setSendingTactile] = useState(false);
  const [isMultiSelectPulseMode, setIsMultiSelectPulseMode] = useState(false);
  const [selectedPeerIdsForPulse, setSelectedPeerIdsForPulse] = useState<string[]>([]);
  const [recipientSecretPhoto, setRecipientSecretPhoto] = useState<string>(() =>
    loadRecipientSecretPhoto()
  );
  const [incomingTactileOverlay, setIncomingTactileOverlay] = useState<{
    peerName: string;
    vibratingNow: boolean;
    hardwareTriggered: boolean;
    hasAudio?: boolean;
    photoDataUrl?: string;
  } | null>(null);

  const [showGamesModal, setShowGamesModal] = useState(false);
  const [gameSession, setGameSession] = useState<OnlineCheckersSession | null>(null);
  const gameSessionRef = useRef<OnlineCheckersSession | null>(null);
  gameSessionRef.current = gameSession;
  const pendingMoveRetryRef = useRef<{ seq: number; timer: number } | null>(null);
  const [pendingGameInvites, setPendingGameInvites] = useState<
    Array<{ gameId: string; peerId: string; peerName: string; receivedAt: number }>
  >([]);

  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const [apkLatestInfo, setApkLatestInfo] = useState<ApkLatestInfo | null>(null);
  const [installedApkInfo] = useState<InstalledApkInfo>(() => getInstalledApkInfo());
  const [otaStatus, setOtaStatus] = useState<OtaStatusDetail | null>(null);
  const [apkUpdateStatus, setApkUpdateStatus] = useState<ApkUpdateStatusDetail | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);

  const [isRecordingVideoNote, setIsRecordingVideoNote] = useState(false);

  // Silent Video-Only Call state (NO microphone opened — fixed in top half of chat)
  const [videoCallState, setVideoCallState] = useState<{
    callId: string;
    peerId: string;
    peerName: string;
    status: SilentVideoCallStatus;
    startedAt: number | null;
    isCameraOn: boolean;
    isRemoteCameraOn: boolean;
    facingMode: 'user' | 'environment';
    transportMode: 'p2p' | 'relay';
    hasRemoteFrame: boolean;
  } | null>(null);
  const [videoCallDurationSec, setVideoCallDurationSec] = useState(0);
  const [localVideoStreamState, setLocalVideoStreamState] = useState<MediaStream | null>(null);
  const [remoteVideoStreamState, setRemoteVideoStreamState] = useState<MediaStream | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);
  const [unreadDividerByPeer, setUnreadDividerByPeer] = useState<{
    peerId: string;
    firstUnreadId: string;
    count: number;
  } | null>(null);
  const lastVisitedChatKeyRef = useRef<string>('');
  const wasChatHiddenRef = useRef<boolean>(false);
  const unreadDividerRef = useRef<HTMLDivElement>(null);

  const isOnline = useOnlineStatus();
  const threadEndRef = useRef<HTMLDivElement>(null);
  const threadScrollContainerRef = useRef<HTMLDivElement>(null);
  const threadContentRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef<boolean>(true);
  const isUserInteractingScrollRef = useRef<boolean>(false);
  const programmaticScrollLockUntilRef = useRef<number>(0);
  const lastLayoutMetricsRef = useRef<{ scrollHeight: number; clientHeight: number }>({
    scrollHeight: 0,
    clientHeight: 0,
  });
  const nextLocalSeqRef = useRef<number>(Date.now());
  const nextGroupSeqRef = useRef<number>(Date.now());
  const allocateGroupLocalSeq = useCallback((existing: GroupMessage[], groupId: string): number => {
    let maxSeq = nextGroupSeqRef.current;
    for (let i = 0; i < existing.length; i += 1) {
      const item = existing[i];
      if (item.groupId === groupId) {
        const seq = item.localSeq ?? item.timestamp;
        if (seq > maxSeq) maxSeq = seq;
      }
    }
    const nextSeq = Math.max(Date.now(), maxSeq + 1);
    nextGroupSeqRef.current = nextSeq;
    return nextSeq;
  }, []);
  const [isThreadScrolledUp, setIsThreadScrolledUp] = useState(false);
  const [newMessagesBelowCount, setNewMessagesBelowCount] = useState(0);
  const [typingPeers, setTypingPeers] = useState<Record<string, boolean>>({});
  const typingClearTimersRef = useRef<Map<string, number>>(new Map());
  const localTypingStopTimerRef = useRef<number | null>(null);
  const lastTypingSentAtRef = useRef<Record<string, number>>({});
  const localTypingActivePeerRef = useRef<string | null>(null);
  const [recordingAudioPeers, setRecordingAudioPeers] = useState<Record<string, boolean>>({});
  const recordingAudioClearTimersRef = useRef<Map<string, number>>(new Map());
  const localRecordingActivePeerRef = useRef<string | null>(null);
  const localRecordingHeartbeatRef = useRef<number | null>(null);
  const onlinePeersRef = useRef<Record<string, boolean>>({});
  const prevThreadMetaRef = useRef<{
    peerId: string | null;
    view: string;
    locked: boolean;
    count: number;
    lastId: string | null;
    youtubeOpen: boolean;
  }>({
    peerId: null,
    view: 'chats',
    locked: false,
    count: 0,
    lastId: null,
    youtubeOpen: false,
  });
  const fileAttachInputRef = useRef<HTMLInputElement>(null);
  const peerLockRef = useRef<Map<string, Promise<unknown>>>(new Map());
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingChunksRef = useRef<BlobPart[]>([]);
  const recordingTimerRef = useRef<number | null>(null);

  const recVoiceMaskPipelineRef = useRef<VoiceMaskPipeline | null>(null);
  const iceServersCacheRef = useRef<{ expiresAt: number; servers: RTCIceServer[] } | null>(null);
  const getRelayBufferedAmountRef = useRef<() => number>(() => 0);
  const isRecordingVideoNoteRef = useRef<boolean>(false);
  isRecordingVideoNoteRef.current = isRecordingVideoNote;

  // Silent Video-Only Call refs
  const vcallPcRef = useRef<RTCPeerConnection | null>(null);
  const vcallLocalStreamRef = useRef<MediaStream | null>(null);
  const vcallRemoteStreamRef = useRef<MediaStream | null>(null);
  const vcallPendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const vcallRelayRef = useRef<EncryptedSilentVideoRelay | null>(null);
  const vcallRelayActiveIdRef = useRef<string | null>(null);
  const vcallRelayInitRef = useRef<{ callId: string; promise: Promise<void> } | null>(null);
  const vcallRelayKeyRef = useRef<{ callId: string; key: CryptoKey } | null>(null);
  const vcallRemoteCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const vcallFallbackTimerRef = useRef<number | null>(null);
  const vcallDisconnectTimerRef = useRef<number | null>(null);
  const vcallCameraOnRef = useRef<boolean>(true);
  const vcallFacingRef = useRef<'user' | 'environment'>('user');
  const activeVideoCallRef = useRef<{
    callId: string;
    peerId: string;
    peerName: string;
    status: SilentVideoCallStatus;
    remoteOfferSdp?: string;
  } | null>(null);

  // Group 1-to-N silent video broadcast refs (only broadcaster captures camera)
  const groupLiveStateRef = useRef<GroupLiveVideoState | null>(null);
  groupLiveStateRef.current = groupLiveState;
  const groupLiveLocalStreamRef = useRef<MediaStream | null>(null);
  const groupLiveBroadcasterRef = useRef<GroupLiveBroadcaster | null>(null);
  const groupLiveViewerRef = useRef<GroupLiveViewer | null>(null);
  const groupLiveRemoteCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const groupLiveViewersRef = useRef<
    Map<
      string,
      GroupLiveViewerTarget & {
        pc: RTCPeerConnection | null;
        transportMode: 'p2p' | 'relay';
        pendingIce: RTCIceCandidateInit[];
        fallbackTimer: number | null;
        disconnectTimer: number | null;
      }
    >
  >(new Map());
  const groupLiveViewerPcRef = useRef<RTCPeerConnection | null>(null);
  const groupLiveViewerPendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const groupLiveViewerFallbackTimerRef = useRef<number | null>(null);
  const groupLiveViewerDisconnectTimerRef = useRef<number | null>(null);
  const groupLiveViewerRelayActiveRef = useRef<boolean>(false);
  const groupLiveCameraOnRef = useRef<boolean>(true);
  const groupLiveFacingRef = useRef<'user' | 'environment'>('user');
  const groupLiveDismissedIdsRef = useRef<Set<string>>(new Set());
  const cleanupGroupLiveVideoRef = useRef<() => void>(() => {});
  const closeGroupLiveHostPeerRef = useRef<(peerId: string) => boolean>(() => false);
  const startGroupLiveHostPeerRef = useRef<
    (groupId: string, callId: string, viewerContact: Contact) => Promise<void>
  >(async () => {});
  const pendingEarlyGroupMessagesRef = useRef<
    Map<
      string,
      Array<{
        msgId: string;
        senderPeerId: string;
        senderName: string;
        text: string;
        timestamp: number;
        replyTo?: ReplyReference;
        receivedAt: number;
      }>
    >
  >(new Map());

  const tactilePlaybackRef = useRef<TactilePlaybackHandle | null>(null);
  const liveAudioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const overlayHideTimerRef = useRef<number | null>(null);
  const liveKeysRef = useRef<Array<{ peerId: string; label: string; keyB64: string }>>([]);
  const recipientSecretPhotoRef = useRef(recipientSecretPhoto);
  recipientSecretPhotoRef.current = recipientSecretPhoto;
  const hiddenAtRef = useRef<number | null>(null);

  useEffect(() => {
    saveAppearancePreferences(appearance);
    applyAppearancePreferences(appearance);
    const nextMask: VoiceMaskPreset = appearance.voiceMask ?? 'off';
    recVoiceMaskPipelineRef.current?.setPreset(nextMask);
  }, [appearance]);

  useEffect(() => {
    if (!identity) return;
    if (!identity.pqPublicKeyB64 || !identity.pqSecretKeyB64) {
      const pq = generatePqKeyPair();
      setIdentity((prev) =>
        prev && (!prev.pqPublicKeyB64 || !prev.pqSecretKeyB64)
          ? { ...prev, pqPublicKeyB64: pq.pqPublicKeyB64, pqSecretKeyB64: pq.pqSecretKeyB64 }
          : prev
      );
      return;
    }
    saveIdentity(identity);
  }, [identity]);

  useEffect(() => {
    saveContacts(contacts);
  }, [contacts]);

  useEffect(() => {
    saveMessages(messages);
  }, [messages]);

  useEffect(() => {
    saveGroups(groups);
  }, [groups]);

  useEffect(() => {
    saveGroupMessages(groupMessages);
  }, [groupMessages]);

  useEffect(() => {
    savePendingGroupInvites(pendingGroupInvites);
  }, [pendingGroupInvites]);

  useEffect(() => {
    saveBlockedGroupIds(blockedGroupIds);
  }, [blockedGroupIds]);

  useEffect(() => {
    saveOutbox(outbox);
  }, [outbox]);

  useEffect(() => {
    savePendingOutboxHandshakes(outboxHandshakes);
  }, [outboxHandshakes]);

  useEffect(() => {
    savePendingAliases(pendingAliases);
  }, [pendingAliases]);

  useEffect(() => {
    saveRevokedPeers(revokedPeers);
  }, [revokedPeers]);

  useEffect(() => {
    saveSearchablePreference(searchable);
  }, [searchable]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isTextField = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
    };
    const syncRestingHeight = () => {
      if (window.innerWidth >= 768) {
        lastViewportWidthRef.current = window.innerWidth;
        setRestingViewportHeight(null);
        return;
      }
      const widthChanged = Math.abs(window.innerWidth - lastViewportWidthRef.current) > 40;
      const currentH = window.innerHeight;
      if (widthChanged) {
        lastViewportWidthRef.current = window.innerWidth;
        setRestingViewportHeight(currentH);
        return;
      }
      setRestingViewportHeight((prev) => {
        if (prev === null || currentH >= prev) return currentH;
        // Large drops (>= 120px) indicate soft keyboard opening; keep resting height fixed
        if (prev - currentH < 120 && !isTextField(document.activeElement)) {
          return currentH;
        }
        return prev;
      });
    };
    const handleFocusOut = () => {
      window.setTimeout(() => {
        if (!isTextField(document.activeElement)) {
          if (window.scrollY !== 0) {
            window.scrollTo(0, 0);
          }
          syncRestingHeight();
        }
      }, 120);
    };
    syncRestingHeight();
    window.addEventListener('resize', syncRestingHeight);
    window.visualViewport?.addEventListener('resize', syncRestingHeight);
    document.addEventListener('focusout', handleFocusOut);
    return () => {
      window.removeEventListener('resize', syncRestingHeight);
      window.visualViewport?.removeEventListener('resize', syncRestingHeight);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  const identityRef = useRef(identity);
  const contactsRef = useRef(contacts);
  const messagesRef = useRef(messages);
  const groupsRef = useRef(groups);
  const groupMessagesRef = useRef(groupMessages);
  const pendingGroupInvitesRef = useRef(pendingGroupInvites);
  const blockedGroupIdsRef = useRef(blockedGroupIds);
  const outboxRef = useRef(outbox);
  const outboxHandshakesRef = useRef(outboxHandshakes);
  const pendingAliasesRef = useRef(pendingAliases);
  const revokedPeersRef = useRef(revokedPeers);
  const appearanceRef = useRef(appearance);
  const selectedPeerIdRef = useRef(selectedPeerId);
  const selectedGroupIdRef = useRef(selectedGroupId);
  const activeViewRef = useRef(activeView);
  const blindPushEnabledRef = useRef(blindPushEnabled);
  const pinConfigRef = useRef(pinConfig);
  const isAppLockedRef = useRef(isAppLocked);
  const isOnlineRef = useRef(isOnline);
  const isRecordingAudioRef = useRef(isRecordingAudio);
  isAppLockedRef.current = isAppLocked;
  const connectionStateRef = useRef<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const lastResumeAtRef = useRef<number>(Date.now());
  const sentReadIdsRef = useRef<Set<string>>(new Set());
  const sentGroupReadIdsRef = useRef<Set<string>>(new Set());
  const lastResyncSentAtRef = useRef<Record<string, number>>({});
  const autoResentOnResyncRef = useRef<Set<string>>(new Set());
  const lastCloudVaultSyncSigRef = useRef<string>('');
  const lastCloudVaultSyncAtRef = useRef<number>(0);
  const cloudVaultSyncInFlightRef = useRef<boolean>(false);
  const sendSilentRatchetResyncRef = useRef<(peerId: string) => Promise<void>>(async () => {});
  const sendRelayHandshakeRef = useRef<
    (type: 'relay:request' | 'relay:accept', toPeerId: string, silent?: boolean) => boolean
  >(() => false);
  const silentHandshakePeersRef = useRef<Set<string>>(new Set());
  const sendProfileAvatarToContactRef = useRef<
    (peerId: string, avatarDataUrl: string, fallbackContact?: Contact) => Promise<boolean>
  >(async () => false);
  const avatarAttemptKeyByPeerRef = useRef<Record<string, string>>({});
  const sentAvatarKeyByPeerRef = useRef<Record<string, string>>((() => {
    try {
      const raw = getSecureItem('selo_avatar_sync_v1');
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
    } catch {
      return {};
    }
  })());
  const persistSentAvatarMap = useCallback(() => {
    try {
      setSecureItem('selo_avatar_sync_v1', JSON.stringify(sentAvatarKeyByPeerRef.current));
    } catch {
      // Ignore storage quota errors
    }
  }, []);
  const [flashes, setFlashes] = useState<FlashItem[]>(() => loadFlashes());
  const [flashLog, setFlashLog] = useState<number[]>(() => loadFlashPublishLog());
  const [viewingFlashSession, setViewingFlashSession] = useState<{
    ownerPeerId: string;
    flashIds: string[];
  } | null>(null);
  const flashesRef = useRef<FlashItem[]>(flashes);
  flashesRef.current = flashes;
  const flashLogRef = useRef<number[]>(flashLog);
  flashLogRef.current = flashLog;
  const flashAttemptKeyByPeerRef = useRef<Set<string>>(new Set());
  const flashViewReceiptAttemptRef = useRef<Set<string>>(new Set());
  const sentFlashIdsByPeerRef = useRef<Record<string, string[]>>(loadFlashSyncMap());
  const persistSentFlashMap = useCallback(() => {
    saveFlashSyncMap(sentFlashIdsByPeerRef.current);
  }, []);
  const sendEncryptedMessageRef = useRef<
    (payload: {
      id: string;
      toPeerId: string;
      ciphertext: string;
      iv: string;
      timestamp: number;
      ephemeral?: boolean;
      silent?: boolean;
    }) => boolean
  >(() => false);
  const sendSealedMessageRef = useRef<
    (payload: {
      id: string;
      toTargetId: string;
      sealedEnvelope: string;
      timestamp: number;
      ephemeral?: boolean;
      silent?: boolean;
    }) => boolean
  >(() => false);
  const sendLivePulseRef = useRef<
    (payload: {
      id: string;
      toTargetId: string;
      fallbackToTargetId?: string;
      envelope: string;
      timestamp: number;
      ephemeral?: boolean;
    }) => boolean
  >(() => false);
  const fanOutGroupEventRef = useRef<
    (targetPeerIds: string[], event: GroupSyncEvent) => Promise<{ delivered: number; attempted: number }>
  >(async () => ({ delivered: 0, attempted: 0 }));
  identityRef.current = identity;
  contactsRef.current = contacts;
  messagesRef.current = messages;
  groupsRef.current = groups;
  groupMessagesRef.current = groupMessages;
  pendingGroupInvitesRef.current = pendingGroupInvites;
  blockedGroupIdsRef.current = blockedGroupIds;
  outboxRef.current = outbox;
  outboxHandshakesRef.current = outboxHandshakes;
  pendingAliasesRef.current = pendingAliases;
  revokedPeersRef.current = revokedPeers;
  appearanceRef.current = appearance;
  selectedPeerIdRef.current = selectedPeerId;
  selectedGroupIdRef.current = selectedGroupId;
  activeViewRef.current = activeView;
  blindPushEnabledRef.current = blindPushEnabled;
  pinConfigRef.current = pinConfig;
  isOnlineRef.current = isOnline;
  isRecordingAudioRef.current = isRecordingAudio;

  const dismissIncomingTactileOverlay = useCallback(() => {
    if (overlayHideTimerRef.current !== null) {
      window.clearTimeout(overlayHideTimerRef.current);
      overlayHideTimerRef.current = null;
    }
    if (liveAudioPlayerRef.current) {
      try {
        liveAudioPlayerRef.current.pause();
      } catch {
        // Ignore
      }
      liveAudioPlayerRef.current = null;
    }
    tactilePlaybackRef.current?.cancel();
    tactilePlaybackRef.current = null;
    setIncomingTactileOverlay(null);
  }, []);

  const triggerLiveOverlayFeedback = useCallback(
    (opts: {
      peerName: string;
      patternMs: number[];
      audioB64?: string;
      audioMime?: string;
      photoB64?: string;
      photoMime?: string;
      useRecipientPhoto?: boolean;
    }) => {
      dismissIncomingTactileOverlay();

      const photoPrivacy = appearanceRef.current.backgroundLivePhoto ?? 'always';
      const photoSourcePrivacy = appearanceRef.current.livePhotoSourcePrivacy ?? 'both';
      const audioPrivacy = appearanceRef.current.backgroundLiveAudio ?? 'always';
      const isVisible = typeof document === 'undefined' || document.visibilityState === 'visible';
      const allowPhotoOnScreen =
        photoPrivacy !== 'off' &&
        (photoPrivacy === 'always' || (!isAppLockedRef.current && isVisible));
      const allowedSenderPhoto = photoSourcePrivacy === 'secret-only' ? '' : (opts.photoB64 || '');
      const rawPhotoDataUrl = allowedSenderPhoto
        ? `data:${opts.photoMime || 'image/jpeg'};base64,${allowedSenderPhoto}`
        : opts.useRecipientPhoto && recipientSecretPhotoRef.current
          ? `data:image/jpeg;base64,${recipientSecretPhotoRef.current}`
          : undefined;
      const photoDataUrl = allowPhotoOnScreen ? rawPhotoDataUrl : undefined;

      const allowAudioPlayback = Boolean(opts.audioB64) && (!isAppLockedRef.current || audioPrivacy !== 'off');
      const hasAudio = allowAudioPlayback;
      const patternDurationMs = opts.patternMs.reduce(
        (acc, v) => acc + (Number.isFinite(v) && v > 0 ? v : 0),
        0
      );
      const minHoldMs = Math.max(
        patternDurationMs + 350,
        photoDataUrl ? 7000 : 0
      );
      const maxHoldMs = Math.max(
        minHoldMs,
        hasAudio ? 62_000 : 0
      );
      const startedOverlayAt = Date.now();

      let hardwareTriggered = false;
      const handle = playTactilePulse(opts.patternMs, {
        onStepChange: (vibratingNow) => {
          setIncomingTactileOverlay((prev) =>
            prev
              ? { ...prev, vibratingNow }
              : {
                  peerName: opts.peerName,
                  vibratingNow,
                  hardwareTriggered,
                  hasAudio,
                  photoDataUrl,
                }
          );
        },
      });
      hardwareTriggered = handle.hardwareTriggered;
      tactilePlaybackRef.current = handle;

      if (allowAudioPlayback && opts.audioB64) {
        const audioEl = playBase64AudioClip(
          opts.audioB64,
          opts.audioMime || 'audio/webm'
        );
        liveAudioPlayerRef.current = audioEl;
        if (audioEl) {
          const scheduleDismissAfterAudio = () => {
            if (liveAudioPlayerRef.current !== audioEl) return;
            const elapsed = Date.now() - startedOverlayAt;
            const remainingMs = Math.max(450, minHoldMs - elapsed);
            if (overlayHideTimerRef.current !== null) {
              window.clearTimeout(overlayHideTimerRef.current);
            }
            overlayHideTimerRef.current = window.setTimeout(() => {
              dismissIncomingTactileOverlay();
            }, remainingMs);
          };
          audioEl.addEventListener('ended', scheduleDismissAfterAudio, { once: true });
          audioEl.addEventListener('error', scheduleDismissAfterAudio, { once: true });
        }
      }

      setIncomingTactileOverlay({
        peerName: opts.peerName,
        vibratingNow: opts.patternMs.length > 0,
        hardwareTriggered,
        hasAudio,
        photoDataUrl,
      });

      overlayHideTimerRef.current = window.setTimeout(() => {
        dismissIncomingTactileOverlay();
      }, maxHoldMs);
    },
    [dismissIncomingTactileOverlay]
  );

  const enqueueOutboxItem = useCallback((item: QueuedOutboxItem) => {
    setOutbox((prev) => {
      if (prev.some((x) => x.id === item.id)) return prev;
      const next = [...prev, item].slice(-80);
      outboxRef.current = next;
      return next;
    });
  }, []);

  const sendOrQueueHandshake = useCallback((peerId: string, silent?: boolean) => {
    const sent = sendRelayHandshakeRef.current('relay:request', peerId, silent);
    if (sent) {
      silentHandshakePeersRef.current.delete(peerId);
      return;
    }
    if (silent) {
      silentHandshakePeersRef.current.add(peerId);
    } else {
      silentHandshakePeersRef.current.delete(peerId);
    }
    setOutboxHandshakes((prev) => {
      if (prev.includes(peerId)) return prev;
      const next = [...prev, peerId].slice(-50);
      outboxHandshakesRef.current = next;
      return next;
    });
  }, []);

  const withPeerLock = useCallback(<T,>(peerId: string, task: () => Promise<T>): Promise<T> => {
    const prev = peerLockRef.current.get(peerId) || Promise.resolve();
    const next = prev.then(task, task);
    peerLockRef.current.set(
      peerId,
      next.catch(() => undefined)
    );
    return next;
  }, []);

  const updateContactRatchet = useCallback((peerId: string, nextRatchet: RatchetState) => {
    contactsRef.current = contactsRef.current.map((c) =>
      c.peerId === peerId ? { ...c, ratchet: nextRatchet } : c
    );
    setContacts((prev) =>
      prev.map((c) => (c.peerId === peerId ? { ...c, ratchet: nextRatchet } : c))
    );
  }, []);

  const handleResetRatchet = useCallback((peerId: string) => {
    contactsRef.current = contactsRef.current.map((c) =>
      c.peerId === peerId ? { ...c, ratchet: undefined } : c
    );
    setContacts((prev) =>
      prev.map((c) => (c.peerId === peerId ? { ...c, ratchet: undefined } : c))
    );
  }, []);

  const unrevokePeerIds = useCallback((ids: Array<string | undefined>) => {
    const clean = ids.filter((x): x is string => Boolean(x));
    if (clean.length === 0) return;
    setRevokedPeers((prev) => {
      const next = prev.filter((id) => !clean.includes(id));
      revokedPeersRef.current = next;
      return next;
    });
  }, []);

  const upsertContact = useCallback(
    (contact: Contact, switchToChat = true) => {
      unrevokePeerIds([contact.peerId, contact.theirAliasId]);
      setContacts((prev) => {
        const idx = prev.findIndex((c) => c.peerId === contact.peerId);
        if (idx === -1 && sentAvatarKeyByPeerRef.current[contact.peerId] !== undefined) {
          delete sentAvatarKeyByPeerRef.current[contact.peerId];
          persistSentAvatarMap();
        }
        const next =
          idx === -1
            ? [contact, ...prev]
            : prev.map((item, i) => {
                if (i !== idx) return item;
                const sameKey =
                  item.publicKeyJwk.crv === contact.publicKeyJwk.crv &&
                  item.publicKeyJwk.x === contact.publicKeyJwk.x &&
                  item.publicKeyJwk.y === contact.publicKeyJwk.y;
                if (!sameKey) {
                  seloSentinelAI.recordThreat({
                    type: 'CRYPTO_HANDSHAKE_ATTEMPT',
                    severity: 'critical',
                    source: 'Trava de Chave de Contato',
                    description: `Troca inesperada de chave detectada para ${item.displayName} (${item.peerId.slice(0, 12)}).`,
                    mitigationAction:
                      'Chave original mantida travada. Envios bloqueados até confirmação manual em Verificação de Segurança.',
                    dedupeKey: `key-swap:${item.peerId}:${contact.fingerprint}`,
                    dedupeMs: 30_000,
                  });
                  seloMotorTelemetry.emit({
                    module: 'ratchet',
                    trace: 'sentinel-core',
                    direction: 'block',
                    label: `Troca de chave bloqueada: ${item.displayName}`,
                    detail: `Nova impressão ${contact.fingerprint} rejeitada até confirmação`,
                    status: 'blocked',
                  });
                  return {
                    ...item,
                    verified: false,
                    keyChangeBlocked: true,
                    pendingNewKeyFingerprint: contact.fingerprint,
                  };
                }
                return {
                  ...item,
                  displayName: contact.displayName || item.displayName,
                  publicKeyJwk: item.publicKeyJwk,
                  fingerprint: item.fingerprint,
                  safetyDigits: item.safetyDigits,
                  safetySymbols: item.safetySymbols,
                  pqPublicKeyB64: item.pqPublicKeyB64 || contact.pqPublicKeyB64,
                  source: item.source || contact.source,
                  myLocalIdentity: item.myLocalIdentity || contact.myLocalIdentity,
                  myAliasId: item.myAliasId || contact.myAliasId,
                  theirAliasId: item.theirAliasId || contact.theirAliasId,
                };
              });
        contactsRef.current = next;
        return next;
      });
      if (switchToChat) {
        setSelectedPeerId(contact.peerId);
        setActiveView('chats');
      }
    },
    [persistSentAvatarMap, unrevokePeerIds]
  );

  const deliverRatchetPayload = useCallback(
    async (
      latestContact: Contact,
      rawPacket: string,
      envelopeId: string,
      timestamp: number,
      ephemeral?: boolean,
      outboxKind: 'chat' | 'control' = 'chat',
      silent?: boolean,
      groupId?: string
    ): Promise<boolean> => {
      const myId = identityRef.current;
      if (!myId) return false;
      if (latestContact.keyChangeBlocked) {
        seloMotorTelemetry.emit({
          module: 'ratchet',
          trace: 'sentinel-core',
          direction: 'block',
          label: `Envio pausado (${latestContact.displayName})`,
          detail: 'Chave alterada aguardando confirmação em Verificação de Segurança',
          status: 'blocked',
        });
        return false;
      }
      const effId = latestContact.myLocalIdentity || myId;
      const targetId = latestContact.theirAliasId || latestContact.peerId;
      const useSealed = appearanceRef.current.sealedSender !== false;
      const isSilentPacket = Boolean(silent) || outboxKind === 'control';

      if (useSealed) {
        const groupTag = groupId
          ? await computeGroupMuteTag({
              routingId: targetId,
              groupId,
              senderPeerId: effId.peerId,
            })
          : undefined;
        const sealedEnvelope = await sealMessageForRecipient({
          recipientPublicKeyJwk: latestContact.publicKeyJwk,
          recipientPqPublicKeyB64: latestContact.pqPublicKeyB64,
          recipientRoutingId: targetId,
          senderPeerId: effId.peerId,
          senderPublicKeyJwk: effId.publicKeyJwk,
          senderPqPublicKeyB64: effId.pqPublicKeyB64,
          senderName: myId.displayName,
          innerId: envelopeId,
          iv: 'dr3',
          ciphertext: rawPacket,
          timestamp,
          ...(groupTag ? { groupTag } : {}),
        });

        const sent =
          connectionStateRef.current === 'connected'
            ? sendSealedMessageRef.current({
                id: envelopeId,
                toTargetId: targetId,
                sealedEnvelope,
                timestamp,
                ephemeral,
                ...(isSilentPacket ? { silent: true } : {}),
              })
            : false;

        if (!sent && !ephemeral) {
          enqueueOutboxItem({
            id: envelopeId,
            toPeerId: latestContact.peerId,
            toTargetId: targetId,
            sealedEnvelope,
            ciphertext: rawPacket,
            iv: 'dr3',
            timestamp,
            kind: outboxKind,
            ...(isSilentPacket ? { silent: true } : {}),
          });
        }
        return sent;
      }

      const sent =
        connectionStateRef.current === 'connected'
          ? sendEncryptedMessageRef.current({
              id: envelopeId,
              toPeerId: latestContact.peerId,
              ciphertext: rawPacket,
              iv: 'dr3',
              timestamp,
              ephemeral,
              ...(isSilentPacket ? { silent: true } : {}),
            })
          : false;

      if (!sent && !ephemeral) {
        enqueueOutboxItem({
          id: envelopeId,
          toPeerId: latestContact.peerId,
          ciphertext: rawPacket,
          iv: 'dr3',
          timestamp,
          kind: outboxKind,
          ...(isSilentPacket ? { silent: true } : {}),
        });
      }
      return sent;
    },
    [enqueueOutboxItem]
  );

  const sendSilentRatchetResync = useCallback(
    async (peerId: string) => {
      const now = Date.now();
      if (now - (lastResyncSentAtRef.current[peerId] || 0) < 5_000) return;
      const myId = identityRef.current;
      const currentContact = contactsRef.current.find((c) => c.peerId === peerId);
      if (!myId || !currentContact || currentContact.keyChangeBlocked) return;
      lastResyncSentAtRef.current[peerId] = now;

      await withPeerLock(peerId, async () => {
        try {
          const latest = contactsRef.current.find((c) => c.peerId === peerId);
          if (!latest || latest.keyChangeBlocked) return;
          const resetContact: Contact = { ...latest, ratchet: undefined };
          const effId = resetContact.myLocalIdentity || myId;
          const wireBytes = padWirePayload(
            encodeControlWirePayload({
              action: 'ratchet-resync',
              epochTs: now,
              sentAt: now,
            })
          );
          const res = await ratchetEncryptBytes(effId, resetContact, wireBytes);
          updateContactRatchet(resetContact.peerId, res.nextRatchet);
          await deliverRatchetPayload(
            resetContact,
            res.rawPacket,
            res.envelope.id,
            res.envelope.ts,
            false,
            'control'
          );
        } catch {
          // Silent retry on next out-of-sync packet
        }
      });
    },
    [deliverRatchetPayload, updateContactRatchet, withPeerLock]
  );
  sendSilentRatchetResyncRef.current = sendSilentRatchetResync;

  const handleCycleVoiceMask = useCallback(() => {
    setAppearance((prev) => {
      const current = prev.voiceMask ?? 'off';
      const idx = VOICE_MASK_OPTIONS.findIndex((o) => o.id === current);
      const next = VOICE_MASK_OPTIONS[(idx + 1) % VOICE_MASK_OPTIONS.length].id;
      return { ...prev, voiceMask: next };
    });
  }, []);

  const handleCreateDisposableAlias = useCallback((alias: PendingAliasRecord) => {
    setPendingAliases((prev) => {
      const filtered = prev.filter(
        (p) => p.peerId !== alias.peerId && p.mailboxId !== alias.mailboxId
      );
      const next = [alias, ...filtered].slice(0, 30);
      pendingAliasesRef.current = next;
      return next;
    });
  }, []);

  const handleRotateContactAlias = useCallback(
    async (peerId: string) => {
      const myId = identityRef.current;
      if (!myId) return;
      const newBox = generateDisposableMailboxId();
      let updatedContact: Contact | null = null;
      setContacts((prev) => {
        const next = prev.map((c) => {
          if (c.peerId !== peerId) return c;
          updatedContact = { ...c, myAliasId: newBox };
          return updatedContact;
        });
        contactsRef.current = next;
        return next;
      });
      if (!updatedContact) return;
      const contactSnapshot: Contact = updatedContact;
      const effId = contactSnapshot.myLocalIdentity || myId;

      await withPeerLock(peerId, async () => {
        const latest =
          contactsRef.current.find((c) => c.peerId === peerId) || contactSnapshot;
        const wireBytes = padWirePayload(
          encodeControlWirePayload({
            action: 'alias-sync',
            mailboxId: newBox,
            sentAt: Date.now(),
          })
        );
        const res = await ratchetEncryptBytes(effId, latest, wireBytes);
        updateContactRatchet(latest.peerId, res.nextRatchet);
        await deliverRatchetPayload(
          latest,
          res.rawPacket,
          res.envelope.id,
          res.envelope.ts,
          false,
          'control'
        );
      });
    },
    [deliverRatchetPayload, updateContactRatchet, withPeerLock]
  );

  const setPeerTyping = useCallback((peerId: string, isTyping: boolean) => {
    const existingTimer = typingClearTimersRef.current.get(peerId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      typingClearTimersRef.current.delete(peerId);
    }
    if (isTyping) {
      setTypingPeers((prev) => (prev[peerId] ? prev : { ...prev, [peerId]: true }));
      const timeoutId = window.setTimeout(() => {
        typingClearTimersRef.current.delete(peerId);
        setTypingPeers((prev) => {
          if (!prev[peerId]) return prev;
          const next = { ...prev };
          delete next[peerId];
          return next;
        });
      }, 5500);
      typingClearTimersRef.current.set(peerId, timeoutId);
    } else {
      setTypingPeers((prev) => {
        if (!prev[peerId]) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
    }
  }, []);

  const setPeerRecordingAudio = useCallback((peerId: string, isRecording: boolean) => {
    const existingTimer = recordingAudioClearTimersRef.current.get(peerId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      recordingAudioClearTimersRef.current.delete(peerId);
    }
    if (isRecording) {
      setRecordingAudioPeers((prev) => (prev[peerId] ? prev : { ...prev, [peerId]: true }));
      const timeoutId = window.setTimeout(() => {
        recordingAudioClearTimersRef.current.delete(peerId);
        setRecordingAudioPeers((prev) => {
          if (!prev[peerId]) return prev;
          const next = { ...prev };
          delete next[peerId];
          return next;
        });
      }, 5500);
      recordingAudioClearTimersRef.current.set(peerId, timeoutId);
    } else {
      setRecordingAudioPeers((prev) => {
        if (!prev[peerId]) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
    }
  }, []);

  const appendMessageIdempotent = useCallback((msg: ChatMessage) => {
    const baseMsg: ChatMessage = msg;
    if (baseMsg.direction === 'incoming') {
      setPeerTyping(baseMsg.contactPeerId, false);
      setPeerRecordingAudio(baseMsg.contactPeerId, false);
    }

    setMessages((prev) => {
      if (prev.some((m) => m.id === baseMsg.id)) return prev;
      let maxPeerSeq = nextLocalSeqRef.current;
      for (let i = 0; i < prev.length; i += 1) {
        const item = prev[i];
        if (item.contactPeerId === baseMsg.contactPeerId) {
          const seq = item.localSeq ?? item.timestamp;
          if (seq > maxPeerSeq) maxPeerSeq = seq;
        }
      }
      const nextSeq = baseMsg.localSeq ?? Math.max(Date.now(), maxPeerSeq + 1);
      nextLocalSeqRef.current = nextSeq;
      return [...prev, { ...baseMsg, localSeq: nextSeq }];
    });
    setContacts((prev) =>
      prev.map((c) =>
        c.peerId === baseMsg.contactPeerId
          ? { ...c, lastMessageAt: Math.max(c.lastMessageAt || 0, baseMsg.timestamp) }
          : c
      )
    );
  }, [setPeerTyping, setPeerRecordingAudio]);

  const appendGroupSystemMessage = useCallback(
    (groupId: string, msgId: string, text: string, timestamp: number) => {
      const cleanText = text.trim().slice(0, 240);
      if (!groupId || !msgId || !cleanText) return;
      const ts = Number.isFinite(timestamp) && timestamp > 0 ? timestamp : Date.now();
      setGroupMessages((prev) => {
        if (prev.some((m) => m.id === msgId)) return prev;
        const localSeq = allocateGroupLocalSeq(prev, groupId);
        const sysMsg: GroupMessage = {
          id: msgId,
          groupId,
          senderPeerId: 'system',
          senderName: 'Sistema',
          direction: 'system',
          text: cleanText,
          timestamp: ts,
          localSeq,
          status: 'received',
        };
        const next = [...prev, sysMsg].slice(-1000);
        groupMessagesRef.current = next;
        return next;
      });
      setGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? { ...g, lastMessageAt: Math.max(g.lastMessageAt || 0, ts), updatedAt: Math.max(g.updatedAt || 0, ts) }
            : g
        )
      );
    },
    []
  );

  const notifyIfNeeded = useCallback(
    (_senderName: string, peerId: string, _body: string, blindSafeBody?: string, groupId?: string) => {
      if (typeof document === 'undefined') return;
      if (!groupId && contactsRef.current.find((c) => c.peerId === peerId)?.muted) return;
      const isHidden = document.visibilityState !== 'visible';
      if (hasNativeAndroidNotifications()) {
        // On Android APK, never pop an OS notification when the user is already inside the app.
        if (!isHidden) return;
        const explicitlyDisabled = localStorage.getItem('selo_blind_push_enabled_v1') === 'false';
        const permGranted = getNotificationPermission() === 'granted';
        if (!blindPushEnabledRef.current && (explicitlyDisabled || !permGranted)) return;
      } else {
        if (!blindPushEnabledRef.current) return;
        const recentlyResumed = Date.now() - lastResumeAtRef.current < 3000;
        if (recentlyResumed) return;
        const isBackground = isHidden || !document.hasFocus();
        const isDifferentChat = groupId
          ? selectedGroupIdRef.current !== groupId
          : selectedPeerIdRef.current !== peerId;
        if (!isBackground && !isDifferentChat) return;
      }
      const safeBody =
        blindSafeBody === 'Chamada de vídeo criptografada no Selochat'
          ? blindSafeBody
          : 'Nova atividade criptografada aguardando.';
      void showSeloNotification({
        title: 'Selo',
        body: safeBody,
        tag: blindSafeBody ? 'selo-blind-video-call' : 'selo-blind-activity',
      });
    },
    []
  );

  const handleIncomingRelayMessage = useCallback(
    async (incoming: IncomingRelayMessage, matchedContactOverride?: Contact) => {
      const myId = identityRef.current;
      if (!myId) return;

      let contact =
        matchedContactOverride ||
        contactsRef.current.find((c) => c.peerId === incoming.fromPeerId);
      if (!contact) {
        const derived = await derivePeerIdAndFingerprint(incoming.fromPublicKeyJwk);
        if (
          revokedPeersRef.current.includes(incoming.fromPeerId) ||
          revokedPeersRef.current.includes(derived.peerId)
        ) {
          seloSentinelAI.recordThreat({
            type: 'ANOMALY_DETECTED',
            severity: 'medium',
            source: 'Filtro de Pares Revogados',
            description: `Mensagem recebida de contato bloqueado/revogado (${derived.peerId.slice(0, 12)}).`,
            mitigationAction: 'Pacote descartado silenciosamente antes da descriptografia.',
            dedupeKey: `revoked:${derived.peerId}`,
            dedupeMs: 15_000,
          });
          return;
        }
        const safety = await computeSafetyVerification(myId.publicKeyJwk, incoming.fromPublicKeyJwk);
        contact = {
          peerId: derived.peerId,
          displayName: incoming.fromName,
          publicKeyJwk: incoming.fromPublicKeyJwk,
          fingerprint: derived.fingerprint,
          safetyDigits: safety.digits,
          safetySymbols: safety.symbols,
          verified: false,
          source: 'local-network',
          addedAt: Date.now(),
          myAliasId: generateDisposableMailboxId(),
        };
        contactsRef.current = [contact, ...contactsRef.current];
        setContacts((prev) => (prev.some((c) => c.peerId === contact!.peerId) ? prev : [contact!, ...prev]));
        setPendingRequests((prev) => prev.filter((p) => p.fromPeerId !== contact!.peerId));
      }

      const peerId = contact.peerId;
      await withPeerLock(peerId, async () => {
        const latestContact = contactsRef.current.find((c) => c.peerId === peerId) || contact!;
        const effectiveId = latestContact.myLocalIdentity || myId;
        try {
          if (incoming.iv === 'dr3' || incoming.ciphertext.startsWith('SELO-DR3:')) {
            const env = parseRatchetTextPacket(incoming.ciphertext);
            if (!env || env.fromPeerId !== latestContact.peerId || env.toPeerId !== effectiveId.peerId) {
              seloSentinelAI.recordThreat({
                type: 'ANOMALY_DETECTED',
                severity: 'high',
                source: `Par ${latestContact.displayName}`,
                description: 'Envelope Double Ratchet com remetente/destinatário divergente ou corrompido.',
                mitigationAction: 'Pacote inválido rejeitado pelo verificador de integridade.',
                dedupeKey: `invalid-env:${latestContact.peerId}`,
                dedupeMs: 10_000,
              });
              return;
            }
            const res = await ratchetDecryptBytes(effectiveId, latestContact, env);
            updateContactRatchet(latestContact.peerId, res.nextRatchet);

            const decoded = decodeWirePayload(res.data);

            if (decoded.kind === 'group') {
              const ev = decoded.event;
              const myId = identityRef.current;
              if (!myId) return;
              const senderPeerId = latestContact.peerId;
              const senderName = latestContact.displayName || ev.senderName || 'Contato';
              const existing = groupsRef.current.find((g) => g.id === ev.groupId);

              if (ev.action === 'invite') {
                if (!ev.groupName) return;
                if (blockedGroupIdsRef.current.includes(ev.groupId)) return;
                if (existing) return;
                const creatorId = ev.creatorPeerId || senderPeerId;
                const computedCount =
                  typeof ev.memberCount === 'number' && ev.memberCount >= 1
                    ? ev.memberCount
                    : Array.isArray(ev.members) && ev.members.length > 0
                    ? Math.max(1, ev.members.length - 1)
                    : 1;
                const inviteAvatar =
                  ev.avatarDataUrl && isValidSafeAvatarDataUrl(ev.avatarDataUrl)
                    ? ev.avatarDataUrl
                    : undefined;
                const inviteRecord: PendingGroupInvite = {
                  groupId: ev.groupId,
                  groupName: ev.groupName.slice(0, 48),
                  creatorPeerId: creatorId,
                  inviterPeerId: senderPeerId,
                  inviterName: senderName,
                  memberCount: Math.min(computedCount, MAX_GROUP_MEMBERS),
                  ...(inviteAvatar ? { avatarDataUrl: inviteAvatar } : {}),
                  receivedAt: ev.sentAt || incoming.timestamp,
                };
                const alreadyPending = pendingGroupInvitesRef.current.some(
                  (inv) => inv.groupId === ev.groupId
                );
                setPendingGroupInvites((prev) => [
                  inviteRecord,
                  ...prev.filter((inv) => inv.groupId !== ev.groupId),
                ]);
                if (!alreadyPending) {
                  notifyIfNeeded(
                    inviteRecord.groupName,
                    senderPeerId,
                    `${senderName} convidou você para o grupo ${inviteRecord.groupName}`,
                    undefined,
                    inviteRecord.groupId
                  );
                }
                return;
              }

              if (!existing) return;

              const promotePendingInviteMember = (targetGroup: SeloGroup, tsOverride?: number): SeloGroup | null => {
                if (targetGroup.creatorPeerId !== myId.peerId) return null;
                const pendingEntry = (targetGroup.pendingInvites || []).find(
                  (m) => m.peerId === senderPeerId
                );
                if (!pendingEntry) return null;
                if (targetGroup.members.some((m) => m.peerId === senderPeerId)) return null;
                if (targetGroup.members.length >= MAX_GROUP_MEMBERS) return null;
                const updatedAt = tsOverride || Date.now();
                const acceptedMember: GroupMember = {
                  peerId: latestContact.peerId,
                  displayName: latestContact.displayName || pendingEntry.displayName,
                  publicKeyJwk: latestContact.publicKeyJwk,
                  ...(latestContact.pqPublicKeyB64
                    ? { pqPublicKeyB64: latestContact.pqPublicKeyB64 }
                    : {}),
                  joinedAt: updatedAt,
                };
                const nextMembers = [...targetGroup.members, acceptedMember].slice(0, MAX_GROUP_MEMBERS);
                const nextPending = (targetGroup.pendingInvites || []).filter(
                  (m) => m.peerId !== senderPeerId
                );
                const updatedGroup: SeloGroup = {
                  ...targetGroup,
                  members: nextMembers,
                  pendingInvites: nextPending,
                  updatedAt,
                };
                setGroups((prev) => {
                  const next = prev.map((g) => (g.id === targetGroup.id ? updatedGroup : g));
                  groupsRef.current = next;
                  return next;
                });
                const broadcastTargets = nextMembers.map((m) => m.peerId);
                appendGroupSystemMessage(
                  targetGroup.id,
                  `gsys_join_${targetGroup.id}_${acceptedMember.peerId}_${updatedAt}`,
                  `${acceptedMember.displayName} entrou no grupo`,
                  updatedAt
                );
                const addMemberEvent: GroupSyncEvent = {
                  action: 'add-member',
                  groupId: targetGroup.id,
                  groupName: targetGroup.name,
                  creatorPeerId: targetGroup.creatorPeerId,
                  targetPeerId: acceptedMember.peerId,
                  targetName: acceptedMember.displayName,
                  members: nextMembers,
                  ...(targetGroup.avatarDataUrl && isValidSafeAvatarDataUrl(targetGroup.avatarDataUrl)
                    ? { avatarDataUrl: targetGroup.avatarDataUrl }
                    : {}),
                  senderName: myId.displayName,
                  sentAt: updatedAt,
                };
                // Run outside the current withPeerLock(senderPeerId) to prevent self-deadlock.
                window.setTimeout(() => {
                  void fanOutGroupEventRef.current(broadcastTargets, addMemberEvent);
                }, 0);
                return updatedGroup;
              };

              if (ev.action === 'invite-accept') {
                promotePendingInviteMember(existing, ev.sentAt);
                return;
              }

              if (ev.action === 'invite-decline') {
                if (existing.creatorPeerId !== myId.peerId) return;
                if (!(existing.pendingInvites || []).some((m) => m.peerId === senderPeerId)) return;
                setGroups((prev) => {
                  const next = prev.map((g) =>
                    g.id === existing.id
                      ? {
                          ...g,
                          pendingInvites: (g.pendingInvites || []).filter(
                            (m) => m.peerId !== senderPeerId
                          ),
                          updatedAt: ev.sentAt || Date.now(),
                        }
                      : g
                  );
                  groupsRef.current = next;
                  return next;
                });
                return;
              }

              let activeExisting = existing;
              let isSenderMember = activeExisting.members.some((m) => m.peerId === senderPeerId);
              if (!isSenderMember && (ev.action === 'message' || ev.action === 'file')) {
                const promoted = promotePendingInviteMember(activeExisting, ev.sentAt || incoming.timestamp);
                if (promoted) {
                  activeExisting = promoted;
                  isSenderMember = true;
                }
              }

              if (!isSenderMember) {
                // Non-creator member may receive a newly joined member's 1st message slightly before add-member arrives.
                if (ev.action === 'message' && ev.msgId && ev.text && ev.text.trim()) {
                  const nowTs = Date.now();
                  const msgId = ev.msgId.slice(0, 64);
                  const msgText = ev.text.trim().slice(0, 4000);
                  const existingBuf = (pendingEarlyGroupMessagesRef.current.get(activeExisting.id) || [])
                    .filter((item) => nowTs - item.receivedAt < 120_000 && item.msgId !== msgId);
                  existingBuf.push({
                    msgId,
                    senderPeerId,
                    senderName,
                    text: msgText,
                    timestamp: ev.sentAt || incoming.timestamp,
                    ...(ev.replyTo ? { replyTo: ev.replyTo } : {}),
                    receivedAt: nowTs,
                  });
                  pendingEarlyGroupMessagesRef.current.set(
                    activeExisting.id,
                    existingBuf.slice(-30)
                  );
                }
                return;
              }

              if (ev.action === 'message') {
                if (!ev.msgId || !ev.text || !ev.text.trim()) return;
                const msgId = ev.msgId.slice(0, 64);
                const msgText = ev.text.trim().slice(0, 4000);
                setGroupMessages((prev) => {
                  if (prev.some((m) => m.id === msgId)) return prev;
                  const localSeq = allocateGroupLocalSeq(prev, activeExisting.id);
                  const next = [
                    ...prev,
                    {
                      id: msgId,
                      groupId: activeExisting.id,
                      senderPeerId,
                      senderName,
                      direction: 'incoming' as const,
                      text: msgText,
                      timestamp: ev.sentAt || incoming.timestamp,
                      localSeq,
                      status: 'received' as const,
                      ...(ev.replyTo ? { replyTo: ev.replyTo } : {}),
                    },
                  ].slice(-1000);
                  groupMessagesRef.current = next;
                  return next;
                });
                setGroups((prev) => {
                  const next = prev.map((g) =>
                    g.id === activeExisting.id
                      ? {
                          ...g,
                          lastMessageAt: Math.max(g.lastMessageAt || 0, ev.sentAt || incoming.timestamp),
                          updatedAt: ev.sentAt || Date.now(),
                        }
                      : g
                  );
                  groupsRef.current = next;
                  return next;
                });
                if (selectedGroupIdRef.current !== activeExisting.id || activeViewRef.current !== 'chats' || isAppLockedRef.current) {
                  setUnreadByGroup((prev) => ({
                    ...prev,
                    [activeExisting.id]: (prev[activeExisting.id] || 0) + 1,
                  }));
                }
                if (!activeExisting.muted) {
                  notifyIfNeeded(
                    activeExisting.name,
                    senderPeerId,
                    `${senderName}: ${msgText.slice(0, 120)}`,
                    undefined,
                    activeExisting.id
                  );
                }
                return;
              }

              if (ev.action === 'file') {
                if (!ev.msgId || !ev.attachment) return;
                if (!ev.filePointer && !ev.inlineFileB64) return;
                const msgId = ev.msgId.slice(0, 64);
                const att = ev.attachment;
                const sandboxResult = seloThreatDefense.inspectFileInSandbox(
                  att.name,
                  att.mimeType,
                  att.size,
                  'incoming'
                );
                if (!sandboxResult.isSafe) return;
                if (groupMessagesRef.current.some((m) => m.id === msgId)) return;

                let fileBytes: Uint8Array | null = null;
                try {
                  if (ev.filePointer) {
                    fileBytes = await downloadAndDecryptAttachment(ev.filePointer, true);
                  } else if (ev.inlineFileB64) {
                    const bin = atob(ev.inlineFileB64);
                    const out = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
                    fileBytes = out;
                  }
                } catch {
                  return;
                }
                if (!fileBytes) return;

                const cleanBlob = new Blob([fileBytes as unknown as BlobPart], {
                  type: att.mimeType || 'application/octet-stream',
                });
                await saveAttachmentBlob(msgId, cleanBlob);
                const isAudio = (att.mimeType || '').toLowerCase().startsWith('audio/');
                const isImage = isPreviewableImageMime(att.mimeType || '');
                const isVideo = isSafeVideoAttachment(att.mimeType || '', att.name);
                const caption = isAudio
                  ? 'Mensagem de áudio'
                  : isImage
                  ? 'Foto'
                  : isVideo
                  ? att.isVideoNote
                    ? 'Vídeo rápido'
                    : 'Vídeo'
                  : att.name;

                setGroupMessages((prev) => {
                  if (prev.some((m) => m.id === msgId)) return prev;
                  const localSeq = allocateGroupLocalSeq(prev, activeExisting.id);
                  const next = [
                    ...prev,
                    {
                      id: msgId,
                      groupId: activeExisting.id,
                      senderPeerId,
                      senderName,
                      direction: 'incoming' as const,
                      text: caption,
                      timestamp: ev.sentAt || incoming.timestamp,
                      localSeq,
                      status: 'received' as const,
                      attachment: { ...att, size: fileBytes!.length },
                      ...(att.viewOnce ? { viewOnce: true } : {}),
                    },
                  ].slice(-1000);
                  groupMessagesRef.current = next;
                  return next;
                });
                setGroups((prev) => {
                  const next = prev.map((g) =>
                    g.id === activeExisting.id
                      ? { ...g, lastMessageAt: Math.max(g.lastMessageAt || 0, ev.sentAt || incoming.timestamp), updatedAt: ev.sentAt || Date.now() }
                      : g
                  );
                  groupsRef.current = next;
                  return next;
                });
                if (selectedGroupIdRef.current !== existing.id || activeViewRef.current !== 'chats' || isAppLockedRef.current) {
                  setUnreadByGroup((prev) => ({
                    ...prev,
                    [existing.id]: (prev[existing.id] || 0) + 1,
                  }));
                }
                if (!existing.muted) {
                  notifyIfNeeded(
                    existing.name,
                    senderPeerId,
                    `${senderName}: ${caption}`,
                    undefined,
                    existing.id
                  );
                }
                return;
              }

              if (ev.action === 'add-member') {
                if (senderPeerId !== existing.creatorPeerId || !Array.isArray(ev.members)) return;
                const nextMembers = ev.members.slice(0, MAX_GROUP_MEMBERS);
                const acceptedIds = new Set(nextMembers.map((m) => m.peerId));
                const prevMemberIds = new Set(existing.members.map((m) => m.peerId));
                const joinedTs = ev.sentAt || incoming.timestamp;
                const syncedAvatar =
                  ev.avatarDataUrl === ''
                    ? undefined
                    : ev.avatarDataUrl && isValidSafeAvatarDataUrl(ev.avatarDataUrl)
                    ? ev.avatarDataUrl
                    : undefined;
                setGroups((prev) => {
                  const next = prev.map((g) =>
                    g.id === existing.id
                      ? {
                          ...g,
                          name: ev.groupName ? ev.groupName.slice(0, 48) : g.name,
                          ...(ev.avatarDataUrl !== undefined ? { avatarDataUrl: syncedAvatar } : {}),
                          members: nextMembers,
                          pendingInvites: (g.pendingInvites || []).filter(
                            (m) => !acceptedIds.has(m.peerId)
                          ),
                          updatedAt: joinedTs,
                        }
                      : g
                  );
                  groupsRef.current = next;
                  return next;
                });
                if (ev.targetPeerId) {
                  const joinedMember = nextMembers.find((m) => m.peerId === ev.targetPeerId);
                  const joinedContact = contactsRef.current.find((c) => c.peerId === ev.targetPeerId);
                  const joinedName =
                    ev.targetPeerId === myId.peerId
                      ? myId.displayName
                      : joinedContact?.displayName || ev.targetName || joinedMember?.displayName || 'Membro';
                  appendGroupSystemMessage(
                    existing.id,
                    `gsys_join_${existing.id}_${ev.targetPeerId}_${joinedTs}`,
                    `${joinedName} entrou no grupo`,
                    joinedTs
                  );
                } else {
                  for (const m of nextMembers) {
                    if (!prevMemberIds.has(m.peerId)) {
                      const joinedContact = contactsRef.current.find((c) => c.peerId === m.peerId);
                      const joinedName =
                        m.peerId === myId.peerId
                          ? myId.displayName
                          : joinedContact?.displayName || m.displayName || 'Membro';
                      appendGroupSystemMessage(
                        existing.id,
                        `gsys_join_${existing.id}_${m.peerId}_${joinedTs}`,
                        `${joinedName} entrou no grupo`,
                        joinedTs
                      );
                    }
                  }
                }
                // Replay any early messages from newly added members that arrived before add-member.
                const buffered = pendingEarlyGroupMessagesRef.current.get(existing.id);
                if (buffered && buffered.length > 0) {
                  const nowTs = Date.now();
                  const toReplay = buffered.filter(
                    (item) => nowTs - item.receivedAt < 120_000 && acceptedIds.has(item.senderPeerId)
                  );
                  const remaining = buffered.filter(
                    (item) => nowTs - item.receivedAt < 120_000 && !acceptedIds.has(item.senderPeerId)
                  );
                  if (remaining.length > 0) {
                    pendingEarlyGroupMessagesRef.current.set(existing.id, remaining);
                  } else {
                    pendingEarlyGroupMessagesRef.current.delete(existing.id);
                  }
                  if (toReplay.length > 0) {
                    let latestTs = 0;
                    setGroupMessages((prev) => {
                      const next = [...prev];
                      for (const item of toReplay) {
                        if (next.some((m) => m.id === item.msgId)) continue;
                        if (item.timestamp > latestTs) latestTs = item.timestamp;
                        const localSeq = allocateGroupLocalSeq(next, existing.id);
                        next.push({
                          id: item.msgId,
                          groupId: existing.id,
                          senderPeerId: item.senderPeerId,
                          senderName: item.senderName,
                          direction: 'incoming' as const,
                          text: item.text,
                          timestamp: item.timestamp,
                          localSeq,
                          status: 'received' as const,
                          ...(item.replyTo ? { replyTo: item.replyTo } : {}),
                        });
                      }
                      const trimmed = next.slice(-1000);
                      groupMessagesRef.current = trimmed;
                      return trimmed;
                    });
                    if (latestTs > 0) {
                      setGroups((prev) => {
                        const next = prev.map((g) =>
                          g.id === existing.id
                            ? { ...g, lastMessageAt: Math.max(g.lastMessageAt || 0, latestTs), updatedAt: Math.max(g.updatedAt || 0, latestTs) }
                            : g
                        );
                        groupsRef.current = next;
                        return next;
                      });
                    }
                    if (
                      selectedGroupIdRef.current !== existing.id ||
                      activeViewRef.current !== 'chats' ||
                      isAppLockedRef.current
                    ) {
                      setUnreadByGroup((prev) => ({
                        ...prev,
                        [existing.id]: (prev[existing.id] || 0) + toReplay.length,
                      }));
                    }
                  }
                }
                return;
              }

              if (ev.action === 'remove-member') {
                if (senderPeerId !== existing.creatorPeerId || !ev.targetPeerId) return;
                if (ev.targetPeerId === myId.peerId) {
                  if (groupLiveStateRef.current?.groupId === existing.id) {
                    cleanupGroupLiveVideoRef.current();
                  }
                  setGroups((prev) => prev.filter((g) => g.id !== existing.id));
                  setGroupMessages((prev) => prev.filter((m) => m.groupId !== existing.id));
                  if (selectedGroupIdRef.current === existing.id) {
                    setSelectedGroupId(null);
                  }
                } else {
                  if (
                    groupLiveStateRef.current?.groupId === existing.id &&
                    groupLiveStateRef.current.role === 'host' &&
                    closeGroupLiveHostPeerRef.current(ev.targetPeerId)
                  ) {
                    const nextCount = groupLiveViewersRef.current.size;
                    setGroupLiveState((prev) =>
                      prev && prev.groupId === existing.id ? { ...prev, viewerCount: nextCount } : prev
                    );
                  }
                  if (
                    groupLiveStateRef.current?.groupId === existing.id &&
                    groupLiveStateRef.current.role === 'viewer' &&
                    groupLiveStateRef.current.hostPeerId === ev.targetPeerId
                  ) {
                    cleanupGroupLiveVideoRef.current();
                  }
                  const removeTs = ev.sentAt || incoming.timestamp;
                  const adminName =
                    latestContact.displayName ||
                    existing.members.find((m) => m.peerId === senderPeerId)?.displayName ||
                    ev.senderName ||
                    'Administrador';
                  const removedContact = contactsRef.current.find((c) => c.peerId === ev.targetPeerId);
                  const removedName =
                    removedContact?.displayName ||
                    existing.members.find((m) => m.peerId === ev.targetPeerId)?.displayName ||
                    ev.targetName ||
                    'Membro';
                  setGroups((prev) => {
                    const next = prev.map((g) =>
                      g.id === existing.id
                        ? {
                            ...g,
                            members: g.members.filter((m) => m.peerId !== ev.targetPeerId),
                            updatedAt: removeTs,
                          }
                        : g
                    );
                    groupsRef.current = next;
                    return next;
                  });
                  appendGroupSystemMessage(
                    existing.id,
                    `gsys_rm_${existing.id}_${ev.targetPeerId}_${removeTs}`,
                    `${adminName} removeu ${removedName} do grupo`,
                    removeTs
                  );
                }
                return;
              }

              if (ev.action === 'leave') {
                if (
                  groupLiveStateRef.current?.groupId === existing.id &&
                  groupLiveStateRef.current.role === 'host' &&
                  closeGroupLiveHostPeerRef.current(senderPeerId)
                ) {
                  const nextCount = groupLiveViewersRef.current.size;
                  setGroupLiveState((prev) =>
                    prev && prev.groupId === existing.id ? { ...prev, viewerCount: nextCount } : prev
                  );
                }
                if (
                  groupLiveStateRef.current?.groupId === existing.id &&
                  groupLiveStateRef.current.role === 'viewer' &&
                  groupLiveStateRef.current.hostPeerId === senderPeerId
                ) {
                  cleanupGroupLiveVideoRef.current();
                }
                const leaveTs = ev.sentAt || incoming.timestamp;
                const leaverName =
                  latestContact.displayName ||
                  existing.members.find((m) => m.peerId === senderPeerId)?.displayName ||
                  ev.senderName ||
                  'Membro';
                setGroups((prev) => {
                  const next = prev.map((g) => {
                    if (g.id !== existing.id) return g;
                    const nextMembers = g.members.filter((m) => m.peerId !== senderPeerId);
                    let nextCreatorPeerId = g.creatorPeerId;
                    if (senderPeerId === g.creatorPeerId) {
                      const candidate = ev.newCreatorPeerId?.trim();
                      if (candidate && nextMembers.some((m) => m.peerId === candidate)) {
                        nextCreatorPeerId = candidate;
                      } else if (nextMembers.length > 0) {
                        nextCreatorPeerId = nextMembers[0].peerId;
                      }
                    }
                    return {
                      ...g,
                      creatorPeerId: nextCreatorPeerId,
                      members: nextMembers,
                      updatedAt: leaveTs,
                    };
                  });
                  groupsRef.current = next;
                  return next;
                });
                appendGroupSystemMessage(
                  existing.id,
                  `gsys_leave_${existing.id}_${senderPeerId}_${leaveTs}`,
                  `${leaverName} saiu do grupo`,
                  leaveTs
                );
                return;
              }

              if (ev.action === 'dissolve') {
                if (senderPeerId !== existing.creatorPeerId) return;
                if (groupLiveStateRef.current?.groupId === existing.id) {
                  cleanupGroupLiveVideoRef.current();
                }
                const idsToDelete = groupMessagesRef.current
                  .filter((m) => m.groupId === existing.id)
                  .map((m) => m.id);
                for (const msgId of idsToDelete) {
                  void deleteAttachmentBlob(msgId);
                }
                setGroups((prev) => prev.filter((g) => g.id !== existing.id));
                setGroupMessages((prev) => prev.filter((m) => m.groupId !== existing.id));
                setUnreadByGroup((prev) => {
                  if (!prev[existing.id]) return prev;
                  const next = { ...prev };
                  delete next[existing.id];
                  return next;
                });
                if (selectedGroupIdRef.current === existing.id) {
                  setSelectedGroupId(null);
                }
                return;
              }

              if (ev.action === 'rename') {
                if (senderPeerId !== existing.creatorPeerId || !ev.groupName) return;
                setGroups((prev) =>
                  prev.map((g) =>
                    g.id === existing.id
                      ? { ...g, name: ev.groupName!.slice(0, 48), updatedAt: ev.sentAt }
                      : g
                  )
                );
                return;
              }

              if (ev.action === 'avatar') {
                if (senderPeerId !== existing.creatorPeerId) return;
                const nextAvatar =
                  ev.avatarDataUrl && isValidSafeAvatarDataUrl(ev.avatarDataUrl)
                    ? ev.avatarDataUrl
                    : undefined;
                const avatarTs = ev.sentAt || incoming.timestamp;
                const adminName =
                  latestContact.displayName ||
                  existing.members.find((m) => m.peerId === senderPeerId)?.displayName ||
                  ev.senderName ||
                  'Administrador';
                setGroups((prev) =>
                  prev.map((g) =>
                    g.id === existing.id
                      ? { ...g, avatarDataUrl: nextAvatar, updatedAt: avatarTs }
                      : g
                  )
                );
                appendGroupSystemMessage(
                  existing.id,
                  `gsys_ava_${existing.id}_${senderPeerId}_${avatarTs}`,
                  nextAvatar
                    ? `${adminName} alterou a foto do grupo`
                    : `${adminName} removeu a foto do grupo`,
                  avatarTs
                );
                return;
              }

              if (ev.action === 'clear-history') {
                if (senderPeerId !== existing.creatorPeerId) return;
                const idsToDelete = groupMessagesRef.current
                  .filter((m) => m.groupId === existing.id)
                  .map((m) => m.id);
                for (const msgId of idsToDelete) {
                  void deleteAttachmentBlob(msgId);
                }
                setGroupMessages((prev) => prev.filter((m) => m.groupId !== existing.id));
                setGroups((prev) =>
                  prev.map((g) =>
                    g.id === existing.id
                      ? { ...g, lastMessageAt: undefined, updatedAt: ev.sentAt || Date.now() }
                      : g
                  )
                );
                setUnreadByGroup((prev) => {
                  if (!prev[existing.id]) return prev;
                  const next = { ...prev };
                  delete next[existing.id];
                  return next;
                });
                return;
              }

              if (ev.action === 'delete-message') {
                const targetMsgId = ev.msgId;
                if (!targetMsgId) return;
                const targetMsg = groupMessagesRef.current.find(
                  (m) => m.id === targetMsgId && m.groupId === existing.id
                );
                // Only allow a sender to delete their own message for everyone
                if (!targetMsg || targetMsg.direction !== 'incoming' || targetMsg.senderPeerId !== senderPeerId) {
                  return;
                }
                void deleteAttachmentBlob(targetMsgId);
                setGroupMessages((prev) => {
                  const next = prev.filter(
                    (m) => !(m.id === targetMsgId && m.groupId === existing.id)
                  );
                  groupMessagesRef.current = next;
                  return next;
                });
                return;
              }

              if (ev.action === 'live-start') {
                const liveCallId = ev.callId;
                if (!liveCallId || !liveCallId.startsWith('glive_')) return;
                if (groupLiveDismissedIdsRef.current.has(liveCallId)) return;
                const cur = groupLiveStateRef.current;
                if (cur && (cur.role === 'host' || (cur.status !== 'incoming' && cur.callId !== liveCallId))) {
                  return;
                }
                if (cur && cur.callId === liveCallId) return;
                const hostName =
                  latestContact.displayName ||
                  existing.members.find((m) => m.peerId === senderPeerId)?.displayName ||
                  ev.senderName ||
                  'Membro';
                setGroupLiveState({
                  callId: liveCallId,
                  groupId: existing.id,
                  hostPeerId: senderPeerId,
                  hostName,
                  role: 'viewer',
                  status: 'incoming',
                  transportMode: 'p2p',
                  isCameraOn: true,
                  facingMode: 'user',
                  viewerCount: 0,
                  startedAt: ev.sentAt || incoming.timestamp,
                  hasRemoteFrame: false,
                });
                if (!existing.muted) {
                  notifyIfNeeded(
                    existing.name,
                    senderPeerId,
                    `${hostName} iniciou uma chamada de vídeo`,
                    'Chamada de vídeo criptografada no Selochat',
                    existing.id
                  );
                }
                return;
              }

              if (ev.action === 'live-join') {
                const liveCallId = ev.callId;
                if (!liveCallId || !liveCallId.startsWith('glive_')) return;
                const cur = groupLiveStateRef.current;
                if (!cur || cur.role !== 'host' || cur.groupId !== existing.id || cur.callId !== liveCallId) {
                  window.setTimeout(() => {
                    void fanOutGroupEventRef.current([senderPeerId], {
                      action: 'live-end',
                      groupId: existing.id,
                      callId: liveCallId,
                      senderName: myId.displayName,
                      sentAt: Date.now(),
                    });
                  }, 0);
                  return;
                }
                const effIdentity = latestContact.myLocalIdentity || myId;
                void deriveSilentVideoCallKey(
                  effIdentity.privateKeyJwk,
                  latestContact.publicKeyJwk,
                  liveCallId
                )
                  .then((aesKey) => {
                    const latestCur = groupLiveStateRef.current;
                    if (
                      !latestCur ||
                      latestCur.role !== 'host' ||
                      latestCur.callId !== liveCallId ||
                      latestCur.groupId !== existing.id
                    ) {
                      return;
                    }
                    closeGroupLiveHostPeerRef.current(senderPeerId);
                    groupLiveViewersRef.current.set(senderPeerId, {
                      peerId: senderPeerId,
                      aesKey,
                      pc: null,
                      transportMode: 'p2p',
                      pendingIce: [],
                      fallbackTimer: null,
                      disconnectTimer: null,
                    });
                    const nextCount = groupLiveViewersRef.current.size;
                    setGroupLiveState((prev) =>
                      prev && prev.callId === liveCallId
                        ? { ...prev, viewerCount: nextCount }
                        : prev
                    );
                    void startGroupLiveHostPeerRef.current(existing.id, liveCallId, latestContact);
                    if (!groupLiveCameraOnRef.current) {
                      window.setTimeout(() => {
                        void fanOutGroupEventRef.current([senderPeerId], {
                          action: 'live-cam-state',
                          groupId: existing.id,
                          callId: liveCallId,
                          text: 'off',
                          senderName: myId.displayName,
                          sentAt: Date.now(),
                        });
                      }, 0);
                    }
                  })
                  .catch(() => {
                    // Ignore key derivation failure for this viewer
                  });
                return;
              }

              if (ev.action === 'live-leave') {
                const liveCallId = ev.callId;
                if (!liveCallId || !liveCallId.startsWith('glive_')) return;
                const cur = groupLiveStateRef.current;
                if (cur && cur.role === 'host' && cur.callId === liveCallId && cur.groupId === existing.id) {
                  if (closeGroupLiveHostPeerRef.current(senderPeerId)) {
                    const nextCount = groupLiveViewersRef.current.size;
                    setGroupLiveState((prev) =>
                      prev && prev.callId === liveCallId ? { ...prev, viewerCount: nextCount } : prev
                    );
                  }
                }
                return;
              }

              if (ev.action === 'live-end') {
                const liveCallId = ev.callId;
                if (!liveCallId || !liveCallId.startsWith('glive_')) return;
                const cur = groupLiveStateRef.current;
                if (
                  cur &&
                  cur.role === 'viewer' &&
                  cur.callId === liveCallId &&
                  cur.hostPeerId === senderPeerId
                ) {
                  cleanupGroupLiveVideoRef.current();
                }
                return;
              }

              if (ev.action === 'live-cam-state') {
                const liveCallId = ev.callId;
                if (!liveCallId || !liveCallId.startsWith('glive_')) return;
                const cur = groupLiveStateRef.current;
                if (
                  cur &&
                  cur.role === 'viewer' &&
                  cur.callId === liveCallId &&
                  cur.hostPeerId === senderPeerId
                ) {
                  const nextOn = ev.text !== 'off';
                  setGroupLiveState((prev) =>
                    prev && prev.callId === liveCallId ? { ...prev, isCameraOn: nextOn } : prev
                  );
                }
                return;
              }

              if (ev.action === 'messages-read') {
                const ids = Array.isArray(ev.messageIds) ? ev.messageIds : [];
                if (ids.length === 0) return;
                const readSet = new Set(ids);
                setGroupMessages((prev) => {
                  let changed = false;
                  const next = prev.map((m) => {
                    if (
                      m.groupId === existing.id &&
                      m.direction === 'outgoing' &&
                      readSet.has(m.id) &&
                      m.status !== 'read'
                    ) {
                      changed = true;
                      return { ...m, status: 'read' as const };
                    }
                    return m;
                  });
                  return changed ? next : prev;
                });
                return;
              }
              return;
            }

            if (decoded.kind === 'youtube') {
              const ev = decoded.event;
              if (ev.action === 'close') {
                setWatchSessions((prev) => {
                  const next = { ...prev };
                  delete next[latestContact.peerId];
                  return next;
                });
                setYoutubeOpenByPeer((prev) => ({ ...prev, [latestContact.peerId]: false }));
              } else {
                setWatchSessions((prev) => ({
                  ...prev,
                  [latestContact.peerId]: {
                    videoId: ev.videoId,
                    title: ev.title || prev[latestContact.peerId]?.title,
                    playing: ev.action === 'load' || ev.action === 'play',
                    time: ev.time,
                    updatedAt: ev.sentAt,
                    remoteTick: Date.now() + Math.random(),
                    lastAction: ev.action,
                  },
                }));
                if (ev.action === 'load') {
                  setActiveView('chats');
                  setSelectedPeerId(latestContact.peerId);
                  setYoutubeOpenByPeer((prev) => ({ ...prev, [latestContact.peerId]: true }));
                  appendMessageIdempotent({
                    id: incoming.id,
                    contactPeerId: latestContact.peerId,
                    direction: 'incoming',
                    plaintext: ev.title
                      ? `Compartilhou no YouTube: ${ev.title}`
                      : `Compartilhou um vídeo do YouTube (https://youtu.be/${ev.videoId})`,
                    timestamp: incoming.timestamp,
                    transport: 'local-network',
                    status: 'received',
                    ratchetStep: res.stepNumber,
                    youtubeShare: {
                      videoId: ev.videoId,
                      title: ev.title,
                    },
                  });
                  notifyIfNeeded(
                    latestContact.displayName,
                    latestContact.peerId,
                    ev.title
                      ? `Enviou no YouTube: ${ev.title}`
                      : 'Compartilhou um vídeo do YouTube para assistirem juntos'
                  );
                }
              }
              return;
            }

            if (decoded.kind === 'game') {
              const ev = decoded.event;
              if (ev.action === 'invite') {
                setPendingGameInvites((prev) => {
                  const filtered = prev.filter(
                    (inv) => inv.gameId !== ev.gameId && inv.peerId !== latestContact.peerId
                  );
                  return [
                    {
                      gameId: ev.gameId,
                      peerId: latestContact.peerId,
                      peerName: latestContact.displayName,
                      receivedAt: ev.sentAt || Date.now(),
                    },
                    ...filtered,
                  ].slice(0, 10);
                });
                notifyIfNeeded(
                  latestContact.displayName,
                  latestContact.peerId,
                  'Convidou você para jogar Damas no Selo'
                );
                return;
              }

              if (ev.action === 'accept') {
                setGameSession((prev) => {
                  if (
                    !prev ||
                    prev.mode !== 'online' ||
                    prev.gameId !== ev.gameId ||
                    prev.peerId !== latestContact.peerId
                  ) {
                    return prev;
                  }
                  return {
                    ...prev,
                    status: 'playing',
                    gameState: createInitialCheckersState(),
                    seq: 0,
                    chat: [
                      {
                        id: crypto.randomUUID(),
                        sender: 'system',
                        senderName: 'Selo',
                        text: 'Partida iniciada! Você joga com as peças claras.',
                        timestamp: Date.now(),
                      },
                    ],
                  };
                });
                return;
              }

              if (ev.action === 'decline') {
                setPendingGameInvites((prev) => prev.filter((inv) => inv.gameId !== ev.gameId));
                if (
                  gameSessionRef.current?.gameId === ev.gameId &&
                  gameSessionRef.current?.peerId === latestContact.peerId &&
                  gameSessionRef.current?.status === 'waiting'
                ) {
                  setGameSession(null);
                  setComposerError(`${latestContact.displayName} recusou o convite de Damas.`);
                }
                return;
              }

              if (ev.action === 'move' && ev.from && ev.to) {
                const fromCoord = ev.from;
                const toCoord = ev.to;
                // Immediately acknowledge the move with its sequence number
                if (typeof ev.seq === 'number') {
                  void sendGameSyncEvent(latestContact.peerId, {
                    game: 'checkers',
                    gameId: ev.gameId,
                    action: 'move_ack',
                    ackSeq: ev.seq,
                    sentAt: Date.now(),
                  });
                }
                setGameSession((prev) => {
                  if (
                    !prev ||
                    prev.mode !== 'online' ||
                    prev.gameId !== ev.gameId ||
                    prev.peerId !== latestContact.peerId ||
                    prev.status !== 'playing'
                  ) {
                    return prev;
                  }
                  if (prev.gameState.turn === prev.myColor) {
                    return prev;
                  }
                  const applied = applyCheckersMove(prev.gameState, fromCoord, toCoord);
                  if (applied) {
                    return {
                      ...prev,
                      gameState: applied.nextState,
                      status: applied.nextState.winner ? 'finished' : 'playing',
                      seq: Math.max((prev.seq || 0) + 1, ev.seq || 0),
                      syncStatus: 'synced',
                      lastSyncedAt: Date.now(),
                    };
                  }
                  // Self-healing recovery: if direct move application failed due to previous packet drop or desync,
                  // recover exact board state from the authoritative compact snapshot sent in this event!
                  if (ev.boardCompact) {
                    const fallbackBoard = compactDecodeCheckersBoard(ev.boardCompact);
                    if (fallbackBoard) {
                      const recoveredState = reconstructCheckersState(
                        fallbackBoard,
                        ev.turn || prev.myColor,
                        ev.winner,
                        ev.winReason,
                        { from: fromCoord, to: toCoord, captured: false }
                      );
                      return {
                        ...prev,
                        gameState: recoveredState,
                        status: recoveredState.winner ? 'finished' : 'playing',
                        seq: Math.max((prev.seq || 0) + 1, ev.seq || 0),
                        syncStatus: 'synced',
                        lastSyncedAt: Date.now(),
                      };
                    }
                  }
                  return prev;
                });
                return;
              }

              if (ev.action === 'move_ack' && typeof ev.ackSeq === 'number') {
                if (pendingMoveRetryRef.current && pendingMoveRetryRef.current.seq === ev.ackSeq) {
                  window.clearTimeout(pendingMoveRetryRef.current.timer);
                  pendingMoveRetryRef.current = null;
                }
                setGameSession((prev) => (prev ? { ...prev, syncStatus: 'synced', lastSyncedAt: Date.now() } : null));
                return;
              }

              if (ev.action === 'sync_req') {
                const curr = gameSessionRef.current;
                if (
                  curr &&
                  curr.mode === 'online' &&
                  curr.gameId === ev.gameId &&
                  curr.peerId === latestContact.peerId
                ) {
                  void sendGameSyncEvent(latestContact.peerId, {
                    game: 'checkers',
                    gameId: curr.gameId,
                    action: 'sync_resp',
                    boardCompact: compactEncodeCheckersBoard(curr.gameState.board),
                    turn: curr.gameState.turn,
                    winner: curr.gameState.winner,
                    winReason: curr.gameState.winReason,
                    seq: curr.seq,
                    sentAt: Date.now(),
                  });
                }
                return;
              }

              if (ev.action === 'sync_resp' && ev.boardCompact) {
                const restoredBoard = compactDecodeCheckersBoard(ev.boardCompact);
                if (restoredBoard) {
                  setGameSession((prev) => {
                    if (
                      !prev ||
                      prev.mode !== 'online' ||
                      prev.gameId !== ev.gameId ||
                      prev.peerId !== latestContact.peerId
                    ) {
                      return prev;
                    }
                    const recovered = reconstructCheckersState(
                      restoredBoard,
                      ev.turn || prev.myColor,
                      ev.winner,
                      ev.winReason
                    );
                    return {
                      ...prev,
                      gameState: recovered,
                      status: recovered.winner ? 'finished' : 'playing',
                      seq: Math.max(prev.seq || 0, ev.seq || 0),
                      syncStatus: 'synced',
                      lastSyncedAt: Date.now(),
                      chat: [
                        ...prev.chat,
                        {
                          id: crypto.randomUUID(),
                          sender: 'system' as const,
                          senderName: 'Selo',
                          text: 'Partida sincronizada com sucesso!',
                          timestamp: Date.now(),
                        },
                      ].slice(-120),
                    };
                  });
                }
                return;
              }

              if (ev.action === 'chat' && (ev.text || ev.audioDataUrl)) {
                const msgId = ev.msgId || incoming.id;
                const msgText = ev.text || (ev.audioDataUrl ? 'Mensagem de voz' : '');
                const msgTs = ev.sentAt || incoming.timestamp || Date.now();
                setGameSession((prev) => {
                  if (
                    !prev ||
                    prev.mode !== 'online' ||
                    prev.gameId !== ev.gameId ||
                    prev.peerId !== latestContact.peerId
                  ) {
                    return prev;
                  }
                  if (prev.chat.some((m) => m.id === msgId)) {
                    return prev;
                  }
                  return {
                    ...prev,
                    chat: [
                      ...prev.chat,
                      {
                        id: msgId,
                        sender: 'peer' as const,
                        senderName: latestContact.displayName,
                        text: msgText,
                        timestamp: msgTs,
                        audioDataUrl: ev.audioDataUrl,
                        audioDurationSec: ev.audioDurationSec,
                      },
                    ].slice(-120),
                  };
                });
                return;
              }

              if (ev.action === 'resign') {
                setGameSession((prev) => {
                  if (
                    !prev ||
                    prev.mode !== 'online' ||
                    prev.gameId !== ev.gameId ||
                    prev.peerId !== latestContact.peerId ||
                    prev.status !== 'playing'
                  ) {
                    return prev;
                  }
                  return {
                    ...prev,
                    status: 'finished',
                    gameState: {
                      ...prev.gameState,
                      winner: prev.myColor,
                      winReason: 'resign',
                    },
                    chat: [
                      ...prev.chat,
                      {
                        id: crypto.randomUUID(),
                        sender: 'system',
                        senderName: 'Selo',
                        text: `${latestContact.displayName} desistiu da partida.`,
                        timestamp: Date.now(),
                      },
                    ],
                  };
                });
                return;
              }

              if (ev.action === 'rematch') {
                setGameSession((prev) => {
                  if (
                    !prev ||
                    prev.mode !== 'online' ||
                    prev.gameId !== ev.gameId ||
                    prev.peerId !== latestContact.peerId
                  ) {
                    return prev;
                  }
                  const nextColor = prev.myColor === 'light' ? 'dark' : 'light';
                  return {
                    ...prev,
                    myColor: nextColor,
                    status: 'playing',
                    gameState: createInitialCheckersState(),
                    seq: 0,
                    chat: [
                      ...prev.chat,
                      {
                        id: crypto.randomUUID(),
                        sender: 'system' as const,
                        senderName: 'Selo',
                        text: `Revanche iniciada! Você agora joga com as ${nextColor === 'light' ? 'claras' : 'escuras'}.`,
                        timestamp: Date.now(),
                      },
                    ].slice(-120),
                  };
                });
                return;
              }

              if (ev.action === 'close') {
                setPendingGameInvites((prev) => prev.filter((inv) => inv.gameId !== ev.gameId));
                setGameSession((prev) => {
                  if (
                    !prev ||
                    prev.mode !== 'online' ||
                    prev.gameId !== ev.gameId ||
                    prev.peerId !== latestContact.peerId
                  ) {
                    return prev;
                  }
                  if (prev.status === 'waiting') {
                    return null;
                  }
                  return {
                    ...prev,
                    status: 'finished',
                    gameState:
                      prev.gameState.winner === null
                        ? {
                            ...prev.gameState,
                            winner: prev.myColor,
                            winReason: 'resign',
                          }
                        : prev.gameState,
                    chat: [
                      ...prev.chat,
                      {
                        id: crypto.randomUUID(),
                        sender: 'system' as const,
                        senderName: 'Selo',
                        text: `${latestContact.displayName} saiu da mesa.`,
                        timestamp: Date.now(),
                      },
                    ].slice(-120),
                  };
                });
              }
              return;
            }

            if (decoded.kind === 'control') {
              const ev = decoded.event;
              if (ev.action === 'clear-history') {
                const idsToDelete = messagesRef.current
                  .filter((m) => m.contactPeerId === latestContact.peerId)
                  .map((m) => m.id);
                for (const msgId of idsToDelete) {
                  void deleteAttachmentBlob(msgId);
                }
                setMessages((prev) => {
                  const next = prev.filter((m) => m.contactPeerId !== latestContact.peerId);
                  saveMessages(next);
                  return next;
                });
                setOutbox((prev) => {
                  const next = prev.filter((item) => {
                    const samePeer =
                      item.toPeerId === latestContact.peerId ||
                      item.toTargetId === latestContact.peerId ||
                      (Boolean(latestContact.theirAliasId) &&
                        item.toTargetId === latestContact.theirAliasId);
                    if (!samePeer) return true;
                    return item.kind === 'control' || item.timestamp > ev.sentAt;
                  });
                  outboxRef.current = next;
                  return next;
                });
                setContacts((prev) => {
                  const next = prev.map((c) =>
                    c.peerId === latestContact.peerId ? { ...c, lastMessageAt: undefined } : c
                  );
                  contactsRef.current = next;
                  return next;
                });
                return;
              }

              if (ev.action === 'profile-avatar') {
                const nextAvatar =
                  ev.avatarDataUrl && isValidSafeAvatarDataUrl(ev.avatarDataUrl)
                    ? ev.avatarDataUrl
                    : undefined;
                contactsRef.current = contactsRef.current.map((c) =>
                  c.peerId === latestContact.peerId ? { ...c, avatarDataUrl: nextAvatar } : c
                );
                setContacts((prev) =>
                  prev.map((c) =>
                    c.peerId === latestContact.peerId ? { ...c, avatarDataUrl: nextAvatar } : c
                  )
                );
                return;
              }

              if (ev.action === 'flash-post') {
                const now = Date.now();
                if (ev.expiresAt <= now) return;
                const incomingFlash: FlashItem = {
                  id: ev.flashId,
                  ownerPeerId: latestContact.peerId,
                  ownerName: latestContact.displayName,
                  mediaType: ev.mediaType,
                  mimeType: ev.mimeType,
                  filePointer: ev.filePointer,
                  createdAt: ev.createdAt,
                  expiresAt: ev.expiresAt,
                  viewed: false,
                };
                setFlashes((prev) => {
                  if (prev.some((f) => f.id === incomingFlash.id && f.ownerPeerId === incomingFlash.ownerPeerId)) {
                    return prev;
                  }
                  const { active } = pruneExpiredFlashes([...prev, incomingFlash], now);
                  saveFlashes(active);
                  flashesRef.current = active;
                  return active;
                });
                // Preload & decrypt Flash media in background so tapping "Flash" opens immediately
                void (async () => {
                  try {
                    const blobKey = getFlashBlobKey(incomingFlash.id);
                    const cached = await loadAttachmentBlob(blobKey);
                    if (cached) return;
                    const bytes = await downloadAndDecryptAttachment(incomingFlash.filePointer, true);
                    const blob = new Blob([bytes as unknown as BlobPart], { type: incomingFlash.mimeType });
                    await saveAttachmentBlob(blobKey, blob);
                  } catch {
                    // Best-effort preload; viewer falls back to on-demand download
                  }
                })();
                return;
              }

              if (ev.action === 'flash-delete') {
                const targetFlashId = ev.flashId;
                setFlashes((prev) => {
                  const removed = prev.filter(
                    (f) => f.id === targetFlashId && f.ownerPeerId === latestContact.peerId
                  );
                  if (removed.length === 0) return prev;
                  for (const item of removed) {
                    void deleteAttachmentBlob(getFlashBlobKey(item.id));
                  }
                  const next = prev.filter(
                    (f) => !(f.id === targetFlashId && f.ownerPeerId === latestContact.peerId)
                  );
                  saveFlashes(next);
                  flashesRef.current = next;
                  return next;
                });
                return;
              }

              if (ev.action === 'flash-viewed') {
                const myId = identityRef.current;
                if (!myId) return;
                const targetFlashId = ev.flashId;
                const viewerPeerId = latestContact.peerId;
                void (async () => {
                  try {
                    const viewerHash = await computeFlashViewerHash(targetFlashId, viewerPeerId);
                    setFlashes((prev) => {
                      let changed = false;
                      const next = prev.map((f) => {
                        if (f.id === targetFlashId && f.ownerPeerId === myId.peerId) {
                          const existingHashes = Array.isArray(f.viewerHashes) ? f.viewerHashes : [];
                          if (!existingHashes.includes(viewerHash)) {
                            changed = true;
                            return { ...f, viewerHashes: [...existingHashes, viewerHash] };
                          }
                        }
                        return f;
                      });
                      if (!changed) return prev;
                      saveFlashes(next);
                      flashesRef.current = next;
                      return next;
                    });
                  } catch {
                    // Ignore hash error
                  }
                })();
                return;
              }

              if (ev.action === 'delete-message') {
                const targetMsgId = ev.messageId;
                if (!targetMsgId) return;
                const targetMsg = messagesRef.current.find(
                  (m) => m.id === targetMsgId && m.contactPeerId === latestContact.peerId
                );
                // Only allow a contact to delete their own incoming message for everyone
                if (!targetMsg || targetMsg.direction !== 'incoming') return;
                void deleteAttachmentBlob(targetMsgId);
                setMessages((prev) => {
                  const next = prev.filter(
                    (m) => !(m.id === targetMsgId && m.contactPeerId === latestContact.peerId)
                  );
                  saveMessages(next);
                  return next;
                });
                return;
              }

              if (ev.action === 'media-viewed') {
                const viewedId = ev.messageId;
                setMessages((prev) => {
                  const next = prev.map((m) =>
                    m.id === viewedId
                      ? {
                          ...m,
                          isViewed: true,
                          attachment: m.attachment ? { ...m.attachment, isViewed: true } : undefined,
                        }
                      : m
                  );
                  saveMessages(next);
                  return next;
                });
                void deleteAttachmentBlob(viewedId);
                return;
              }

              if (ev.action === 'alias-sync') {
                const updatedPeer: Contact = { ...latestContact, theirAliasId: ev.mailboxId };
                contactsRef.current = contactsRef.current.map((c) =>
                  c.peerId === latestContact.peerId ? updatedPeer : c
                );
                setContacts((prev) =>
                  prev.map((c) =>
                    c.peerId === latestContact.peerId ? { ...c, theirAliasId: ev.mailboxId } : c
                  )
                );
                const myAvatar = identityRef.current?.avatarDataUrl;
                if (myAvatar && isValidSafeAvatarDataUrl(myAvatar)) {
                  const key = `${myAvatar.length}:${myAvatar.slice(0, 24)}:${myAvatar.slice(-24)}`;
                  if (sentAvatarKeyByPeerRef.current[latestContact.peerId] !== key) {
                    void sendProfileAvatarToContactRef.current(
                      latestContact.peerId,
                      myAvatar,
                      updatedPeer
                    );
                  }
                }
                return;
              }

              if (ev.action === 'messages-read') {
                const readSet = new Set(ev.messageIds);
                if (readSet.size > 0) {
                  setMessages((prev) => {
                    let changed = false;
                    const next = prev.map((m) => {
                      if (
                        m.contactPeerId === latestContact.peerId &&
                        m.direction === 'outgoing' &&
                        readSet.has(m.id) &&
                        m.status !== 'read'
                      ) {
                        changed = true;
                        return { ...m, status: 'read' as const };
                      }
                      return m;
                    });
                    if (changed) {
                      saveMessages(next);
                    }
                    return changed ? next : prev;
                  });
                }
                return;
              }

              if (ev.action === 'tactile-pulse') {
                triggerLiveOverlayFeedback({
                  peerName: latestContact.displayName,
                  patternMs: ev.patternMs,
                });
                return;
              }

              if (ev.action === 'disappear-timer') {
                return;
              }

              if (ev.action === 'typing') {
                if (Math.abs(Date.now() - ev.sentAt) <= 300_000) {
                  setPeerTyping(latestContact.peerId, Boolean(ev.isTyping));
                }
                return;
              }

              if (ev.action === 'ratchet-resync') {
                const targetPeerId = latestContact.peerId;
                const cutoff = Date.now() - 3_600_000;
                const candidates = messagesRef.current
                  .filter(
                    (m) =>
                      m.contactPeerId === targetPeerId &&
                      m.direction === 'outgoing' &&
                      m.transport === 'local-network' &&
                      m.status !== 'read' &&
                      !m.attachment &&
                      !m.youtubeShare &&
                      m.timestamp >= cutoff &&
                      !autoResentOnResyncRef.current.has(m.id)
                  )
                  .slice(-15);

                if (candidates.length > 0) {
                  for (const item of candidates) {
                    autoResentOnResyncRef.current.add(item.id);
                  }
                  window.setTimeout(() => {
                    void withPeerLock(targetPeerId, async () => {
                      const latest = contactsRef.current.find((c) => c.peerId === targetPeerId);
                      const activeMyId = identityRef.current;
                      if (!latest || !activeMyId || latest.keyChangeBlocked) return;
                      const eff = latest.myLocalIdentity || activeMyId;
                      let rollingContact = latest;
                      for (const msgItem of candidates) {
                        try {
                          const wireBytes = padWirePayload(encodeTextWireBytes(msgItem.plaintext));
                          const reEnc = await ratchetEncryptBytes(eff, rollingContact, wireBytes);
                          rollingContact = { ...rollingContact, ratchet: reEnc.nextRatchet };
                          updateContactRatchet(rollingContact.peerId, reEnc.nextRatchet);
                          await deliverRatchetPayload(
                            rollingContact,
                            reEnc.rawPacket,
                            msgItem.id,
                            reEnc.envelope.ts,
                            false,
                            'chat'
                          );
                        } catch {
                          // Silent ignore
                        }
                      }
                    });
                  }, 40);
                }
                return;
              }
              return;
            }

            if (decoded.kind === 'file') {
              const sandboxResult = seloThreatDefense.inspectFileInSandbox(
                decoded.meta.name,
                decoded.meta.mimeType,
                decoded.fileBytes.length,
                'incoming'
              );
              if (!sandboxResult.isSafe) {
                return;
              }
              const blob = new Blob([new Uint8Array(decoded.fileBytes)], { type: decoded.meta.mimeType });
              await saveAttachmentBlob(incoming.id, blob);
              const isAudio = decoded.meta.mimeType.toLowerCase().startsWith('audio/');
              const isVideo = isSafeVideoAttachment(decoded.meta.mimeType, decoded.meta.name);
              const isVideoNote =
                isVideo &&
                (Boolean(decoded.meta.isVideoNote) || /^selo-videonote-/i.test(decoded.meta.name));
              const isViewOnce = Boolean(decoded.meta.viewOnce);
              appendMessageIdempotent({
                id: incoming.id,
                contactPeerId: latestContact.peerId,
                direction: 'incoming',
                plaintext: isViewOnce
                  ? isAudio
                    ? 'Áudio de visualização única recebido'
                    : isVideoNote
                    ? 'Vídeo circular de visualização única recebido'
                    : isVideo
                    ? 'Vídeo de visualização única recebido'
                    : 'Foto de visualização única recebida'
                  : isAudio
                  ? 'Mensagem de áudio recebida'
                  : isVideoNote
                  ? 'Vídeo circular recebido'
                  : isVideo
                  ? `Vídeo: ${decoded.meta.name}`
                  : `Arquivo: ${decoded.meta.name}`,
                timestamp: incoming.timestamp,
                transport: 'local-network',
                status: 'received',
                ratchetStep: res.stepNumber,
                viewOnce: isViewOnce,
                isViewed: false,
                attachment: {
                  ...decoded.meta,
                  ...(isVideoNote ? { isVideoNote: true } : {}),
                  viewOnce: isViewOnce,
                  isViewed: false,
                },
              });
              notifyIfNeeded(
                latestContact.displayName,
                latestContact.peerId,
                isViewOnce
                  ? isAudio
                    ? 'Enviou um áudio de visualização única (1x)'
                    : isVideo
                    ? 'Enviou um vídeo de visualização única (1x)'
                    : 'Enviou uma foto de visualização única (1x)'
                  : isAudio
                  ? 'Enviou uma mensagem de áudio'
                  : isVideoNote
                  ? 'Enviou um vídeo circular'
                  : isVideo
                  ? 'Enviou um vídeo cifrado'
                  : `Arquivo cifrado recebido: ${decoded.meta.name}`
              );
              return;
            }

            if (decoded.kind === 'file-ref') {
              const sandboxResult = seloThreatDefense.inspectFileInSandbox(
                decoded.meta.name,
                decoded.meta.mimeType,
                decoded.meta.size,
                'incoming'
              );
              if (!sandboxResult.isSafe) {
                return;
              }
              const isAudio = decoded.meta.mimeType.toLowerCase().startsWith('audio/');
              const isVideo = isSafeVideoAttachment(decoded.meta.mimeType, decoded.meta.name);
              const isVideoNote =
                isVideo &&
                (Boolean(decoded.meta.isVideoNote) || /^selo-videonote-/i.test(decoded.meta.name));
              const isViewOnce = Boolean(decoded.meta.viewOnce);
              try {
                const decryptedBytes = await downloadAndDecryptAttachment(decoded.pointer);
                const blob = new Blob([new Uint8Array(decryptedBytes)], {
                  type: decoded.meta.mimeType,
                });
                await saveAttachmentBlob(incoming.id, blob);
                appendMessageIdempotent({
                  id: incoming.id,
                  contactPeerId: latestContact.peerId,
                  direction: 'incoming',
                  plaintext: isViewOnce
                    ? isAudio
                      ? 'Áudio de visualização única recebido'
                      : isVideoNote
                      ? 'Vídeo circular de visualização única recebido'
                      : isVideo
                      ? 'Vídeo de visualização única recebido'
                      : 'Foto de visualização única recebida'
                    : isAudio
                    ? 'Mensagem de áudio recebida'
                    : isVideoNote
                    ? 'Vídeo circular recebido'
                    : isVideo
                    ? `Vídeo: ${decoded.meta.name}`
                    : `Arquivo: ${decoded.meta.name}`,
                  timestamp: incoming.timestamp,
                  transport: 'local-network',
                  status: 'received',
                  ratchetStep: res.stepNumber,
                  viewOnce: isViewOnce,
                  isViewed: false,
                  attachment: {
                    ...decoded.meta,
                    ...(isVideoNote ? { isVideoNote: true } : {}),
                    size: decryptedBytes.length,
                    viewOnce: isViewOnce,
                    isViewed: false,
                  },
                });
                notifyIfNeeded(
                  latestContact.displayName,
                  latestContact.peerId,
                  isViewOnce
                    ? isAudio
                      ? 'Enviou um áudio de visualização única (1x)'
                      : isVideo
                      ? 'Enviou um vídeo de visualização única (1x)'
                      : 'Enviou uma foto de visualização única (1x)'
                    : isAudio
                    ? 'Enviou uma mensagem de áudio'
                    : isVideoNote
                    ? 'Enviou um vídeo circular'
                    : isVideo
                    ? 'Enviou um vídeo cifrado'
                    : `Arquivo cifrado recebido: ${decoded.meta.name}`
                );
              } catch (dlErr) {
                appendMessageIdempotent({
                  id: incoming.id,
                  contactPeerId: latestContact.peerId,
                  direction: 'incoming',
                  plaintext:
                    dlErr instanceof Error
                      ? `Anexo indisponível (${decoded.meta.name}): ${dlErr.message}`
                      : `Anexo indisponível (${decoded.meta.name}).`,
                  timestamp: incoming.timestamp,
                  transport: 'local-network',
                  status: 'received',
                  ratchetStep: res.stepNumber,
                });
              }
              return;
            }

            if (decoded.kind === 'reply') {
              appendMessageIdempotent({
                id: incoming.id,
                contactPeerId: latestContact.peerId,
                direction: 'incoming',
                plaintext: decoded.text,
                timestamp: incoming.timestamp,
                transport: 'local-network',
                status: 'received',
                ratchetStep: res.stepNumber,
                replyTo: decoded.replyTo,
              });
              notifyIfNeeded(
                latestContact.displayName,
                latestContact.peerId,
                'Nova mensagem privada recebida'
              );
              return;
            }

            appendMessageIdempotent({
              id: incoming.id,
              contactPeerId: latestContact.peerId,
              direction: 'incoming',
              plaintext: decoded.text,
              timestamp: incoming.timestamp,
              transport: 'local-network',
              status: 'received',
              ratchetStep: res.stepNumber,
            });
            notifyIfNeeded(
              latestContact.displayName,
              latestContact.peerId,
              'Nova mensagem privada recebida'
            );
            return;
          }

          const plaintext = await decryptMessageFromContact(
            effectiveId,
            latestContact.publicKeyJwk,
            incoming.fromPeerId,
            effectiveId.peerId,
            incoming.timestamp,
            incoming.ciphertext,
            incoming.iv
          );

          appendMessageIdempotent({
            id: incoming.id,
            contactPeerId: latestContact.peerId,
            direction: 'incoming',
            plaintext,
            timestamp: incoming.timestamp,
            transport: 'local-network',
            status: 'received',
          });
          notifyIfNeeded(
            latestContact.displayName,
            latestContact.peerId,
            'Nova mensagem privada recebida'
          );
        } catch (err) {
          seloSentinelAI.recordThreat({
            type: 'REPLAY_PREVENTED',
            severity: 'high',
            source: `Par ${latestContact.displayName}`,
            description:
              err instanceof Error
                ? `Falha na autenticação criptográfica E2EE: ${err.message}`
                : 'Pacote com assinatura AES-GCM inválida ou repetido (possível replay).',
            mitigationAction: 'Ressincronização automática silenciosa disparada.',
            dedupeKey: `decrypt-err:${latestContact.peerId}`,
            dedupeMs: 10_000,
          });
          if (!latestContact.keyChangeBlocked) {
            const peerToResync = latestContact.peerId;
            window.setTimeout(() => {
              void sendSilentRatchetResyncRef.current(peerToResync);
            }, 20);
          }
        }
      });
    },
    [appendGroupSystemMessage, appendMessageIdempotent, deliverRatchetPayload, notifyIfNeeded, updateContactRatchet, withPeerLock]
  );

  const handleIncomingSealedMessage = useCallback(
    async (msg: IncomingSealedRelayMessage) => {
      const myId = identityRef.current;
      if (!myId || !msg.sealedEnvelope) return;

      const routingId = msg.toTargetId || myId.peerId;
      const candidateIdentities: Array<{
        identity: UserIdentity;
        pendingAlias?: PendingAliasRecord;
        matchedContact?: Contact;
      }> = [];

      for (const c of contactsRef.current) {
        if (
          c.myAliasId === routingId ||
          c.myLocalIdentity?.peerId === routingId
        ) {
          candidateIdentities.push({
            identity: c.myLocalIdentity || myId,
            matchedContact: c,
          });
        }
      }

      for (const alias of pendingAliasesRef.current) {
        if (alias.mailboxId === routingId || alias.peerId === routingId) {
          candidateIdentities.push({
            identity: {
              peerId: alias.peerId,
              displayName: alias.displayName,
              publicKeyJwk: alias.publicKeyJwk,
              privateKeyJwk: alias.privateKeyJwk,
              fingerprint: alias.fingerprint,
              createdAt: alias.createdAt,
            },
            pendingAlias: alias,
          });
        }
      }

      candidateIdentities.push({ identity: myId });

      for (const candidate of candidateIdentities) {
        try {
          const unsealed = await unsealMessageEnvelope({
            myIdentity: candidate.identity,
            routingId,
            sealedEnvelope: msg.sealedEnvelope,
          });

          let matchedContact = candidate.matchedContact;

          if (
            !matchedContact &&
            revokedPeersRef.current.includes(unsealed.fromPeerId)
          ) {
            return;
          }

          if (!matchedContact && candidate.pendingAlias) {
            const existing = contactsRef.current.find((c) => c.peerId === unsealed.fromPeerId);
            if (existing) {
              matchedContact = existing;
            } else {
              const derived = await derivePeerIdAndFingerprint(unsealed.fromPublicKeyJwk);
              if (revokedPeersRef.current.includes(derived.peerId)) {
                return;
              }
              const safety = await computeSafetyVerification(
                candidate.identity.publicKeyJwk,
                unsealed.fromPublicKeyJwk
              );
              const promoted: Contact = {
                peerId: derived.peerId,
                displayName: unsealed.fromName,
                publicKeyJwk: unsealed.fromPublicKeyJwk,
                fingerprint: derived.fingerprint,
                safetyDigits: safety.digits,
                safetySymbols: safety.symbols,
                verified: false,
                source: 'key-code',
                addedAt: Date.now(),
                myLocalIdentity: candidate.identity,
                myAliasId: candidate.pendingAlias.mailboxId,
                pqPublicKeyB64: unsealed.fromPqPublicKeyB64,
              };
              contactsRef.current = [promoted, ...contactsRef.current];
              setContacts((prev) =>
                prev.some((c) => c.peerId === promoted.peerId) ? prev : [promoted, ...prev]
              );
              const remainingAliases = pendingAliasesRef.current.filter(
                (p) => p.mailboxId !== candidate.pendingAlias!.mailboxId
              );
              pendingAliasesRef.current = remainingAliases;
              setPendingAliases(remainingAliases);
              matchedContact = promoted;
            }
          }

          if (
            matchedContact &&
            unsealed.fromPqPublicKeyB64 &&
            matchedContact.pqPublicKeyB64 !== unsealed.fromPqPublicKeyB64
          ) {
            const updatedContact: Contact = {
              ...matchedContact,
              pqPublicKeyB64: unsealed.fromPqPublicKeyB64,
            };
            contactsRef.current = contactsRef.current.map((c) =>
              c.peerId === updatedContact.peerId ? updatedContact : c
            );
            setContacts((prev) =>
              prev.map((c) => (c.peerId === updatedContact.peerId ? updatedContact : c))
            );
            matchedContact = updatedContact;
          }

          await handleIncomingRelayMessage(unsealed, matchedContact);
          return;
        } catch {
          // Try next candidate identity
        }
      }
    },
    [handleIncomingRelayMessage]
  );

  const handleIncomingHandshake = useCallback(async (req: IncomingRelayRequest) => {
    const myId = identityRef.current;
    if (!myId) return;

    const derived = await derivePeerIdAndFingerprint(req.fromPublicKeyJwk);
    const safety = await computeSafetyVerification(myId.publicKeyJwk, req.fromPublicKeyJwk);

    if (req.type === 'relay:accept') {
      const existing = contactsRef.current.find((c) => c.peerId === derived.peerId);
      const nextContact: Contact = {
        peerId: derived.peerId,
        displayName: req.fromName,
        publicKeyJwk: req.fromPublicKeyJwk,
        fingerprint: derived.fingerprint,
        safetyDigits: safety.digits,
        safetySymbols: safety.symbols,
        verified: existing?.verified ?? false,
        source: existing?.source || 'local-network',
        addedAt: existing?.addedAt ?? Date.now(),
        ratchet: existing?.ratchet,
        myLocalIdentity: existing?.myLocalIdentity,
        myAliasId: existing?.myAliasId || generateDisposableMailboxId(),
        theirAliasId: existing?.theirAliasId,
        disappearAfterMs: existing?.disappearAfterMs,
      };
      upsertContact(nextContact, !existing);
      if (myId.avatarDataUrl && isValidSafeAvatarDataUrl(myId.avatarDataUrl)) {
        delete sentAvatarKeyByPeerRef.current[nextContact.peerId];
        delete avatarAttemptKeyByPeerRef.current[nextContact.peerId];
        const avatarToSend = myId.avatarDataUrl;
        void sendProfileAvatarToContactRef.current(
          nextContact.peerId,
          avatarToSend,
          existing || nextContact
        );
      }
      return;
    }

    const existingContact = contactsRef.current.find((c) => c.peerId === derived.peerId);
    if (existingContact) {
      sendRelayHandshakeRef.current('relay:accept', derived.peerId, true);
      if (myId.avatarDataUrl && isValidSafeAvatarDataUrl(myId.avatarDataUrl)) {
        delete sentAvatarKeyByPeerRef.current[existingContact.peerId];
        delete avatarAttemptKeyByPeerRef.current[existingContact.peerId];
        const avatarToSend = myId.avatarDataUrl;
        window.setTimeout(() => {
          void sendProfileAvatarToContactRef.current(
            existingContact.peerId,
            avatarToSend,
            existingContact
          );
        }, 600);
      }
      return;
    }

    if (revokedPeersRef.current.includes(derived.peerId)) {
      seloSentinelAI.recordThreat({
        type: 'CRYPTO_HANDSHAKE_ATTEMPT',
        severity: 'medium',
        source: 'Handshake de Rede',
        description: `Tentativa de conexão recebida de identidade revogada (${derived.peerId.slice(0, 12)}).`,
        mitigationAction: 'Solicitação de vínculo bloqueada automaticamente.',
        dedupeKey: `hs-revoked:${derived.peerId}`,
        dedupeMs: 15_000,
      });
      return;
    }

    setPendingRequests((prev) => {
      if (prev.some((p) => p.fromPeerId === derived.peerId)) return prev;
      return [
        {
          fromPeerId: derived.peerId,
          fromName: req.fromName,
          fromPublicKeyJwk: req.fromPublicKeyJwk,
          safetyDigits: safety.digits,
          safetySymbols: safety.symbols,
          timestamp: req.timestamp,
        },
        ...prev,
      ];
    });
    if (!req.silent) {
      notifyIfNeeded(req.fromName, derived.peerId, 'Enviou a chave para conectar com você no Selo');
    }
  }, [notifyIfNeeded, upsertContact]);

  const handleDeliveryAck = useCallback(
    (messageId: string, status: 'delivered' | 'queued' | 'peer_offline') => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          if (m.status === 'read' || m.status === 'delivered') return m;
          return { ...m, status };
        })
      );
    },
    []
  );

  const sendCallSignalRef = useRef<
    (payload: {
      callId: string;
      toPeerId: string;
      fallbackToPeerId?: string;
      signalType: IncomingCallSignal['signalType'];
      sealedPayload?: string;
      frameData?: string;
    }) => boolean
  >(() => false);
  const vcallSignalQueueRef = useRef<Promise<boolean>>(Promise.resolve(true));

  const sendSealedVideoSignal = useCallback(
    async (params: {
      contact: Contact;
      callId: string;
      kind?: 'vcall' | 'glive';
      signalType: Exclude<IncomingCallSignal['signalType'], 'vcall:frame'>;
      sdp?: string;
      mode?: 'relay' | 'p2p';
      candidate?: {
        candidate: string;
        sdpMid: string | null;
        sdpMLineIndex: number | null;
      };
      camOn?: boolean;
    }): Promise<boolean> => {
      const execute = async (): Promise<boolean> => {
        const myId = identityRef.current;
        if (!myId) return false;
        const routingTarget = params.contact.theirAliasId || params.contact.peerId;
        const fallbackTarget =
          routingTarget !== params.contact.peerId ? params.contact.peerId : undefined;
        const senderIdentity = params.contact.myLocalIdentity || myId;

        const sealedPayload = await sealMessageForRecipient({
          recipientPublicKeyJwk: params.contact.publicKeyJwk,
          recipientPqPublicKeyB64: params.contact.pqPublicKeyB64,
          recipientRoutingId: routingTarget,
          senderPeerId: senderIdentity.peerId,
          senderPublicKeyJwk: senderIdentity.publicKeyJwk,
          senderPqPublicKeyB64: senderIdentity.pqPublicKeyB64,
          senderName: 'Selo',
          innerId: params.callId,
          iv: 'vcall1',
          ciphertext: JSON.stringify({
            kind: params.kind ?? 'vcall',
            callId: params.callId,
            signalType: params.signalType,
            ...(params.mode ? { mode: params.mode } : {}),
            ...(params.sdp ? { sdp: params.sdp } : {}),
            ...(params.candidate ? { candidate: params.candidate } : {}),
            ...(typeof params.camOn === 'boolean' ? { camOn: params.camOn } : {}),
          }),
          timestamp: Date.now(),
        });

        return sendCallSignalRef.current({
          callId: params.callId,
          toPeerId: routingTarget,
          fallbackToPeerId: fallbackTarget,
          signalType: params.signalType,
          sealedPayload,
        });
      };

      // Urgent call control signals bypass the ICE queue so offers, answers, relay start, and hangups transmit immediately
      if (params.signalType !== 'vcall:ice') {
        return execute();
      }
      const next = vcallSignalQueueRef.current
        .catch(() => false)
        .then(execute);
      vcallSignalQueueRef.current = next;
      return next;
    },
    []
  );

  const fetchCallIceServers = useCallback(async (): Promise<RTCIceServer[]> => {
    const now = Date.now();
    if (iceServersCacheRef.current && iceServersCacheRef.current.expiresAt > now) {
      return iceServersCacheRef.current.servers;
    }
    try {
      const res = await fetch(buildApiUrl('/api/rtc/ice-config'), {
        cache: 'no-store',
        signal: AbortSignal.timeout(600),
      });
      if (res.ok) {
        const data = (await res.json()) as { iceServers?: RTCIceServer[] };
        if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          iceServersCacheRef.current = {
            expiresAt: now + 3 * 60_000,
            servers: data.iceServers,
          };
          return data.iceServers;
        }
      }
    } catch {
      // Fallback cleanly to STUN pool
    }
    return DEFAULT_VIDEO_RTC_ICE_SERVERS;
  }, []);



  const clearVideoCallTimers = useCallback(() => {
    if (vcallFallbackTimerRef.current !== null) {
      window.clearTimeout(vcallFallbackTimerRef.current);
      vcallFallbackTimerRef.current = null;
    }
    if (vcallDisconnectTimerRef.current !== null) {
      window.clearTimeout(vcallDisconnectTimerRef.current);
      vcallDisconnectTimerRef.current = null;
    }
  }, []);

  const closeVideoPeerConnectionSafely = useCallback(() => {
    const pc = vcallPcRef.current;
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // Ignore close errors
      }
      vcallPcRef.current = null;
    }
    vcallRemoteStreamRef.current = null;
    setRemoteVideoStreamState(null);
  }, []);

  const cleanupVideoCall = useCallback(() => {
    clearVideoCallTimers();
    vcallRelayActiveIdRef.current = null;
    vcallRelayInitRef.current = null;
    vcallRelayKeyRef.current = null;
    if (vcallRelayRef.current) {
      vcallRelayRef.current.stop();
      vcallRelayRef.current = null;
    }
    if (vcallLocalStreamRef.current) {
      vcallLocalStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
      vcallLocalStreamRef.current = null;
    }
    closeVideoPeerConnectionSafely();
    vcallPendingIceRef.current = [];
    vcallCameraOnRef.current = true;
    vcallFacingRef.current = 'user';
    activeVideoCallRef.current = null;
    setLocalVideoStreamState(null);
    setVideoCallState(null);
    setVideoCallDurationSec(0);
  }, [clearVideoCallTimers, closeVideoPeerConnectionSafely]);

  const handleSetRemoteVideoCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    vcallRemoteCanvasRef.current = canvas;
    if (vcallRelayRef.current) {
      vcallRelayRef.current.setRemoteCanvas(canvas);
    }
  }, []);

  const activateVideoRelayFallback = useCallback(
    async (callId: string, notifyPeer: boolean): Promise<void> => {
      if (!activeVideoCallRef.current || activeVideoCallRef.current.callId !== callId) return;
      if (vcallRelayActiveIdRef.current === callId) {
        if (vcallRelayInitRef.current?.callId === callId) {
          await vcallRelayInitRef.current.promise;
        }
        return;
      }

      vcallRelayActiveIdRef.current = callId;
      clearVideoCallTimers();
      closeVideoPeerConnectionSafely();

      const initPromise = (async () => {
        try {
          const currentIdentity = identityRef.current;
          const active = activeVideoCallRef.current;
          if (!currentIdentity || !active || active.callId !== callId) return;
          const contact = contactsRef.current.find((c) => c.peerId === active.peerId);
          if (!contact) {
            cleanupVideoCall();
            return;
          }

          let localStream = vcallLocalStreamRef.current;
          const hasLiveVideo =
            localStream?.getVideoTracks().some((t) => t.readyState === 'live') ?? false;
          if (!localStream || !hasLiveVideo) {
            const fresh = await acquireSilentVideoStream(vcallFacingRef.current);
            if (!activeVideoCallRef.current || activeVideoCallRef.current.callId !== callId) {
              fresh.getTracks().forEach((t) => t.stop());
              return;
            }
            localStream = fresh;
            vcallLocalStreamRef.current = fresh;
            setLocalVideoStreamState(fresh);
          }

          const effIdentity = contact.myLocalIdentity || currentIdentity;
          const routingTarget = contact.theirAliasId || contact.peerId;
          const fallbackTarget = routingTarget !== contact.peerId ? contact.peerId : undefined;

          if (notifyPeer) {
            void sendSealedVideoSignal({
              contact,
              callId,
              signalType: 'vcall:relay-fallback',
            });
          }

          let aesKey: CryptoKey;
          if (vcallRelayKeyRef.current?.callId === callId) {
            aesKey = vcallRelayKeyRef.current.key;
          } else {
            aesKey = await deriveSilentVideoCallKey(
              effIdentity.privateKeyJwk,
              contact.publicKeyJwk,
              callId
            );
            vcallRelayKeyRef.current = { callId, key: aesKey };
          }
          if (!activeVideoCallRef.current || activeVideoCallRef.current.callId !== callId) return;

          if (vcallRelayRef.current) {
            vcallRelayRef.current.stop();
          }
          const relay = new EncryptedSilentVideoRelay({
            callId,
            stream: localStream,
            aesKey,
            isCameraOn: () => vcallCameraOnRef.current,
            isMirrored: () => vcallFacingRef.current === 'user',
            getBufferedAmount: () => getRelayBufferedAmountRef.current(),
            onSendEncryptedFrame: (frameData) => {
              if (!activeVideoCallRef.current || activeVideoCallRef.current.callId !== callId) return;
              sendCallSignalRef.current({
                callId,
                toPeerId: routingTarget,
                fallbackToPeerId: fallbackTarget,
                signalType: 'vcall:frame',
                frameData,
              });
            },
            onFirstRemoteFrame: () => {
              setVideoCallState((prev) =>
                prev && prev.callId === callId ? { ...prev, hasRemoteFrame: true } : prev
              );
            },
          });
          relay.setRemoteCanvas(vcallRemoteCanvasRef.current);
          vcallRelayRef.current = relay;

          activeVideoCallRef.current.status = 'connected';
          setVideoCallState((prev) =>
            prev && prev.callId === callId
              ? {
                  ...prev,
                  status: 'connected',
                  startedAt: prev.startedAt ?? Date.now(),
                  transportMode: 'relay',
                }
              : prev
          );
        } catch {
          if (activeVideoCallRef.current?.callId === callId) {
            cleanupVideoCall();
            setComposerError('Não foi possível abrir o vídeo cifrado sem áudio.');
          }
        }
      })();

      vcallRelayInitRef.current = { callId, promise: initPromise };
      await initPromise;
    },
    [cleanupVideoCall, clearVideoCallTimers, closeVideoPeerConnectionSafely, sendSealedVideoSignal]
  );

  const scheduleVideoP2pFallback = useCallback(
    (callId: string, delayMs = 2200) => {
      if (vcallFallbackTimerRef.current !== null) {
        window.clearTimeout(vcallFallbackTimerRef.current);
      }
      vcallFallbackTimerRef.current = window.setTimeout(() => {
        vcallFallbackTimerRef.current = null;
        if (
          activeVideoCallRef.current?.callId === callId &&
          activeVideoCallRef.current.status !== 'connected' &&
          vcallRelayActiveIdRef.current !== callId
        ) {
          void activateVideoRelayFallback(callId, true);
        }
      }, delayMs);
    },
    [activateVideoRelayFallback]
  );

  const createSilentVideoPeerConnection = useCallback(
    (
      callId: string,
      targetContact: Contact,
      localStream: MediaStream,
      iceServers?: RTCIceServer[]
    ): RTCPeerConnection => {
      closeVideoPeerConnectionSafely();
      const pc = new RTCPeerConnection({
        iceServers:
          iceServers && iceServers.length > 0 ? iceServers : DEFAULT_VIDEO_RTC_ICE_SERVERS,
        iceCandidatePoolSize: 2,
      });

      const videoTracks = localStream.getVideoTracks();
      for (const track of videoTracks) {
        const sender = pc.addTrack(track, localStream);
        tuneVideoSenderParams(sender, 1_100_000, 30);
      }

      const markConnected = () => {
        if (vcallRelayActiveIdRef.current === callId || activeVideoCallRef.current?.callId !== callId) {
          return;
        }
        clearVideoCallTimers();
        activeVideoCallRef.current.status = 'connected';
        setVideoCallState((prev) =>
          prev && prev.callId === callId
            ? {
                ...prev,
                status: 'connected',
                startedAt: prev.startedAt ?? Date.now(),
                transportMode: 'p2p',
              }
            : prev
        );
      };

      const scheduleDisconnectFallback = () => {
        if (vcallDisconnectTimerRef.current !== null || vcallRelayActiveIdRef.current === callId) return;
        vcallDisconnectTimerRef.current = window.setTimeout(() => {
          vcallDisconnectTimerRef.current = null;
          if (
            activeVideoCallRef.current?.callId === callId &&
            vcallRelayActiveIdRef.current !== callId &&
            pc.connectionState !== 'connected' &&
            pc.iceConnectionState !== 'connected' &&
            pc.iceConnectionState !== 'completed'
          ) {
            void activateVideoRelayFallback(callId, true);
          }
        }, 1600);
      };

      pc.onicecandidate = (ev) => {
        if (
          ev.candidate &&
          activeVideoCallRef.current?.callId === callId &&
          vcallRelayActiveIdRef.current !== callId
        ) {
          void sendSealedVideoSignal({
            contact: targetContact,
            callId,
            signalType: 'vcall:ice',
            candidate: {
              candidate: ev.candidate.candidate,
              sdpMid: ev.candidate.sdpMid,
              sdpMLineIndex: ev.candidate.sdpMLineIndex,
            },
          });
        }
      };

      pc.ontrack = (ev) => {
        if (vcallRelayActiveIdRef.current === callId) return;
        if (ev.track.kind === 'video') {
          const remoteStream = new MediaStream([ev.track]);
          vcallRemoteStreamRef.current = remoteStream;
          setRemoteVideoStreamState(remoteStream);
          ev.track.onunmute = () => {
            if (activeVideoCallRef.current?.callId !== callId) return;
            if (
              pc.connectionState === 'connected' ||
              pc.iceConnectionState === 'connected' ||
              pc.iceConnectionState === 'completed'
            ) {
              markConnected();
            }
          };
        }
      };

      pc.onconnectionstatechange = () => {
        if (vcallRelayActiveIdRef.current === callId || activeVideoCallRef.current?.callId !== callId) {
          return;
        }
        if (
          pc.connectionState === 'connected' ||
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed'
        ) {
          markConnected();
        } else if (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed') {
          void activateVideoRelayFallback(callId, true);
        } else if (pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected') {
          scheduleDisconnectFallback();
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (vcallRelayActiveIdRef.current === callId || activeVideoCallRef.current?.callId !== callId) {
          return;
        }
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          markConnected();
        } else if (pc.iceConnectionState === 'failed') {
          void activateVideoRelayFallback(callId, true);
        } else if (pc.iceConnectionState === 'disconnected') {
          scheduleDisconnectFallback();
        }
      };

      vcallPcRef.current = pc;
      return pc;
    },
    [activateVideoRelayFallback, clearVideoCallTimers, closeVideoPeerConnectionSafely, sendSealedVideoSignal]
  );

  const syncGroupLiveHostTransportMode = useCallback((callId: string) => {
    const entries = Array.from(groupLiveViewersRef.current.values());
    const anyRelay = entries.some((v) => v.transportMode === 'relay');
    const nextMode: 'p2p' | 'relay' = anyRelay ? 'relay' : 'p2p';
    setGroupLiveState((prev) =>
      prev && prev.callId === callId && prev.role === 'host' && prev.transportMode !== nextMode
        ? { ...prev, transportMode: nextMode }
        : prev
    );
  }, []);

  const closeGroupLiveHostPeer = useCallback((peerId: string): boolean => {
    const entry = groupLiveViewersRef.current.get(peerId);
    if (!entry) return false;
    if (entry.fallbackTimer !== null) {
      window.clearTimeout(entry.fallbackTimer);
      entry.fallbackTimer = null;
    }
    if (entry.disconnectTimer !== null) {
      window.clearTimeout(entry.disconnectTimer);
      entry.disconnectTimer = null;
    }
    if (entry.pc) {
      try {
        entry.pc.onicecandidate = null;
        entry.pc.onconnectionstatechange = null;
        entry.pc.oniceconnectionstatechange = null;
        entry.pc.close();
      } catch {
        // Ignore close errors
      }
      entry.pc = null;
    }
    entry.pendingIce = [];
    groupLiveViewersRef.current.delete(peerId);
    return true;
  }, []);

  closeGroupLiveHostPeerRef.current = closeGroupLiveHostPeer;

  const cleanupGroupLiveViewerPc = useCallback(() => {
    if (groupLiveViewerFallbackTimerRef.current !== null) {
      window.clearTimeout(groupLiveViewerFallbackTimerRef.current);
      groupLiveViewerFallbackTimerRef.current = null;
    }
    if (groupLiveViewerDisconnectTimerRef.current !== null) {
      window.clearTimeout(groupLiveViewerDisconnectTimerRef.current);
      groupLiveViewerDisconnectTimerRef.current = null;
    }
    if (groupLiveViewerPcRef.current) {
      try {
        groupLiveViewerPcRef.current.onicecandidate = null;
        groupLiveViewerPcRef.current.ontrack = null;
        groupLiveViewerPcRef.current.onconnectionstatechange = null;
        groupLiveViewerPcRef.current.oniceconnectionstatechange = null;
        groupLiveViewerPcRef.current.close();
      } catch {
        // Ignore close errors
      }
      groupLiveViewerPcRef.current = null;
    }
    groupLiveViewerPendingIceRef.current = [];
    groupLiveViewerRelayActiveRef.current = false;
    setGroupLiveRemoteStream(null);
  }, []);

  const fallbackGroupLiveHostViewerToRelay = useCallback(
    (callId: string, viewerPeerId: string, notifyViewer: boolean) => {
      const cur = groupLiveStateRef.current;
      if (!cur || cur.role !== 'host' || cur.callId !== callId) return;
      const entry = groupLiveViewersRef.current.get(viewerPeerId);
      if (!entry || entry.transportMode === 'relay') return;

      if (entry.fallbackTimer !== null) {
        window.clearTimeout(entry.fallbackTimer);
        entry.fallbackTimer = null;
      }
      if (entry.disconnectTimer !== null) {
        window.clearTimeout(entry.disconnectTimer);
        entry.disconnectTimer = null;
      }
      if (entry.pc) {
        try {
          entry.pc.onicecandidate = null;
          entry.pc.onconnectionstatechange = null;
          entry.pc.oniceconnectionstatechange = null;
          entry.pc.close();
        } catch {
          // Ignore close errors
        }
        entry.pc = null;
      }
      entry.pendingIce = [];
      entry.transportMode = 'relay';
      syncGroupLiveHostTransportMode(callId);

      if (notifyViewer) {
        const contact = contactsRef.current.find((c) => c.peerId === viewerPeerId);
        if (contact) {
          void sendSealedVideoSignal({
            contact,
            callId,
            kind: 'glive',
            signalType: 'vcall:relay-fallback',
          });
        }
      }
    },
    [sendSealedVideoSignal, syncGroupLiveHostTransportMode]
  );

  const fallbackGroupLiveViewerToRelay = useCallback(
    (callId: string, notifyHost: boolean) => {
      const cur = groupLiveStateRef.current;
      if (!cur || cur.role !== 'viewer' || cur.callId !== callId) return;
      if (groupLiveViewerRelayActiveRef.current) return;
      cleanupGroupLiveViewerPc();
      groupLiveViewerRelayActiveRef.current = true;
      setGroupLiveState((prev) =>
        prev && prev.callId === callId && prev.role === 'viewer'
          ? { ...prev, transportMode: 'relay' }
          : prev
      );
      if (notifyHost) {
        const hostContact = contactsRef.current.find((c) => c.peerId === cur.hostPeerId);
        if (hostContact) {
          void sendSealedVideoSignal({
            contact: hostContact,
            callId,
            kind: 'glive',
            signalType: 'vcall:relay-fallback',
          });
        }
      }
    },
    [cleanupGroupLiveViewerPc, sendSealedVideoSignal]
  );

  const startGroupLiveHostPeer = useCallback(
    async (groupId: string, callId: string, viewerContact: Contact) => {
      const entry = groupLiveViewersRef.current.get(viewerContact.peerId);
      if (!entry || entry.transportMode !== 'p2p') return;
      const cur = groupLiveStateRef.current;
      if (!cur || cur.role !== 'host' || cur.groupId !== groupId || cur.callId !== callId) return;

      const localStream = groupLiveLocalStreamRef.current;
      const videoTrack = localStream?.getVideoTracks()[0];
      if (!localStream || !videoTrack || typeof RTCPeerConnection === 'undefined') {
        fallbackGroupLiveHostViewerToRelay(callId, viewerContact.peerId, true);
        return;
      }

      const iceServers = await fetchCallIceServers();
      const latestCur = groupLiveStateRef.current;
      if (
        !latestCur ||
        latestCur.role !== 'host' ||
        latestCur.groupId !== groupId ||
        latestCur.callId !== callId ||
        groupLiveViewersRef.current.get(viewerContact.peerId) !== entry ||
        entry.transportMode !== 'p2p'
      ) {
        return;
      }

      const latestStream = groupLiveLocalStreamRef.current;
      const latestTrack = latestStream?.getVideoTracks()[0];
      if (!latestStream || !latestTrack) {
        fallbackGroupLiveHostViewerToRelay(callId, viewerContact.peerId, true);
        return;
      }

      const pc = new RTCPeerConnection({
        iceServers:
          iceServers && iceServers.length > 0 ? iceServers : DEFAULT_VIDEO_RTC_ICE_SERVERS,
        iceCandidatePoolSize: 2,
      });
      entry.pc = pc;

      const sender = pc.addTrack(latestTrack, latestStream);
      tuneVideoSenderParams(sender, 950_000, 30);

      const clearEntryTimers = () => {
        if (entry.fallbackTimer !== null) {
          window.clearTimeout(entry.fallbackTimer);
          entry.fallbackTimer = null;
        }
        if (entry.disconnectTimer !== null) {
          window.clearTimeout(entry.disconnectTimer);
          entry.disconnectTimer = null;
        }
      };

      const scheduleEntryDisconnect = () => {
        if (entry.disconnectTimer !== null || entry.transportMode !== 'p2p') return;
        entry.disconnectTimer = window.setTimeout(() => {
          entry.disconnectTimer = null;
          if (
            groupLiveViewersRef.current.get(viewerContact.peerId) === entry &&
            entry.pc === pc &&
            entry.transportMode === 'p2p' &&
            pc.connectionState !== 'connected' &&
            pc.iceConnectionState !== 'connected' &&
            pc.iceConnectionState !== 'completed'
          ) {
            fallbackGroupLiveHostViewerToRelay(callId, viewerContact.peerId, true);
          }
        }, 2000);
      };

      pc.onicecandidate = (ev) => {
        if (
          ev.candidate &&
          groupLiveViewersRef.current.get(viewerContact.peerId) === entry &&
          entry.pc === pc &&
          entry.transportMode === 'p2p'
        ) {
          void sendSealedVideoSignal({
            contact: viewerContact,
            callId,
            kind: 'glive',
            signalType: 'vcall:ice',
            candidate: {
              candidate: ev.candidate.candidate,
              sdpMid: ev.candidate.sdpMid,
              sdpMLineIndex: ev.candidate.sdpMLineIndex,
            },
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (groupLiveViewersRef.current.get(viewerContact.peerId) !== entry || entry.pc !== pc) return;
        if (
          pc.connectionState === 'connected' ||
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed'
        ) {
          clearEntryTimers();
          syncGroupLiveHostTransportMode(callId);
        } else if (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed') {
          fallbackGroupLiveHostViewerToRelay(callId, viewerContact.peerId, true);
        } else if (pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected') {
          scheduleEntryDisconnect();
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (groupLiveViewersRef.current.get(viewerContact.peerId) !== entry || entry.pc !== pc) return;
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          clearEntryTimers();
          syncGroupLiveHostTransportMode(callId);
        } else if (pc.iceConnectionState === 'failed') {
          fallbackGroupLiveHostViewerToRelay(callId, viewerContact.peerId, true);
        } else if (pc.iceConnectionState === 'disconnected') {
          scheduleEntryDisconnect();
        }
      };

      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: false,
          offerToReceiveVideo: false,
        });
        if (groupLiveViewersRef.current.get(viewerContact.peerId) !== entry || entry.pc !== pc) {
          return;
        }
        await pc.setLocalDescription(offer);
        const sent = await sendSealedVideoSignal({
          contact: viewerContact,
          callId,
          kind: 'glive',
          signalType: 'vcall:offer',
          mode: 'p2p',
          sdp: offer.sdp,
        });
        if (!sent) {
          fallbackGroupLiveHostViewerToRelay(callId, viewerContact.peerId, true);
          return;
        }
        entry.fallbackTimer = window.setTimeout(() => {
          entry.fallbackTimer = null;
          if (
            groupLiveViewersRef.current.get(viewerContact.peerId) === entry &&
            entry.pc === pc &&
            entry.transportMode === 'p2p' &&
            pc.connectionState !== 'connected' &&
            pc.iceConnectionState !== 'connected' &&
            pc.iceConnectionState !== 'completed'
          ) {
            fallbackGroupLiveHostViewerToRelay(callId, viewerContact.peerId, true);
          }
        }, 2200);
      } catch {
        fallbackGroupLiveHostViewerToRelay(callId, viewerContact.peerId, true);
      }
    },
    [
      fallbackGroupLiveHostViewerToRelay,
      fetchCallIceServers,
      sendSealedVideoSignal,
      syncGroupLiveHostTransportMode,
    ]
  );

  startGroupLiveHostPeerRef.current = startGroupLiveHostPeer;

  const handleIncomingCallSignal = useCallback(
    async (sig: IncomingCallSignal) => {
      if (!sig.callId) return;

      if (sig.serverOffline && sig.signalType === 'vcall:hangup') {
        if (
          activeVideoCallRef.current?.callId === sig.callId &&
          activeVideoCallRef.current.status === 'outgoing'
        ) {
          setComposerError('O contato não está conectado no momento para abrir o vídeo.');
          cleanupVideoCall();
        }
        return;
      }

      if (sig.signalType === 'vcall:frame' && sig.frameData) {
        if (sig.callId.startsWith('glive_')) {
          if (
            groupLiveStateRef.current?.callId === sig.callId &&
            groupLiveStateRef.current.role === 'viewer'
          ) {
            if (!groupLiveViewerRelayActiveRef.current) {
              cleanupGroupLiveViewerPc();
              groupLiveViewerRelayActiveRef.current = true;
              setGroupLiveState((prev) =>
                prev && prev.callId === sig.callId && prev.role === 'viewer'
                  ? { ...prev, transportMode: 'relay' }
                  : prev
              );
            }
            groupLiveViewerRef.current?.pushEncryptedFrame(sig.frameData);
          }
          return;
        }
        if (!activeVideoCallRef.current || activeVideoCallRef.current.callId !== sig.callId) {
          return;
        }
        if (vcallRelayActiveIdRef.current !== sig.callId || !vcallRelayRef.current) {
          await activateVideoRelayFallback(sig.callId, false);
        }
        if (activeVideoCallRef.current?.callId === sig.callId && vcallRelayRef.current) {
          vcallRelayRef.current.pushRemoteEncryptedFrame(sig.frameData);
        }
        return;
      }

      const myId = identityRef.current;
      if (!myId || !sig.sealedPayload) return;

      const routingCandidates: Array<{
        identity: UserIdentity;
        routingId: string;
        matchedContact?: Contact;
      }> = [];
      const activeCall = activeVideoCallRef.current;
      if (activeCall && activeCall.callId === sig.callId) {
        const activeContactMatch = contactsRef.current.find((c) => c.peerId === activeCall.peerId);
        if (activeContactMatch) {
          const preferredRid =
            sig.toTargetId ||
            activeContactMatch.myAliasId ||
            activeContactMatch.myLocalIdentity?.peerId ||
            myId.peerId;
          routingCandidates.push({
            identity: activeContactMatch.myLocalIdentity || myId,
            routingId: preferredRid,
            matchedContact: activeContactMatch,
          });
        }
      }
      if (sig.toTargetId) {
        for (const c of contactsRef.current) {
          if (c.myAliasId === sig.toTargetId || c.myLocalIdentity?.peerId === sig.toTargetId) {
            routingCandidates.push({
              identity: c.myLocalIdentity || myId,
              routingId: sig.toTargetId,
              matchedContact: c,
            });
          }
        }
        routingCandidates.push({ identity: myId, routingId: sig.toTargetId });
      }
      for (const c of contactsRef.current) {
        const rid = c.myAliasId || c.myLocalIdentity?.peerId || myId.peerId;
        if (rid !== sig.toTargetId) {
          routingCandidates.push({
            identity: c.myLocalIdentity || myId,
            routingId: rid,
            matchedContact: c,
          });
        }
      }
      routingCandidates.push({ identity: myId, routingId: myId.peerId });

      let known: Contact | undefined;
      let resolvedSignalType = sig.signalType;
      let resolvedKind: 'vcall' | 'glive' = 'vcall';
      let resolvedSdp = sig.sdp;
      let resolvedMode: 'relay' | 'p2p' | undefined;
      let resolvedCandidate = sig.candidate;
      let resolvedCamOn = sig.camOn;
      let resolvedCallId = sig.callId;
      let unsealedOk = false;

      for (const candidate of routingCandidates) {
        try {
          const unsealed = await unsealMessageEnvelope({
            myIdentity: candidate.identity,
            routingId: candidate.routingId,
            sealedEnvelope: sig.sealedPayload,
          });
          if (revokedPeersRef.current.includes(unsealed.fromPeerId)) {
            return;
          }
          const contactMatch =
            candidate.matchedContact &&
            (candidate.matchedContact.peerId === unsealed.fromPeerId ||
              candidate.matchedContact.theirAliasId === unsealed.fromPeerId)
              ? candidate.matchedContact
              : contactsRef.current.find(
                  (c) =>
                    c.peerId === unsealed.fromPeerId ||
                    c.theirAliasId === unsealed.fromPeerId ||
                    c.myLocalIdentity?.peerId === unsealed.fromPeerId
                );
          if (!contactMatch) {
            return;
          }
          const inner = JSON.parse(unsealed.ciphertext) as {
            kind?: string;
            callId?: string;
            signalType?: IncomingCallSignal['signalType'];
            mode?: 'relay' | 'p2p';
            sdp?: string;
            candidate?: IncomingCallSignal['candidate'];
            camOn?: boolean;
          };
          if (
            (inner.kind !== 'vcall' && inner.kind !== 'glive') ||
            !inner.callId ||
            !inner.signalType
          ) {
            return;
          }
          known = contactMatch;
          resolvedKind = inner.kind;
          resolvedCallId = inner.callId;
          resolvedSignalType = inner.signalType;
          resolvedMode = inner.mode;
          resolvedSdp = typeof inner.sdp === 'string' ? inner.sdp : undefined;
          resolvedCandidate =
            inner.candidate && typeof inner.candidate === 'object' ? inner.candidate : undefined;
          resolvedCamOn = typeof inner.camOn === 'boolean' ? inner.camOn : undefined;
          unsealedOk = true;
          break;
        } catch {
          // Try next candidate identity/routing slot
        }
      }

      if (!unsealedOk || !known) return;

      if (resolvedKind === 'glive') {
        if (!resolvedCallId.startsWith('glive_')) return;
        const cur = groupLiveStateRef.current;
        if (!cur || cur.callId !== resolvedCallId) return;

        if (cur.role === 'host') {
          const entry = groupLiveViewersRef.current.get(known.peerId);
          if (!entry) return;
          if (resolvedSignalType === 'vcall:answer' && resolvedSdp) {
            const pc = entry.pc;
            if (!pc || entry.transportMode !== 'p2p') return;
            try {
              await pc.setRemoteDescription({ type: 'answer', sdp: resolvedSdp });
              const queued = entry.pendingIce;
              entry.pendingIce = [];
              for (const cand of queued) {
                await pc.addIceCandidate(cand).catch(() => {});
              }
            } catch {
              fallbackGroupLiveHostViewerToRelay(resolvedCallId, known.peerId, true);
            }
            return;
          }
          if (resolvedSignalType === 'vcall:ice' && resolvedCandidate) {
            if (entry.transportMode !== 'p2p') return;
            const pc = entry.pc;
            if (pc && pc.remoteDescription) {
              await pc.addIceCandidate(resolvedCandidate).catch(() => {});
            } else {
              entry.pendingIce.push(resolvedCandidate);
            }
            return;
          }
          if (resolvedSignalType === 'vcall:relay-fallback') {
            fallbackGroupLiveHostViewerToRelay(resolvedCallId, known.peerId, false);
            return;
          }
          return;
        }

        // Viewer path — strictly recvonly, NEVER opens camera or microphone
        if (cur.hostPeerId !== known.peerId) return;

        if (resolvedSignalType === 'vcall:relay-fallback') {
          fallbackGroupLiveViewerToRelay(resolvedCallId, false);
          return;
        }

        if (resolvedSignalType === 'vcall:ice' && resolvedCandidate) {
          if (groupLiveViewerRelayActiveRef.current) return;
          const pc = groupLiveViewerPcRef.current;
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(resolvedCandidate).catch(() => {});
          } else {
            groupLiveViewerPendingIceRef.current.push(resolvedCandidate);
          }
          return;
        }

        if (resolvedSignalType === 'vcall:offer' && resolvedSdp) {
          if (groupLiveViewerRelayActiveRef.current || typeof RTCPeerConnection === 'undefined') {
            fallbackGroupLiveViewerToRelay(resolvedCallId, true);
            return;
          }
          const queuedBefore = groupLiveViewerPendingIceRef.current.slice();
          cleanupGroupLiveViewerPc();
          groupLiveViewerPendingIceRef.current = queuedBefore;

          const iceServers = await fetchCallIceServers();
          const latestCur = groupLiveStateRef.current;
          if (
            !latestCur ||
            latestCur.role !== 'viewer' ||
            latestCur.callId !== resolvedCallId ||
            latestCur.hostPeerId !== known.peerId ||
            groupLiveViewerRelayActiveRef.current
          ) {
            return;
          }

          const pc = new RTCPeerConnection({
            iceServers:
              iceServers && iceServers.length > 0 ? iceServers : DEFAULT_VIDEO_RTC_ICE_SERVERS,
            iceCandidatePoolSize: 2,
          });
          groupLiveViewerPcRef.current = pc;

          const clearViewerTimers = () => {
            if (groupLiveViewerFallbackTimerRef.current !== null) {
              window.clearTimeout(groupLiveViewerFallbackTimerRef.current);
              groupLiveViewerFallbackTimerRef.current = null;
            }
            if (groupLiveViewerDisconnectTimerRef.current !== null) {
              window.clearTimeout(groupLiveViewerDisconnectTimerRef.current);
              groupLiveViewerDisconnectTimerRef.current = null;
            }
          };

          const markViewerLive = () => {
            if (
              groupLiveViewerRelayActiveRef.current ||
              groupLiveStateRef.current?.callId !== resolvedCallId
            ) {
              return;
            }
            clearViewerTimers();
            setGroupLiveState((prev) =>
              prev && prev.callId === resolvedCallId && prev.role === 'viewer'
                ? { ...prev, status: 'live', transportMode: 'p2p', hasRemoteFrame: true }
                : prev
            );
          };

          const scheduleViewerDisconnect = () => {
            if (
              groupLiveViewerDisconnectTimerRef.current !== null ||
              groupLiveViewerRelayActiveRef.current
            ) {
              return;
            }
            groupLiveViewerDisconnectTimerRef.current = window.setTimeout(() => {
              groupLiveViewerDisconnectTimerRef.current = null;
              if (
                groupLiveStateRef.current?.callId === resolvedCallId &&
                groupLiveViewerPcRef.current === pc &&
                !groupLiveViewerRelayActiveRef.current &&
                pc.connectionState !== 'connected' &&
                pc.iceConnectionState !== 'connected' &&
                pc.iceConnectionState !== 'completed'
              ) {
                fallbackGroupLiveViewerToRelay(resolvedCallId, true);
              }
            }, 2000);
          };

          pc.onicecandidate = (ev) => {
            if (
              ev.candidate &&
              groupLiveViewerPcRef.current === pc &&
              !groupLiveViewerRelayActiveRef.current
            ) {
              void sendSealedVideoSignal({
                contact: known,
                callId: resolvedCallId,
                kind: 'glive',
                signalType: 'vcall:ice',
                candidate: {
                  candidate: ev.candidate.candidate,
                  sdpMid: ev.candidate.sdpMid,
                  sdpMLineIndex: ev.candidate.sdpMLineIndex,
                },
              });
            }
          };

          pc.ontrack = (ev) => {
            if (groupLiveViewerRelayActiveRef.current || groupLiveViewerPcRef.current !== pc) return;
            if (ev.track.kind === 'video') {
              const stream = new MediaStream([ev.track]);
              setGroupLiveRemoteStream(stream);
              ev.track.onunmute = () => {
                if (groupLiveStateRef.current?.callId !== resolvedCallId) return;
                if (
                  pc.connectionState === 'connected' ||
                  pc.iceConnectionState === 'connected' ||
                  pc.iceConnectionState === 'completed'
                ) {
                  markViewerLive();
                }
              };
            }
          };

          pc.onconnectionstatechange = () => {
            if (groupLiveViewerPcRef.current !== pc || groupLiveViewerRelayActiveRef.current) return;
            if (
              pc.connectionState === 'connected' ||
              pc.iceConnectionState === 'connected' ||
              pc.iceConnectionState === 'completed'
            ) {
              markViewerLive();
            } else if (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed') {
              fallbackGroupLiveViewerToRelay(resolvedCallId, true);
            } else if (
              pc.connectionState === 'disconnected' ||
              pc.iceConnectionState === 'disconnected'
            ) {
              scheduleViewerDisconnect();
            }
          };

          pc.oniceconnectionstatechange = () => {
            if (groupLiveViewerPcRef.current !== pc || groupLiveViewerRelayActiveRef.current) return;
            if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
              markViewerLive();
            } else if (pc.iceConnectionState === 'failed') {
              fallbackGroupLiveViewerToRelay(resolvedCallId, true);
            } else if (pc.iceConnectionState === 'disconnected') {
              scheduleViewerDisconnect();
            }
          };

          try {
            await pc.setRemoteDescription({ type: 'offer', sdp: resolvedSdp });
            for (const t of pc.getTransceivers()) {
              try {
                t.direction = 'recvonly';
              } catch {
                // Ignore direction override errors on older WebViews
              }
            }
            const queued = groupLiveViewerPendingIceRef.current;
            groupLiveViewerPendingIceRef.current = [];
            for (const cand of queued) {
              await pc.addIceCandidate(cand).catch(() => {});
            }
            const answer = await pc.createAnswer();
            if (groupLiveViewerPcRef.current !== pc || groupLiveViewerRelayActiveRef.current) {
              return;
            }
            await pc.setLocalDescription(answer);
            const sent = await sendSealedVideoSignal({
              contact: known,
              callId: resolvedCallId,
              kind: 'glive',
              signalType: 'vcall:answer',
              sdp: answer.sdp,
            });
            if (!sent) {
              fallbackGroupLiveViewerToRelay(resolvedCallId, true);
              return;
            }
            groupLiveViewerFallbackTimerRef.current = window.setTimeout(() => {
              groupLiveViewerFallbackTimerRef.current = null;
              if (
                groupLiveStateRef.current?.callId === resolvedCallId &&
                groupLiveViewerPcRef.current === pc &&
                !groupLiveViewerRelayActiveRef.current &&
                pc.connectionState !== 'connected' &&
                pc.iceConnectionState !== 'connected' &&
                pc.iceConnectionState !== 'completed'
              ) {
                fallbackGroupLiveViewerToRelay(resolvedCallId, true);
              }
            }, 2200);
          } catch {
            fallbackGroupLiveViewerToRelay(resolvedCallId, true);
          }
          return;
        }
        return;
      }

      if (resolvedSignalType === 'vcall:offer') {
        if (!resolvedSdp && resolvedMode !== 'relay') return;
        if (activeVideoCallRef.current) {
          void sendSealedVideoSignal({
            contact: known,
            callId: resolvedCallId,
            signalType: 'vcall:busy',
          });
          return;
        }
        vcallPendingIceRef.current = [];
        vcallCameraOnRef.current = true;
        vcallFacingRef.current = 'user';
        // Pre-derive the AES-256-GCM key while the phone rings so accepting opens video immediately
        const effIdentity = known.myLocalIdentity || myId;
        void deriveSilentVideoCallKey(
          effIdentity.privateKeyJwk,
          known.publicKeyJwk,
          resolvedCallId
        )
          .then((key) => {
            if (activeVideoCallRef.current?.callId === resolvedCallId) {
              vcallRelayKeyRef.current = { callId: resolvedCallId, key };
            }
          })
          .catch(() => {});
        void fetchCallIceServers();
        activeVideoCallRef.current = {
          callId: resolvedCallId,
          peerId: known.peerId,
          peerName: known.displayName,
          status: 'incoming',
          remoteOfferSdp: resolvedMode === 'relay' ? undefined : resolvedSdp,
        };
        setVideoCallState({
          callId: resolvedCallId,
          peerId: known.peerId,
          peerName: known.displayName,
          status: 'incoming',
          startedAt: null,
          isCameraOn: true,
          isRemoteCameraOn: true,
          facingMode: 'user',
          transportMode: 'relay',
          hasRemoteFrame: false,
        });
        notifyIfNeeded(
          known.displayName,
          known.peerId,
          'Chamada de vídeo criptografada no Selochat',
          'Chamada de vídeo criptografada no Selochat'
        );
        return;
      }

      if (resolvedSignalType.startsWith('vcall:')) {
        if (
          !activeVideoCallRef.current ||
          activeVideoCallRef.current.callId !== resolvedCallId ||
          activeVideoCallRef.current.peerId !== known.peerId
        ) {
          return;
        }

        if (resolvedSignalType === 'vcall:answer') {
          const pc = vcallPcRef.current;
          if (!pc || !resolvedSdp || vcallRelayActiveIdRef.current === resolvedCallId) return;
          try {
            await pc.setRemoteDescription({ type: 'answer', sdp: resolvedSdp });
            const queued = vcallPendingIceRef.current;
            vcallPendingIceRef.current = [];
            for (const candidate of queued) {
              await pc.addIceCandidate(candidate).catch(() => {});
            }
            if (
              activeVideoCallRef.current?.callId === resolvedCallId &&
              activeVideoCallRef.current.status !== 'connected' &&
              vcallRelayActiveIdRef.current !== resolvedCallId
            ) {
              activeVideoCallRef.current.status = 'connecting';
              setVideoCallState((prev) =>
                prev && prev.callId === resolvedCallId && prev.status !== 'connected'
                  ? { ...prev, status: 'connecting' }
                  : prev
              );
              scheduleVideoP2pFallback(resolvedCallId);
            }
          } catch {
            void activateVideoRelayFallback(resolvedCallId, true);
          }
          return;
        }

        if (resolvedSignalType === 'vcall:ice' && resolvedCandidate) {
          if (vcallRelayActiveIdRef.current === resolvedCallId) return;
          const pc = vcallPcRef.current;
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(resolvedCandidate).catch(() => {});
          } else {
            vcallPendingIceRef.current.push(resolvedCandidate);
          }
          return;
        }

        if (resolvedSignalType === 'vcall:relay-fallback') {
          await activateVideoRelayFallback(resolvedCallId, false);
          return;
        }

        if (resolvedSignalType === 'vcall:cam-state' && typeof resolvedCamOn === 'boolean') {
          setVideoCallState((prev) =>
            prev && prev.callId === resolvedCallId
              ? { ...prev, isRemoteCameraOn: resolvedCamOn as boolean }
              : prev
          );
          return;
        }

        if (
          resolvedSignalType === 'vcall:hangup' ||
          resolvedSignalType === 'vcall:reject' ||
          resolvedSignalType === 'vcall:busy'
        ) {
          if (resolvedSignalType === 'vcall:busy') {
            setComposerError('O contato já está em outra chamada de vídeo no momento.');
          } else if (resolvedSignalType === 'vcall:reject') {
            setComposerError('Chamada de vídeo recusada pelo contato.');
          } else if (activeVideoCallRef.current.status === 'outgoing') {
            setComposerError('O contato não está conectado no momento para abrir o vídeo.');
          }
          cleanupVideoCall();
        }
        return;
      }
    },
    [
      activateVideoRelayFallback,
      cleanupGroupLiveViewerPc,
      cleanupVideoCall,
      fallbackGroupLiveHostViewerToRelay,
      fallbackGroupLiveViewerToRelay,
      fetchCallIceServers,
      notifyIfNeeded,
      scheduleVideoP2pFallback,
      sendSealedVideoSignal,
    ]
  );

  const watchedPeerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of contacts) {
      ids.add(c.peerId);
      if (c.theirAliasId) ids.add(c.theirAliasId);
    }
    return Array.from(ids);
  }, [contacts]);

  const mailboxIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of contacts) {
      if (c.myLocalIdentity?.peerId) ids.add(c.myLocalIdentity.peerId);
      if (c.myAliasId) ids.add(c.myAliasId);
    }
    for (const p of pendingAliases) {
      ids.add(p.peerId);
      ids.add(p.mailboxId);
    }
    return Array.from(ids);
  }, [contacts, pendingAliases]);

  const pushTargets = useMemo(() => {
    const ids = new Set<string>(mailboxIds);
    if (identity?.peerId) ids.add(identity.peerId);
    return Array.from(ids);
  }, [identity, mailboxIds]);

  const mailboxCredentials = useMemo(() => {
    const creds: Record<string, { publicKeyJwk: UserIdentity['publicKeyJwk']; privateKeyJwk: UserIdentity['privateKeyJwk'] }> = {};
    for (const c of contacts) {
      if (c.myLocalIdentity?.peerId) {
        creds[c.myLocalIdentity.peerId] = {
          publicKeyJwk: c.myLocalIdentity.publicKeyJwk,
          privateKeyJwk: c.myLocalIdentity.privateKeyJwk,
        };
      }
    }
    for (const p of pendingAliases) {
      creds[p.peerId] = {
        publicKeyJwk: p.publicKeyJwk,
        privateKeyJwk: p.privateKeyJwk,
      };
    }
    if (identity) {
      creds[identity.peerId] = {
        publicKeyJwk: identity.publicKeyJwk,
        privateKeyJwk: identity.privateKeyJwk,
      };
    }
    return creds;
  }, [contacts, pendingAliases, identity]);

  useEffect(() => {
    (window as unknown as { __seloActiveVideoCall?: boolean }).__seloActiveVideoCall = Boolean(videoCallState);
  }, [videoCallState]);

  const autoNotifAttemptedRef = useRef(false);
  const autoNotifInFlightRef = useRef(false);
  const lastBlindPushSyncAtRef = useRef(0);

  useEffect(() => {
    if (!identity) {
      autoNotifAttemptedRef.current = false;
      return;
    }
    if (isAppLocked || pushTargets.length === 0) return;

    const syncNotifState = () => {
      const perm = getNotificationPermission();
      setNotifPermission(perm);
      const explicitlyDisabled = localStorage.getItem('selo_blind_push_enabled_v1') === 'false';
      if (explicitlyDisabled || blindPushEnabledRef.current || autoNotifInFlightRef.current) {
        return;
      }

      if (hasNativeAndroidNotifications()) {
        const canAutoRequestDefault = perm === 'default' && !autoNotifAttemptedRef.current;
        if (perm === 'granted' || canAutoRequestDefault) {
          autoNotifAttemptedRef.current = true;
          autoNotifInFlightRef.current = true;
          void enableAndSyncBlindPush(pushTargets, mailboxCredentials)
            .then((res) => {
              setNotifPermission(getNotificationPermission());
              if (res.ok) {
                lastBlindPushSyncAtRef.current = Date.now();
                setBlindPushEnabled(true);
              }
            })
            .finally(() => {
              autoNotifInFlightRef.current = false;
            });
        }
        return;
      }

      if (isBlindPushSupported() && perm === 'granted') {
        autoNotifInFlightRef.current = true;
        void enableAndSyncBlindPush(pushTargets, mailboxCredentials)
          .then((res) => {
            setNotifPermission(getNotificationPermission());
            if (res.ok) {
              lastBlindPushSyncAtRef.current = Date.now();
              setBlindPushEnabled(true);
            }
          })
          .finally(() => {
            autoNotifInFlightRef.current = false;
          });
      }
    };

    syncNotifState();
    const onNativePerm = () => syncNotifState();
    const onFocusOrVis = () => {
      if (document.visibilityState === 'visible') {
        syncNotifState();
      }
    };
    window.addEventListener('selo:native-notif-perm', onNativePerm);
    window.addEventListener('focus', onFocusOrVis);
    document.addEventListener('visibilitychange', onFocusOrVis);
    return () => {
      window.removeEventListener('selo:native-notif-perm', onNativePerm);
      window.removeEventListener('focus', onFocusOrVis);
      document.removeEventListener('visibilitychange', onFocusOrVis);
    };
  }, [identity, isAppLocked, pushTargets, mailboxCredentials]);

  useEffect(() => {
    if (!blindPushEnabled || pushTargets.length === 0) return;
    const triggerSync = () => {
      lastBlindPushSyncAtRef.current = Date.now();
      void syncBlindPushTargets(pushTargets, mailboxCredentials);
    };
    const timer = window.setTimeout(triggerSync, 350);
    const onEndpointChanged = () => {
      triggerSync();
    };
    const onFcmTokenReady = () => {
      triggerSync();
    };
    const syncOnResumeIfNeeded = () => {
      lastResumeAtRef.current = Date.now();
      resetNativePendingBadge();
      if (consumeNativePollTokenInvalid() || Date.now() - lastBlindPushSyncAtRef.current > 30_000) {
        triggerSync();
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        syncOnResumeIfNeeded();
      }
    };
    const onFocus = () => {
      syncOnResumeIfNeeded();
    };
    window.addEventListener(SERVER_ENDPOINT_CHANGED_EVENT, onEndpointChanged);
    window.addEventListener('selo:fcm-token', onFcmTokenReady);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(SERVER_ENDPOINT_CHANGED_EVENT, onEndpointChanged);
      window.removeEventListener('selo:fcm-token', onFcmTokenReady);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [blindPushEnabled, pushTargets, mailboxCredentials]);

  useEffect(() => {
    const onUsbThreat = (e: Event) => {
      const customEv = e as CustomEvent<{ threat?: string; debugger?: boolean; usbConnected?: boolean }>;
      const detail = customEv.detail || {};
      seloSentinelAI.recordThreat({
        type: 'PHYSICAL_TAMPER_DETECTED',
        severity: 'high',
        source: 'Escudo Físico Android',
        description: detail.debugger
          ? 'Depurador de código (debugger) conectado ao processo em tempo real.'
          : 'Conexão USB com modo de depuração ADB ativa no dispositivo físico.',
        mitigationAction: 'Bloqueio de segurança e proteção das chaves em memória acionados.',
        dedupeKey: 'usb-threat',
        dedupeMs: 15_000,
      });
      if (pinConfigRef.current?.enabled) {
        seloSpellEngine.forgetLearnedMemory();
        setIsAppLocked(true);
      }
    };
    window.addEventListener('selo:usb-security-threat', onUsbThreat);
    return () => {
      window.removeEventListener('selo:usb-security-threat', onUsbThreat);
    };
  }, []);

  useEffect(() => {
    const audioMode = appearance.backgroundLiveAudio ?? 'always';
    const photoMode = appearance.backgroundLivePhoto ?? 'always';
    const photoSourceMode = appearance.livePhotoSourcePrivacy ?? 'both';
    if (!identity) {
      liveKeysRef.current = [];
      syncNativeLiveSignalConfig([], audioMode, recipientSecretPhoto, photoMode, photoSourceMode);
      return;
    }

    let cancelled = false;
    void (async () => {
      const derived: Array<{ peerId: string; label: string; keyB64: string }> = [];
      for (const c of contacts) {
        try {
          const effId = c.myLocalIdentity || identity;
          const keyB64 = await deriveLivePulseKeyBase64(effId.privateKeyJwk, c.publicKeyJwk);
          derived.push({
            peerId: c.peerId,
            label: c.displayName || 'Contato',
            keyB64,
          });
        } catch {
          // Skip invalid key material
        }
      }
      if (!cancelled) {
        liveKeysRef.current = derived;
        syncNativeLiveSignalConfig(
          derived,
          audioMode,
          recipientSecretPhoto,
          photoMode,
          photoSourceMode
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    identity,
    contacts,
    appearance.backgroundLiveAudio,
    appearance.backgroundLivePhoto,
    appearance.livePhotoSourcePrivacy,
    recipientSecretPhoto,
  ]);

  useEffect(() => {
    const mutedGroups = groups.filter((g) => Boolean(g.muted));
    const mutedContacts = contacts.filter((c) => Boolean(c.muted));
    if (!identity || (revokedPeers.length === 0 && mutedGroups.length === 0 && mutedContacts.length === 0)) {
      syncNativeMutedDirectPeerIds([]);
      syncNativeNotificationFilterConfig([], [], []);
      return;
    }

    const mutedDirectIds = Array.from(
      new Set(
        mutedContacts
          .flatMap((c) => [c.peerId, c.theirAliasId])
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      )
    );

    let cancelled = false;
    void (async () => {
      const primaryRoutingIds = new Set<string>([identity.peerId]);
      const localIdentities: Array<{
        routingIds: string[];
        privateKeyJwk: UserIdentity['privateKeyJwk'];
        pqSecretKeyB64?: string;
      }> = [];
      for (const c of contacts) {
        if (c.myLocalIdentity?.peerId) {
          const rIds = [c.myLocalIdentity.peerId];
          if (c.myAliasId) rIds.push(c.myAliasId);
          localIdentities.push({
            routingIds: rIds,
            privateKeyJwk: c.myLocalIdentity.privateKeyJwk,
            pqSecretKeyB64: c.myLocalIdentity.pqSecretKeyB64,
          });
        } else if (c.myAliasId) {
          primaryRoutingIds.add(c.myAliasId);
        }
      }
      localIdentities.unshift({
        routingIds: Array.from(primaryRoutingIds),
        privateKeyJwk: identity.privateKeyJwk,
        pqSecretKeyB64: identity.pqSecretKeyB64,
      });
      for (const p of pendingAliases) {
        localIdentities.push({
          routingIds: [p.peerId, p.mailboxId],
          privateKeyJwk: p.privateKeyJwk,
        });
      }

      const mutedTagSet = new Set<string>();
      for (const group of mutedGroups) {
        for (const member of group.members) {
          if (!member.peerId || member.peerId === identity.peerId) continue;
          const contact = contacts.find((c) => c.peerId === member.peerId);
          const candidateRoutingIds = new Set<string>([identity.peerId]);
          if (contact?.myAliasId) candidateRoutingIds.add(contact.myAliasId);
          if (contact?.myLocalIdentity?.peerId) candidateRoutingIds.add(contact.myLocalIdentity.peerId);
          for (const routingId of candidateRoutingIds) {
            try {
              const tag = await computeGroupMuteTag({
                routingId,
                groupId: group.id,
                senderPeerId: member.peerId,
              });
              mutedTagSet.add(tag);
            } catch {
              // Ignore hashing failure for malformed entry
            }
          }
        }
      }

      if (cancelled) return;
      // Sync muted direct IDs before syncConfig so SeloRevokedFilter retains identities when only contacts are muted
      syncNativeMutedDirectPeerIds(mutedDirectIds);
      syncNativeNotificationFilterConfig(revokedPeers, Array.from(mutedTagSet), localIdentities);
    })();

    return () => {
      cancelled = true;
    };
  }, [identity, contacts, groups, pendingAliases, revokedPeers]);

  const handleIncomingLivePulse = useCallback(
    async (incoming: IncomingLivePulse) => {
      const myId = identityRef.current;
      if (!myId || !incoming.envelope || !incoming.envelope.startsWith('SELO-LP1:')) return;

      let candidateKeys = liveKeysRef.current;
      if (candidateKeys.length === 0 && contactsRef.current.length > 0) {
        const derivedOnDemand: Array<{ peerId: string; label: string; keyB64: string }> = [];
        for (const c of contactsRef.current) {
          try {
            const effId = c.myLocalIdentity || myId;
            const keyB64 = await deriveLivePulseKeyBase64(effId.privateKeyJwk, c.publicKeyJwk);
            derivedOnDemand.push({
              peerId: c.peerId,
              label: c.displayName || 'Contato',
              keyB64,
            });
          } catch {
            // Skip
          }
        }
        liveKeysRef.current = derivedOnDemand;
        candidateKeys = derivedOnDemand;
      }

      for (const entry of candidateKeys) {
        try {
          const decoded = await decryptLivePulseEnvelope(entry.keyB64, incoming.envelope);
          if (decoded.kind === 'typing') {
            if (Math.abs(Date.now() - decoded.sentAt) <= 300_000) {
              setPeerTyping(entry.peerId, Boolean(decoded.isTyping));
            }
            return;
          }
          if (decoded.kind === 'recording-audio') {
            if (Math.abs(Date.now() - decoded.sentAt) <= 300_000) {
              setPeerRecordingAudio(entry.peerId, Boolean(decoded.isRecordingAudio));
            }
            return;
          }
          triggerLiveOverlayFeedback({
            peerName: entry.label || decoded.senderName,
            patternMs: decoded.patternMs,
            audioB64: decoded.audioB64,
            audioMime: decoded.audioMime,
            photoB64: decoded.photoB64,
            photoMime: decoded.photoMime,
            useRecipientPhoto: decoded.useRecipientPhoto,
          });
          return;
        } catch {
          // Try next contact key
        }
      }
    },
    [setPeerTyping, setPeerRecordingAudio, triggerLiveOverlayFeedback]
  );

  const {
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
  } = useLocalRelay({
    identity,
    discoverable,
    searchable,
    presenceVisible: appearance.presenceVisible !== false,
    watchedPeerIds,
    mailboxIds,
    mailboxCredentials,
    onIncomingMessage: handleIncomingRelayMessage,
    onIncomingSealedMessage: handleIncomingSealedMessage,
    onIncomingLivePulse: handleIncomingLivePulse,
    onIncomingHandshake: handleIncomingHandshake,
    onDeliveryAck: handleDeliveryAck,
    onIncomingCallSignal: handleIncomingCallSignal,
    onNameRejected: (info) => {
      setComposerError(
        `${info.message} Toque em "Meu Perfil" para escolher outro nome.`
      );
    },
  });
  connectionStateRef.current = connectionState;
  onlinePeersRef.current = onlinePeers;
  sendCallSignalRef.current = sendCallSignal;
  getRelayBufferedAmountRef.current = getRelayBufferedAmount;
  sendRelayHandshakeRef.current = sendRelayHandshake;
  sendEncryptedMessageRef.current = sendEncryptedMessage;
  sendSealedMessageRef.current = sendSealedMessage;
  sendLivePulseRef.current = sendLivePulse;

  const sendRecordingAudioPacket = useCallback(
    (peerId: string, isRecording: boolean) => {
      const myId = identityRef.current;
      if (!myId || connectionStateRef.current !== 'connected') return;
      const contact = contactsRef.current.find((c) => c.peerId === peerId);
      if (!contact || !contact.verified || contact.keyChangeBlocked) return;

      void (async () => {
        try {
          const effId = contact.myLocalIdentity || myId;
          let keyB64 = liveKeysRef.current.find((k) => k.peerId === contact.peerId)?.keyB64;
          if (!keyB64) {
            keyB64 = await deriveLivePulseKeyBase64(effId.privateKeyJwk, contact.publicKeyJwk);
            liveKeysRef.current = [
              ...liveKeysRef.current.filter((k) => k.peerId !== contact.peerId),
              { peerId: contact.peerId, label: contact.displayName || 'Contato', keyB64 },
            ];
          }
          const envelope = await encryptLivePulseEnvelope(keyB64, {
            v: 1,
            kind: 'recording-audio',
            isRecordingAudio: isRecording,
            senderName: myId.displayName,
            patternMs: [],
            sentAt: Date.now(),
          });
          const routingTarget = contact.theirAliasId || contact.peerId;
          const fallbackTarget =
            contact.theirAliasId && contact.theirAliasId !== contact.peerId
              ? contact.peerId
              : undefined;

          sendLivePulseRef.current({
            id: crypto.randomUUID(),
            toTargetId: routingTarget,
            ...(fallbackTarget ? { fallbackToTargetId: fallbackTarget } : {}),
            envelope,
            timestamp: Date.now(),
            ephemeral: true,
          });
        } catch {
          // Ignore ephemeral recording-audio encryption failures
        }
      })();
    },
    []
  );

  const sendTypingPacket = useCallback(
    (peerId: string, isTyping: boolean) => {
      const myId = identityRef.current;
      if (!myId || connectionStateRef.current !== 'connected') return;
      const contact = contactsRef.current.find((c) => c.peerId === peerId);
      if (!contact || !contact.verified || contact.keyChangeBlocked) return;

      void (async () => {
        try {
          const effId = contact.myLocalIdentity || myId;
          let keyB64 = liveKeysRef.current.find((k) => k.peerId === contact.peerId)?.keyB64;
          if (!keyB64) {
            keyB64 = await deriveLivePulseKeyBase64(effId.privateKeyJwk, contact.publicKeyJwk);
            liveKeysRef.current = [
              ...liveKeysRef.current.filter((k) => k.peerId !== contact.peerId),
              { peerId: contact.peerId, label: contact.displayName || 'Contato', keyB64 },
            ];
          }
          const envelope = await encryptLivePulseEnvelope(keyB64, {
            v: 1,
            kind: 'typing',
            isTyping,
            senderName: myId.displayName,
            patternMs: [],
            sentAt: Date.now(),
          });
          const routingTarget = contact.theirAliasId || contact.peerId;
          const fallbackTarget =
            contact.theirAliasId && contact.theirAliasId !== contact.peerId
              ? contact.peerId
              : undefined;

          sendLivePulseRef.current({
            id: crypto.randomUUID(),
            toTargetId: routingTarget,
            ...(fallbackTarget ? { fallbackToTargetId: fallbackTarget } : {}),
            envelope,
            timestamp: Date.now(),
            ephemeral: true,
          });
        } catch {
          // Ignore ephemeral typing encryption failures
        }
      })();
    },
    []
  );

  const notifyTypingActivity = useCallback(
    (peerId: string, isTyping: boolean) => {
      if (localTypingStopTimerRef.current !== null) {
        window.clearTimeout(localTypingStopTimerRef.current);
        localTypingStopTimerRef.current = null;
      }

      if (!isTyping) {
        if (localTypingActivePeerRef.current === peerId) {
          localTypingActivePeerRef.current = null;
          delete lastTypingSentAtRef.current[peerId];
          sendTypingPacket(peerId, false);
        }
        return;
      }

      const now = Date.now();
      const prevSentAt = lastTypingSentAtRef.current[peerId] || 0;
      if (localTypingActivePeerRef.current !== peerId || now - prevSentAt >= 2500) {
        localTypingActivePeerRef.current = peerId;
        lastTypingSentAtRef.current[peerId] = now;
        sendTypingPacket(peerId, true);
      }

      localTypingStopTimerRef.current = window.setTimeout(() => {
        localTypingStopTimerRef.current = null;
        if (localTypingActivePeerRef.current === peerId) {
          localTypingActivePeerRef.current = null;
          delete lastTypingSentAtRef.current[peerId];
          sendTypingPacket(peerId, false);
        }
      }, 3200);
    },
    [sendTypingPacket]
  );

  useEffect(() => {
    const activePrev = localTypingActivePeerRef.current;
    if (activePrev && activePrev !== selectedPeerId) {
      notifyTypingActivity(activePrev, false);
    }
  }, [selectedPeerId, notifyTypingActivity]);

  useEffect(() => {
    if (connectionState !== 'connected' || outboxHandshakesRef.current.length === 0) return;
    const remaining: string[] = [];
    for (const peerId of outboxHandshakesRef.current) {
      const isSilent = silentHandshakePeersRef.current.has(peerId);
      const ok = sendRelayHandshake('relay:request', peerId, isSilent);
      if (ok) {
        silentHandshakePeersRef.current.delete(peerId);
      } else {
        remaining.push(peerId);
      }
    }
    if (remaining.length !== outboxHandshakesRef.current.length) {
      outboxHandshakesRef.current = remaining;
      setOutboxHandshakes(remaining);
    }
  }, [connectionState, outboxHandshakes.length, sendRelayHandshake]);

  useEffect(() => {
    if (connectionState === 'connected') {
      void fetchCallIceServers();
    }
  }, [connectionState, fetchCallIceServers]);

  const searchAllDirectories = useCallback(
    async (
      rawQuery: string,
      options?: { includeExisting?: boolean }
    ): Promise<DirectoryPeer[]> => {
      const trimmed = rawQuery.trim();
      if (connectionState !== 'connected' || trimmed.length < 2) {
        return [];
      }

      const relayRes = await searchDirectory(trimmed).catch(() => []);
      const existingIds = options?.includeExisting
        ? new Set<string>()
        : new Set(contactsRef.current.map((c) => c.peerId));
      const filtered = relayRes.filter((peer) => !existingIds.has(peer.peerId));
      const foldedQ = foldSearchText(trimmed);
      return filtered
        .sort((a, b) => {
          if (a.online !== b.online) return a.online ? -1 : 1;
          const aStarts = foldSearchText(a.displayName).startsWith(foldedQ);
          const bStarts = foldSearchText(b.displayName).startsWith(foldedQ);
          if (aStarts !== bStarts) return aStarts ? -1 : 1;
          return b.lastSeenAt - a.lastSeenAt;
        })
        .slice(0, 20);
    },
    [connectionState, searchDirectory]
  );

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (connectionState !== 'connected' || trimmed.length < 2) {
      setDirectoryMatches([]);
      setSearchingDirectory(false);
      return;
    }

    let cancelled = false;
    setSearchingDirectory(true);
    const timer = window.setTimeout(async () => {
      try {
        const results = await searchAllDirectories(trimmed);
        if (!cancelled) {
          setDirectoryMatches(results);
        }
      } finally {
        if (!cancelled) setSearchingDirectory(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, connectionState, searchAllDirectories, contacts.length]);

  useEffect(() => {
    if (connectionState !== 'connected' || outboxRef.current.length === 0) return;
    const snapshot = [...outboxRef.current];
    const remaining: QueuedOutboxItem[] = [];
    const flushedIds = new Set<string>();

    for (const item of snapshot) {
      const ok =
        item.sealedEnvelope && item.toTargetId
          ? sendSealedMessage({
              id: item.id,
              toTargetId: item.toTargetId,
              sealedEnvelope: item.sealedEnvelope,
              timestamp: item.timestamp,
              ...(item.silent ? { silent: true } : {}),
            })
          : sendEncryptedMessage({
              id: item.id,
              toPeerId: item.toPeerId,
              ciphertext: item.ciphertext,
              iv: item.iv,
              timestamp: item.timestamp,
              ...(item.silent ? { silent: true } : {}),
            });
      if (ok) {
        flushedIds.add(item.id);
      } else {
        remaining.push(item);
      }
    }

    if (flushedIds.size > 0) {
      outboxRef.current = remaining;
      setOutbox(remaining);
      setMessages((prev) =>
        prev.map((m) =>
          flushedIds.has(m.id) && (m.status === 'queued' || m.status === 'peer_offline')
            ? { ...m, status: 'sending' }
            : m
        )
      );
    }
  }, [connectionState, outbox.length, sendEncryptedMessage, sendSealedMessage]);

  useEffect(() => {
    return () => {
      cleanupVideoCall();
      dismissIncomingTactileOverlay();
    };
  }, [cleanupVideoCall, dismissIncomingTactileOverlay]);

  useEffect(() => {
    if (!videoCallState || videoCallState.status !== 'connected' || !videoCallState.startedAt) {
      setVideoCallDurationSec(0);
      return;
    }
    const startedAt = videoCallState.startedAt;
    const timer = window.setInterval(() => {
      setVideoCallDurationSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [videoCallState]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      const cfg = pinConfigRef.current;
      if (!cfg?.enabled || cfg.autoLockMinutes === -1) return;
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
      } else if (document.visibilityState === 'visible') {
        const hiddenAt = hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (!hiddenAt) return;
        if (
          activeVideoCallRef.current ||
          isRecordingAudioRef.current ||
          isRecordingVideoNoteRef.current
        )
          return;
        const elapsed = Date.now() - hiddenAt;
        const threshold = cfg.autoLockMinutes === 0 ? 1500 : cfg.autoLockMinutes * 60_000;
        if (elapsed >= threshold) {
          seloSpellEngine.forgetLearnedMemory();
          setIsAppLocked(true);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      const expired = messagesRef.current.filter(
        (m) => m.expiresAt !== undefined && m.expiresAt <= now
      );
      if (expired.length > 0) {
        expired.forEach((m) => {
          if (m.attachment) {
            void deleteAttachmentBlob(m.id);
          }
        });
        setMessages((prev) =>
          prev.filter((m) => m.expiresAt === undefined || m.expiresAt > now)
        );
      }
      if (messagesRef.current.some((m) => m.expiresAt !== undefined)) {
        setNowTick(now);
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setShowChatManageMenu(false);
    setShowInAppKeyboard(false);
    setChatReplyTarget(null);
    setHighlightedChatMsgId(null);
  }, [selectedPeerId]);

  useEffect(() => {
    if (connectionState === 'connected' && isOnline) {
      setComposerMode((prev) => (prev === 'offline-packet' ? 'local-network' : prev));

      // Automatically flush queued outbox items
      const currentOutbox = outboxRef.current;
      if (currentOutbox.length > 0) {
        const remaining: QueuedOutboxItem[] = [];
        for (const item of currentOutbox) {
          const sent =
            item.sealedEnvelope && item.toTargetId
              ? sendSealedMessage({
                  id: item.id,
                  toTargetId: item.toTargetId,
                  sealedEnvelope: item.sealedEnvelope,
                  timestamp: item.timestamp,
                  ...(item.silent ? { silent: true } : {}),
                })
              : sendEncryptedMessage({
                  id: item.id,
                  toPeerId: item.toPeerId,
                  ciphertext: item.ciphertext,
                  iv: item.iv,
                  timestamp: item.timestamp,
                  ...(item.silent ? { silent: true } : {}),
                });
          if (sent) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === item.id && m.status !== 'read' && m.status !== 'delivered'
                  ? { ...m, status: 'sending' }
                  : m
              )
            );
          } else {
            remaining.push(item);
          }
        }
        setOutbox(remaining);
        outboxRef.current = remaining;
        saveOutbox(remaining);

        // Also flush queued handshakes
        const currentHandshakes = outboxHandshakesRef.current;
        if (currentHandshakes.length > 0) {
          const unackedHandshakes: string[] = [];
          for (const peerId of currentHandshakes) {
            const isSilent = silentHandshakePeersRef.current.has(peerId);
            const sent = sendRelayHandshakeRef.current('relay:request', peerId, isSilent);
            if (sent) {
              silentHandshakePeersRef.current.delete(peerId);
            } else {
              unackedHandshakes.push(peerId);
            }
          }
          setOutboxHandshakes(unackedHandshakes);
          outboxHandshakesRef.current = unackedHandshakes;
          savePendingOutboxHandshakes(unackedHandshakes);
        }
      }
    }
  }, [connectionState, isOnline, sendEncryptedMessage, sendSealedMessage]);

  const handleCheckUpdates = useCallback(async () => {
    setCheckingUpdates(true);
    try {
      const latest = await fetchLatestApkInfo();
      if (latest) {
        setApkLatestInfo(latest);
      }
      if (isNativeCapacitorRuntime()) {
        triggerNativeOtaCheck();
      }
      setUpdateBannerDismissed(false);
    } finally {
      setCheckingUpdates(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const loadApkMeta = async () => {
      const info = await fetchLatestApkInfo();
      if (active && info) {
        setApkLatestInfo(info);
      }
    };
    void loadApkMeta();

    const onServerChanged = () => {
      void loadApkMeta();
    };
    const onOtaStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<OtaStatusDetail>).detail;
      if (detail && typeof detail.status === 'string') {
        setOtaStatus(detail);
      }
    };
    const onApkStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<ApkUpdateStatusDetail>).detail;
      if (detail && typeof detail.status === 'string') {
        setApkUpdateStatus(detail);
      }
    };

    window.addEventListener(SERVER_ENDPOINT_CHANGED_EVENT, onServerChanged);
    window.addEventListener('selo:ota-status', onOtaStatus as EventListener);
    window.addEventListener('selo:apk-update-status', onApkStatus as EventListener);

    let otaTimer: number | undefined;
    if (isNativeCapacitorRuntime() && isOnline) {
      otaTimer = window.setTimeout(() => {
        triggerNativeOtaCheck();
      }, 2200);
    }

    return () => {
      active = false;
      if (otaTimer !== undefined) window.clearTimeout(otaTimer);
      window.removeEventListener(SERVER_ENDPOINT_CHANGED_EVENT, onServerChanged);
      window.removeEventListener('selo:ota-status', onOtaStatus as EventListener);
      window.removeEventListener('selo:apk-update-status', onApkStatus as EventListener);
    };
  }, [isOnline]);

  const [readVisibilityTick, setReadVisibilityTick] = useState(0);
  useEffect(() => {
    const bump = () => {
      if (document.visibilityState === 'visible') {
        lastResumeAtRef.current = Date.now();
        setReadVisibilityTick((n) => n + 1);
      }
    };
    document.addEventListener('visibilitychange', bump);
    window.addEventListener('focus', bump);
    return () => {
      document.removeEventListener('visibilitychange', bump);
      window.removeEventListener('focus', bump);
    };
  }, []);

  useEffect(() => {
    if (!identity || !selectedPeerId || isAppLocked || activeView !== 'chats') {
      lastVisitedChatKeyRef.current = '';
      wasChatHiddenRef.current = false;
      setUnreadDividerByPeer((prev) => (prev ? null : prev));
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      wasChatHiddenRef.current = true;
      return;
    }

    const visitKey = `${selectedPeerId}|${activeView}`;
    const enteredVisit =
      lastVisitedChatKeyRef.current !== visitKey || wasChatHiddenRef.current;
    const switchedPeer = lastVisitedChatKeyRef.current !== visitKey;
    lastVisitedChatKeyRef.current = visitKey;
    wasChatHiddenRef.current = false;

    const localUnreadIncoming = messages.filter(
      (m) =>
        m.contactPeerId === selectedPeerId &&
        m.direction === 'incoming' &&
        m.status === 'received'
    );

    if (enteredVisit) {
      if (localUnreadIncoming.length > 0) {
        const orderedUnread = [...localUnreadIncoming].sort((a, b) => a.timestamp - b.timestamp);
        setUnreadDividerByPeer({
          peerId: selectedPeerId,
          firstUnreadId: orderedUnread[0].id,
          count: orderedUnread.length,
        });
      } else if (switchedPeer) {
        setUnreadDividerByPeer(null);
      }
    }

    if (localUnreadIncoming.length === 0) return;

    const localIdSet = new Set(localUnreadIncoming.map((m) => m.id));
    setMessages((prev) => {
      let changed = false;
      const next = prev.map((m) => {
        if (m.direction === 'incoming' && localIdSet.has(m.id) && m.status !== 'read') {
          changed = true;
          return { ...m, status: 'read' as const };
        }
        return m;
      });
      if (changed) saveMessages(next);
      return changed ? next : prev;
    });

    if (connectionState !== 'connected') return;

    const networkUnreadIds = localUnreadIncoming
      .filter((m) => m.transport === 'local-network' && !sentReadIdsRef.current.has(m.id))
      .map((m) => m.id)
      .slice(-50);
    if (networkUnreadIds.length === 0) return;

    networkUnreadIds.forEach((id) => sentReadIdsRef.current.add(id));

    const targetPeerId = selectedPeerId;
    const contact = contactsRef.current.find((c) => c.peerId === targetPeerId);
    if (!contact) return;

    void withPeerLock(targetPeerId, async () => {
      try {
        const latest = contactsRef.current.find((c) => c.peerId === targetPeerId);
        const myId = identityRef.current;
        if (!latest || !myId) {
          networkUnreadIds.forEach((id) => sentReadIdsRef.current.delete(id));
          return;
        }
        const effId = latest.myLocalIdentity || myId;
        const wireBytes = padWirePayload(
          encodeControlWirePayload({
            action: 'messages-read',
            messageIds: networkUnreadIds,
            sentAt: Date.now(),
          })
        );
        const res = await ratchetEncryptBytes(effId, latest, wireBytes);
        updateContactRatchet(latest.peerId, res.nextRatchet);
        await deliverRatchetPayload(latest, res.rawPacket, res.envelope.id, res.envelope.ts, false, 'control', true);
      } catch {
        networkUnreadIds.forEach((id) => sentReadIdsRef.current.delete(id));
      }
    });
  }, [
    identity,
    selectedPeerId,
    isAppLocked,
    activeView,
    messages,
    readVisibilityTick,
    connectionState,
    withPeerLock,
    updateContactRatchet,
    deliverRatchetPayload,
  ]);

  useEffect(() => {
    if (!identity || !selectedGroupId || isAppLocked || activeView !== 'chats') return;
    if (document.visibilityState !== 'visible') return;
    if (connectionState !== 'connected') return;

    const unreadIncoming = groupMessages.filter(
      (m) =>
        m.groupId === selectedGroupId &&
        m.direction === 'incoming' &&
        m.status === 'received' &&
        Boolean(m.senderPeerId) &&
        !sentGroupReadIdsRef.current.has(m.id)
    );
    if (unreadIncoming.length === 0) return;

    const bySender = new Map<string, string[]>();
    const allIds: string[] = [];
    for (const m of unreadIncoming.slice(-50)) {
      allIds.push(m.id);
      sentGroupReadIdsRef.current.add(m.id);
      const list = bySender.get(m.senderPeerId);
      if (list) {
        list.push(m.id);
      } else {
        bySender.set(m.senderPeerId, [m.id]);
      }
    }
    if (allIds.length === 0) return;

    const idSet = new Set(allIds);
    setGroupMessages((prev) => {
      let changed = false;
      const next = prev.map((m) => {
        if (idSet.has(m.id) && m.status === 'received') {
          changed = true;
          return { ...m, status: 'read' as const };
        }
        return m;
      });
      return changed ? next : prev;
    });

    const targetGroupId = selectedGroupId;
    const myName = identity.displayName;
    for (const [senderPeerId, messageIds] of bySender.entries()) {
      void fanOutGroupEventRef
        .current([senderPeerId], {
          action: 'messages-read',
          groupId: targetGroupId,
          messageIds,
          senderName: myName,
          sentAt: Date.now(),
        })
        .catch(() => {
          messageIds.forEach((id) => sentGroupReadIdsRef.current.delete(id));
        });
    }
  }, [
    identity,
    selectedGroupId,
    isAppLocked,
    activeView,
    groupMessages,
    readVisibilityTick,
    connectionState,
  ]);

  const activeContact = useMemo(
    () => contacts.find((c) => c.peerId === selectedPeerId) || null,
    [contacts, selectedPeerId]
  );

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) || null,
    [groups, selectedGroupId]
  );

  const activeGroupMessages = useMemo(
    () =>
      selectedGroupId
        ? groupMessages
            .filter((m) => m.groupId === selectedGroupId)
            .sort((a, b) => (a.localSeq ?? a.timestamp) - (b.localSeq ?? b.timestamp))
        : [],
    [groupMessages, selectedGroupId]
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...groups].sort(
      (a, b) => (b.lastMessageAt || b.updatedAt || b.createdAt) - (a.lastMessageAt || a.updatedAt || a.createdAt)
    );
    if (!q) return sorted;
    return sorted.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, searchQuery]);

  const safetyModalContact = useMemo(
    () => (safetyModalPeerId ? contacts.find((c) => c.peerId === safetyModalPeerId) || null : null),
    [contacts, safetyModalPeerId]
  );

  const manageModalContact = useMemo(
    () => (manageModalState ? contacts.find((c) => c.peerId === manageModalState.peerId) || null : null),
    [contacts, manageModalState]
  );

  const activeThread = useMemo(
    () =>
      selectedPeerId
        ? messages
            .filter((m) => m.contactPeerId === selectedPeerId)
            .sort((a, b) => (a.localSeq ?? a.timestamp) - (b.localSeq ?? b.timestamp))
        : [],
    [messages, selectedPeerId]
  );

  const lastActiveMsgId = activeThread.length > 0 ? activeThread[activeThread.length - 1].id : null;

  const pinThreadToBottomNow = useCallback((smooth = false) => {
    const container = threadScrollContainerRef.current;
    if (!container) return;
    lastLayoutMetricsRef.current = {
      scrollHeight: container.scrollHeight,
      clientHeight: container.clientHeight,
    };
    const targetTop = Math.max(0, container.scrollHeight - container.clientHeight);
    programmaticScrollLockUntilRef.current = Date.now() + (smooth ? 340 : 140);
    if (smooth) {
      container.scrollTo({ top: targetTop, behavior: 'smooth' });
    } else {
      container.scrollTop = targetTop;
    }
  }, []);

  const handleThreadMediaLoaded = useCallback(() => {
    if (shouldAutoScrollRef.current && !isUserInteractingScrollRef.current) {
      pinThreadToBottomNow(false);
    }
  }, [pinThreadToBottomNow]);

  useEffect(() => {
    if (showInAppKeyboard && activeView === 'chats' && selectedPeerId && !isAppLocked) {
      shouldAutoScrollRef.current = true;
      setIsThreadScrolledUp(false);
      window.requestAnimationFrame(() => {
        pinThreadToBottomNow(false);
      });
      const t = window.setTimeout(() => {
        pinThreadToBottomNow(false);
      }, 90);
      return () => window.clearTimeout(t);
    }
  }, [showInAppKeyboard, activeView, selectedPeerId, isAppLocked, pinThreadToBottomNow]);

  useLayoutEffect(() => {
    const el = composerTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 48), 128);
    el.style.height = `${nextHeight}px`;

    const clampedPos = Math.min(Math.max(0, keyboardCursorPos), draftText.length);
    if (document.activeElement === el) {
      try {
        el.setSelectionRange(clampedPos, clampedPos);
      } catch {
        // Ignore selection errors
      }
    }
    if (clampedPos >= draftText.length - 1) {
      el.scrollTop = el.scrollHeight;
    }
  }, [draftText, keyboardCursorPos, showInAppKeyboard, activeView, selectedPeerId]);

  useLayoutEffect(() => {
    if (!isSearchOpen) return;
    const el = searchInputRef.current;
    if (!el) return;
    const clampedPos = Math.min(Math.max(0, searchCursorPos), searchQuery.length);
    if (document.activeElement === el) {
      try {
        el.setSelectionRange(clampedPos, clampedPos);
      } catch {
        // Ignore selection errors
      }
    }
    if (clampedPos >= searchQuery.length - 1) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [searchQuery, searchCursorPos, isSearchOpen, showSearchKeyboard]);

  useLayoutEffect(() => {
    const isYoutubeCurrentlyOpen = selectedPeerId ? Boolean(youtubeOpenByPeer[selectedPeerId]) : false;

    if (activeView !== 'chats' || !selectedPeerId || isAppLocked) {
      prevThreadMetaRef.current = {
        peerId: selectedPeerId,
        view: activeView,
        locked: isAppLocked,
        count: activeThread.length,
        lastId: lastActiveMsgId,
        youtubeOpen: isYoutubeCurrentlyOpen,
      };
      return;
    }

    const prev = prevThreadMetaRef.current;
    const enteredChat =
      prev.peerId !== selectedPeerId ||
      prev.view !== 'chats' ||
      (prev.locked && !isAppLocked);
    const addedCount = activeThread.length > prev.count ? activeThread.length - prev.count : 0;
    const hasNewMessage =
      prev.lastId !== lastActiveMsgId || addedCount > 0;
    const youtubeToggled = prev.youtubeOpen !== isYoutubeCurrentlyOpen;

    prevThreadMetaRef.current = {
      peerId: selectedPeerId,
      view: activeView,
      locked: isAppLocked,
      count: activeThread.length,
      lastId: lastActiveMsgId,
      youtubeOpen: isYoutubeCurrentlyOpen,
    };

    if (enteredChat) {
      setNewMessagesBelowCount(0);
      const container = threadScrollContainerRef.current;
      const divider = unreadDividerRef.current;
      if (container && divider) {
        const dividerTop = Math.max(0, divider.offsetTop - 20);
        const bottomTop = Math.max(0, container.scrollHeight - container.clientHeight);
        if (bottomTop - dividerTop > 80) {
          shouldAutoScrollRef.current = false;
          setIsThreadScrolledUp(true);
          programmaticScrollLockUntilRef.current = Date.now() + 80;
          container.scrollTop = dividerTop;
          return;
        }
      }
      shouldAutoScrollRef.current = true;
      setIsThreadScrolledUp(false);
      pinThreadToBottomNow(false);
      window.requestAnimationFrame(() => {
        if (shouldAutoScrollRef.current && !isUserInteractingScrollRef.current) {
          pinThreadToBottomNow(false);
        }
      });
    } else if (hasNewMessage) {
      const lastMsg = activeThread[activeThread.length - 1];
      if (lastMsg?.direction === 'outgoing' || (shouldAutoScrollRef.current && !isUserInteractingScrollRef.current)) {
        shouldAutoScrollRef.current = true;
        setIsThreadScrolledUp(false);
        setNewMessagesBelowCount(0);
        pinThreadToBottomNow(false);
        window.requestAnimationFrame(() => {
          if (shouldAutoScrollRef.current && !isUserInteractingScrollRef.current) {
            pinThreadToBottomNow(false);
          }
        });
      } else {
        setIsThreadScrolledUp(true);
        setNewMessagesBelowCount((count) => count + Math.max(1, addedCount));
      }
    } else if (youtubeToggled && shouldAutoScrollRef.current && !isUserInteractingScrollRef.current) {
      pinThreadToBottomNow(false);
    }
  }, [
    activeView,
    selectedPeerId,
    isAppLocked,
    activeThread,
    activeThread.length,
    lastActiveMsgId,
    youtubeOpenByPeer,
    pinThreadToBottomNow,
  ]);

  const hasActiveMessages = activeThread.length > 0;

  useEffect(() => {
    if (activeView !== 'chats' || !selectedPeerId || isAppLocked) return;
    if (typeof ResizeObserver === 'undefined') return;
    const container = threadScrollContainerRef.current;
    const content = threadContentRef.current;
    if (!container && !content) return;

    const observer = new ResizeObserver(() => {
      if (!shouldAutoScrollRef.current || isUserInteractingScrollRef.current) return;
      const el = threadScrollContainerRef.current;
      if (!el) return;
      lastLayoutMetricsRef.current = {
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      };
      const targetTop = Math.max(0, el.scrollHeight - el.clientHeight);
      if (Math.abs(targetTop - el.scrollTop) > 2) {
        programmaticScrollLockUntilRef.current = Date.now() + 140;
        el.scrollTop = targetTop;
      }
    });
    if (container) observer.observe(container);
    if (content) observer.observe(content);

    return () => observer.disconnect();
  }, [activeView, selectedPeerId, isAppLocked, hasActiveMessages]);

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const nowTs = Date.now();
    const latestUnviewedFlashByPeer = new Map<string, number>();
    const myPeerId = identity?.peerId;
    for (const f of flashes) {
      if (f.ownerPeerId === myPeerId || f.viewed || f.expiresAt <= nowTs) continue;
      const prev = latestUnviewedFlashByPeer.get(f.ownerPeerId) ?? 0;
      if (f.createdAt > prev) {
        latestUnviewedFlashByPeer.set(f.ownerPeerId, f.createdAt);
      }
    }
    const sorted = [...contacts].sort((a, b) => {
      const flashA = latestUnviewedFlashByPeer.get(a.peerId) ?? 0;
      const flashB = latestUnviewedFlashByPeer.get(b.peerId) ?? 0;
      if (flashA > 0 && flashB === 0) return -1;
      if (flashB > 0 && flashA === 0) return 1;
      if (flashA > 0 && flashB > 0 && flashA !== flashB) return flashB - flashA;
      return (b.lastMessageAt || b.addedAt) - (a.lastMessageAt || a.addedAt);
    });
    if (!q) return sorted;
    return sorted.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.peerId.toLowerCase().includes(q)
    );
  }, [contacts, flashes, identity?.peerId, searchQuery]);

  const { unreadByPeer, totalUnreadCount } = useMemo(() => {
    const counts: Record<string, number> = {};
    let total = 0;
    for (const m of messages) {
      if (m.direction === 'incoming' && m.status === 'received') {
        counts[m.contactPeerId] = (counts[m.contactPeerId] || 0) + 1;
        total += 1;
      }
    }
    return { unreadByPeer: counts, totalUnreadCount: total };
  }, [messages]);

  useEffect(() => {
    if (identity) return;
    const trimmed = onboardingName.trim();
    if (trimmed.length < 2) {
      setOnboardingNameCheck(null);
      setCheckingOnboardingName(false);
      return;
    }
    let cancelled = false;
    setCheckingOnboardingName(true);
    const timer = window.setTimeout(() => {
      void checkUniqueNameAvailability(trimmed).then((res) => {
        if (!cancelled) {
          setOnboardingNameCheck(res);
          setCheckingOnboardingName(false);
        }
      });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [identity, onboardingName]);

  const handleCreateIdentity = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (creatingIdentity) return;
    const cleanName = onboardingName.trim().slice(0, 32);
    if (cleanName.length < 2) {
      setOnboardingError('Digite um nome com pelo menos 2 caracteres.');
      return;
    }
    if (onboardingBackupEnabled) {
      if (onboardingPass.length < ZK_MIN_PASSWORD_LENGTH) {
        setOnboardingError(
          `Crie uma senha com pelo menos ${ZK_MIN_PASSWORD_LENGTH} caracteres para proteger seu backup.`
        );
        return;
      }
      if (onboardingPass !== onboardingConfirmPass) {
        setOnboardingError('As senhas digitadas não conferem.');
        return;
      }
    }
    setOnboardingError('');
    setCreatingIdentity(true);
    try {
      const precheck = await checkUniqueNameAvailability(cleanName);
      if (!precheck.available) {
        setOnboardingNameCheck(precheck);
        setOnboardingError(
          precheck.reason || `O nome "${cleanName}" já está registrado no servidor.`
        );
        return;
      }

      const created = await generateIdentity(cleanName);
      const reg = await registerUniqueNameOnServer({
        peerId: created.peerId,
        displayName: created.displayName,
        publicKeyJwk: created.publicKeyJwk,
        privateKeyJwk: created.privateKeyJwk,
      });
      if (!reg.ok && !reg.networkUnavailable) {
        setOnboardingError(reg.error);
        setOnboardingNameCheck({
          available: false,
          displayName: cleanName,
          suggestion: reg.suggestion,
          reason: reg.error,
        });
        return;
      }
      saveIdentity(created);
      setIdentity(created);

      if (onboardingBackupEnabled && onboardingPass.length >= ZK_MIN_PASSWORD_LENGTH) {
        const credsSnapshot: AutoVaultCredentials = {
          profileName: cleanName,
          passphrase: onboardingPass,
          enabled: true,
          updatedAt: Date.now(),
          pendingSync: true,
        };
        saveAutoVaultCredentials(credsSnapshot);
        setAutoVaultCreds(credsSnapshot);
        const initialPayload: SeloVaultPayload = {
          v: 1,
          app: 'selo',
          exportedAt: Date.now(),
          identity: created,
          contacts: [],
          messages: [],
          pinConfig: pinConfigRef.current,
          appearance: appearanceRef.current,
          searchable,
          revokedPeers: [],
        };
        void saveZkVaultToCloud(initialPayload, cleanName, onboardingPass)
          .then((res) => {
            const synced: AutoVaultCredentials = {
              profileName: cleanName,
              passphrase: onboardingPass,
              enabled: true,
              updatedAt: res.updatedAt,
              pendingSync: false,
            };
            saveAutoVaultCredentials(synced);
            setAutoVaultCreds(synced);
          })
          .catch(() => {
            // Auto-sync effect will upload as soon as network is ready
          });
      }

      setOnboardingPass('');
      setOnboardingConfirmPass('');
    } finally {
      setCreatingIdentity(false);
    }
  };

  const handleRestoreFromOnboarding = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (restoreBusy) return;
    const cleanName = restoreName.trim();
    if (cleanName.length < 2) {
      setRestoreError('Digite o nome do seu perfil.');
      return;
    }
    if (!restorePass) {
      setRestoreError('Digite a senha do cofre.');
      return;
    }
    setRestoreError('');
    setRestoreBusy(true);
    try {
      const payload = await fetchAndDecryptZkVault(cleanName, restorePass);
      const nextCreds: AutoVaultCredentials = {
        profileName: cleanName,
        passphrase: restorePass,
        enabled: true,
        updatedAt: Date.now(),
        pendingSync: false,
      };
      saveAutoVaultCredentials(nextCreds);
      setAutoVaultCreds(nextCreds);
      handleRestoreVault(payload);
      setRestorePass('');
    } catch (err) {
      setRestoreError(
        err instanceof Error ? err.message : 'Não foi possível restaurar o perfil na nuvem.'
      );
    } finally {
      setRestoreBusy(false);
    }
  };

  handleCreateIdentityRef.current = handleCreateIdentity;
  handleRestoreOnboardingRef.current = handleRestoreFromOnboarding;

  const activateOnboardingField = useCallback(
    (
      field:
        | 'onboardingName'
        | 'onboardingPass'
        | 'onboardingConfirmPass'
        | 'restoreName'
        | 'restorePass',
      cursor?: number | null
    ) => {
      setActiveOnboardingField(field);
      setOnboardingKeyboardOpen(true);
      const meta = onboardingMetaRef.current;
      const val = meta[field] || '';
      setOnboardingCursorPos(
        typeof cursor === 'number' ? Math.min(Math.max(0, cursor), val.length) : val.length
      );
    },
    []
  );

  const handleOnboardingKeyboardChange = useCallback((nextVal: string, nextCursor: number) => {
    const field = onboardingMetaRef.current.activeField;
    if (field === 'onboardingName') {
      const capped = nextVal.slice(0, 32);
      setOnboardingName(capped);
      setOnboardingError('');
      setOnboardingCursorPos(Math.min(nextCursor, capped.length));
    } else if (field === 'onboardingPass') {
      setOnboardingPass(nextVal);
      setOnboardingError('');
      setOnboardingCursorPos(nextCursor);
    } else if (field === 'onboardingConfirmPass') {
      setOnboardingConfirmPass(nextVal);
      setOnboardingError('');
      setOnboardingCursorPos(nextCursor);
    } else if (field === 'restoreName') {
      setRestoreName(nextVal);
      setRestoreError('');
      setOnboardingCursorPos(nextCursor);
    } else if (field === 'restorePass') {
      setRestorePass(nextVal);
      setRestoreError('');
      setOnboardingCursorPos(nextCursor);
    }
  }, []);

  const handleOnboardingKeyboardSubmit = useCallback(() => {
    const meta = onboardingMetaRef.current;
    const field = meta.activeField;
    if (field === 'onboardingName') {
      if (meta.backupEnabled) {
        activateOnboardingField('onboardingPass', meta.onboardingPass.length);
        onboardingFieldRefs.current.onboardingPass?.focus();
      } else {
        void handleCreateIdentityRef.current?.();
      }
    } else if (field === 'onboardingPass') {
      activateOnboardingField('onboardingConfirmPass', meta.onboardingConfirmPass.length);
      onboardingFieldRefs.current.onboardingConfirmPass?.focus();
    } else if (field === 'onboardingConfirmPass') {
      void handleCreateIdentityRef.current?.();
    } else if (field === 'restoreName') {
      activateOnboardingField('restorePass', meta.restorePass.length);
      onboardingFieldRefs.current.restorePass?.focus();
    } else if (field === 'restorePass') {
      void handleRestoreOnboardingRef.current?.();
    }
  }, [activateOnboardingField]);

  const handleOnboardingKeyboardClose = useCallback(() => {
    const activeEl = onboardingFieldRefs.current[onboardingMetaRef.current.activeField];
    if (activeEl && document.activeElement === activeEl) {
      activeEl.blur();
    } else if (
      document.activeElement instanceof HTMLInputElement ||
      document.activeElement instanceof HTMLTextAreaElement
    ) {
      document.activeElement.blur();
    }
    setOnboardingKeyboardOpen(false);
  }, []);

  useLayoutEffect(() => {
    if (identity) return;
    const el = onboardingFieldRefs.current[activeOnboardingField];
    if (!el) return;
    const currentVal = onboardingMetaRef.current[activeOnboardingField] || '';
    const clampedPos = Math.min(Math.max(0, onboardingCursorPos), currentVal.length);
    if (document.activeElement === el) {
      try {
        el.setSelectionRange(clampedPos, clampedPos);
      } catch {
        // Ignore selection errors
      }
    }
    if (clampedPos >= currentVal.length - 1) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [
    identity,
    activeOnboardingField,
    onboardingCursorPos,
    onboardingName,
    onboardingPass,
    onboardingConfirmPass,
    restoreName,
    restorePass,
  ]);

  useEffect(() => {
    if (identity || !onboardingKeyboardOpen || showVaultModal || showSettingsModal) return;
    const el = onboardingFieldRefs.current[activeOnboardingField];
    if (!el) return;
    const raf = window.requestAnimationFrame(() => {
      try {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch {
        // Ignore scroll errors
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [identity, activeOnboardingField, onboardingKeyboardOpen, showVaultModal, showSettingsModal]);

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (!identity || !activeContact || !draftText.trim() || sending) return;
    if (!activeContact.verified) {
      setComposerError('Toque em "Verificar" para liberar as mensagens desta conversa.');
      return;
    }

    const text = draftText.trim();
    seloSpellEngine.learnFromText(text);
    if (localTypingStopTimerRef.current !== null) {
      window.clearTimeout(localTypingStopTimerRef.current);
      localTypingStopTimerRef.current = null;
    }
    if (localTypingActivePeerRef.current === activeContact.peerId) {
      localTypingActivePeerRef.current = null;
      delete lastTypingSentAtRef.current[activeContact.peerId];
      sendTypingPacket(activeContact.peerId, false);
    }
    const activeReply = chatReplyTarget || undefined;
    setComposerError('');
    setUnreadDividerByPeer(null);
    setSending(true);
    setDraftText('');
    setKeyboardCursorPos(0);
    setChatReplyTarget(null);
    if (activeVideoCallRef.current) {
      setShowInAppKeyboard(false);
      composerTextareaRef.current?.blur();
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement
      ) {
        document.activeElement.blur();
      }
    }
    try {
      await withPeerLock(activeContact.peerId, async () => {
        const latestContact =
          contactsRef.current.find((c) => c.peerId === activeContact.peerId) || activeContact;
        const effId = latestContact.myLocalIdentity || identity;
        const wireBytes = padWirePayload(
          activeReply
            ? encodeReplyWirePayload(text, activeReply)
            : encodeTextWireBytes(text)
        );
        const res = await ratchetEncryptBytes(effId, latestContact, wireBytes);
        updateContactRatchet(latestContact.peerId, res.nextRatchet);

        if (composerMode === 'local-network') {
          appendMessageIdempotent({
            id: res.envelope.id,
            contactPeerId: latestContact.peerId,
            direction: 'outgoing',
            plaintext: text,
            timestamp: res.envelope.ts,
            transport: 'local-network',
            status: 'sending',
            rawPacket: res.rawPacket,
            ratchetStep: res.stepNumber,
            ...(activeReply ? { replyTo: activeReply } : {}),
          });

          const sent = await deliverRatchetPayload(
            latestContact,
            res.rawPacket,
            res.envelope.id,
            res.envelope.ts
          );

          if (!sent) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === res.envelope.id && m.status === 'sending'
                  ? { ...m, status: 'queued' }
                  : m
              )
            );
          }
        } else {
          const sealedOfflinePacket = await sealMessageForRecipient({
            recipientPublicKeyJwk: latestContact.publicKeyJwk,
            recipientPqPublicKeyB64: latestContact.pqPublicKeyB64,
            recipientRoutingId: OFFLINE_SEALED_ROUTING_ID,
            senderPeerId: effId.peerId,
            senderPublicKeyJwk: effId.publicKeyJwk,
            senderPqPublicKeyB64: effId.pqPublicKeyB64,
            senderName: identity.displayName,
            innerId: res.envelope.id,
            iv: 'dr3',
            ciphertext: res.rawPacket,
            timestamp: res.envelope.ts,
          });

          appendMessageIdempotent({
            id: res.envelope.id,
            contactPeerId: latestContact.peerId,
            direction: 'outgoing',
            plaintext: text,
            timestamp: res.envelope.ts,
            transport: 'offline-packet',
            status: 'local-only',
            rawPacket: sealedOfflinePacket,
            ratchetStep: res.stepNumber,
            ...(activeReply ? { replyTo: activeReply } : {}),
          });

          setPacketExportData({
            recipientName: latestContact.displayName,
            packet: sealedOfflinePacket,
            messageId: res.envelope.id,
          });
        }
      });
    } catch (err) {
      setDraftText(text);
      setComposerError(err instanceof Error ? err.message : 'Falha ao cifrar mensagem.');
    } finally {
      setSending(false);
    }
  };

  handleSendMessageRef.current = handleSendMessage;
  composerMetaRef.current = {
    composerMode,
    peerId: activeContact?.peerId ?? null,
    hasError: Boolean(composerError),
  };

  const handleInAppKeyboardChange = useCallback(
    (nextVal: string, nextCursor: number) => {
      const wasEmpty = draftTextRef.current.length === 0;
      draftTextRef.current = nextVal;
      setDraftText(nextVal);
      setKeyboardCursorPos(nextCursor);
      const meta = composerMetaRef.current;
      if (meta.hasError) setComposerError('');
      if (meta.composerMode === 'local-network' && meta.peerId) {
        notifyTypingActivity(meta.peerId, nextVal.trim().length > 0);
      }
      if (wasEmpty && nextVal.length > 0) {
        shouldAutoScrollRef.current = true;
        setIsThreadScrolledUp(false);
        pinThreadToBottomNow(false);
      }
    },
    [notifyTypingActivity, pinThreadToBottomNow]
  );

  const handleInAppKeyboardSubmit = useCallback(() => {
    void handleSendMessageRef.current?.();
  }, []);

  const handleInAppKeyboardClose = useCallback(() => {
    if (composerTextareaRef.current && document.activeElement === composerTextareaRef.current) {
      composerTextareaRef.current.blur();
    } else if (
      document.activeElement instanceof HTMLInputElement ||
      document.activeElement instanceof HTMLTextAreaElement
    ) {
      document.activeElement.blur();
    }
    setShowInAppKeyboard(false);
  }, []);

  const handleSearchKeyboardChange = useCallback((nextVal: string, nextCursor: number) => {
    searchQueryRef.current = nextVal;
    setSearchQuery(nextVal);
    setSearchCursorPos(nextCursor);
  }, []);

  const handleSearchKeyboardSubmit = useCallback(() => {
    const q = searchQueryRef.current.trim();
    if (q.length >= 2) {
      saveSearchHistoryTerm(q);
    }
    if (searchInputRef.current && document.activeElement === searchInputRef.current) {
      searchInputRef.current.blur();
    }
    setShowSearchKeyboard(false);
  }, [saveSearchHistoryTerm]);

  const handleSearchKeyboardClose = useCallback(() => {
    if (searchInputRef.current && document.activeElement === searchInputRef.current) {
      searchInputRef.current.blur();
    } else if (
      document.activeElement instanceof HTMLInputElement ||
      document.activeElement instanceof HTMLTextAreaElement
    ) {
      document.activeElement.blur();
    }
    setShowSearchKeyboard(false);
  }, []);

  const handleSendFileAttachment = async (
    file: File,
    forceViewOnce?: boolean,
    isVideoNote?: boolean
  ): Promise<boolean> => {
    if (!identity || !activeContact || sending) return false;
    if (!activeContact.verified) {
      setComposerError('Toque em "Verificar" para liberar o envio de arquivos, vídeos e áudios.');
      return false;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setComposerError('Arquivo grande demais. O limite máximo é 100 MB.');
      return false;
    }

    const sandboxCheck = seloThreatDefense.inspectFileInSandbox(
      file.name,
      file.type,
      file.size,
      'outgoing'
    );
    if (!sandboxCheck.isSafe) {
      setComposerError(sandboxCheck.details);
      return false;
    }

    setComposerError('');
    setSending(true);
    const isViewOnce = forceViewOnce !== undefined ? forceViewOnce : viewOnceDraft;
    try {
      const shouldStrip = appearance.stripMetadata !== false;
      const sanitized = shouldStrip
        ? await sanitizeFileMetadata(file)
        : { file, stripped: false };
      const cleanFile = sanitized.file;

      if (cleanFile.size > MAX_ATTACHMENT_BYTES) {
        setComposerError('Arquivo grande demais após limpeza de metadados (máx. 100 MB).');
        return false;
      }

      const safeName = sanitizeFileName(cleanFile.name);
      const mimeType = cleanFile.type || 'application/octet-stream';
      const isAudio = mimeType.toLowerCase().startsWith('audio/');
      const isVideo = isSafeVideoAttachment(mimeType, safeName);
      const isCircleVideoNote = Boolean(isVideoNote && isVideo);
      const inlineLimitBytes =
        isVideo && isRelayServerAvailable() && composerMode === 'local-network'
          ? 256 * 1024
          : MAX_INLINE_ATTACHMENT_BYTES;
      const useEncryptedRelay = cleanFile.size > inlineLimitBytes;

      let wireBytes: Uint8Array;
      if (useEncryptedRelay) {
        setUploadProgress({ name: safeName, percent: 0, phase: 'encrypting' });
        const pointer = await encryptAndUploadAttachment(cleanFile, (pct) => {
          setUploadProgress({ name: safeName, percent: pct, phase: 'uploading' });
        });
        wireBytes = padWirePayload(
          encodeFileRefWirePayload(
            {
              name: safeName,
              mimeType,
              size: cleanFile.size,
              viewOnce: isViewOnce,
              metadataStripped: sanitized.stripped,
              ...(isCircleVideoNote ? { isVideoNote: true } : {}),
            },
            pointer
          )
        );
      } else {
        const rawBytes = new Uint8Array(await cleanFile.arrayBuffer());
        wireBytes = padWirePayload(
          encodeFileWirePayload(
            {
              name: safeName,
              mimeType,
              size: rawBytes.length,
              viewOnce: isViewOnce,
              metadataStripped: sanitized.stripped,
              ...(isCircleVideoNote ? { isVideoNote: true } : {}),
            },
            rawBytes
          )
        );
      }

      await withPeerLock(activeContact.peerId, async () => {
        const latestContact =
          contactsRef.current.find((c) => c.peerId === activeContact.peerId) || activeContact;
        const effId = latestContact.myLocalIdentity || identity;
        const res = await ratchetEncryptBytes(effId, latestContact, wireBytes);
        updateContactRatchet(latestContact.peerId, res.nextRatchet);
        await saveAttachmentBlob(res.envelope.id, cleanFile);

        const sent = await deliverRatchetPayload(
          latestContact,
          res.rawPacket,
          res.envelope.id,
          res.envelope.ts
        );

        appendMessageIdempotent({
          id: res.envelope.id,
          contactPeerId: latestContact.peerId,
          direction: 'outgoing',
          plaintext: isViewOnce
            ? isAudio
              ? 'Áudio de visualização única enviado'
              : isCircleVideoNote
              ? 'Vídeo circular de visualização única enviado'
              : isVideo
              ? 'Vídeo de visualização única enviado'
              : 'Foto de visualização única enviada'
            : isAudio
            ? 'Mensagem de áudio enviada'
            : isCircleVideoNote
            ? 'Vídeo circular enviado'
            : isVideo
            ? `Vídeo: ${safeName}`
            : `Arquivo: ${safeName}`,
          timestamp: res.envelope.ts,
          transport: 'local-network',
          status: sent ? 'sending' : 'peer_offline',
          ratchetStep: res.stepNumber,
          viewOnce: isViewOnce,
          isViewed: false,
          attachment: {
            name: safeName,
            mimeType,
            size: cleanFile.size,
            viewOnce: isViewOnce,
            isViewed: false,
            metadataStripped: sanitized.stripped,
            ...(isCircleVideoNote ? { isVideoNote: true } : {}),
          },
        });
      });
      if (isViewOnce) {
        setViewOnceDraft(false);
      }
      return true;
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Falha ao cifrar e enviar arquivo.');
      return false;
    } finally {
      setUploadProgress(null);
      setSending(false);
    }
  };

  const handleConsumeViewOnce = useCallback(
    (msg: ChatMessage) => {
      // 1. Mark as viewed in messages and purge local blob
      setMessages((prev) => {
        const next = prev.map((m) =>
          m.id === msg.id
            ? {
                ...m,
                isViewed: true,
                attachment: m.attachment ? { ...m.attachment, isViewed: true } : undefined,
              }
            : m
        );
        saveMessages(next);
        return next;
      });
      void deleteAttachmentBlob(msg.id);

      // 2. Notify sender via encrypted control packet
      if (connectionState === 'connected' && identity) {
        const targetContact = contactsRef.current.find((c) => c.peerId === msg.contactPeerId);
        if (targetContact) {
          void withPeerLock(targetContact.peerId, async () => {
            const latest =
              contactsRef.current.find((c) => c.peerId === targetContact.peerId) || targetContact;
            const effId = latest.myLocalIdentity || identity;
            const wireBytes = padWirePayload(
              encodeControlWirePayload({
                action: 'media-viewed',
                messageId: msg.id,
                sentAt: Date.now(),
              })
            );
            const res = await ratchetEncryptBytes(effId, latest, wireBytes);
            updateContactRatchet(latest.peerId, res.nextRatchet);
            await deliverRatchetPayload(
              latest,
              res.rawPacket,
              res.envelope.id,
              res.envelope.ts,
              true
            );
          });
        }
      }
    },
    [connectionState, deliverRatchetPayload, identity, updateContactRatchet, withPeerLock]
  );

  const handleRestoreVault = useCallback((payload: SeloVaultPayload) => {
    saveIdentity(payload.identity);
    setIdentity(payload.identity);
    saveContacts(payload.contacts);
    setContacts(payload.contacts);
    contactsRef.current = payload.contacts;
    saveMessages(payload.messages);
    setMessages(payload.messages);
    if (payload.pinConfig) {
      setPinConfig(payload.pinConfig);
    }
    if (payload.appearance) {
      setAppearance(payload.appearance);
      applyAppearancePreferences(payload.appearance);
      saveAppearancePreferences(payload.appearance);
    }
    if (payload.searchable !== undefined) {
      setSearchable(payload.searchable);
      saveSearchablePreference(payload.searchable);
    }
    if (Array.isArray(payload.revokedPeers)) {
      revokedPeersRef.current = payload.revokedPeers;
      setRevokedPeers(payload.revokedPeers);
      saveRevokedPeers(payload.revokedPeers);
    }
    if (Array.isArray(payload.groups)) {
      groupsRef.current = payload.groups;
      setGroups(payload.groups);
      saveGroups(payload.groups);
    }
    if (Array.isArray(payload.groupMessages)) {
      groupMessagesRef.current = payload.groupMessages;
      setGroupMessages(payload.groupMessages);
      saveGroupMessages(payload.groupMessages);
    }
    setShowVaultModal(false);
  }, []);

  const fanOutGroupEvent = useCallback(
    async (targetPeerIds: string[], event: GroupSyncEvent): Promise<{ delivered: number; attempted: number }> => {
      const myId = identityRef.current;
      if (!myId) return { delivered: 0, attempted: 0 };
      const uniqueTargets = Array.from(new Set(targetPeerIds)).filter((id) => id && id !== myId.peerId);
      let delivered = 0;
      let attempted = 0;
      const wireBytes = padWirePayload(encodeGroupWirePayload(event));

      await Promise.all(
        uniqueTargets.map(async (peerId) => {
          const contact = contactsRef.current.find((c) => c.peerId === peerId);
          if (!contact || contact.keyChangeBlocked || revokedPeersRef.current.includes(peerId)) return;
          attempted += 1;
          await withPeerLock(peerId, async () => {
            try {
              const latest = contactsRef.current.find((c) => c.peerId === peerId);
              const activeMyId = identityRef.current;
              if (!latest || !activeMyId || latest.keyChangeBlocked) return;
              const effId = latest.myLocalIdentity || activeMyId;
              const res = await ratchetEncryptBytes(effId, latest, wireBytes);
              updateContactRatchet(latest.peerId, res.nextRatchet);
              const isSilentGroupEvent =
                event.action !== 'message' &&
                event.action !== 'file' &&
                event.action !== 'invite' &&
                event.action !== 'live-start';
              const sent = await deliverRatchetPayload(
                { ...latest, ratchet: res.nextRatchet },
                res.rawPacket,
                res.envelope.id,
                res.envelope.ts,
                false,
                isSilentGroupEvent ? 'control' : 'chat',
                isSilentGroupEvent,
                event.groupId
              );
              if (sent) delivered += 1;
            } catch {
              // Offline or out-of-sync peer; queued or skipped cleanly
            }
          });
        })
      );
      return { delivered, attempted };
    },
    [deliverRatchetPayload, updateContactRatchet, withPeerLock]
  );
  fanOutGroupEventRef.current = fanOutGroupEvent;

  const handleCreateGroup = useCallback(
    async (name: string, selectedPeerIds: string[], avatarDataUrl?: string) => {
      const myId = identityRef.current;
      if (!myId) return;
      const now = Date.now();
      const groupId = `grp_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
      const cleanAvatar =
        avatarDataUrl && isValidSafeAvatarDataUrl(avatarDataUrl) ? avatarDataUrl : undefined;
      const myMember: GroupMember = {
        peerId: myId.peerId,
        displayName: myId.displayName,
        publicKeyJwk: myId.publicKeyJwk,
        ...(myId.pqPublicKeyB64 ? { pqPublicKeyB64: myId.pqPublicKeyB64 } : {}),
        joinedAt: now,
      };
      const invitedMembers: GroupMember[] = [];
      for (const peerId of selectedPeerIds) {
        if (invitedMembers.length >= MAX_GROUP_MEMBERS - 1) break;
        const c = contactsRef.current.find((x) => x.peerId === peerId);
        if (!c || c.keyChangeBlocked) continue;
        invitedMembers.push({
          peerId: c.peerId,
          displayName: c.displayName,
          publicKeyJwk: c.publicKeyJwk,
          ...(c.pqPublicKeyB64 ? { pqPublicKeyB64: c.pqPublicKeyB64 } : {}),
          joinedAt: now,
        });
      }
      if (invitedMembers.length === 0) return;

      const newGroup: SeloGroup = {
        id: groupId,
        name: name.trim().slice(0, 48),
        creatorPeerId: myId.peerId,
        members: [myMember],
        pendingInvites: invitedMembers,
        ...(cleanAvatar ? { avatarDataUrl: cleanAvatar } : {}),
        createdAt: now,
        updatedAt: now,
        lastMessageAt: now,
      };
      setGroups((prev) => {
        const next = [newGroup, ...prev];
        groupsRef.current = next;
        return next;
      });
      setSelectedPeerId(null);
      setSelectedGroupId(groupId);
      setActiveView('chats');
      setShowCreateGroupModal(false);

      await fanOutGroupEvent(
        invitedMembers.map((m) => m.peerId),
        {
          action: 'invite',
          groupId,
          groupName: newGroup.name,
          creatorPeerId: myId.peerId,
          memberCount: 1,
          ...(cleanAvatar ? { avatarDataUrl: cleanAvatar } : {}),
          senderName: myId.displayName,
          sentAt: now,
        }
      );
    },
    [fanOutGroupEvent]
  );

  const handleAcceptGroupInvite = useCallback(
    async (invite: PendingGroupInvite) => {
      const myId = identityRef.current;
      if (!myId) return;
      const now = Date.now();
      setPendingGroupInvites((prev) => prev.filter((i) => i.groupId !== invite.groupId));
      setBlockedGroupIds((prev) => prev.filter((id) => id !== invite.groupId));
      setBlockInviteMap((prev) => {
        if (!prev[invite.groupId]) return prev;
        const next = { ...prev };
        delete next[invite.groupId];
        return next;
      });

      const myMember: GroupMember = {
        peerId: myId.peerId,
        displayName: myId.displayName,
        publicKeyJwk: myId.publicKeyJwk,
        ...(myId.pqPublicKeyB64 ? { pqPublicKeyB64: myId.pqPublicKeyB64 } : {}),
        joinedAt: now,
      };
      const creatorContact = contactsRef.current.find(
        (c) => c.peerId === invite.creatorPeerId
      );
      const initialMembers: GroupMember[] = [myMember];
      if (creatorContact && creatorContact.peerId !== myId.peerId) {
        initialMembers.push({
          peerId: creatorContact.peerId,
          displayName: creatorContact.displayName,
          publicKeyJwk: creatorContact.publicKeyJwk,
          ...(creatorContact.pqPublicKeyB64
            ? { pqPublicKeyB64: creatorContact.pqPublicKeyB64 }
            : {}),
          joinedAt: invite.receivedAt || now,
        });
      }

      const existing = groupsRef.current.find((g) => g.id === invite.groupId);
      if (!existing) {
        const joinedGroup: SeloGroup = {
          id: invite.groupId,
          name: invite.groupName,
          creatorPeerId: invite.creatorPeerId,
          members: initialMembers,
          ...(invite.avatarDataUrl && isValidSafeAvatarDataUrl(invite.avatarDataUrl)
            ? { avatarDataUrl: invite.avatarDataUrl }
            : {}),
          createdAt: invite.receivedAt || now,
          updatedAt: now,
          lastMessageAt: now,
        };
        setGroups((prev) => {
          const next = [joinedGroup, ...prev.filter((g) => g.id !== joinedGroup.id)];
          groupsRef.current = next;
          return next;
        });
      }
      setSelectedPeerId(null);
      setSelectedGroupId(invite.groupId);
      setActiveView('chats');

      const replyTargetPeer = creatorContact ? invite.creatorPeerId : invite.inviterPeerId;
      await fanOutGroupEvent([replyTargetPeer], {
        action: 'invite-accept',
        groupId: invite.groupId,
        senderName: myId.displayName,
        sentAt: now,
      });
    },
    [fanOutGroupEvent]
  );

  const handleDeclineGroupInvite = useCallback(
    async (invite: PendingGroupInvite, blockReinvites = false) => {
      const myId = identityRef.current;
      setPendingGroupInvites((prev) => prev.filter((i) => i.groupId !== invite.groupId));
      setBlockInviteMap((prev) => {
        if (!prev[invite.groupId]) return prev;
        const next = { ...prev };
        delete next[invite.groupId];
        return next;
      });
      if (blockReinvites) {
        setBlockedGroupIds((prev) =>
          prev.includes(invite.groupId) ? prev : [...prev, invite.groupId]
        );
      }
      if (!myId) return;
      const now = Date.now();
      const targetPeer = contactsRef.current.some((c) => c.peerId === invite.creatorPeerId)
        ? invite.creatorPeerId
        : invite.inviterPeerId;
      await fanOutGroupEvent([targetPeer], {
        action: 'invite-decline',
        groupId: invite.groupId,
        senderName: myId.displayName,
        sentAt: now,
      });
    },
    [fanOutGroupEvent]
  );

  const handleSendGroupMessage = useCallback(
    async (groupId: string, rawText: string, replyTo?: ReplyReference) => {
      const myId = identityRef.current;
      const group = groupsRef.current.find((g) => g.id === groupId);
      const text = rawText.trim().slice(0, 4000);
      if (!myId || !group || !text) return;

      const now = Date.now();
      const msgId = `gm_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
      setGroupMessages((prev) => {
        const localSeq = allocateGroupLocalSeq(prev, groupId);
        const localMsg: GroupMessage = {
          id: msgId,
          groupId,
          senderPeerId: myId.peerId,
          senderName: myId.displayName,
          direction: 'outgoing',
          text,
          timestamp: now,
          localSeq,
          status: 'sending',
          ...(replyTo ? { replyTo } : {}),
        };
        return [...prev, localMsg].slice(-1000);
      });
      setGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, lastMessageAt: now, updatedAt: now } : g))
      );

      const res = await fanOutGroupEvent(
        group.members.map((m) => m.peerId),
        {
          action: 'message',
          groupId,
          msgId,
          text,
          senderName: myId.displayName,
          ...(replyTo ? { replyTo } : {}),
          sentAt: now,
        }
      );
      setGroupMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                status:
                  m.status === 'read'
                    ? 'read'
                    : res.attempted > 0 && res.delivered === res.attempted
                    ? 'sent'
                    : 'partial',
              }
            : m
        )
      );
    },
    [fanOutGroupEvent]
  );

  const handleSendGroupFile = useCallback(
    async (
      groupId: string,
      file: File,
      forceViewOnce = false,
      isVideoNote = false
    ): Promise<boolean> => {
      const myId = identityRef.current;
      const group = groupsRef.current.find((g) => g.id === groupId);
      if (!myId || !group) return false;
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setGroupComposerError('Arquivo grande demais (limite máximo: 100 MB).');
        return false;
      }
      const sandboxCheck = seloThreatDefense.inspectFileInSandbox(
        file.name,
        file.type || 'application/octet-stream',
        file.size,
        'outgoing'
      );
      if (!sandboxCheck.isSafe) {
        setGroupComposerError(sandboxCheck.details);
        return false;
      }

      setGroupComposerError('');
      try {
        const shouldStrip = appearanceRef.current.stripMetadata !== false;
        const sanitized = shouldStrip
          ? await sanitizeFileMetadata(file)
          : { file, stripped: false };
        const cleanFile = sanitized.file;
        if (cleanFile.size > MAX_ATTACHMENT_BYTES) {
          setGroupComposerError('Arquivo grande demais após limpeza de metadados (máx. 100 MB).');
          return false;
        }
        const safeName = sanitizeFileName(cleanFile.name);
        const mimeType = cleanFile.type || 'application/octet-stream';
        const isAudio = mimeType.toLowerCase().startsWith('audio/');
        const isImage = isPreviewableImageMime(mimeType);
        const isVideo = isSafeVideoAttachment(mimeType, safeName);
        const isCircleVideoNote = Boolean(isVideoNote && isVideo);
        const now = Date.now();
        const msgId = `gf_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

        const attMeta = {
          name: safeName,
          mimeType,
          size: cleanFile.size,
          viewOnce: forceViewOnce,
          metadataStripped: sanitized.stripped,
          ...(isCircleVideoNote ? { isVideoNote: true } : {}),
        };

        let filePointer: GroupSyncEvent['filePointer'];
        let inlineFileB64: string | undefined;

        if (isRelayServerAvailable()) {
          setGroupUploadProgress({ name: safeName, percent: 0, phase: 'encrypting' });
          filePointer = await encryptAndUploadAttachment(cleanFile, (pct) => {
            setGroupUploadProgress({ name: safeName, percent: pct, phase: 'uploading' });
          });
        } else {
          if (cleanFile.size > 1_500_000) {
            setGroupComposerError('Sem servidor de anexos disponível para arquivos maiores que 1,5 MB.');
            return false;
          }
          const bytes = new Uint8Array(await cleanFile.arrayBuffer());
          let bin = '';
          const chunk = 0x8000;
          for (let i = 0; i < bytes.length; i += chunk) {
            bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
          }
          inlineFileB64 = btoa(bin);
        }

        await saveAttachmentBlob(msgId, cleanFile);
        const caption = isAudio
          ? 'Mensagem de áudio'
          : isImage
          ? 'Foto'
          : isVideo
          ? isCircleVideoNote
            ? 'Vídeo rápido'
            : 'Vídeo'
          : safeName;

        setGroupMessages((prev) => {
          const localSeq = allocateGroupLocalSeq(prev, groupId);
          return [
            ...prev,
            {
              id: msgId,
              groupId,
              senderPeerId: myId.peerId,
              senderName: myId.displayName,
              direction: 'outgoing' as const,
              text: caption,
              timestamp: now,
              localSeq,
              status: 'sending' as const,
              attachment: attMeta,
              ...(forceViewOnce ? { viewOnce: true } : {}),
            },
          ].slice(-1000);
        });
        setGroups((prev) =>
          prev.map((g) => (g.id === groupId ? { ...g, lastMessageAt: now, updatedAt: now } : g))
        );

        const res = await fanOutGroupEvent(
          group.members.map((m) => m.peerId),
          {
            action: 'file',
            groupId,
            msgId,
            senderName: myId.displayName,
            attachment: attMeta,
            ...(filePointer ? { filePointer } : {}),
            ...(inlineFileB64 ? { inlineFileB64 } : {}),
            sentAt: now,
          }
        );

        setGroupMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  status:
                    m.status === 'read'
                      ? 'read'
                      : res.attempted > 0 && res.delivered === res.attempted
                      ? 'sent'
                      : 'partial',
                }
              : m
          )
        );
        return true;
      } catch (err) {
        setGroupComposerError(
          err instanceof Error ? err.message : 'Não foi possível enviar o anexo cifrado no grupo.'
        );
        return false;
      } finally {
        setGroupUploadProgress(null);
      }
    },
    [fanOutGroupEvent]
  );

  const handleConsumeGroupViewOnce = useCallback((groupId: string, messageId: string) => {
    setGroupMessages((prev) =>
      prev.map((m) =>
        m.groupId === groupId && m.id === messageId
          ? {
              ...m,
              isViewed: true,
              attachment: m.attachment ? { ...m.attachment, isViewed: true, viewedAt: Date.now() } : undefined,
            }
          : m
      )
    );
    void deleteAttachmentBlob(messageId);
  }, []);

  const handleAddGroupMembers = useCallback(
    async (groupId: string, peerIds: string[]) => {
      const myId = identityRef.current;
      const group = groupsRef.current.find((g) => g.id === groupId);
      if (!myId || !group || group.creatorPeerId !== myId.peerId) return;

      const now = Date.now();
      const existingPending = group.pendingInvites || [];
      const existingSet = new Set([
        ...group.members.map((m) => m.peerId),
        ...existingPending.map((m) => m.peerId),
      ]);
      const added: GroupMember[] = [];
      for (const peerId of peerIds) {
        if (existingSet.has(peerId)) continue;
        if (group.members.length + existingPending.length + added.length >= MAX_GROUP_MEMBERS) break;
        const c = contactsRef.current.find((x) => x.peerId === peerId);
        if (!c || c.keyChangeBlocked) continue;
        added.push({
          peerId: c.peerId,
          displayName: c.displayName,
          publicKeyJwk: c.publicKeyJwk,
          ...(c.pqPublicKeyB64 ? { pqPublicKeyB64: c.pqPublicKeyB64 } : {}),
          joinedAt: now,
        });
      }
      if (added.length === 0) return;

      const nextPending = [...existingPending, ...added];
      setGroups((prev) => {
        const next = prev.map((g) =>
          g.id === groupId ? { ...g, pendingInvites: nextPending, updatedAt: now } : g
        );
        groupsRef.current = next;
        return next;
      });

      await fanOutGroupEvent(
        added.map((m) => m.peerId),
        {
          action: 'invite',
          groupId,
          groupName: group.name,
          creatorPeerId: group.creatorPeerId,
          memberCount: group.members.length,
          ...(group.avatarDataUrl && isValidSafeAvatarDataUrl(group.avatarDataUrl)
            ? { avatarDataUrl: group.avatarDataUrl }
            : {}),
          senderName: myId.displayName,
          sentAt: now,
        }
      );
    },
    [fanOutGroupEvent]
  );

  const handleRemoveGroupMember = useCallback(
    async (groupId: string, targetPeerId: string) => {
      const myId = identityRef.current;
      const group = groupsRef.current.find((g) => g.id === groupId);
      if (!myId || !group || group.creatorPeerId !== myId.peerId || targetPeerId === myId.peerId) return;

      const now = Date.now();
      const isPendingInvite = (group.pendingInvites || []).some((m) => m.peerId === targetPeerId);
      if (isPendingInvite) {
        setGroups((prev) =>
          prev.map((g) =>
            g.id === groupId
              ? {
                  ...g,
                  pendingInvites: (g.pendingInvites || []).filter((m) => m.peerId !== targetPeerId),
                  updatedAt: now,
                }
              : g
          )
        );
        return;
      }

      const prevMemberIds = group.members.map((m) => m.peerId);
      const removedMember = group.members.find((m) => m.peerId === targetPeerId);
      const removedContact = contactsRef.current.find((c) => c.peerId === targetPeerId);
      const removedName = removedContact?.displayName || removedMember?.displayName || 'Membro';
      setGroups((prev) =>
        prev.map((g) =>
          g.id === groupId
            ? { ...g, members: g.members.filter((m) => m.peerId !== targetPeerId), updatedAt: now }
            : g
        )
      );
      if (
        groupLiveStateRef.current?.groupId === groupId &&
        groupLiveStateRef.current.role === 'host' &&
        closeGroupLiveHostPeerRef.current(targetPeerId)
      ) {
        const nextCount = groupLiveViewersRef.current.size;
        setGroupLiveState((prev) =>
          prev && prev.groupId === groupId ? { ...prev, viewerCount: nextCount } : prev
        );
      }
      if (
        groupLiveStateRef.current?.groupId === groupId &&
        groupLiveStateRef.current.role === 'viewer' &&
        groupLiveStateRef.current.hostPeerId === targetPeerId
      ) {
        cleanupGroupLiveVideoRef.current();
      }
      appendGroupSystemMessage(
        groupId,
        `gsys_rm_${groupId}_${targetPeerId}_${now}`,
        `${myId.displayName} removeu ${removedName} do grupo`,
        now
      );
      await fanOutGroupEvent(prevMemberIds, {
        action: 'remove-member',
        groupId,
        targetPeerId,
        targetName: removedName,
        senderName: myId.displayName,
        sentAt: now,
      });
    },
    [appendGroupSystemMessage, fanOutGroupEvent]
  );

  const handleRenameGroup = useCallback(
    async (groupId: string, newName: string) => {
      const myId = identityRef.current;
      const group = groupsRef.current.find((g) => g.id === groupId);
      const cleanName = newName.trim().slice(0, 48);
      if (!myId || !group || group.creatorPeerId !== myId.peerId || cleanName.length < 2) return;
      const now = Date.now();
      setGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, name: cleanName, updatedAt: now } : g))
      );
      await fanOutGroupEvent(
        group.members.map((m) => m.peerId),
        {
          action: 'rename',
          groupId,
          groupName: cleanName,
          senderName: myId.displayName,
          sentAt: now,
        }
      );
    },
    [fanOutGroupEvent]
  );

  const handleUpdateGroupAvatar = useCallback(
    async (groupId: string, avatarDataUrl: string) => {
      const myId = identityRef.current;
      const group = groupsRef.current.find((g) => g.id === groupId);
      if (!myId || !group || group.creatorPeerId !== myId.peerId) return;
      const cleanAvatar =
        avatarDataUrl && isValidSafeAvatarDataUrl(avatarDataUrl) ? avatarDataUrl : '';
      const now = Date.now();
      setGroups((prev) => {
        const next = prev.map((g) =>
          g.id === groupId
            ? { ...g, avatarDataUrl: cleanAvatar || undefined, updatedAt: now }
            : g
        );
        groupsRef.current = next;
        return next;
      });
      appendGroupSystemMessage(
        groupId,
        `gsys_ava_${groupId}_${myId.peerId}_${now}`,
        cleanAvatar
          ? `${myId.displayName} alterou a foto do grupo`
          : `${myId.displayName} removeu a foto do grupo`,
        now
      );
      await fanOutGroupEvent(
        group.members.map((m) => m.peerId),
        {
          action: 'avatar',
          groupId,
          avatarDataUrl: cleanAvatar,
          senderName: myId.displayName,
          sentAt: now,
        }
      );
    },
    [appendGroupSystemMessage, fanOutGroupEvent]
  );

  const handleClearGroupMessages = useCallback(
    async (groupId: string, clearForAll?: boolean) => {
      const myId = identityRef.current;
      const group = groupsRef.current.find((g) => g.id === groupId);
      if (!myId || !group) return;

      const idsToDelete = groupMessagesRef.current
        .filter((m) => m.groupId === groupId)
        .map((m) => m.id);
      for (const msgId of idsToDelete) {
        void deleteAttachmentBlob(msgId);
      }

      const now = Date.now();
      setGroupMessages((prev) => {
        const next = prev.filter((m) => m.groupId !== groupId);
        groupMessagesRef.current = next;
        return next;
      });
      setGroups((prev) => {
        const next = prev.map((g) =>
          g.id === groupId ? { ...g, lastMessageAt: undefined, updatedAt: now } : g
        );
        groupsRef.current = next;
        return next;
      });
      setUnreadByGroup((prev) => {
        if (!prev[groupId]) return prev;
        const next = { ...prev };
        delete next[groupId];
        return next;
      });

      if (clearForAll && group.creatorPeerId === myId.peerId) {
        await fanOutGroupEvent(
          group.members.map((m) => m.peerId),
          {
            action: 'clear-history',
            groupId,
            senderName: myId.displayName,
            sentAt: now,
          }
        );
      }
    },
    [fanOutGroupEvent]
  );

  const handleDeleteGroupMessageForEveryone = useCallback(
    async (groupId: string, msgId: string) => {
      const myId = identityRef.current;
      const group = groupsRef.current.find((g) => g.id === groupId);
      if (!myId || !group) return;
      const targetMsg = groupMessagesRef.current.find(
        (m) => m.id === msgId && m.groupId === groupId && m.direction === 'outgoing'
      );
      if (!targetMsg) return;

      void deleteAttachmentBlob(msgId);
      setGroupMessages((prev) => {
        const next = prev.filter((m) => !(m.id === msgId && m.groupId === groupId));
        groupMessagesRef.current = next;
        return next;
      });
      setConfirmDeleteMsgId((cur) => (cur === msgId ? null : cur));

      await fanOutGroupEvent(
        group.members.map((m) => m.peerId),
        {
          action: 'delete-message',
          groupId,
          msgId,
          senderName: myId.displayName,
          sentAt: Date.now(),
        }
      );
    },
    [fanOutGroupEvent]
  );

  const handleLeaveGroup = useCallback(
    async (groupId: string, options?: LeaveGroupOptions) => {
      const myId = identityRef.current;
      const group = groupsRef.current.find((g) => g.id === groupId);
      if (!myId || !group) return;
      const now = Date.now();
      const peerIds = group.members.map((m) => m.peerId);
      const isCreator = group.creatorPeerId === myId.peerId;

      const idsToDelete = groupMessagesRef.current
        .filter((m) => m.groupId === groupId)
        .map((m) => m.id);
      for (const msgId of idsToDelete) {
        void deleteAttachmentBlob(msgId);
      }

      const activeLive = groupLiveStateRef.current;
      if (activeLive && activeLive.groupId === groupId) {
        const liveCallId = activeLive.callId;
        const liveRole = activeLive.role;
        const liveHostPeerId = activeLive.hostPeerId;
        const liveStatus = activeLive.status;
        cleanupGroupLiveVideoRef.current();
        if (liveRole === 'host') {
          void fanOutGroupEvent(
            peerIds.filter((pid) => pid !== myId.peerId),
            {
              action: 'live-end',
              groupId,
              callId: liveCallId,
              senderName: myId.displayName,
              sentAt: now,
            }
          );
        } else if (liveStatus !== 'incoming') {
          void fanOutGroupEvent([liveHostPeerId], {
            action: 'live-leave',
            groupId,
            callId: liveCallId,
            senderName: myId.displayName,
            sentAt: now,
          });
        }
      }

      if (options?.blockReinvites) {
        setBlockedGroupIds((prev) => (prev.includes(groupId) ? prev : [...prev, groupId]));
      }

      setGroups((prev) => prev.filter((g) => g.id !== groupId));
      setGroupMessages((prev) => prev.filter((m) => m.groupId !== groupId));
      setUnreadByGroup((prev) => {
        if (!prev[groupId]) return prev;
        const next = { ...prev };
        delete next[groupId];
        return next;
      });
      if (selectedGroupIdRef.current === groupId) {
        setSelectedGroupId(null);
      }

      if (isCreator && options?.mode === 'dissolve') {
        await fanOutGroupEvent(peerIds, {
          action: 'dissolve',
          groupId,
          senderName: myId.displayName,
          sentAt: now,
        });
        return;
      }

      if (isCreator) {
        const remaining = group.members.filter((m) => m.peerId !== myId.peerId);
        const requestedId =
          options?.mode === 'transfer' ? options.newCreatorPeerId?.trim() : undefined;
        const nextAdminId =
          requestedId && remaining.some((m) => m.peerId === requestedId)
            ? requestedId
            : remaining[0]?.peerId;
        await fanOutGroupEvent(peerIds, {
          action: 'leave',
          groupId,
          ...(nextAdminId ? { newCreatorPeerId: nextAdminId } : {}),
          senderName: myId.displayName,
          sentAt: now,
        });
        return;
      }

      await fanOutGroupEvent(peerIds, {
        action: 'leave',
        groupId,
        senderName: myId.displayName,
        sentAt: now,
      });
    },
    [fanOutGroupEvent]
  );

  const handleToggleGroupMute = useCallback((groupId: string) => {
    setGroups((prev) => {
      const next = prev.map((g) => (g.id === groupId ? { ...g, muted: !g.muted } : g));
      groupsRef.current = next;
      return next;
    });
  }, []);

  const handleToggleContactMute = useCallback((peerId: string) => {
    setContacts((prev) => {
      const next = prev.map((c) => (c.peerId === peerId ? { ...c, muted: !c.muted } : c));
      contactsRef.current = next;
      return next;
    });
  }, []);

  const cleanupGroupLiveVideo = useCallback(() => {
    if (groupLiveBroadcasterRef.current) {
      groupLiveBroadcasterRef.current.stop();
      groupLiveBroadcasterRef.current = null;
    }
    if (groupLiveViewerRef.current) {
      groupLiveViewerRef.current.stop();
      groupLiveViewerRef.current = null;
    }
    if (groupLiveLocalStreamRef.current) {
      groupLiveLocalStreamRef.current.getTracks().forEach((t) => t.stop());
      groupLiveLocalStreamRef.current = null;
    }
    for (const peerId of Array.from(groupLiveViewersRef.current.keys())) {
      closeGroupLiveHostPeer(peerId);
    }
    groupLiveViewersRef.current.clear();
    cleanupGroupLiveViewerPc();
    groupLiveCameraOnRef.current = true;
    groupLiveFacingRef.current = 'user';
    setGroupLiveLocalStream(null);
    setGroupLiveState(null);
    groupLiveStateRef.current = null;
  }, [cleanupGroupLiveViewerPc, closeGroupLiveHostPeer]);

  cleanupGroupLiveVideoRef.current = cleanupGroupLiveVideo;

  useEffect(() => {
    return () => {
      cleanupGroupLiveVideoRef.current();
    };
  }, []);

  const handleGroupLiveRemoteCanvasRef = useCallback((canvas: HTMLCanvasElement | null) => {
    groupLiveRemoteCanvasRef.current = canvas;
    groupLiveViewerRef.current?.setRemoteCanvas(canvas);
  }, []);

  const handleStartGroupLiveVideo = useCallback(
    async (groupId: string) => {
      const myId = identityRef.current;
      const group = groupsRef.current.find((g) => g.id === groupId);
      if (!myId || !group) return;

      const prevLive = groupLiveStateRef.current;
      if (prevLive) {
        const prevCallId = prevLive.callId;
        const prevGroupId = prevLive.groupId;
        const prevRole = prevLive.role;
        const prevHostPeerId = prevLive.hostPeerId;
        const prevStatus = prevLive.status;
        cleanupGroupLiveVideo();
        if (prevRole === 'host') {
          const prevGroup = groupsRef.current.find((g) => g.id === prevGroupId);
          if (prevGroup) {
            void fanOutGroupEvent(
              prevGroup.members.map((m) => m.peerId),
              {
                action: 'live-end',
                groupId: prevGroupId,
                callId: prevCallId,
                senderName: myId.displayName,
                sentAt: Date.now(),
              }
            );
          }
        } else if (prevStatus !== 'incoming') {
          void fanOutGroupEvent([prevHostPeerId], {
            action: 'live-leave',
            groupId: prevGroupId,
            callId: prevCallId,
            senderName: myId.displayName,
            sentAt: Date.now(),
          });
        }
      }

      setGroupComposerError('');
      let stream: MediaStream;
      try {
        stream = await acquireSilentVideoStream('user');
      } catch (err) {
        setGroupComposerError(
          err instanceof Error
            ? err.message
            : 'Não foi possível abrir a câmera para iniciar a transmissão.'
        );
        return;
      }

      const callId = `glive_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
      const now = Date.now();
      groupLiveLocalStreamRef.current = stream;
      groupLiveCameraOnRef.current = true;
      groupLiveFacingRef.current = 'user';
      groupLiveViewersRef.current.clear();

      const broadcaster = new GroupLiveBroadcaster({
        callId,
        stream,
        isCameraOn: () => groupLiveCameraOnRef.current,
        isMirrored: () => groupLiveFacingRef.current === 'user',
        getViewers: () =>
          Array.from(groupLiveViewersRef.current.values()).filter(
            (v) => v.transportMode === 'relay'
          ),
        getBufferedAmount: () => getRelayBufferedAmountRef.current(),
        onSendEncryptedFrame: (viewerPeerId, frameData) => {
          const cur = groupLiveStateRef.current;
          if (!cur || cur.role !== 'host' || cur.callId !== callId) return;
          const contact = contactsRef.current.find((c) => c.peerId === viewerPeerId);
          if (!contact) return;
          const routingTarget = contact.theirAliasId || contact.peerId;
          const fallbackTarget = routingTarget !== contact.peerId ? contact.peerId : undefined;
          sendCallSignalRef.current({
            callId,
            toPeerId: routingTarget,
            fallbackToPeerId: fallbackTarget,
            signalType: 'vcall:frame',
            frameData,
          });
        },
      });
      groupLiveBroadcasterRef.current = broadcaster;

      const nextState: GroupLiveVideoState = {
        callId,
        groupId,
        hostPeerId: myId.peerId,
        hostName: myId.displayName,
        role: 'host',
        status: 'live',
        transportMode: 'p2p',
        isCameraOn: true,
        facingMode: 'user',
        viewerCount: 0,
        startedAt: now,
        hasRemoteFrame: false,
      };
      groupLiveStateRef.current = nextState;
      setGroupLiveLocalStream(stream);
      setGroupLiveState(nextState);

      await fanOutGroupEvent(
        group.members.map((m) => m.peerId),
        {
          action: 'live-start',
          groupId,
          callId,
          senderName: myId.displayName,
          sentAt: now,
        }
      );
    },
    [cleanupGroupLiveVideo, fanOutGroupEvent]
  );

  const handleAcceptGroupLiveVideo = useCallback(
    async (groupId: string) => {
      const myId = identityRef.current;
      const live = groupLiveStateRef.current;
      if (!myId || !live || live.groupId !== groupId || live.role !== 'viewer') return;

      const hostContact = contactsRef.current.find((c) => c.peerId === live.hostPeerId);
      if (!hostContact) {
        setGroupComposerError('Não foi possível conectar ao transmissor desta transmissão.');
        cleanupGroupLiveVideo();
        return;
      }

      setGroupComposerError('');
      let aesKey: CryptoKey;
      try {
        const effIdentity = hostContact.myLocalIdentity || myId;
        aesKey = await deriveSilentVideoCallKey(
          effIdentity.privateKeyJwk,
          hostContact.publicKeyJwk,
          live.callId
        );
      } catch {
        setGroupComposerError('Falha ao preparar a chave de vídeo cifrada.');
        cleanupGroupLiveVideo();
        return;
      }

      if (
        !groupLiveStateRef.current ||
        groupLiveStateRef.current.callId !== live.callId ||
        groupLiveStateRef.current.role !== 'viewer'
      ) {
        return;
      }

      if (groupLiveViewerRef.current) {
        groupLiveViewerRef.current.stop();
      }
      cleanupGroupLiveViewerPc();
      const callId = live.callId;
      const viewer = new GroupLiveViewer({
        callId,
        aesKey,
        onFirstRemoteFrame: () => {
          setGroupLiveState((prev) =>
            prev && prev.callId === callId
              ? { ...prev, status: 'live', transportMode: 'relay', hasRemoteFrame: true }
              : prev
          );
        },
      });
      viewer.setRemoteCanvas(groupLiveRemoteCanvasRef.current);
      groupLiveViewerRef.current = viewer;

      setGroupLiveState((prev) =>
        prev && prev.callId === callId
          ? { ...prev, status: 'connecting', transportMode: 'p2p' }
          : prev
      );

      // Safety fallback if the host runs an older APK that only sends relay frames
      groupLiveViewerFallbackTimerRef.current = window.setTimeout(() => {
        groupLiveViewerFallbackTimerRef.current = null;
        if (
          groupLiveStateRef.current?.callId === callId &&
          groupLiveStateRef.current.role === 'viewer' &&
          !groupLiveViewerPcRef.current &&
          !groupLiveViewerRelayActiveRef.current
        ) {
          fallbackGroupLiveViewerToRelay(callId, false);
        }
      }, 2800);

      await fanOutGroupEvent([live.hostPeerId], {
        action: 'live-join',
        groupId,
        callId,
        senderName: myId.displayName,
        sentAt: Date.now(),
      });
    },
    [cleanupGroupLiveVideo, cleanupGroupLiveViewerPc, fallbackGroupLiveViewerToRelay, fanOutGroupEvent]
  );

  const handleDismissOrEndGroupLiveVideo = useCallback(
    (groupId: string) => {
      const myId = identityRef.current;
      const live = groupLiveStateRef.current;
      if (!live || live.groupId !== groupId) return;

      const callId = live.callId;
      const role = live.role;
      const hostPeerId = live.hostPeerId;
      const status = live.status;

      if (role === 'viewer') {
        groupLiveDismissedIdsRef.current.add(callId);
      }
      cleanupGroupLiveVideo();

      if (!myId) return;
      if (role === 'host') {
        const group = groupsRef.current.find((g) => g.id === groupId);
        if (group) {
          void fanOutGroupEvent(
            group.members.map((m) => m.peerId),
            {
              action: 'live-end',
              groupId,
              callId,
              senderName: myId.displayName,
              sentAt: Date.now(),
            }
          );
        }
      } else if (status !== 'incoming') {
        void fanOutGroupEvent([hostPeerId], {
          action: 'live-leave',
          groupId,
          callId,
          senderName: myId.displayName,
          sentAt: Date.now(),
        });
      }
    },
    [cleanupGroupLiveVideo, fanOutGroupEvent]
  );

  const handleToggleGroupLiveCamera = useCallback(() => {
    const myId = identityRef.current;
    const live = groupLiveStateRef.current;
    if (!myId || !live || live.role !== 'host') return;
    const nextOn = !groupLiveCameraOnRef.current;
    groupLiveCameraOnRef.current = nextOn;
    groupLiveLocalStreamRef.current?.getVideoTracks().forEach((track) => {
      track.enabled = nextOn;
    });
    setGroupLiveState((prev) =>
      prev && prev.callId === live.callId ? { ...prev, isCameraOn: nextOn } : prev
    );
    const viewerIds = Array.from(groupLiveViewersRef.current.keys());
    if (viewerIds.length > 0) {
      void fanOutGroupEvent(viewerIds, {
        action: 'live-cam-state',
        groupId: live.groupId,
        callId: live.callId,
        text: nextOn ? 'on' : 'off',
        senderName: myId.displayName,
        sentAt: Date.now(),
      });
    }
  }, [fanOutGroupEvent]);

  const handleSwitchGroupLiveCamera = useCallback(async () => {
    const live = groupLiveStateRef.current;
    if (!live || live.role !== 'host') return;
    const nextFacing: 'user' | 'environment' =
      groupLiveFacingRef.current === 'user' ? 'environment' : 'user';
    let nextStream: MediaStream;
    try {
      nextStream = await acquireSilentVideoStream(nextFacing);
    } catch {
      return;
    }
    const latest = groupLiveStateRef.current;
    if (!latest || latest.role !== 'host' || latest.callId !== live.callId) {
      nextStream.getTracks().forEach((t) => t.stop());
      return;
    }
    nextStream.getVideoTracks().forEach((t) => {
      t.enabled = groupLiveCameraOnRef.current;
    });
    const prevStream = groupLiveLocalStreamRef.current;
    groupLiveFacingRef.current = nextFacing;
    groupLiveLocalStreamRef.current = nextStream;
    groupLiveBroadcasterRef.current?.replaceStream(nextStream);
    const nextVideoTrack = nextStream.getVideoTracks()[0];
    if (nextVideoTrack) {
      for (const entry of groupLiveViewersRef.current.values()) {
        if (!entry.pc) continue;
        const sender = entry.pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          void sender.replaceTrack(nextVideoTrack).catch(() => {});
        }
      }
    }
    setGroupLiveLocalStream(nextStream);
    setGroupLiveState((prev) =>
      prev && prev.callId === live.callId ? { ...prev, facingMode: nextFacing } : prev
    );
    prevStream?.getTracks().forEach((t) => t.stop());
  }, []);

  useEffect(() => {
    const syncAutoCreds = () => {
      setAutoVaultCreds(loadAutoVaultCredentials());
    };
    window.addEventListener(AUTO_VAULT_CHANGED_EVENT, syncAutoCreds);
    return () => {
      window.removeEventListener(AUTO_VAULT_CHANGED_EVENT, syncAutoCreds);
    };
  }, []);

  useEffect(() => {
    if (!identity || !autoVaultCreds?.enabled || !isOnline) return;
    const lastMsg = messages[messages.length - 1];
    const structuralSig = JSON.stringify([
      identity.peerId,
      identity.displayName,
      Boolean(identity.avatarDataUrl),
      contacts.map((c) => [
        c.peerId,
        c.displayName,
        c.verified,
        c.theirAliasId || '',
        c.myAliasId || '',
        c.ratchet?.totalRatchetSteps ?? 0,
        c.ratchet?.sendN ?? 0,
        c.ratchet?.recvN ?? 0,
        c.ratchet?.dhPair?.publicRawB64?.slice(0, 12) ?? '',
      ]),
      messages.length,
      lastMsg?.id || '',
      groups.map((g) => [g.id, g.name, g.members.length, g.updatedAt]),
      groupMessages.length,
      revokedPeers,
      searchable,
      Boolean(pinConfig?.enabled),
    ]);
    const staleByTime = Date.now() - lastCloudVaultSyncAtRef.current > 300_000;
    const needsSync =
      Boolean(autoVaultCreds.pendingSync) ||
      structuralSig !== lastCloudVaultSyncSigRef.current ||
      staleByTime;
    if (!needsSync || cloudVaultSyncInFlightRef.current) return;

    const flushCloudVaultNow = () => {
      const activeId = identityRef.current;
      if (
        !activeId ||
        cloudVaultSyncInFlightRef.current ||
        !isOnlineRef.current ||
        (!autoVaultCreds.pendingSync &&
          lastCloudVaultSyncSigRef.current === structuralSig &&
          Date.now() - lastCloudVaultSyncAtRef.current <= 300_000)
      ) {
        return;
      }
      cloudVaultSyncInFlightRef.current = true;
      const payload: SeloVaultPayload = {
        v: 1,
        app: 'selo',
        exportedAt: Date.now(),
        identity: activeId,
        contacts: contactsRef.current,
        messages: messagesRef.current.filter(
          (m) => m.expiresAt === undefined || m.expiresAt > Date.now()
        ),
        ...(groupsRef.current.length > 0 ? { groups: groupsRef.current } : {}),
        ...(groupMessagesRef.current.length > 0 ? { groupMessages: groupMessagesRef.current } : {}),
        pinConfig: pinConfigRef.current,
        appearance: appearanceRef.current,
        searchable,
        revokedPeers: revokedPeersRef.current,
      };
      void saveZkVaultToCloud(payload, autoVaultCreds.profileName, autoVaultCreds.passphrase)
        .then((res) => {
          lastCloudVaultSyncSigRef.current = structuralSig;
          lastCloudVaultSyncAtRef.current = Date.now();
          if (autoVaultCreds.pendingSync) {
            const nextCreds: AutoVaultCredentials = {
              ...autoVaultCreds,
              pendingSync: false,
              updatedAt: res.updatedAt,
            };
            saveAutoVaultCredentials(nextCreds);
            setAutoVaultCreds(nextCreds);
          }
        })
        .catch(() => {
          // Will retry on next change or reconnect
        })
        .finally(() => {
          cloudVaultSyncInFlightRef.current = false;
        });
    };

    const timer = window.setTimeout(flushCloudVaultNow, 1800);
    const handleVisibilityFlush = () => {
      if (document.visibilityState === 'hidden') {
        window.clearTimeout(timer);
        flushCloudVaultNow();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityFlush);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibilityFlush);
    };
  }, [identity, contacts, messages, groups, groupMessages, revokedPeers, searchable, pinConfig, autoVaultCreds, isOnline]);



  const handleSendYouTubeSync = async (event: YouTubeSyncEvent) => {
    if (!identity || !activeContact) return;

    if (event.action === 'close') {
      setWatchSessions((prev) => {
        const next = { ...prev };
        delete next[activeContact.peerId];
        return next;
      });
    } else {
      setWatchSessions((prev) => ({
        ...prev,
        [activeContact.peerId]: {
          videoId: event.videoId,
          title: event.title || prev[activeContact.peerId]?.title,
          playing: event.action === 'load' || event.action === 'play',
          time: event.time,
          updatedAt: event.sentAt,
          remoteTick: 0,
          lastAction: event.action,
        },
      }));
    }

    if (connectionState !== 'connected') return;

    const wireBytes = padWirePayload(encodeYouTubeWirePayload(event));
    await withPeerLock(activeContact.peerId, async () => {
      const latestContact =
        contactsRef.current.find((c) => c.peerId === activeContact.peerId) || activeContact;
      const effId = latestContact.myLocalIdentity || identity;
      const res = await ratchetEncryptBytes(effId, latestContact, wireBytes);
      updateContactRatchet(latestContact.peerId, res.nextRatchet);

      const sent = await deliverRatchetPayload(
        latestContact,
        res.rawPacket,
        res.envelope.id,
        res.envelope.ts,
        event.action !== 'load'
      );

      if (event.action === 'load') {
        appendMessageIdempotent({
          id: res.envelope.id,
          contactPeerId: latestContact.peerId,
          direction: 'outgoing',
          plaintext: event.title
            ? `Compartilhou no YouTube: ${event.title}`
            : `Compartilhou um vídeo do YouTube (https://youtu.be/${event.videoId})`,
          timestamp: res.envelope.ts,
          transport: 'local-network',
          status: sent ? 'sending' : 'queued',
          ratchetStep: res.stepNumber,
          youtubeShare: {
            videoId: event.videoId,
            title: event.title,
          },
        });
      }
    });
  };

  const sendGameSyncEvent = useCallback(
    async (targetPeerId: string, event: GameSyncEvent): Promise<boolean> => {
      if (!identityRef.current || connectionStateRef.current !== 'connected') return false;
      const wireBytes = padWirePayload(encodeGameWirePayload(event));
      return withPeerLock(targetPeerId, async () => {
        const myId = identityRef.current;
        const latestContact = contactsRef.current.find((c) => c.peerId === targetPeerId);
        if (!myId || !latestContact) return false;
        const effId = latestContact.myLocalIdentity || myId;
        const res = await ratchetEncryptBytes(effId, latestContact, wireBytes);
        updateContactRatchet(latestContact.peerId, res.nextRatchet);
        return deliverRatchetPayload(
          latestContact,
          res.rawPacket,
          res.envelope.id,
          res.envelope.ts,
          true
        );
      });
    },
    [deliverRatchetPayload, updateContactRatchet, withPeerLock]
  );

  const handleInviteToGame = useCallback(
    (contact: Contact) => {
      if (!identityRef.current || connectionStateRef.current !== 'connected') {
        setComposerError('Conecte-se à Rede Local para enviar convites de jogo.');
        return;
      }
      const gameId = crypto.randomUUID();
      setGameSession({
        gameId,
        mode: 'online',
        peerId: contact.peerId,
        peerName: contact.displayName,
        myColor: 'light',
        status: 'waiting',
        gameState: createInitialCheckersState(),
        seq: 0,
        chat: [],
      });
      void sendGameSyncEvent(contact.peerId, {
        game: 'checkers',
        gameId,
        action: 'invite',
        sentAt: Date.now(),
      });
    },
    [sendGameSyncEvent]
  );

  const handleStartLocalCheckers = useCallback(() => {
    setGameSession({
      gameId: crypto.randomUUID(),
      mode: 'local',
      peerId: 'local',
      peerName: 'Jogador 2',
      myColor: 'light',
      status: 'playing',
      gameState: createInitialCheckersState(),
      seq: 0,
      chat: [],
    });
  }, []);

  const handleAcceptGameInvite = useCallback(
    (gameId: string, peerId: string) => {
      setPendingGameInvites((prev) => prev.filter((inv) => inv.gameId !== gameId));
      const contact = contactsRef.current.find((c) => c.peerId === peerId);
      if (!contact) return;
      setGameSession({
        gameId,
        mode: 'online',
        peerId: contact.peerId,
        peerName: contact.displayName,
        myColor: 'dark',
        status: 'playing',
        gameState: createInitialCheckersState(),
        seq: 0,
        chat: [
          {
            id: crypto.randomUUID(),
            sender: 'system',
            senderName: 'Selo',
            text: 'Partida iniciada! Você joga com as peças escuras.',
            timestamp: Date.now(),
          },
        ],
      });
      void sendGameSyncEvent(contact.peerId, {
        game: 'checkers',
        gameId,
        action: 'accept',
        sentAt: Date.now(),
      });
    },
    [sendGameSyncEvent]
  );

  const handleDeclineGameInvite = useCallback(
    (gameId: string, peerId: string) => {
      setPendingGameInvites((prev) => prev.filter((inv) => inv.gameId !== gameId));
      void sendGameSyncEvent(peerId, {
        game: 'checkers',
        gameId,
        action: 'decline',
        sentAt: Date.now(),
      });
    },
    [sendGameSyncEvent]
  );

  const handleCancelGameInvite = useCallback(() => {
    const curr = gameSessionRef.current;
    if (curr && curr.mode === 'online') {
      void sendGameSyncEvent(curr.peerId, {
        game: 'checkers',
        gameId: curr.gameId,
        action: 'close',
        sentAt: Date.now(),
      });
    }
    setGameSession(null);
  }, [sendGameSyncEvent]);

  const handleGameMove = useCallback(
    (from: [number, number], to: [number, number]) => {
      const curr = gameSessionRef.current;
      if (!curr || curr.status !== 'playing') return;
      if (curr.mode === 'online' && curr.gameState.turn !== curr.myColor) return;
      const applied = applyCheckersMove(curr.gameState, from, to);
      if (!applied) return;
      const nextSeq = (curr.seq || 0) + 1;
      setGameSession((prev) => {
        if (!prev || prev.gameId !== curr.gameId) return prev;
        return {
          ...prev,
          gameState: applied.nextState,
          status: applied.nextState.winner ? 'finished' : 'playing',
          seq: nextSeq,
        };
      });
      if (curr.mode === 'online') {
        const boardCompact = compactEncodeCheckersBoard(applied.nextState.board);
        const movePayload: GameSyncEvent = {
          game: 'checkers',
          gameId: curr.gameId,
          action: 'move',
          from,
          to,
          seq: nextSeq,
          boardCompact,
          turn: applied.nextState.turn,
          winner: applied.nextState.winner,
          winReason: applied.nextState.winReason,
          sentAt: Date.now(),
        };
        void sendGameSyncEvent(curr.peerId, movePayload);

        // Schedule automatic retry if acknowledgement is not received within 1500ms
        if (pendingMoveRetryRef.current) {
          window.clearTimeout(pendingMoveRetryRef.current.timer);
        }
        const timer = window.setTimeout(() => {
          const latest = gameSessionRef.current;
          if (
            latest &&
            latest.mode === 'online' &&
            latest.gameId === curr.gameId &&
            latest.status === 'playing' &&
            latest.seq === nextSeq
          ) {
            void sendGameSyncEvent(latest.peerId, movePayload);
          }
        }, 1500);
        pendingMoveRetryRef.current = { seq: nextSeq, timer };
      }
    },
    [sendGameSyncEvent]
  );

  const handleGameChat = useCallback(
    (text: string, audio?: { dataUrl: string; durationSec: number }) => {
      const curr = gameSessionRef.current;
      if (!curr || curr.mode !== 'online') return;
      const clean = (text || '').trim().slice(0, 300);
      if (!clean && !audio?.dataUrl) return;
      const msgId = crypto.randomUUID();
      const sentAt = Date.now();
      const myName = identityRef.current?.displayName || 'Você';
      const displayText = clean || (audio ? 'Mensagem de voz' : '');
      setGameSession((prev) => {
        if (!prev || prev.gameId !== curr.gameId) return prev;
        return {
          ...prev,
          chat: [
            ...prev.chat,
            {
              id: msgId,
              sender: 'me' as const,
              senderName: myName,
              text: displayText,
              timestamp: sentAt,
              audioDataUrl: audio?.dataUrl,
              audioDurationSec: audio?.durationSec,
            },
          ].slice(-120),
        };
      });
      void sendGameSyncEvent(curr.peerId, {
        game: 'checkers',
        gameId: curr.gameId,
        action: 'chat',
        text: displayText,
        msgId,
        sentAt,
        audioDataUrl: audio?.dataUrl,
        audioDurationSec: audio?.durationSec,
      });
    },
    [sendGameSyncEvent]
  );

  const handleGameResign = useCallback(() => {
    const curr = gameSessionRef.current;
    if (!curr || curr.status !== 'playing') return;
    const winnerColor = curr.myColor === 'light' ? 'dark' : 'light';
    setGameSession((prev) => {
      if (!prev || prev.gameId !== curr.gameId) return prev;
      return {
        ...prev,
        status: 'finished',
        gameState: {
          ...prev.gameState,
          winner: winnerColor,
          winReason: 'resign',
        },
        chat: [
          ...prev.chat,
          {
            id: crypto.randomUUID(),
            sender: 'system' as const,
            senderName: 'Selo',
            text: 'Você desistiu da partida.',
            timestamp: Date.now(),
          },
        ].slice(-120),
      };
    });
    if (curr.mode === 'online') {
      void sendGameSyncEvent(curr.peerId, {
        game: 'checkers',
        gameId: curr.gameId,
        action: 'resign',
        sentAt: Date.now(),
      });
    }
  }, [sendGameSyncEvent]);

  const handleGameRematch = useCallback(() => {
    const curr = gameSessionRef.current;
    if (!curr) return;
    if (curr.mode === 'local') {
      setGameSession((prev) => {
        if (!prev || prev.gameId !== curr.gameId) return prev;
        return {
          ...prev,
          status: 'playing',
          gameState: createInitialCheckersState(),
          seq: 0,
        };
      });
      return;
    }
    const nextColor = curr.myColor === 'light' ? 'dark' : 'light';
    setGameSession((prev) => {
      if (!prev || prev.gameId !== curr.gameId) return prev;
      return {
        ...prev,
        myColor: nextColor,
        status: 'playing',
        gameState: createInitialCheckersState(),
        seq: 0,
        chat: [
          ...prev.chat,
          {
            id: crypto.randomUUID(),
            sender: 'system' as const,
            senderName: 'Selo',
            text: `Revanche iniciada! Você agora joga com as ${nextColor === 'light' ? 'claras' : 'escuras'}.`,
            timestamp: Date.now(),
          },
        ].slice(-120),
      };
    });
    void sendGameSyncEvent(curr.peerId, {
      game: 'checkers',
      gameId: curr.gameId,
      action: 'rematch',
      sentAt: Date.now(),
    });
  }, [sendGameSyncEvent]);

  const handleLeaveGame = useCallback(() => {
    if (pendingMoveRetryRef.current) {
      window.clearTimeout(pendingMoveRetryRef.current.timer);
      pendingMoveRetryRef.current = null;
    }
    const curr = gameSessionRef.current;
    if (curr && curr.mode === 'online') {
      void sendGameSyncEvent(curr.peerId, {
        game: 'checkers',
        gameId: curr.gameId,
        action: 'close',
        sentAt: Date.now(),
      });
    }
    setGameSession(null);
  }, [sendGameSyncEvent]);

  const handleSyncGame = useCallback(() => {
    const curr = gameSessionRef.current;
    if (!curr || curr.mode !== 'online' || curr.status !== 'playing') return;
    setGameSession((prev) => (prev ? { ...prev, syncStatus: 'syncing' } : null));
    void sendGameSyncEvent(curr.peerId, {
      game: 'checkers',
      gameId: curr.gameId,
      action: 'sync_req',
      seq: curr.seq,
      sentAt: Date.now(),
    });
  }, [sendGameSyncEvent]);

  // Auto-reconnect & state recovery when network re-establishes
  const prevPeerOnlineRef = useRef<boolean>(false);
  useEffect(() => {
    const curr = gameSessionRef.current;
    if (!curr || curr.mode !== 'online' || curr.status !== 'playing') {
      prevPeerOnlineRef.current = false;
      return;
    }
    const contact = contactsRef.current.find((c) => c.peerId === curr.peerId);
    const isPeerOnline = Boolean(
      connectionState === 'connected' &&
        (onlinePeers[curr.peerId] || (contact?.theirAliasId && onlinePeers[contact.theirAliasId]))
    );
    if (isPeerOnline && !prevPeerOnlineRef.current) {
      handleSyncGame();
    }
    prevPeerOnlineRef.current = isPeerOnline;
  }, [connectionState, onlinePeers, handleSyncGame]);

  const cleanupAudioRecorder = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (localRecordingHeartbeatRef.current !== null) {
      window.clearInterval(localRecordingHeartbeatRef.current);
      localRecordingHeartbeatRef.current = null;
    }
    const prevRecPeer = localRecordingActivePeerRef.current;
    if (prevRecPeer) {
      localRecordingActivePeerRef.current = null;
      sendRecordingAudioPacket(prevRecPeer, false);
    }
    if (recVoiceMaskPipelineRef.current) {
      recVoiceMaskPipelineRef.current.cleanup();
      recVoiceMaskPipelineRef.current = null;
    }
    if (recordingStreamRef.current) {
      recordingStreamRef.current.getTracks().forEach((track) => track.stop());
      recordingStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    recordingChunksRef.current = [];
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
  }, [sendRecordingAudioPacket]);

  useEffect(() => {
    return () => {
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== 'inactive') {
        rec.onstop = null;
        rec.stop();
      }
      cleanupAudioRecorder();
    };
  }, [cleanupAudioRecorder]);

  useEffect(() => {
    if (isRecordingAudio && (composerMode !== 'local-network' || !selectedPeerId)) {
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== 'inactive') {
        rec.onstop = null;
        rec.stop();
      }
      cleanupAudioRecorder();
    }
    if (isRecordingVideoNote && (composerMode !== 'local-network' || !selectedPeerId)) {
      setIsRecordingVideoNote(false);
    }
  }, [isRecordingAudio, isRecordingVideoNote, composerMode, selectedPeerId, cleanupAudioRecorder]);

  const handleStartRecordingAudio = async () => {
    if (isRecordingAudio || sending) return;
    if (composerMode !== 'local-network' || connectionState !== 'connected') {
      setComposerError('Conecte-se à Rede Local para enviar mensagens de áudio.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setComposerError('Seu navegador não suporta gravação de áudio pelo microfone.');
      return;
    }

    setComposerError('');
    try {
      const rawStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = rawStream;
      recordingChunksRef.current = [];

      const voiceMask = appearanceRef.current.voiceMask ?? 'off';
      let targetStream = rawStream;
      if (voiceMask !== 'off') {
        const maskPipeline = createVoiceMaskPipeline(rawStream, voiceMask);
        recVoiceMaskPipelineRef.current = maskPipeline;
        targetStream = maskPipeline.maskedStream;
      } else {
        recVoiceMaskPipelineRef.current = null;
      }

      const candidateMimes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
      ];
      const supportedMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? candidateMimes.find((m) => MediaRecorder.isTypeSupported(m))
          : undefined;

      const recorder = supportedMime
        ? new MediaRecorder(targetStream, { mimeType: supportedMime })
        : new MediaRecorder(targetStream);

      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordingChunksRef.current.push(ev.data);
        }
      };

      recorder.start(250);
      setIsRecordingAudio(true);
      setRecordingSeconds(0);
      const targetRecPeer = selectedPeerIdRef.current;
      if (targetRecPeer) {
        localRecordingActivePeerRef.current = targetRecPeer;
        sendRecordingAudioPacket(targetRecPeer, true);
        if (localRecordingHeartbeatRef.current !== null) {
          window.clearInterval(localRecordingHeartbeatRef.current);
        }
        localRecordingHeartbeatRef.current = window.setInterval(() => {
          const activeRecPeer = localRecordingActivePeerRef.current;
          if (activeRecPeer) {
            sendRecordingAudioPacket(activeRecPeer, true);
          }
        }, 2500);
      }
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      cleanupAudioRecorder();
      setComposerError('Permita o acesso ao microfone para gravar e enviar áudio.');
    }
  };

  const handleCancelRecordingAudio = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.onstop = null;
      rec.stop();
    }
    cleanupAudioRecorder();
  };

  const handleStopAndSendAudio = () => {
    const rec = mediaRecorderRef.current;
    if (!rec) {
      cleanupAudioRecorder();
      return;
    }

    const activeMime = rec.mimeType || 'audio/webm';
    rec.onstop = () => {
      const chunks = [...recordingChunksRef.current];
      cleanupAudioRecorder();
      const blob = new Blob(chunks, { type: activeMime });
      if (blob.size < 128) {
        setComposerError('Áudio muito curto. Segure ou grave por mais tempo.');
        return;
      }
      const baseMime = activeMime.split(';')[0].trim().toLowerCase();
      const ext = baseMime === 'audio/mp4' ? '.m4a' : baseMime === 'audio/ogg' ? '.ogg' : '.webm';
      const audioFile = new File([blob], `audio-${Date.now()}${ext}`, { type: activeMime });
      void handleSendFileAttachment(audioFile);
    };

    if (rec.state !== 'inactive') {
      rec.stop();
    } else {
      cleanupAudioRecorder();
    }
  };

  const handleToggleBlindPush = async () => {
    if (blindPushBusy) return;
    setBlindPushError('');
    setBlindPushBusy(true);
    try {
      if (blindPushEnabled) {
        await disableBlindPush();
        setBlindPushEnabled(false);
        return;
      }

      const res = await enableAndSyncBlindPush(pushTargets, mailboxCredentials);
      setNotifPermission(getNotificationPermission());
      if (res.ok) {
        setBlindPushEnabled(true);
        void showSeloNotification({
          title: 'Selo · Push Cego ativo',
          body: 'Você receberá um aviso genérico quando chegarem pacotes com o app fechado.',
          tag: 'selo-blind-push-enabled',
        });
      } else if ('reason' in res) {
        setBlindPushError(res.reason);
      }
    } finally {
      setBlindPushBusy(false);
    }
  };

  const handleAcceptPendingRequest = async (req: PendingConnectionRequest) => {
    const derived = await derivePeerIdAndFingerprint(req.fromPublicKeyJwk);
    const nextContact: Contact = {
      peerId: derived.peerId,
      displayName: req.fromName,
      publicKeyJwk: req.fromPublicKeyJwk,
      fingerprint: derived.fingerprint,
      safetyDigits: req.safetyDigits,
      safetySymbols: req.safetySymbols,
      verified: false,
      source: 'local-network',
      addedAt: Date.now(),
      myAliasId: generateDisposableMailboxId(),
    };
    upsertContact(nextContact);
    sendRelayHandshake('relay:accept', req.fromPeerId, true);
    setPendingRequests((prev) => prev.filter((p) => p.fromPeerId !== req.fromPeerId));
    const myAvatar = identityRef.current?.avatarDataUrl;
    if (myAvatar && isValidSafeAvatarDataUrl(myAvatar)) {
      delete sentAvatarKeyByPeerRef.current[nextContact.peerId];
      delete avatarAttemptKeyByPeerRef.current[nextContact.peerId];
      window.setTimeout(() => {
        void sendProfileAvatarToContactRef.current(nextContact.peerId, myAvatar, nextContact);
      }, 600);
    }
  };

  const handleConnectDirectoryPeer = async (peer: DirectoryPeer) => {
    if (!identity) return;
    const derived = await derivePeerIdAndFingerprint(peer.publicKeyJwk);
    const safety = await computeSafetyVerification(identity.publicKeyJwk, peer.publicKeyJwk);
    const wasRevoked = revokedPeersRef.current.includes(derived.peerId);
    upsertContact({
      peerId: derived.peerId,
      displayName: peer.displayName,
      publicKeyJwk: peer.publicKeyJwk,
      ...(peer.pqPublicKeyB64 ? { pqPublicKeyB64: peer.pqPublicKeyB64 } : {}),
      fingerprint: derived.fingerprint,
      safetyDigits: safety.digits,
      safetySymbols: safety.symbols,
      verified: false,
      source: 'directory',
      addedAt: Date.now(),
      myAliasId: generateDisposableMailboxId(),
    });
    sendOrQueueHandshake(derived.peerId, wasRevoked);
    setSearchQuery('');
    setDirectoryMatches([]);
  };

  const sendProfileAvatarToContact = useCallback(
    async (peerId: string, avatarDataUrl: string, fallbackContact?: Contact): Promise<boolean> => {
      const myId = identityRef.current;
      if (!myId) return false;
      const cleanAvatar =
        avatarDataUrl && isValidSafeAvatarDataUrl(avatarDataUrl) ? avatarDataUrl : '';
      const syncKey = cleanAvatar
        ? `${cleanAvatar.length}:${cleanAvatar.slice(0, 24)}:${cleanAvatar.slice(-24)}`
        : '';
      let delivered = false;
      await withPeerLock(peerId, async () => {
        try {
          const latestContact =
            contactsRef.current.find((c) => c.peerId === peerId) || fallbackContact;
          if (!latestContact || latestContact.keyChangeBlocked) return;
          const wireBytes = padWirePayload(
            encodeControlWirePayload({
              action: 'profile-avatar',
              avatarDataUrl: cleanAvatar,
              sentAt: Date.now(),
            })
          );
          const effId = latestContact.myLocalIdentity || myId;
          const res = await ratchetEncryptBytes(effId, latestContact, wireBytes);
          updateContactRatchet(latestContact.peerId, res.nextRatchet);
          const sent = await deliverRatchetPayload(
            { ...latestContact, ratchet: res.nextRatchet },
            res.rawPacket,
            res.envelope.id,
            res.envelope.ts,
            false,
            'control',
            true
          );
          if (sent) {
            delivered = true;
            sentAvatarKeyByPeerRef.current[latestContact.peerId] = syncKey;
            persistSentAvatarMap();
          } else {
            delete avatarAttemptKeyByPeerRef.current[latestContact.peerId];
          }
        } catch (err) {
          delete avatarAttemptKeyByPeerRef.current[peerId];
          console.warn('Falha ao enviar foto de perfil cifrada:', err);
        }
      });
      return delivered;
    },
    [deliverRatchetPayload, persistSentAvatarMap, updateContactRatchet, withPeerLock]
  );

  sendProfileAvatarToContactRef.current = sendProfileAvatarToContact;

  useEffect(() => {
    if (connectionState !== 'connected') {
      avatarAttemptKeyByPeerRef.current = {};
      return;
    }
    const myAvatar = identity?.avatarDataUrl;
    if (!myAvatar || !isValidSafeAvatarDataUrl(myAvatar)) return;
    const currentKey = `${myAvatar.length}:${myAvatar.slice(0, 24)}:${myAvatar.slice(-24)}`;
    for (const peer of contacts) {
      if (peer.keyChangeBlocked) continue;
      if (sentAvatarKeyByPeerRef.current[peer.peerId] === currentKey) continue;
      if (avatarAttemptKeyByPeerRef.current[peer.peerId] === currentKey) continue;
      // Avoid sending unsolicited avatar to a newly invited peer who hasn't finished accepting
      // until either they accept or we have an active ratchet/message history with them.
      if (peer.source === 'directory' && !peer.ratchet && !peer.theirAliasId && !peer.lastMessageAt) {
        continue;
      }
      avatarAttemptKeyByPeerRef.current[peer.peerId] = currentKey;
      void sendProfileAvatarToContact(peer.peerId, myAvatar, peer);
    }
  }, [connectionState, contacts, identity?.avatarDataUrl, sendProfileAvatarToContact]);

  const handleUpdateMyAvatar = useCallback(
    (avatarDataUrl: string) => {
      const cleanAvatar =
        avatarDataUrl && isValidSafeAvatarDataUrl(avatarDataUrl) ? avatarDataUrl : '';
      avatarAttemptKeyByPeerRef.current = {};
      sentAvatarKeyByPeerRef.current = {};
      persistSentAvatarMap();
      setIdentity((prev) => {
        if (!prev) return prev;
        const next: UserIdentity = cleanAvatar
          ? { ...prev, avatarDataUrl: cleanAvatar }
          : { ...prev, avatarDataUrl: undefined };
        return next;
      });
      for (const peer of contactsRef.current) {
        void sendProfileAvatarToContact(peer.peerId, cleanAvatar, peer);
      }
    },
    [persistSentAvatarMap, sendProfileAvatarToContact]
  );

  // Periodically auto-delete expired Flashes (24h TTL) & prune rolling 24h daily limit log
  useEffect(() => {
    const prune = () => {
      const now = Date.now();
      setFlashes((prev) => {
        const { active, expired } = pruneExpiredFlashes(prev, now);
        if (expired.length === 0) return prev;
        for (const item of expired) {
          void deleteAttachmentBlob(getFlashBlobKey(item.id));
        }
        saveFlashes(active);
        flashesRef.current = active;
        return active;
      });
      setFlashLog((prev) => {
        const clean = pruneFlashLog(prev, now);
        if (clean.length === prev.length) return prev;
        saveFlashPublishLog(clean);
        flashLogRef.current = clean;
        return clean;
      });
    };
    const timer = window.setInterval(prune, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const sendFlashControlToContact = useCallback(
    async (
      peerId: string,
      controlEvent:
        | Extract<import('./types').ControlSyncEvent, { action: 'flash-post' }>
        | Extract<import('./types').ControlSyncEvent, { action: 'flash-delete' }>
        | Extract<import('./types').ControlSyncEvent, { action: 'flash-viewed' }>
        | Extract<import('./types').ControlSyncEvent, { action: 'delete-message' }>,
      fallbackContact?: Contact
    ): Promise<boolean> => {
      const myId = identityRef.current;
      if (!myId) return false;
      let delivered = false;
      await withPeerLock(peerId, async () => {
        try {
          const latestContact =
            contactsRef.current.find((c) => c.peerId === peerId) || fallbackContact;
          if (!latestContact || latestContact.keyChangeBlocked) return;
          const wireBytes = padWirePayload(encodeControlWirePayload(controlEvent));
          const effId = latestContact.myLocalIdentity || myId;
          const res = await ratchetEncryptBytes(effId, latestContact, wireBytes);
          updateContactRatchet(latestContact.peerId, res.nextRatchet);
          const sent = await deliverRatchetPayload(
            { ...latestContact, ratchet: res.nextRatchet },
            res.rawPacket,
            res.envelope.id,
            res.envelope.ts,
            false,
            'control',
            true
          );
          if (sent) {
            delivered = true;
            if (controlEvent.action === 'flash-post') {
              const prevList = sentFlashIdsByPeerRef.current[latestContact.peerId] || [];
              if (!prevList.includes(controlEvent.flashId)) {
                sentFlashIdsByPeerRef.current[latestContact.peerId] = [
                  ...prevList,
                  controlEvent.flashId,
                ].slice(-40);
                persistSentFlashMap();
              }
            }
          }
        } catch {
          // Ignore per-peer transient failure; background sync retries
        }
      });
      return delivered;
    },
    [deliverRatchetPayload, persistSentFlashMap, updateContactRatchet, withPeerLock]
  );

  // Automatically sync active unexpired own Flashes and pending anonymous view receipts
  useEffect(() => {
    if (connectionState !== 'connected' || !identity) {
      flashAttemptKeyByPeerRef.current.clear();
      flashViewReceiptAttemptRef.current.clear();
      return;
    }
    const now = Date.now();
    const ownActive = flashes.filter(
      (f) => f.ownerPeerId === identity.peerId && f.expiresAt > now
    );
    if (ownActive.length > 0) {
      for (const peer of contacts) {
        if (peer.keyChangeBlocked || revokedPeersRef.current.includes(peer.peerId)) continue;
        if (peer.source === 'directory' && !peer.ratchet && !peer.theirAliasId && !peer.lastMessageAt) {
          continue;
        }
        const alreadySent = new Set(sentFlashIdsByPeerRef.current[peer.peerId] || []);
        for (const item of ownActive) {
          if (alreadySent.has(item.id)) continue;
          const attemptKey = `${peer.peerId}:${item.id}`;
          if (flashAttemptKeyByPeerRef.current.has(attemptKey)) continue;
          flashAttemptKeyByPeerRef.current.add(attemptKey);
          void sendFlashControlToContact(
            peer.peerId,
            {
              action: 'flash-post',
              flashId: item.id,
              mediaType: item.mediaType,
              mimeType: item.mimeType,
              filePointer: item.filePointer,
              createdAt: item.createdAt,
              expiresAt: item.expiresAt,
              sentAt: now,
            },
            peer
          ).then((ok) => {
            if (!ok) {
              flashAttemptKeyByPeerRef.current.delete(attemptKey);
            }
          });
        }
      }
    }

    // Retry sending any pending anonymous flash-viewed receipts for contact Flashes
    const pendingReceipts = flashes.filter(
      (f) =>
        f.ownerPeerId !== identity.peerId &&
        f.expiresAt > now &&
        f.viewed &&
        !f.viewReceiptSent
    );
    for (const item of pendingReceipts) {
      if (flashViewReceiptAttemptRef.current.has(item.id)) continue;
      const ownerPeer = contacts.find((c) => c.peerId === item.ownerPeerId);
      if (!ownerPeer || ownerPeer.keyChangeBlocked) continue;
      flashViewReceiptAttemptRef.current.add(item.id);
      void sendFlashControlToContact(
        ownerPeer.peerId,
        { action: 'flash-viewed', flashId: item.id, sentAt: now },
        ownerPeer
      ).then((ok) => {
        if (ok) {
          setFlashes((prev) => {
            let changed = false;
            const next = prev.map((f) => {
              if (f.id === item.id && !f.viewReceiptSent) {
                changed = true;
                return { ...f, viewReceiptSent: true };
              }
              return f;
            });
            if (!changed) return prev;
            saveFlashes(next);
            flashesRef.current = next;
            return next;
          });
        } else {
          flashViewReceiptAttemptRef.current.delete(item.id);
        }
      });
    }
  }, [connectionState, contacts, flashes, identity, sendFlashControlToContact]);

  const handlePostFlash = useCallback(
    async (file: File): Promise<{ ok: boolean; error?: string }> => {
      const myId = identityRef.current;
      if (!myId) return { ok: false, error: 'Identidade indisponível.' };

      setRelayKeepAlive('flash-post', true);
      try {
        // Kick off immediate reconnect in parallel if the WebSocket was momentarily down
        if (connectionStateRef.current !== 'connected' && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('selo:network-online'));
        }

        const now = Date.now();
        const recentLog = pruneFlashLog(flashLogRef.current, now);

        const prepared = await prepareFlashMedia(file);
        const pointer = await encryptAndUploadAttachment(prepared.blob);
        const flashId = `fl_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
        const expiresAt = now + FLASH_TTL_MS;

        await saveAttachmentBlob(getFlashBlobKey(flashId), prepared.blob);

        const newItem: FlashItem = {
          id: flashId,
          ownerPeerId: myId.peerId,
          ownerName: myId.displayName,
          mediaType: prepared.mediaType,
          mimeType: prepared.mimeType,
          filePointer: pointer,
          createdAt: now,
          expiresAt,
          viewed: false,
        };

        const nextLog = [...recentLog, now];
        flashLogRef.current = nextLog;
        setFlashLog(nextLog);
        saveFlashPublishLog(nextLog);

        setFlashes((prev) => {
          const { active } = pruneExpiredFlashes([...prev, newItem], now);
          saveFlashes(active);
          flashesRef.current = active;
          return active;
        });

        const controlPayload: Extract<import('./types').ControlSyncEvent, { action: 'flash-post' }> = {
          action: 'flash-post',
          flashId,
          mediaType: prepared.mediaType,
          mimeType: prepared.mimeType,
          filePointer: pointer,
          createdAt: now,
          expiresAt,
          sentAt: now,
        };

        // If already connected, deliver immediately; otherwise the automatic sync effect delivers as soon as connected
        if (connectionStateRef.current === 'connected') {
          for (const peer of contactsRef.current) {
            if (peer.keyChangeBlocked || revokedPeersRef.current.includes(peer.peerId)) continue;
            if (peer.source === 'directory' && !peer.ratchet && !peer.theirAliasId && !peer.lastMessageAt) {
              continue;
            }
            flashAttemptKeyByPeerRef.current.add(`${peer.peerId}:${flashId}`);
            void sendFlashControlToContact(peer.peerId, controlPayload, peer).then((ok) => {
              if (!ok) {
                flashAttemptKeyByPeerRef.current.delete(`${peer.peerId}:${flashId}`);
              }
            });
          }
        } else if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('selo:network-online'));
        }

        return { ok: true };
      } finally {
        setRelayKeepAlive('flash-post', false);
      }
    },
    [sendFlashControlToContact]
  );

  const handleDeleteOwnFlash = useCallback(
    (flashId: string) => {
      const myId = identityRef.current;
      if (!myId) return;
      const target = flashesRef.current.find(
        (f) => f.id === flashId && f.ownerPeerId === myId.peerId
      );
      if (!target) return;

      void deleteAttachmentBlob(getFlashBlobKey(flashId));
      void deleteRemoteEncryptedAttachment(target.filePointer.id, target.filePointer.deleteToken);

      setFlashes((prev) => {
        const next = prev.filter((f) => !(f.id === flashId && f.ownerPeerId === myId.peerId));
        saveFlashes(next);
        flashesRef.current = next;
        return next;
      });

      const delEvent: Extract<import('./types').ControlSyncEvent, { action: 'flash-delete' }> = {
        action: 'flash-delete',
        flashId,
        sentAt: Date.now(),
      };
      for (const peer of contactsRef.current) {
        if (peer.keyChangeBlocked || revokedPeersRef.current.includes(peer.peerId)) continue;
        void sendFlashControlToContact(peer.peerId, delEvent, peer);
      }
    },
    [sendFlashControlToContact]
  );

  const handleMarkFlashViewed = useCallback(
    (flashId: string) => {
      const myId = identityRef.current;
      const target = flashesRef.current.find((f) => f.id === flashId);
      setFlashes((prev) => {
        let changed = false;
        const next = prev.map((f) => {
          if (f.id === flashId && !f.viewed) {
            changed = true;
            return { ...f, viewed: true };
          }
          return f;
        });
        if (!changed) return prev;
        saveFlashes(next);
        flashesRef.current = next;
        return next;
      });
      // Send anonymous view receipt to owner (count only, never viewer identity displayed)
      if (
        myId &&
        target &&
        target.ownerPeerId !== myId.peerId &&
        !target.viewReceiptSent &&
        !flashViewReceiptAttemptRef.current.has(flashId) &&
        connectionStateRef.current === 'connected'
      ) {
        const ownerPeer = contactsRef.current.find((c) => c.peerId === target.ownerPeerId);
        if (ownerPeer && !ownerPeer.keyChangeBlocked) {
          flashViewReceiptAttemptRef.current.add(flashId);
          void sendFlashControlToContact(
            ownerPeer.peerId,
            { action: 'flash-viewed', flashId, sentAt: Date.now() },
            ownerPeer
          ).then((ok) => {
            if (ok) {
              setFlashes((prev) => {
                let changed = false;
                const next = prev.map((f) => {
                  if (f.id === flashId && !f.viewReceiptSent) {
                    changed = true;
                    return { ...f, viewReceiptSent: true };
                  }
                  return f;
                });
                if (!changed) return prev;
                saveFlashes(next);
                flashesRef.current = next;
                return next;
              });
            } else {
              flashViewReceiptAttemptRef.current.delete(flashId);
            }
          });
        }
      }
    },
    [sendFlashControlToContact]
  );

  const handleDeleteChatMessageForEveryone = useCallback(
    async (contactPeerId: string, messageId: string) => {
      const targetMsg = messagesRef.current.find(
        (m) => m.id === messageId && m.contactPeerId === contactPeerId && m.direction === 'outgoing'
      );
      if (!targetMsg) return;

      void deleteAttachmentBlob(messageId);
      setMessages((prev) => {
        const next = prev.filter(
          (m) => !(m.id === messageId && m.contactPeerId === contactPeerId)
        );
        saveMessages(next);
        return next;
      });
      setOutbox((prev) => {
        const next = prev.filter((item) => item.id !== messageId);
        if (next.length === prev.length) return prev;
        outboxRef.current = next;
        return next;
      });
      setConfirmDeleteMsgId((cur) => (cur === messageId ? null : cur));

      await sendFlashControlToContact(contactPeerId, {
        action: 'delete-message',
        messageId,
        sentAt: Date.now(),
      });
    },
    [sendFlashControlToContact]
  );

  const openFlashViewer = useCallback((ownerPeerId: string) => {
    const myId = identityRef.current;
    const nowTs = Date.now();
    const active = flashesRef.current
      .filter((f) => f.ownerPeerId === ownerPeerId && f.expiresAt > nowTs)
      .sort((a, b) => a.createdAt - b.createdAt);
    if (active.length === 0) return;
    const isOwn = Boolean(myId && ownerPeerId === myId.peerId);
    const list = isOwn
      ? active
      : (() => {
          const unviewed = active.filter((f) => !f.viewed);
          return unviewed.length > 0 ? unviewed : active;
        })();
    setViewingFlashSession({
      ownerPeerId,
      flashIds: list.map((f) => f.id),
    });
  }, []);

  const handleToggleVerified = (peerId: string) => {
    let becameVerified = false;
    setContacts((prev) =>
      prev.map((c) => {
        if (c.peerId !== peerId) return c;
        const nextVerified = !c.verified;
        if (nextVerified) becameVerified = true;
        return {
          ...c,
          verified: nextVerified,
          ...(nextVerified
            ? { keyChangeBlocked: false, pendingNewKeyFingerprint: undefined }
            : {}),
        };
      })
    );
    if (becameVerified && identityRef.current?.avatarDataUrl) {
      const myAvatar = identityRef.current.avatarDataUrl;
      if (isValidSafeAvatarDataUrl(myAvatar)) {
        void sendProfileAvatarToContact(peerId, myAvatar);
      }
    }
  };

  const handleSendTactilePulse = async (payload: TactilePulseSendPayload): Promise<boolean> => {
    if (!identity || sendingTactile) return false;
    if (connectionState !== 'connected') {
      setComposerError('Conecte-se à Rede Local para enviar um pulso tátil ao vivo.');
      return false;
    }

    const targetPeerIds =
      selectedPeerIdsForPulse.length > 0
        ? selectedPeerIdsForPulse
        : activeContact
        ? [activeContact.peerId]
        : [];

    if (targetPeerIds.length === 0) {
      setComposerError('Nenhum contato selecionado para o pulso tátil.');
      return false;
    }

    setSendingTactile(true);
    let successCount = 0;
    try {
      for (const peerId of targetPeerIds) {
        const targetContact =
          contactsRef.current.find((c) => c.peerId === peerId);
        if (!targetContact) continue;

        const effId = targetContact.myLocalIdentity || identity;
        const liveKeyB64 = await deriveLivePulseKeyBase64(
          effId.privateKeyJwk,
          targetContact.publicKeyJwk
        );
        const envelope = await encryptLivePulseEnvelope(liveKeyB64, {
          v: 1,
          senderName: identity.displayName,
          patternMs: payload.patternMs,
          ...(payload.audioB64 ? { audioB64: payload.audioB64, audioMime: payload.audioMime } : {}),
          ...(payload.photoB64 ? { photoB64: payload.photoB64, photoMime: payload.photoMime } : {}),
          ...(payload.useRecipientPhoto ? { useRecipientPhoto: true } : {}),
          sentAt: Date.now(),
        });
        const routingTarget = targetContact.theirAliasId || targetContact.peerId;
        const fallbackTarget =
          targetContact.theirAliasId && targetContact.theirAliasId !== targetContact.peerId
            ? targetContact.peerId
            : undefined;

        const sent = sendLivePulseRef.current({
          id: crypto.randomUUID(),
          toTargetId: routingTarget,
          ...(fallbackTarget ? { fallbackToTargetId: fallbackTarget } : {}),
          envelope,
          timestamp: Date.now(),
        });
        if (sent) successCount++;
      }
      return successCount > 0;
    } catch {
      return false;
    } finally {
      setSendingTactile(false);
    }
  };

  const tactileModalTargetNames = useMemo(() => {
    const targetIds =
      selectedPeerIdsForPulse.length > 0
        ? selectedPeerIdsForPulse
        : activeContact
        ? [activeContact.peerId]
        : [];
    const matched = contacts.filter((c) => targetIds.includes(c.peerId));
    if (matched.length === 0) return activeContact?.displayName || 'Contato';
    if (matched.length === 1) return matched[0].displayName;
    return `${matched.length} contatos selecionados (${matched
      .map((m) => m.displayName)
      .slice(0, 3)
      .join(', ')}${matched.length > 3 ? '...' : ''})`;
  }, [selectedPeerIdsForPulse, activeContact, contacts]);

  const handleStartSilentVideoCall = async (targetContactOverride?: Contact) => {
    const targetContact = targetContactOverride || activeContact;
    if (!identity || !targetContact || activeVideoCallRef.current) return;
    if (connectionState !== 'connected') {
      setComposerError('Conecte-se à Rede Local para abrir a chamada de vídeo.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      setComposerError('Seu navegador não suporta chamada de vídeo ao vivo.');
      return;
    }

    setShowInAppKeyboard(false);
    composerTextareaRef.current?.blur();
    setComposerError('');
    const callId = crypto.randomUUID();
    const targetPeerId = targetContact.peerId;
    const targetName = targetContact.displayName;
    const effIdentity = targetContact.myLocalIdentity || identity;

    // Show calling UI immediately while camera opens and key derives in parallel
    activeVideoCallRef.current = {
      callId,
      peerId: targetPeerId,
      peerName: targetName,
      status: 'outgoing',
    };
    setVideoCallState({
      callId,
      peerId: targetPeerId,
      peerName: targetName,
      status: 'outgoing',
      startedAt: null,
      isCameraOn: true,
      isRemoteCameraOn: true,
      facingMode: 'user',
      transportMode: 'p2p',
      hasRemoteFrame: false,
    });

    try {
      const granted = await ensureNativeCameraAndAudioPermission();
      if (!granted && isNativeCapacitorRuntime()) {
        cleanupVideoCall();
        setComposerError('Permita o acesso à câmera nas configurações do aplicativo.');
        return;
      }

      const [stream, aesKey, iceServers] = await Promise.all([
        acquireSilentVideoStream('user'),
        deriveSilentVideoCallKey(effIdentity.privateKeyJwk, targetContact.publicKeyJwk, callId),
        fetchCallIceServers(),
      ]);
      if (activeVideoCallRef.current?.callId !== callId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      vcallRelayKeyRef.current = { callId, key: aesKey };
      vcallLocalStreamRef.current = stream;
      vcallPendingIceRef.current = [];
      vcallCameraOnRef.current = true;
      vcallFacingRef.current = 'user';
      setLocalVideoStreamState(stream);

      const pc = createSilentVideoPeerConnection(callId, targetContact, stream, iceServers);
      const offer = await pc.createOffer({
        offerToReceiveAudio: false,
        offerToReceiveVideo: true,
      });
      if (activeVideoCallRef.current?.callId !== callId || vcallPcRef.current !== pc) {
        return;
      }
      await pc.setLocalDescription(offer);
      const ok = await sendSealedVideoSignal({
        contact: targetContact,
        callId,
        signalType: 'vcall:offer',
        mode: 'p2p',
        sdp: offer.sdp,
      });
      if (!ok && activeVideoCallRef.current?.callId === callId) {
        cleanupVideoCall();
        setComposerError('Não foi possível iniciar a chamada de vídeo. Verifique a conexão.');
      }
    } catch {
      cleanupVideoCall();
      setComposerError('Permita o acesso à câmera para iniciar a chamada de vídeo sem áudio.');
    }
  };

  const handleAcceptSilentVideoCall = async () => {
    const active = activeVideoCallRef.current;
    if (!active || active.status !== 'incoming') return;
    const contact = contactsRef.current.find((c) => c.peerId === active.peerId);
    if (!contact) {
      cleanupVideoCall();
      return;
    }

    // Open that contact's conversation immediately so the fixed top-half video sits above their chat
    setSelectedPeerId(contact.peerId);
    setActiveView('chats');
    setComposerMode('local-network');
    setShowInAppKeyboard(false);
    composerTextareaRef.current?.blur();
    setComposerError('');

    const callId = active.callId;
    const remoteOfferSdp = active.remoteOfferSdp;
    active.status = 'connecting';
    setVideoCallState((prev) =>
      prev && prev.callId === callId
        ? { ...prev, status: 'connecting', transportMode: remoteOfferSdp ? 'p2p' : 'relay' }
        : prev
    );

    try {
      const granted = await ensureNativeCameraAndAudioPermission();
      if (!granted && isNativeCapacitorRuntime()) {
        setComposerError('Permita o acesso à câmera nas configurações do aplicativo.');
        handleRejectSilentVideoCall();
        return;
      }

      const myId = identityRef.current;
      const effIdentity = contact.myLocalIdentity || myId;
      const keyPromise =
        vcallRelayKeyRef.current?.callId === callId
          ? Promise.resolve(vcallRelayKeyRef.current.key)
          : effIdentity
          ? deriveSilentVideoCallKey(effIdentity.privateKeyJwk, contact.publicKeyJwk, callId)
          : Promise.reject(new Error('Identidade indisponível.'));

      // Compatibility path: older peer sent mode: 'relay' without an SDP offer
      if (!remoteOfferSdp) {
        void sendSealedVideoSignal({
          contact,
          callId,
          signalType: 'vcall:relay-fallback',
        });

        const [stream, aesKey] = await Promise.all([
          acquireSilentVideoStream('user'),
          keyPromise,
        ]);
        if (activeVideoCallRef.current?.callId !== callId) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        vcallRelayKeyRef.current = { callId, key: aesKey };
        vcallLocalStreamRef.current = stream;
        vcallCameraOnRef.current = true;
        vcallFacingRef.current = 'user';
        setLocalVideoStreamState(stream);

        await activateVideoRelayFallback(callId, false);
        return;
      }

      const [stream, aesKey, iceServers] = await Promise.all([
        acquireSilentVideoStream('user'),
        keyPromise,
        fetchCallIceServers(),
      ]);
      if (activeVideoCallRef.current?.callId !== callId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      vcallRelayKeyRef.current = { callId, key: aesKey };
      vcallLocalStreamRef.current = stream;
      vcallCameraOnRef.current = true;
      vcallFacingRef.current = 'user';
      setLocalVideoStreamState(stream);

      const pc = createSilentVideoPeerConnection(callId, contact, stream, iceServers);
      try {
        await pc.setRemoteDescription({ type: 'offer', sdp: remoteOfferSdp });
        const queued = vcallPendingIceRef.current;
        vcallPendingIceRef.current = [];
        for (const candidate of queued) {
          await pc.addIceCandidate(candidate).catch(() => {});
        }
        const answer = await pc.createAnswer();
        if (activeVideoCallRef.current?.callId !== callId || vcallPcRef.current !== pc) {
          return;
        }
        await pc.setLocalDescription(answer);
        const sent = await sendSealedVideoSignal({
          contact,
          callId,
          signalType: 'vcall:answer',
          sdp: answer.sdp,
        });
        if (!sent) {
          await activateVideoRelayFallback(callId, true);
          return;
        }
        scheduleVideoP2pFallback(callId, 2200);
      } catch {
        await activateVideoRelayFallback(callId, true);
      }
    } catch {
      cleanupVideoCall();
      setComposerError('Não foi possível abrir a câmera para atender o vídeo.');
    }
  };

  const handleRejectSilentVideoCall = () => {
    const active = activeVideoCallRef.current;
    if (!active) return;
    const contact = contactsRef.current.find((c) => c.peerId === active.peerId);
    if (contact) {
      void sendSealedVideoSignal({
        contact,
        callId: active.callId,
        signalType: 'vcall:reject',
      });
    }
    cleanupVideoCall();
  };

  const handleHangupSilentVideoCall = () => {
    const active = activeVideoCallRef.current;
    if (active) {
      const contact = contactsRef.current.find((c) => c.peerId === active.peerId);
      if (contact) {
        void sendSealedVideoSignal({
          contact,
          callId: active.callId,
          signalType: 'vcall:hangup',
        });
      }
    }
    cleanupVideoCall();
  };

  const handleToggleVideoCamera = () => {
    const active = activeVideoCallRef.current;
    if (!active) return;
    const nextOn = !vcallCameraOnRef.current;
    vcallCameraOnRef.current = nextOn;
    const stream = vcallLocalStreamRef.current;
    if (stream) {
      stream.getVideoTracks().forEach((track) => {
        track.enabled = nextOn;
      });
    }
    setVideoCallState((prev) =>
      prev && prev.callId === active.callId ? { ...prev, isCameraOn: nextOn } : prev
    );
    const contact = contactsRef.current.find((c) => c.peerId === active.peerId);
    if (contact) {
      void sendSealedVideoSignal({
        contact,
        callId: active.callId,
        signalType: 'vcall:cam-state',
        camOn: nextOn,
      });
    }
  };

  const handleSwitchVideoCamera = async () => {
    const active = activeVideoCallRef.current;
    if (!active || !vcallCameraOnRef.current) return;
    const prevFacing = vcallFacingRef.current;
    const nextFacing: 'user' | 'environment' = prevFacing === 'user' ? 'environment' : 'user';
    const oldStream = vcallLocalStreamRef.current;
    const oldTrack = oldStream?.getVideoTracks()[0];
    const oldDeviceId = oldTrack?.getSettings?.().deviceId;

    try {
      oldStream?.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
      await new Promise((resolve) => window.setTimeout(resolve, 80));
      const newStream = await acquireSilentVideoStream(nextFacing, oldDeviceId);
      if (activeVideoCallRef.current?.callId !== active.callId) {
        newStream.getTracks().forEach((t) => t.stop());
        return;
      }
      const newTrack = newStream.getVideoTracks()[0];
      if (!newTrack) {
        newStream.getTracks().forEach((t) => t.stop());
        return;
      }
      newTrack.enabled = vcallCameraOnRef.current;
      vcallLocalStreamRef.current = newStream;
      vcallFacingRef.current = nextFacing;
      setLocalVideoStreamState(newStream);

      if (vcallPcRef.current) {
        const sender = vcallPcRef.current.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(newTrack).catch(() => {});
        }
      }
      if (vcallRelayRef.current) {
        vcallRelayRef.current.replaceStream(newStream);
      }

      setVideoCallState((prev) =>
        prev && prev.callId === active.callId ? { ...prev, facingMode: nextFacing } : prev
      );
    } catch {
      // If switching failed, try restoring previous camera cleanly
      try {
        const restored = await acquireSilentVideoStream(prevFacing);
        if (activeVideoCallRef.current?.callId === active.callId) {
          vcallLocalStreamRef.current = restored;
          setLocalVideoStreamState(restored);
          if (vcallPcRef.current) {
            const sender = vcallPcRef.current.getSenders().find((s) => s.track?.kind === 'video');
            const t = restored.getVideoTracks()[0];
            if (sender && t) await sender.replaceTrack(t).catch(() => {});
          }
          if (vcallRelayRef.current) {
            vcallRelayRef.current.replaceStream(restored);
          }
        } else {
          restored.getTracks().forEach((t) => t.stop());
        }
      } catch {
        // Ignore
      }
    }
  };



  const handleClearContactMessages = useCallback(
    (peerId: string, clearBoth?: boolean) => {
      const contact = contactsRef.current.find((c) => c.peerId === peerId);
      const idsToDelete = messagesRef.current
        .filter((m) => m.contactPeerId === peerId)
        .map((m) => m.id);
      for (const msgId of idsToDelete) {
        void deleteAttachmentBlob(msgId);
      }

      // Clear local history and previously queued messages BEFORE enqueueing clear-history
      // so an offline clear-history order is never wiped out and the Double Ratchet stays synced.
      setMessages((prev) => prev.filter((m) => m.contactPeerId !== peerId));
      setOutbox((prev) => {
        const next = prev.filter((item) => {
          const isTarget =
            item.toPeerId === peerId ||
            item.toTargetId === peerId ||
            (Boolean(contact?.theirAliasId) && item.toTargetId === contact?.theirAliasId);
          if (!isTarget) return true;
          return item.kind === 'control';
        });
        outboxRef.current = next;
        return next;
      });
      setContacts((prev) => {
        const next = prev.map((c) =>
          c.peerId === peerId ? { ...c, lastMessageAt: undefined } : c
        );
        contactsRef.current = next;
        return next;
      });

      if (clearBoth && identityRef.current) {
        void withPeerLock(peerId, async () => {
          try {
            const latestContact = contactsRef.current.find((c) => c.peerId === peerId);
            const myId = identityRef.current;
            if (!latestContact || !myId) return;
            const wireBytes = padWirePayload(
              encodeControlWirePayload({
                action: 'clear-history',
                sentAt: Date.now(),
              })
            );
            const effId = latestContact.myLocalIdentity || myId;
            const res = await ratchetEncryptBytes(effId, latestContact, wireBytes);
            updateContactRatchet(latestContact.peerId, res.nextRatchet);
            await deliverRatchetPayload(
              latestContact,
              res.rawPacket,
              res.envelope.id,
              res.envelope.ts,
              false,
              'control'
            );
          } catch (err) {
            console.warn('Falha ao enviar ordem de limpar histórico para par:', err);
          }
        });
      }
    },
    [deliverRatchetPayload, updateContactRatchet, withPeerLock]
  );

  const removeContactLocally = useCallback(
    (peerId: string, revokeSilently: boolean) => {
      const contact = contactsRef.current.find((c) => c.peerId === peerId);


      if (activeVideoCallRef.current?.peerId === peerId) {
        if (!revokeSilently && contact) {
          void sendSealedVideoSignal({
            contact,
            callId: activeVideoCallRef.current.callId,
            signalType: 'vcall:hangup',
          });
        }
        cleanupVideoCall();
      }

      const idsToDelete = messagesRef.current
        .filter((m) => m.contactPeerId === peerId)
        .map((m) => m.id);
      for (const msgId of idsToDelete) {
        void deleteAttachmentBlob(msgId);
      }

      if (revokeSilently) {
        const revokeList = [peerId, contact?.theirAliasId].filter((x): x is string =>
          Boolean(x)
        );
        setRevokedPeers((prev) => {
          const next = Array.from(new Set([...prev, ...revokeList])).slice(-200);
          revokedPeersRef.current = next;
          return next;
        });
      }

      setContacts((prev) => {
        const next = prev.filter((c) => c.peerId !== peerId);
        contactsRef.current = next;
        return next;
      });
      setMessages((prev) => prev.filter((m) => m.contactPeerId !== peerId));
      setOutbox((prev) => {
        const next = prev.filter(
          (item) =>
            item.toPeerId !== peerId &&
            item.toTargetId !== peerId &&
            (!contact?.theirAliasId || item.toTargetId !== contact.theirAliasId)
        );
        outboxRef.current = next;
        return next;
      });
      setOutboxHandshakes((prev) => {
        const next = prev.filter((id) => id !== peerId);
        outboxHandshakesRef.current = next;
        return next;
      });
      setPendingRequests((prev) => prev.filter((p) => p.fromPeerId !== peerId));
      setWatchSessions((prev) => {
        if (!(peerId in prev)) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
      setYoutubeOpenByPeer((prev) => {
        if (!(peerId in prev)) return prev;
        const next = { ...prev };
        delete next[peerId];
        return next;
      });
      setPendingGameInvites((prev) => prev.filter((inv) => inv.peerId !== peerId));
      if (gameSessionRef.current?.mode === 'online' && gameSessionRef.current?.peerId === peerId) {
        setGameSession(null);
      }
      if (selectedPeerIdRef.current === peerId) {
        setSelectedPeerId(null);
      }
      if (safetyModalPeerId === peerId) {
        setSafetyModalPeerId(null);
      }
      setShowChatManageMenu(false);
    },
    [cleanupVideoCall, safetyModalPeerId]
  );

  const handleDeleteContact = useCallback(
    (peerId: string) => {
      removeContactLocally(peerId, false);
    },
    [removeContactLocally]
  );

  const handleSilentUnlinkContact = useCallback(
    (peerId: string) => {
      removeContactLocally(peerId, true);
    },
    [removeContactLocally]
  );

  const handleWipeAll = () => {
    seloSpellEngine.forgetLearnedMemory();
    cleanupVideoCall();
    cleanupAudioRecorder();
    setIsRecordingVideoNote(false);
    void disableBlindPush();
    clearAutoVaultCredentials();
    setAutoVaultCreds(null);
    lastCloudVaultSyncSigRef.current = '';
    wipeAllLocalData();
    outboxRef.current = [];
    outboxHandshakesRef.current = [];
    pendingAliasesRef.current = [];
    revokedPeersRef.current = [];
    setOutbox([]);
    setOutboxHandshakes([]);
    setPendingAliases([]);
    setRevokedPeers([]);
    setBlindPushEnabled(false);
    setBlindPushError('');
    setIdentity(null);
    setContacts([]);
    setMessages([]);
    setGroups([]);
    setGroupMessages([]);
    setSelectedGroupId(null);
    setUnreadByGroup({});
    setSelectedPeerId(null);
    setPendingRequests([]);
    setDirectoryMatches([]);
    setWatchSessions({});
    setYoutubeOpenByPeer({});
    setPinConfig(null);
    setIsAppLocked(false);
    setIsMultiSelectPulseMode(false);
    setSelectedPeerIdsForPulse([]);
    setShowGamesModal(false);
    setGameSession(null);
    setPendingGameInvites([]);
  };

  const handleDuressUnlock = useCallback(async () => {
    seloSpellEngine.forgetLearnedMemory();
    cleanupVideoCall();
    cleanupAudioRecorder();
    setIsRecordingVideoNote(false);
    void disableBlindPush();
    clearAutoVaultCredentials();
    setAutoVaultCreds(null);
    lastCloudVaultSyncSigRef.current = '';
    wipeAllLocalData();
    outboxRef.current = [];
    outboxHandshakesRef.current = [];
    pendingAliasesRef.current = [];
    revokedPeersRef.current = [];
    setOutbox([]);
    setOutboxHandshakes([]);
    setPendingAliases([]);
    setRevokedPeers([]);
    setBlindPushEnabled(false);
    setBlindPushError('');
    setPendingRequests([]);
    setDirectoryMatches([]);
    setWatchSessions({});
    setYoutubeOpenByPeer({});
    setPinConfig(null);
    setIsMultiSelectPulseMode(false);
    setSelectedPeerIdsForPulse([]);
    setShowGamesModal(false);
    setGameSession(null);
    setPendingGameInvites([]);

    // Create a harmless decoy identity and innocuous conversation immediately
    const decoyIdentity = await generateIdentity('Rafael');
    const decoyContactSeed = await generateIdentity('Lucas');
    const safety = await computeSafetyVerification(
      decoyIdentity.publicKeyJwk,
      decoyContactSeed.publicKeyJwk
    );
    const now = Date.now();
    const decoyContact: Contact = {
      peerId: decoyContactSeed.peerId,
      displayName: 'Lucas',
      publicKeyJwk: decoyContactSeed.publicKeyJwk,
      fingerprint: decoyContactSeed.fingerprint,
      safetyDigits: safety.digits,
      safetySymbols: safety.symbols,
      verified: true,
      source: 'local-network',
      addedAt: now - 3600_000 * 18,
      lastMessageAt: now - 3600_000 * 2,
      myAliasId: generateDisposableMailboxId(),
    };
    const decoyMsgs: ChatMessage[] = [
      {
        id: `msg_${crypto.randomUUID().slice(0, 8)}`,
        contactPeerId: decoyContact.peerId,
        direction: 'incoming',
        plaintext: 'Oi, tudo certo para o café amanhã?',
        timestamp: now - 3600_000 * 3,
        transport: 'local-network',
        status: 'received',
      },
      {
        id: `msg_${crypto.randomUUID().slice(0, 8)}`,
        contactPeerId: decoyContact.peerId,
        direction: 'outgoing',
        plaintext: 'Tudo sim! Te aviso quando sair de casa.',
        timestamp: now - 3600_000 * 2,
        transport: 'local-network',
        status: 'delivered',
      },
    ];

    saveIdentity(decoyIdentity);
    saveContacts([decoyContact]);
    saveMessages(decoyMsgs);
    contactsRef.current = [decoyContact];
    messagesRef.current = decoyMsgs;
    setIdentity(decoyIdentity);
    setContacts([decoyContact]);
    setMessages(decoyMsgs);
    setSelectedPeerId(null);
    setActiveView('chats');
    setIsAppLocked(false);
  }, [cleanupAudioRecorder, cleanupVideoCall]);

  if (isAppLocked && pinConfig?.enabled) {
    return (
      <div className="min-h-dvh flex flex-col">
        {videoCallState && videoCallState.status === 'incoming' && (
          <SilentVideoCallPanel
            peerName={videoCallState.peerName}
            status={videoCallState.status}
            durationSec={videoCallDurationSec}
            transportMode={videoCallState.transportMode}
            localStream={localVideoStreamState}
            remoteStream={remoteVideoStreamState}
            isCameraOn={videoCallState.isCameraOn}
            isRemoteCameraOn={videoCallState.isRemoteCameraOn}
            facingMode={videoCallState.facingMode}
            hasRemoteFrame={videoCallState.hasRemoteFrame}
            onRemoteCanvasRef={handleSetRemoteVideoCanvas}
            onAccept={() => {
              setIsAppLocked(false);
              void handleAcceptSilentVideoCall();
            }}
            onReject={handleRejectSilentVideoCall}
            onHangup={handleHangupSilentVideoCall}
            onToggleCamera={handleToggleVideoCamera}
            onSwitchCamera={() => void handleSwitchVideoCamera()}
            compactIncoming
          />
        )}
        <div className="flex-1 min-h-0">
          <PinLockScreen
            onUnlock={() => setIsAppLocked(false)}
            onDuressUnlock={() => void handleDuressUnlock()}
            onEmergencyWipe={handleWipeAll}
          />
        </div>
        {incomingTactileOverlay && (
          <TactileVisualIndicator
            peerName={incomingTactileOverlay.peerName}
            vibratingNow={incomingTactileOverlay.vibratingNow}
            hardwareTriggered={incomingTactileOverlay.hardwareTriggered}
            hasAudio={incomingTactileOverlay.hasAudio}
            photoDataUrl={incomingTactileOverlay.photoDataUrl}
            onDismiss={dismissIncomingTactileOverlay}
          />
        )}
      </div>
    );
  }

  // Onboarding screen when user has no local identity yet
  if (!identity) {
    const nameTakenOnServer =
      onboardingName.trim().length >= 2 &&
      onboardingNameCheck !== null &&
      !onboardingNameCheck.available &&
      !onboardingNameCheck.offline;
    const activeOnboardingValue =
      activeOnboardingField === 'onboardingName'
        ? onboardingName
        : activeOnboardingField === 'onboardingPass'
        ? onboardingPass
        : activeOnboardingField === 'onboardingConfirmPass'
        ? onboardingConfirmPass
        : activeOnboardingField === 'restoreName'
        ? restoreName
        : restorePass;

    return (
      <div className="h-dvh w-full overflow-hidden bg-white dark:bg-slate-900 sm:bg-[#F6F7F9] sm:dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col sm:items-center sm:p-6">
        <div
          className={`w-full max-w-none sm:max-w-md min-h-full sm:min-h-0 flex-1 sm:flex-none sm:my-auto rounded-none sm:rounded-3xl border-0 sm:border sm:border-slate-200 dark:sm:border-slate-800 bg-white dark:bg-slate-900 px-5 sm:p-8 pt-[max(1.25rem,env(safe-area-inset-top))] sm:pt-8 shadow-none sm:shadow-sm flex flex-col justify-start space-y-6 ${
            onboardingKeyboardOpen ? 'pb-6 sm:pb-8' : 'pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-8'
          }`}
        >
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="SeloChat"
              className="h-12 w-12 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-nowrap">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">SeloChat</h1>
                <ProtectionSeal compact />
              </div>
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400 mt-0.5">Mensagens Privadas Anônimas</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => {
                setOnboardingMode('create');
                setRestoreError('');
              }}
              className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                onboardingMode === 'create'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Criar perfil
            </button>
            <button
              type="button"
              onClick={() => {
                setOnboardingMode('restore');
                setRestoreError('');
              }}
              className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                onboardingMode === 'restore'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Já tenho conta
            </button>
          </div>

          {onboardingMode === 'create' ? (
            <>
              <div className="space-y-2">
                <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                  Crie sua identidade criptográfica neste aparelho
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Não pedimos número de telefone ou e-mail. Escolha um nome único e proteja seus contatos com uma senha cifrada.
                </p>
              </div>

              <form onSubmit={handleCreateIdentity} className="space-y-4">
                <div className="space-y-2">
                  <label htmlFor="display-name-input" className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Nome único no Selo
                  </label>
                  <input
                    ref={(el) => {
                      onboardingFieldRefs.current.onboardingName = el;
                    }}
                    id="display-name-input"
                    type="text"
                    required
                    minLength={2}
                    maxLength={32}
                    value={onboardingName}
                    inputMode="none"
                    data-selo-local-kb="true"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-form-type="other"
                    data-lpignore="true"
                    onFocus={(e) => activateOnboardingField('onboardingName', e.currentTarget.selectionEnd)}
                    onClick={(e) => activateOnboardingField('onboardingName', e.currentTarget.selectionEnd)}
                    onSelect={(e) => setOnboardingCursorPos(e.currentTarget.selectionEnd ?? onboardingName.length)}
                    onChange={(e) => {
                      const val = e.target.value.slice(0, 32);
                      setOnboardingName(val);
                      setOnboardingCursorPos(e.target.selectionEnd ?? val.length);
                      setOnboardingError('');
                    }}
                    placeholder="Ex: selo"
                    className={`w-full h-12 rounded-xl border bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:bg-white dark:focus:bg-slate-950 ${
                      nameTakenOnServer || onboardingError
                        ? 'border-red-400 dark:border-red-500 focus:ring-red-500'
                        : onboardingKeyboardOpen && activeOnboardingField === 'onboardingName'
                        ? 'border-teal-600 ring-2 ring-teal-600/30 bg-white dark:bg-slate-950'
                        : 'border-slate-300 dark:border-slate-700 focus:ring-teal-600'
                    }`}
                  />

                  {checkingOnboardingName && onboardingName.trim().length >= 2 && (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Verificando disponibilidade no servidor...
                    </p>
                  )}

                  {!checkingOnboardingName && onboardingError && (
                    <p className="text-sm font-semibold text-red-600 dark:text-red-400">
                      {onboardingError}
                    </p>
                  )}

                  {!checkingOnboardingName &&
                    !onboardingError &&
                    onboardingNameCheck &&
                    onboardingName.trim().length >= 2 && (
                      onboardingNameCheck.available ? (
                        !onboardingNameCheck.offline && (
                          <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                            Nome único disponível no servidor.
                          </p>
                        )
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-red-600 dark:text-red-400">
                          <span className="font-semibold">
                            {onboardingNameCheck.reason || 'Esse nome já está registrado no servidor.'}
                          </span>
                          {onboardingNameCheck.suggestion && (
                            <button
                              type="button"
                              onClick={() => {
                                setOnboardingName(onboardingNameCheck.suggestion || '');
                                setOnboardingError('');
                              }}
                              className="font-bold text-teal-700 dark:text-teal-300 underline cursor-pointer"
                            >
                              Usar {onboardingNameCheck.suggestion}
                            </button>
                          )}
                        </div>
                      )
                    )}
                </div>

                {onboardingBackupEnabled ? (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-4 space-y-3.5">
                    <div className="space-y-1.5">
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                          Cofre automático na nuvem
                        </p>
                        <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                          (Recomendado)
                        </p>
                      </div>
                      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        <button
                          type="button"
                          onClick={() => {
                            setOnboardingBackupEnabled(false);
                            setOnboardingError('');
                          }}
                          className="inline font-semibold text-slate-700 dark:text-slate-200 underline underline-offset-2 decoration-slate-400 hover:text-teal-700 dark:hover:text-teal-400 mr-1.5 cursor-pointer"
                        >
                          Só neste aparelho
                        </button>
                        Mantém seus contatos aceitos conectados mesmo se você desinstalar e reinstalar o app.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="onboarding-pass-input" className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                        Crie uma senha
                      </label>
                      <input
                        ref={(el) => {
                          onboardingFieldRefs.current.onboardingPass = el;
                        }}
                        id="onboarding-pass-input"
                        type="password"
                        value={onboardingPass}
                        inputMode="none"
                    data-selo-local-kb="true"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-form-type="other"
                        data-lpignore="true"
                        onFocus={(e) => activateOnboardingField('onboardingPass', e.currentTarget.selectionEnd)}
                        onClick={(e) => activateOnboardingField('onboardingPass', e.currentTarget.selectionEnd)}
                        onSelect={(e) => setOnboardingCursorPos(e.currentTarget.selectionEnd ?? onboardingPass.length)}
                        onChange={(e) => {
                          setOnboardingPass(e.target.value);
                          setOnboardingCursorPos(e.target.selectionEnd ?? e.target.value.length);
                          setOnboardingError('');
                        }}
                        placeholder="Crie uma senha"
                        required
                        minLength={ZK_MIN_PASSWORD_LENGTH}
                        className={`w-full h-11 rounded-xl border bg-white dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 ${
                          onboardingKeyboardOpen && activeOnboardingField === 'onboardingPass'
                            ? 'border-teal-600 ring-2 ring-teal-600/30'
                            : 'border-slate-300 dark:border-slate-700 focus:ring-teal-600'
                        }`}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="onboarding-confirm-pass-input" className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                        Repita a senha
                      </label>
                      <input
                        ref={(el) => {
                          onboardingFieldRefs.current.onboardingConfirmPass = el;
                        }}
                        id="onboarding-confirm-pass-input"
                        type="password"
                        value={onboardingConfirmPass}
                        inputMode="none"
                    data-selo-local-kb="true"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-form-type="other"
                        data-lpignore="true"
                        onFocus={(e) => activateOnboardingField('onboardingConfirmPass', e.currentTarget.selectionEnd)}
                        onClick={(e) => activateOnboardingField('onboardingConfirmPass', e.currentTarget.selectionEnd)}
                        onSelect={(e) => setOnboardingCursorPos(e.currentTarget.selectionEnd ?? onboardingConfirmPass.length)}
                        onChange={(e) => {
                          setOnboardingConfirmPass(e.target.value);
                          setOnboardingCursorPos(e.target.selectionEnd ?? e.target.value.length);
                          setOnboardingError('');
                        }}
                        placeholder="Repita a senha"
                        required
                        minLength={ZK_MIN_PASSWORD_LENGTH}
                        className={`w-full h-11 rounded-xl border bg-white dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 ${
                          onboardingKeyboardOpen && activeOnboardingField === 'onboardingConfirmPass'
                            ? 'border-teal-600 ring-2 ring-teal-600/30'
                            : 'border-slate-300 dark:border-slate-700 focus:ring-teal-600'
                        }`}
                      />
                      <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                        Mínimo de {ZK_MIN_PASSWORD_LENGTH} caracteres. Só você conhece essa senha.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 px-4 py-3 text-sm">
                    <span className="text-slate-600 dark:text-slate-300">
                      Identidade salva apenas neste aparelho.
                    </span>
                    <button
                      type="button"
                      onClick={() => setOnboardingBackupEnabled(true)}
                      className="font-bold text-teal-700 dark:text-teal-400 hover:underline shrink-0 ml-2 cursor-pointer"
                    >
                      Ativar cofre
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    creatingIdentity ||
                    onboardingName.trim().length < 2 ||
                    nameTakenOnServer ||
                    (onboardingBackupEnabled &&
                      (onboardingPass.length < ZK_MIN_PASSWORD_LENGTH ||
                        onboardingPass !== onboardingConfirmPass))
                  }
                  className="w-full min-h-[48px] rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {creatingIdentity ? 'Registrando nome único...' : 'Criar Identidade Privada'}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="space-y-2">
                <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                  Recupere seu perfil e seus contatos
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Reinstalou o SeloChat? Digite o nome do seu perfil e a senha do seu cofre para reconectar seus contatos na hora.
                </p>
              </div>

              <form onSubmit={handleRestoreFromOnboarding} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="restore-name-input" className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Nome do perfil
                  </label>
                  <input
                    ref={(el) => {
                      onboardingFieldRefs.current.restoreName = el;
                    }}
                    id="restore-name-input"
                    type="text"
                    required
                    value={restoreName}
                    inputMode="none"
                    data-selo-local-kb="true"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-form-type="other"
                    data-lpignore="true"
                    onFocus={(e) => activateOnboardingField('restoreName', e.currentTarget.selectionEnd)}
                    onClick={(e) => activateOnboardingField('restoreName', e.currentTarget.selectionEnd)}
                    onSelect={(e) => setOnboardingCursorPos(e.currentTarget.selectionEnd ?? restoreName.length)}
                    onChange={(e) => {
                      setRestoreName(e.target.value);
                      setOnboardingCursorPos(e.target.selectionEnd ?? e.target.value.length);
                      setRestoreError('');
                    }}
                    placeholder="Digite o nome usado no perfil"
                    className={`w-full h-12 rounded-xl border bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:bg-white dark:focus:bg-slate-950 ${
                      onboardingKeyboardOpen && activeOnboardingField === 'restoreName'
                        ? 'border-teal-600 ring-2 ring-teal-600/30 bg-white dark:bg-slate-950'
                        : 'border-slate-300 dark:border-slate-700 focus:ring-teal-600'
                    }`}
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="restore-pass-input" className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Senha do cofre
                  </label>
                  <input
                    ref={(el) => {
                      onboardingFieldRefs.current.restorePass = el;
                    }}
                    id="restore-pass-input"
                    type="password"
                    required
                    value={restorePass}
                    inputMode="none"
                    data-selo-local-kb="true"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    data-form-type="other"
                    data-lpignore="true"
                    onFocus={(e) => activateOnboardingField('restorePass', e.currentTarget.selectionEnd)}
                    onClick={(e) => activateOnboardingField('restorePass', e.currentTarget.selectionEnd)}
                    onSelect={(e) => setOnboardingCursorPos(e.currentTarget.selectionEnd ?? restorePass.length)}
                    onChange={(e) => {
                      setRestorePass(e.target.value);
                      setOnboardingCursorPos(e.target.selectionEnd ?? e.target.value.length);
                      setRestoreError('');
                    }}
                    placeholder="Digite a senha do cofre"
                    className={`w-full h-12 rounded-xl border bg-slate-50 dark:bg-slate-950 px-3.5 text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:bg-white dark:focus:bg-slate-950 ${
                      onboardingKeyboardOpen && activeOnboardingField === 'restorePass'
                        ? 'border-teal-600 ring-2 ring-teal-600/30 bg-white dark:bg-slate-950'
                        : 'border-slate-300 dark:border-slate-700 focus:ring-teal-600'
                    }`}
                  />
                </div>

                {restoreError && (
                  <p className="text-sm font-semibold text-red-600 dark:text-red-400" role="alert">
                    {restoreError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={restoreBusy || restoreName.trim().length < 2 || !restorePass}
                  className="w-full min-h-[48px] rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {restoreBusy ? 'Abrindo cofre cifrado...' : 'Entrar e Restaurar Contatos'}
                </button>
              </form>

              <div className="flex items-center justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setShowVaultModal(true)}
                  className="min-h-[40px] px-4 rounded-xl border border-teal-500/30 bg-teal-50/70 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <VaultSafeIcon className="w-4 h-4" />
                  <span>Ou restaurar arquivo .selo</span>
                </button>
              </div>
            </>
          )}

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            <p>· Adicione contatos pelo apelido ou pela rede local.</p>
            <p>· Troque pacotes cifrados em texto offline ou converse e ligue com criptografia ponta a ponta.</p>
          </div>

          {!isNativeCapacitorRuntime() && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Smartphone className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    App para Android (APK)
                  </span>
                </div>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                  v{apkLatestInfo?.versionName || SELO_APP_VERSION}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {apkLatestInfo?.sizeBytes
                  ? `Instalador oficial · Versão ${apkLatestInfo.versionName} · ${formatApkSize(apkLatestInfo.sizeBytes)}`
                  : `Versão ${apkLatestInfo?.versionName || SELO_APP_VERSION} · Baixe e instale diretamente no seu celular Android.`}
              </p>
              <a
                href={getApkDownloadHref(apkLatestInfo)}
                target="_blank"
                rel="noopener noreferrer"
                download="Selo.apk"
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-teal-700/25 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold px-4 py-2 transition-colors"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Baixar Selo v{apkLatestInfo?.versionName || SELO_APP_VERSION} (.apk)</span>
              </a>
              {apkLatestInfo && !apkLatestInfo.directDownloadReady && apkLatestInfo.needsRepoPublicOrToken && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  O download direto abrirá os Lançamentos do GitHub enquanto o repositório estiver privado sem token configurado.
                </p>
              )}
            </div>
          )}
        </div>
        </div>

        {onboardingKeyboardOpen && !showVaultModal && !showSettingsModal && (
          <SeloAdvancedKeyboard
            value={activeOnboardingValue}
            cursorPosition={onboardingCursorPos}
            onChange={handleOnboardingKeyboardChange}
            onSubmit={handleOnboardingKeyboardSubmit}
            onClose={handleOnboardingKeyboardClose}
            showSuggestions={false}
            privacyLabel="Teclado Seguro SeloChat · Protegido no aparelho"
          />
        )}

        {showSettingsModal && (
          <SettingsModal
            appearance={appearance}
            onChangeAppearance={setAppearance}
            pinConfig={pinConfig}
            onPinConfigChange={setPinConfig}
            onLockNow={() => {
              seloSpellEngine.forgetLearnedMemory();
              setOnboardingKeyboardOpen(false);
              setIsAppLocked(true);
            }}
            notifPermission={notifPermission}
            blindPushEnabled={blindPushEnabled}
            blindPushSupported={isBlindPushSupported()}
            blindPushBusy={blindPushBusy}
            blindPushError={blindPushError}
            onToggleBlindPush={() => void handleToggleBlindPush()}
            searchable={searchable}
            onToggleSearchable={() => setSearchable((v) => !v)}
            apkLatestInfo={apkLatestInfo}
            installedApkInfo={installedApkInfo}
            otaStatus={otaStatus}
            apkUpdateStatus={apkUpdateStatus}
            checkingUpdates={checkingUpdates}
            onCheckUpdates={() => void handleCheckUpdates()}
            onWipeAllLocalData={handleWipeAll}
            onClose={() => setShowSettingsModal(false)}
          />
        )}

        {showVaultModal && (
          <VaultModal
            identity={identity}
            contacts={contacts}
            messages={messages}
            pinConfig={pinConfig}
            appearance={appearance}
            searchable={searchable}
            onRestoreVault={handleRestoreVault}
            onClose={() => setShowVaultModal(false)}
            initialTab="import"
          />
        )}

        <GlobalSeloKeyboardHost />
      </div>
    );
  }

  const showMobileChatOnly = activeView === 'chats' && (activeContact !== null || activeGroup !== null);
  const lockMobileScreenHeight = !showMobileChatOnly && restingViewportHeight !== null;

  return (
    <div
      style={
        lockMobileScreenHeight
          ? { height: `${restingViewportHeight}px`, minHeight: `${restingViewportHeight}px` }
          : undefined
      }
      className={`${
        lockMobileScreenHeight ? 'overflow-x-hidden' : 'h-dvh overflow-hidden'
      } flex flex-col bg-[#F6F7F9] dark:bg-slate-950 text-slate-900 dark:text-slate-100`}
    >


      {/* Top Bar: Strict 3-zone contract (hidden inside mobile contact chat so Selo / Selo Protegido / Ajustes stay on main profile only) */}
      <header
        className={`${
          showMobileChatOnly ? 'hidden md:flex' : 'flex'
        } sticky top-0 min-h-14 pt-[env(safe-area-inset-top)] shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 lg:px-6 items-center justify-between gap-8 z-30`}
      >
        {/* Zone 1: Wordmark with Protection Seal & Ajustes Menu */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveView('chats');
              setSelectedPeerId(null);
              setSelectedGroupId(null);
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap cursor-pointer hover:opacity-85"
          >
            SeloChat
          </button>
          <ProtectionSeal />
          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            title="Ajustes de aparência, PIN e segurança"
            aria-label="Abrir menu de ajustes"
            className="min-h-[32px] inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/90 px-2.5 sm:px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer whitespace-nowrap shadow-xs"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
            <span>Ajustes</span>
          </button>
        </div>

        {/* Zone 2: 4 single-line text nav links (Desktop) */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium" aria-label="Navegação principal">
          <button
            type="button"
            onClick={() => setActiveView('chats')}
            className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              activeView === 'chats'
                ? 'border-teal-700 dark:border-teal-400 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span>Conversas</span>
            {totalUnreadCount + pendingRequests.length + pendingGroupInvites.length > 0 && (
              <span
                className={`min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold text-white inline-flex items-center justify-center tabular-nums ${
                  pendingRequests.length + pendingGroupInvites.length > 0
                    ? 'bg-red-600'
                    : 'bg-teal-600 dark:bg-teal-500'
                }`}
              >
                {totalUnreadCount + pendingRequests.length + pendingGroupInvites.length > 99
                  ? '99+'
                  : totalUnreadCount + pendingRequests.length + pendingGroupInvites.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowVaultModal(true)}
            className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              showVaultModal
                ? 'border-teal-700 dark:border-teal-400 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <VaultSafeIcon className="w-4 h-4" />
            <span>Cofre</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView('my-key')}
            className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              activeView === 'my-key'
                ? 'border-teal-700 dark:border-teal-400 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <User className="w-4 h-4 shrink-0" />
            <span>Meu Perfil</span>
          </button>
          <button
            type="button"
            onClick={() => setShowGamesModal(true)}
            className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              showGamesModal || gameSession?.status === 'playing'
                ? 'border-teal-700 dark:border-teal-400 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Gamepad2 className="w-4 h-4 shrink-0" />
            <span>Damas Online</span>
            {pendingGameInvites.length > 0 && (
              <span className="min-w-5 h-5 px-1.5 rounded-full bg-amber-500 text-[11px] font-bold text-slate-950 inline-flex items-center justify-center tabular-nums">
                {pendingGameInvites.length}
              </span>
            )}
          </button>
        </nav>
      </header>

      {isNativeCapacitorRuntime() &&
        !updateBannerDismissed &&
        (otaStatus?.status === 'ready' ||
          apkUpdateStatus?.status === 'downloading' ||
          apkUpdateStatus?.status === 'permission_needed' ||
          apkUpdateStatus?.status === 'error' ||
          (apkLatestInfo &&
            apkLatestInfo.directDownloadReady &&
            apkLatestInfo.versionCode > installedApkInfo.versionCode)) && (
          <div className="shrink-0 border-b border-teal-200 dark:border-teal-900/60 bg-teal-50 dark:bg-teal-950/60 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <RefreshCw className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <p className="text-xs sm:text-sm font-medium text-teal-900 dark:text-teal-100 truncate">
                {apkUpdateStatus?.status === 'downloading'
                  ? `Baixando nova versão v${apkLatestInfo?.versionName || ''}... ${apkUpdateStatus.percent ?? 0}%`
                  : apkUpdateStatus?.status === 'permission_needed' || apkUpdateStatus?.status === 'error'
                  ? apkUpdateStatus.error
                  : apkLatestInfo &&
                    apkLatestInfo.directDownloadReady &&
                    apkLatestInfo.versionCode > installedApkInfo.versionCode
                  ? `Nova versão do Selo disponível (v${apkLatestInfo.versionName})`
                  : 'Atualização rápida pronta para aplicar'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {apkLatestInfo &&
              apkLatestInfo.directDownloadReady &&
              apkLatestInfo.versionCode > installedApkInfo.versionCode ? (
                <button
                  type="button"
                  disabled={apkUpdateStatus?.status === 'downloading'}
                  onClick={() =>
                    triggerNativeApkInstall(apkLatestInfo.downloadUrl, apkLatestInfo.sha256)
                  }
                  className="min-h-[34px] rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 px-3 py-1 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                >
                  {apkUpdateStatus?.status === 'downloading' ? 'Baixando...' : 'Atualizar APK'}
                </button>
              ) : otaStatus?.status === 'ready' ? (
                <button
                  type="button"
                  onClick={() => applyReadyOtaUpdateNow()}
                  className="min-h-[34px] rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                >
                  Aplicar agora
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setUpdateBannerDismissed(true)}
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 cursor-pointer"
                aria-label="Dispensar aviso de atualização"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}



      {videoCallState &&
        (videoCallState.status === 'incoming' ||
          activeContact?.peerId !== videoCallState.peerId ||
          (activeView !== 'chats' && !showMobileChatOnly)) && (
          <SilentVideoCallPanel
            peerName={videoCallState.peerName}
            status={videoCallState.status}
            durationSec={videoCallDurationSec}
            transportMode={videoCallState.transportMode}
            localStream={localVideoStreamState}
            remoteStream={remoteVideoStreamState}
            isCameraOn={videoCallState.isCameraOn}
            isRemoteCameraOn={videoCallState.isRemoteCameraOn}
            facingMode={videoCallState.facingMode}
            hasRemoteFrame={videoCallState.hasRemoteFrame}
            onRemoteCanvasRef={handleSetRemoteVideoCanvas}
            onAccept={() => void handleAcceptSilentVideoCall()}
            onReject={handleRejectSilentVideoCall}
            onHangup={handleHangupSilentVideoCall}
            onToggleCamera={handleToggleVideoCamera}
            onSwitchCamera={() => void handleSwitchVideoCamera()}
            compactIncoming
          />
        )}

      {pendingRequests.length + pendingGroupInvites.length > 0 && (activeView !== 'chats' || showMobileChatOnly) && (
        <div className="shrink-0 border-b border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/70 px-3 sm:px-4 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm font-medium text-teal-900 dark:text-teal-100">
            <UserPlus className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span className="truncate">
              {pendingRequests.length + pendingGroupInvites.length === 1
                ? pendingRequests.length === 1
                  ? `Novo convite de ${pendingRequests[0].fromName}`
                  : `Convite para o grupo ${pendingGroupInvites[0].groupName}`
                : `${pendingRequests.length + pendingGroupInvites.length} novos convites aguardando`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveView('chats');
              setSelectedPeerId(null);
              setSelectedGroupId(null);
            }}
            className="min-h-[30px] rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            Ver
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex max-w-[1440px] w-full mx-auto bg-white dark:bg-slate-900 md:border-x md:border-slate-200 dark:md:border-slate-800">
        {/* Left Sidebar: Contacts & Local Presence */}
        <aside
          className={`${
            showMobileChatOnly || activeView !== 'chats' ? 'hidden md:flex' : 'flex'
          } relative w-full md:w-[340px] lg:w-[360px] shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 min-h-0`}
        >
          {/* Identity & Local Status */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="h-9 w-9 rounded-full bg-teal-700 text-white text-xs font-semibold flex items-center justify-center shrink-0 overflow-hidden">
                  {identity.avatarDataUrl && isValidSafeAvatarDataUrl(identity.avatarDataUrl) ? (
                    <img
                      src={identity.avatarDataUrl}
                      alt={identity.displayName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    identity.displayName.slice(0, 2).toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">{identity.displayName}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                    {identity.fingerprint.slice(0, 11)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {pinConfig && (
                  <button
                    type="button"
                    onClick={() => {
                      seloSpellEngine.forgetLearnedMemory();
                      setShowInAppKeyboard(false);
                      setShowSearchKeyboard(false);
                      setIsAppLocked(true);
                    }}
                    title="Bloquear Selo agora"
                    aria-label="Bloquear Selo agora"
                    className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsMultiSelectPulseMode((prev) => {
                      const next = !prev;
                      if (!next) {
                        setSelectedPeerIdsForPulse([]);
                      } else if (selectedPeerId && !selectedPeerIdsForPulse.includes(selectedPeerId)) {
                        setSelectedPeerIdsForPulse([selectedPeerId]);
                      }
                      return next;
                    });
                  }}
                  title={
                    isMultiSelectPulseMode
                      ? 'Desativar seleção de contatos'
                      : 'Marcar contatos para enviar Pulso Tátil'
                  }
                  aria-label="Marcar contatos"
                  className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                    isMultiSelectPulseMode
                      ? 'border-teal-600 bg-teal-700 text-white shadow-xs'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <CheckSquare className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (connectionState !== 'connected') {
                      setComposerError('Conecte-se à Rede Local para enviar um Pulso Tátil.');
                      return;
                    }
                    if (contacts.length === 0) {
                      setComposerError('Adicione contatos antes de enviar um Pulso Tátil.');
                      return;
                    }
                    if (selectedPeerIdsForPulse.length === 0) {
                      if (selectedPeerId) {
                        setSelectedPeerIdsForPulse([selectedPeerId]);
                      } else if (contacts.length > 0) {
                        setSelectedPeerIdsForPulse([contacts[0].peerId]);
                      }
                    }
                    setShowTactileModal(true);
                  }}
                  disabled={connectionState !== 'connected'}
                  title={
                    connectionState !== 'connected'
                      ? 'Conecte-se à Rede Local para enviar Pulso Tátil'
                      : 'Enviar Pulso Tátil (vibração, áudio e foto cifrados)'
                  }
                  aria-label="Enviar Pulso Tátil"
                  className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-teal-500/40 bg-teal-50 dark:bg-teal-950/80 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
                >
                  <Waves className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Network Status Indicator (kept in profile without Oculto/Visível button) */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                {connectionState === 'connected' ? (
                  <Wifi className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                ) : (
                  <WifiOff className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                )}
                <span className="text-xs text-slate-700 dark:text-slate-300 truncate">
                  {connectionState === 'connected'
                    ? appearance.presenceVisible === false
                      ? 'Conectado · Offline para todos'
                      : discoverable
                      ? 'Visível na rede'
                      : 'Rede local conectada'
                    : isNativeCapacitorRuntime() && !isRelayServerAvailable()
                    ? 'APK offline (sem servidor)'
                    : connectionState === 'connecting'
                    ? 'Conectando à rede...'
                    : 'Reconectando à rede...'}
                </span>
              </div>
              {connectionState !== 'connected' &&
                isNativeCapacitorRuntime() &&
                !isRelayServerAvailable() && (
                  <button
                    type="button"
                    onClick={() => setShowSettingsModal(true)}
                    className="min-h-[30px] inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 px-2.5 py-1 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Configurar</span>
                  </button>
                )}
            </div>

            {hasNativeAndroidNotifications() &&
              (!blindPushEnabled || notifPermission !== 'granted') && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200/80 dark:border-teal-800/70 px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Bell className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span className="text-xs font-medium text-teal-900 dark:text-teal-200 truncate">
                      {notifPermission === 'denied'
                        ? 'Notificações bloqueadas no Android'
                        : 'Receber alertas com APK fechado'}
                    </span>
                  </div>
                  {notifPermission !== 'denied' && (
                    <button
                      type="button"
                      onClick={() => void handleToggleBlindPush()}
                      disabled={blindPushBusy}
                      className="min-h-[30px] inline-flex items-center rounded-lg bg-teal-700 hover:bg-teal-800 px-2.5 py-1 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      {blindPushBusy ? 'Ativando...' : 'Ativar'}
                    </button>
                  )}
                </div>
              )}

            {/* Search Trigger (opens full-screen Buscar Chats) */}
            <button
              type="button"
              onClick={() => {
                setIsSearchOpen(true);
                setShowSearchKeyboard(false);
                setSearchCursorPos(searchQuery.length);
              }}
              className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 flex items-center gap-2 text-left text-sm text-slate-400 dark:text-slate-500 hover:bg-slate-100/80 dark:hover:bg-slate-900 transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <span className="truncate flex-1">
                {searchQuery.trim() ? searchQuery : 'Buscar Chats'}
              </span>
            </button>
          </div>

          {/* Pending Group Invites */}
          {pendingGroupInvites.length > 0 && (
            <div className="p-3 bg-teal-50/60 dark:bg-teal-950/40 border-b border-teal-200 dark:border-teal-800 space-y-2">
              <p className="text-xs font-semibold text-teal-900 dark:text-teal-200">
                Convites de Grupo ({pendingGroupInvites.length})
              </p>
              {pendingGroupInvites.map((invite) => (
                <div
                  key={invite.groupId}
                  className="rounded-xl border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 p-3 space-y-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-full bg-teal-700 text-white flex items-center justify-center shrink-0 overflow-hidden">
                      {invite.avatarDataUrl && isValidSafeAvatarDataUrl(invite.avatarDataUrl) ? (
                        <img
                          src={invite.avatarDataUrl}
                          alt={invite.groupName}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Users className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {invite.groupName}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                        Convite de {invite.inviterName} · {invite.memberCount}{' '}
                        {invite.memberCount === 1 ? 'membro' : 'membros'}
                      </p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none px-0.5">
                    <input
                      type="checkbox"
                      checked={Boolean(blockInviteMap[invite.groupId])}
                      onChange={(e) =>
                        setBlockInviteMap((prev) => ({
                          ...prev,
                          [invite.groupId]: e.target.checked,
                        }))
                      }
                      className="w-3.5 h-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-600 cursor-pointer shrink-0"
                    />
                    <span>Bloquear novos convites deste grupo</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleAcceptGroupInvite(invite)}
                      className="flex-1 min-h-[36px] rounded-lg bg-teal-700 text-white text-xs font-medium hover:bg-teal-800 cursor-pointer"
                    >
                      Aceitar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleDeclineGroupInvite(
                          invite,
                          Boolean(blockInviteMap[invite.groupId])
                        )
                      }
                      className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Recusar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Pending Requests from Local Network */}
          {pendingRequests.length > 0 && (
            <div className="p-3 bg-teal-50/60 dark:bg-teal-950/40 border-b border-teal-200 dark:border-teal-800 space-y-2">
              <p className="text-xs font-semibold text-teal-900 dark:text-teal-200">
                Solicitações na Rede Local ({pendingRequests.length})
              </p>
              {pendingRequests.map((req) => (
                <div
                  key={req.fromPeerId}
                  className="rounded-xl border border-teal-200 dark:border-teal-800 bg-white dark:bg-slate-900 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">{req.fromName}</span>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {req.safetySymbols.join(' ')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                    Código: {req.safetyDigits}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAcceptPendingRequest(req)}
                      className="flex-1 min-h-[36px] rounded-lg bg-teal-700 text-white text-xs font-medium hover:bg-teal-800 cursor-pointer"
                    >
                      Aceitar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingRequests((prev) =>
                          prev.filter((p) => p.fromPeerId !== req.fromPeerId)
                        )
                      }
                      className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Recusar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Contact List + Live Directory Results */}
          <div
            className={`flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 ${
              pinConfig?.enabled ? 'pb-20' : 'pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-20'
            }`}
          >
            {isMultiSelectPulseMode && contacts.length > 0 && (
              <div className="px-3.5 py-2 bg-teal-50/90 dark:bg-teal-950/70 border-b border-teal-200/80 dark:border-teal-800/60 flex items-center justify-between text-xs font-medium text-teal-900 dark:text-teal-200">
                <span className="truncate">
                  {selectedPeerIdsForPulse.length} marcado{selectedPeerIdsForPulse.length === 1 ? '' : 's'} para pulso
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedPeerIdsForPulse.length === contacts.length) {
                        setSelectedPeerIdsForPulse([]);
                      } else {
                        setSelectedPeerIdsForPulse(contacts.map((c) => c.peerId));
                      }
                    }}
                    className="text-[11px] font-semibold text-teal-800 dark:text-teal-300 underline hover:opacity-80 cursor-pointer"
                  >
                    {selectedPeerIdsForPulse.length === contacts.length ? 'Desmarcar todos' : 'Marcar todos'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMultiSelectPulseMode(false);
                      setSelectedPeerIdsForPulse([]);
                    }}
                    className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            )}

            {filteredGroups.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border-b border-slate-200/80 dark:border-slate-800">
                {filteredGroups.map((group) => {
                  const isGroupSelected = selectedGroupId === group.id && activeView === 'chats';
                  const gMsgs = groupMessages.filter((m) => m.groupId === group.id);
                  const lastGMsg = gMsgs[gMsgs.length - 1];
                  const gUnread = unreadByGroup[group.id] || 0;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      onClick={() => {
                        setSelectedPeerId(null);
                        setSelectedGroupId(group.id);
                        setShowChatManageMenu(false);
                        setActiveView('chats');
                        setUnreadByGroup((prev) => {
                          if (!prev[group.id]) return prev;
                          const next = { ...prev };
                          delete next[group.id];
                          return next;
                        });
                      }}
                      className={`w-full min-h-[66px] px-4 py-3 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                        isGroupSelected
                          ? 'bg-teal-50/70 dark:bg-teal-950/50'
                          : gUnread > 0
                          ? 'bg-teal-50/35 dark:bg-teal-950/20 hover:bg-teal-50/60 dark:hover:bg-teal-950/35'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="h-11 w-11 rounded-full bg-teal-700 text-white flex items-center justify-center shrink-0 overflow-hidden">
                        {group.avatarDataUrl && isValidSafeAvatarDataUrl(group.avatarDataUrl) ? (
                          <img
                            src={group.avatarDataUrl}
                            alt={group.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Users className="w-5 h-5" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {group.name}
                            </span>
                            {groupLiveState?.groupId === group.id && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" />
                                Ao vivo
                              </span>
                            )}
                            {group.muted && (
                              <BellOff
                                className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0"
                                aria-label="Silenciado"
                              />
                            )}
                          </span>
                          {gUnread > 0 ? (
                            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-teal-700 text-white text-[11px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums">
                              {gUnread}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
                              {group.members.length}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {lastGMsg
                            ? lastGMsg.direction === 'system'
                              ? lastGMsg.text
                              : `${lastGMsg.direction === 'outgoing' ? 'Você' : lastGMsg.senderName}: ${lastGMsg.text}`
                            : `${group.members.length} ${group.members.length === 1 ? 'membro' : 'membros'} · grupo cifrado`}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {filteredContacts.length === 0 &&
            filteredGroups.length === 0 &&
            directoryMatches.length === 0 &&
            !searchingDirectory ? (
              <div className="p-6 text-center space-y-3">
                <div className="mx-auto h-11 w-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center">
                  <FileKey2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {contacts.length === 0 && !searchQuery.trim()
                      ? 'Nenhum contato adicionado'
                      : 'Nenhum resultado'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {contacts.length === 0 && !searchQuery.trim()
                      ? 'Digite o nome da pessoa em Buscar acima para enviar sua chave automaticamente pelo Selo.'
                      : 'Nenhuma pessoa encontrada com esse nome. Confira o apelido digitado.'}
                  </p>
                </div>
                {contacts.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setIsSearchOpen(true)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-teal-800 cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Buscar Contatos</span>
                  </button>
                )}
              </div>
            ) : (
              filteredContacts.map((contact) => {
                const isSelected = selectedPeerId === contact.peerId && activeView === 'chats';
                const isPulseChecked = selectedPeerIdsForPulse.includes(contact.peerId);
                const contactMsgs = messages.filter((m) => m.contactPeerId === contact.peerId);
                const lastMsg = contactMsgs[contactMsgs.length - 1];
                const unreadCount = unreadByPeer[contact.peerId] || 0;
                const isPeerOnline =
                  connectionState === 'connected' &&
                  Boolean(onlinePeers[contact.peerId] || (contact.theirAliasId && onlinePeers[contact.theirAliasId]));
                const previewText = lastMsg
                  ? lastMsg.plaintext.trim() ||
                    (lastMsg.attachment ? lastMsg.attachment.name || 'Arquivo recebido' : '')
                  : '';
                const nowFlashTs = Date.now();
                const hasUnviewedFlash =
                  !isMultiSelectPulseMode &&
                  flashes.some(
                    (f) => f.ownerPeerId === contact.peerId && f.expiresAt > nowFlashTs && !f.viewed
                  );
                const openContactRow = () => {
                  if (isMultiSelectPulseMode) {
                    setSelectedPeerIdsForPulse((prev) =>
                      prev.includes(contact.peerId)
                        ? prev.filter((id) => id !== contact.peerId)
                        : [...prev, contact.peerId]
                    );
                    return;
                  }
                  setSelectedGroupId(null);
                  setSelectedPeerId(contact.peerId);
                  setShowChatManageMenu(false);
                  setActiveView('chats');
                };
                return (
                  <div
                    key={contact.peerId}
                    role="button"
                    tabIndex={0}
                    onClick={openContactRow}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openContactRow();
                      }
                    }}
                    className={`w-full min-h-[68px] px-4 py-3 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50/70 dark:bg-teal-950/50'
                        : isPulseChecked
                        ? 'bg-teal-50/40 dark:bg-teal-950/30'
                        : unreadCount > 0
                        ? 'bg-teal-50/35 dark:bg-teal-950/20 hover:bg-teal-50/60 dark:hover:bg-teal-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {isMultiSelectPulseMode && (
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedPeerIdsForPulse((prev) =>
                            prev.includes(contact.peerId)
                              ? prev.filter((id) => id !== contact.peerId)
                              : [...prev, contact.peerId]
                          );
                        }}
                        className={`h-5 w-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          isPulseChecked
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                        }`}
                      >
                        {isPulseChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>
                    )}
                    <div className="relative shrink-0">
                      {hasUnviewedFlash ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openFlashViewer(contact.peerId);
                          }}
                          title={`Ver Flash de ${contact.displayName}`}
                          aria-label={`Ver Flash de ${contact.displayName}`}
                          className="relative h-10 w-10 rounded-full text-sm font-semibold flex items-center justify-center overflow-hidden ring-2 ring-teal-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900 bg-teal-700 text-white cursor-pointer hover:scale-105 transition-transform"
                        >
                          {contact.avatarDataUrl &&
                          isValidSafeAvatarDataUrl(contact.avatarDataUrl) ? (
                            <img
                              src={contact.avatarDataUrl}
                              alt={contact.displayName}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            contact.displayName.slice(0, 2).toUpperCase()
                          )}
                        </button>
                      ) : (
                        <div
                          className={`h-10 w-10 rounded-full text-sm font-semibold flex items-center justify-center overflow-hidden ${
                            isSelected
                              ? 'bg-teal-700 text-white'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          {contact.avatarDataUrl &&
                          isValidSafeAvatarDataUrl(contact.avatarDataUrl) ? (
                            <img
                              src={contact.avatarDataUrl}
                              alt={contact.displayName}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            contact.displayName.slice(0, 2).toUpperCase()
                          )}
                        </div>
                      )}
                      {hasUnviewedFlash && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openFlashViewer(contact.peerId);
                          }}
                          className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-teal-600 text-white px-1.5 py-[1px] text-[9px] font-bold leading-none tracking-tight border border-white dark:border-slate-900 shadow-xs cursor-pointer"
                        >
                          Flash
                        </button>
                      )}
                      {!hasUnviewedFlash && connectionState === 'connected' && (
                        <span
                          title={isPeerOnline ? 'Online agora' : 'Offline · Recebe ao conectar'}
                          className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900 ${
                            isPeerOnline ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                          }`}
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {contact.displayName}
                          </span>
                          {contact.muted && (
                            <BellOff
                              className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0"
                              aria-label="Notificações silenciadas"
                            />
                          )}
                        </span>
                        <span
                          className={`text-xs tabular-nums shrink-0 ${
                            unreadCount > 0
                              ? 'font-semibold text-teal-700 dark:text-teal-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {lastMsg ? formatTime(lastMsg.timestamp) : formatTime(contact.addedAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        {recordingAudioPeers[contact.peerId] ? (
                          <p className="text-sm font-semibold text-red-600 dark:text-red-400 inline-flex items-center gap-1.5 truncate">
                            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" aria-hidden="true" />
                            <span className="truncate">...gravando áudio</span>
                          </p>
                        ) : typingPeers[contact.peerId] ? (
                          <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5 truncate">
                            <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '0ms' }} />
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '150ms' }} />
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '300ms' }} />
                            </span>
                            <span className="truncate">digitando...</span>
                          </p>
                        ) : (
                          <p
                            className={`text-sm truncate ${
                              unreadCount > 0
                                ? 'font-medium text-slate-900 dark:text-slate-100'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {lastMsg ? (
                              previewText
                            ) : !contact.verified ? (
                              <>
                                <span className="font-semibold text-red-600 dark:text-red-400">
                                  Verificar
                                </span>
                                <span> · {sourceLabel(contact.source)}</span>
                              </>
                            ) : isPeerOnline ? (
                              'Online agora · Pronto para conversar'
                            ) : (
                              <>
                                <span className="font-medium text-teal-700 dark:text-teal-400">
                                  Verificado
                                </span>
                                <span> · {sourceLabel(contact.source)}</span>
                              </>
                            )}
                          </p>
                        )}
                        {unreadCount > 0 && (
                          <span
                            aria-label={`${unreadCount} ${unreadCount === 1 ? 'mensagem não lida' : 'mensagens não lidas'}`}
                            className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-teal-600 dark:bg-teal-500 text-white text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0 shadow-xs"
                          >
                            {unreadCount > 99 ? '99+' : unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0" />
                  </div>
                );
              })
            )}

            {/* Global Name Search Matches inside Selo */}
            {searchQuery.trim().length >= 2 &&
              connectionState === 'connected' &&
              (searchingDirectory || directoryMatches.length > 0) && (
              <div className="p-3 bg-slate-50/80 dark:bg-slate-950/60 space-y-2">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 px-1">
                  {searchingDirectory ? 'Procurando no Selo...' : 'Pessoas encontradas no Selo'}
                </p>
                {directoryMatches.map((peer) => {
                  const isPeerOnline = Boolean(
                    peer.online || (connectionState === 'connected' && onlinePeers[peer.peerId])
                  );
                  return (
                  <div
                    key={peer.peerId}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative shrink-0">
                        <div className="h-9 w-9 rounded-full bg-teal-700 text-white text-xs font-semibold flex items-center justify-center">
                          {peer.displayName.slice(0, 2).toUpperCase()}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-slate-900 ${
                            isPeerOnline ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {peer.displayName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {isPeerOnline ? 'Online agora' : 'Offline · Recebe ao entrar'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleConnectDirectoryPeer(peer)}
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Conectar</span>
                    </button>
                  </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Telegram-style Floating Button to Create Group */}
          <button
            type="button"
            onClick={() => setShowCreateGroupModal(true)}
            title="Criar grupo criptografado"
            aria-label="Criar grupo"
            className="absolute bottom-3.5 right-3.5 z-20 h-11 w-11 rounded-full bg-teal-700 hover:bg-teal-800 active:scale-95 text-white shadow-md shadow-teal-900/20 flex items-center justify-center transition-all cursor-pointer"
          >
            <Users className="w-5 h-5" />
          </button>
        </aside>

        {/* Right Main Content */}
        <main
          className={`${
            !showMobileChatOnly && activeView === 'chats' ? 'hidden md:flex' : 'flex'
          } flex-1 min-w-0 flex-col bg-[#F6F7F9] dark:bg-slate-950 min-h-0`}
        >
          {activeView === 'my-key' && (
            <div className="flex-1 overflow-y-auto p-4 sm:p-8 pb-6 md:pb-8">
              <div className="max-w-2xl mx-auto">
                <MyKeyPanel
                  identity={identity}
                  onUpdateDisplayName={async (newName) => {
                    const reg = await registerUniqueNameOnServer({
                      peerId: identity.peerId,
                      displayName: newName,
                      publicKeyJwk: identity.publicKeyJwk,
                      privateKeyJwk: identity.privateKeyJwk,
                    });
                    if (!reg.ok && !reg.networkUnavailable) {
                      return { ok: false, error: reg.error };
                    }
                    const nextName = reg.ok ? reg.displayName : newName;
                    setIdentity((prev) => (prev ? { ...prev, displayName: nextName } : prev));
                    setComposerError('');
                    return { ok: true };
                  }}
                  onUpdateAvatar={handleUpdateMyAvatar}
                  onCreateDisposableAlias={handleCreateDisposableAlias}
                  onPostFlash={handlePostFlash}
                  onOpenOwnFlashes={() => openFlashViewer(identity.peerId)}
                  ownFlashCount={
                    flashes.filter(
                      (f) => f.ownerPeerId === identity.peerId && f.expiresAt > Date.now()
                    ).length
                  }
                  ownFlashViewsTotal={flashes
                    .filter((f) => f.ownerPeerId === identity.peerId && f.expiresAt > Date.now())
                    .reduce((sum, f) => sum + (f.viewerHashes?.length ?? 0), 0)}
                />
              </div>
            </div>
          )}

          {activeView === 'chats' && activeGroup && (
            <GroupThreadPanel
              group={activeGroup}
              messages={activeGroupMessages}
              contacts={contacts}
              myPeerId={identity.peerId}
              isAppLocked={isAppLocked}
              connectionState={connectionState}
              voiceMask={appearance.voiceMask ?? 'off'}
              uploadProgress={groupUploadProgress}
              errorText={groupComposerError}
              onClearError={() => setGroupComposerError('')}
              onBack={() => setSelectedGroupId(null)}
              onSendMessage={handleSendGroupMessage}
              onSendFile={handleSendGroupFile}
              onConsumeViewOnce={handleConsumeGroupViewOnce}
              onDeleteMessage={handleDeleteGroupMessageForEveryone}
              onAddMembers={handleAddGroupMembers}
              onRemoveMember={handleRemoveGroupMember}
              onRenameGroup={handleRenameGroup}
              onUpdateGroupAvatar={handleUpdateGroupAvatar}
              onClearMessages={handleClearGroupMessages}
              onLeaveGroup={handleLeaveGroup}
              onToggleMute={handleToggleGroupMute}
              liveVideo={groupLiveState}
              liveLocalStream={groupLiveLocalStream}
              liveRemoteStream={groupLiveRemoteStream}
              onLiveRemoteCanvasRef={handleGroupLiveRemoteCanvasRef}
              onStartLiveVideo={handleStartGroupLiveVideo}
              onAcceptLiveVideo={handleAcceptGroupLiveVideo}
              onDismissOrEndLiveVideo={handleDismissOrEndGroupLiveVideo}
              onToggleLiveCamera={handleToggleGroupLiveCamera}
              onSwitchLiveCamera={handleSwitchGroupLiveCamera}
            />
          )}

          {activeView === 'chats' && !activeContact && !activeGroup && (
            <div className="flex-1 overflow-y-auto flex items-center justify-center p-6 sm:p-10">
              <div className="max-w-lg w-full rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
                <div className="space-y-2">
                  <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 text-balance">
                    Conversas Privadas Anônimas
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Selecione um contato ou grupo ao lado, ou crie um novo grupo criptografado para conversar em equipe.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setIsSearchOpen(true)}
                    className="min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer"
                  >
                    <Search className="w-4 h-4" />
                    <span>Buscar Contatos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateGroupModal(true)}
                    className="min-h-[48px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    <Users className="w-4 h-4" />
                    <span>Criar Grupo</span>
                  </button>
                </div>

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>ECDH P-256 · Double Ratchet · AES-256-GCM</span>
                </div>
              </div>
            </div>
          )}

          {activeView === 'chats' && activeContact && (() => {
            const isYoutubeOpen = Boolean(youtubeOpenByPeer[activeContact.peerId]);
            const isActiveOnline = Boolean(
              onlinePeers[activeContact.peerId] ||
                (activeContact.theirAliasId && onlinePeers[activeContact.theirAliasId])
            );
            const activeVoiceMask = appearance.voiceMask ?? 'off';
            const activeMaskOption =
              VOICE_MASK_OPTIONS.find((opt) => opt.id === activeVoiceMask) ?? VOICE_MASK_OPTIONS[0];
            return (
            <div className="flex-1 min-h-0 flex flex-col">
              {/* Conversation Header */}
              <div className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 md:py-3 flex items-center justify-between gap-2 sm:gap-3 relative">
                <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setSelectedPeerId(null)}
                    className="md:hidden min-h-[44px] min-w-[40px] -ml-2 flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                    aria-label="Voltar para contatos"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div className="relative shrink-0">
                    <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-teal-700 text-white text-xs sm:text-sm font-semibold flex items-center justify-center overflow-hidden">
                      {activeContact.avatarDataUrl &&
                      isValidSafeAvatarDataUrl(activeContact.avatarDataUrl) ? (
                        <img
                          src={activeContact.avatarDataUrl}
                          alt={activeContact.displayName}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        activeContact.displayName.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    {connectionState === 'connected' && (
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900 ${
                          isActiveOnline
                            ? 'bg-emerald-500'
                            : 'bg-slate-400 dark:bg-slate-600'
                        }`}
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm sm:text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 min-w-0 leading-tight">
                      <span className="truncate">{activeContact.displayName}</span>
                      {activeContact.muted && (
                        <BellOff
                          className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 dark:text-slate-500 shrink-0"
                          aria-label="Notificações silenciadas"
                        />
                      )}
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate tabular-nums flex items-center gap-1.5 leading-tight mt-0.5">
                      {recordingAudioPeers[activeContact.peerId] ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-red-600 dark:text-red-400 ml-auto">
                          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse shrink-0" aria-hidden="true" />
                          <span>...gravando áudio</span>
                        </span>
                      ) : typingPeers[activeContact.peerId] ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                          <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
                            <span className="w-1 h-1 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '0ms' }} />
                            <span className="w-1 h-1 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '150ms' }} />
                            <span className="w-1 h-1 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '300ms' }} />
                          </span>
                          <span>digitando...</span>
                        </span>
                      ) : connectionState === 'connected' ? (
                        <span
                          className={`font-medium ${
                            isActiveOnline
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {isActiveOnline ? 'Online' : 'Offline'}
                        </span>
                      ) : (
                        <span>Sem conexão</span>
                      )}
                      {!typingPeers[activeContact.peerId] && !recordingAudioPeers[activeContact.peerId] && (
                        <>
                          <span className="hidden sm:inline" aria-hidden="true">·</span>
                          <span className="hidden sm:inline-flex items-center gap-1">
                            {activeContact.verified ? (
                              <span className="font-semibold text-teal-700 dark:text-teal-400">
                                Verificado
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (activeContact.keyChangeBlocked) {
                                    setSafetyModalPeerId(activeContact.peerId);
                                  } else {
                                    handleToggleVerified(activeContact.peerId);
                                  }
                                }}
                                className="font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                                title={
                                  activeContact.keyChangeBlocked
                                    ? 'Chave alterada — toque para revisar código de segurança'
                                    : 'Toque para verificar e liberar as mensagens'
                                }
                              >
                                Verificar
                              </button>
                            )}
                            <span>· {activeContact.safetySymbols.join(' ')}</span>
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (videoCallState) {
                        if (videoCallState.status === 'incoming') {
                          handleRejectSilentVideoCall();
                        } else {
                          handleHangupSilentVideoCall();
                        }
                      } else {
                        void handleStartSilentVideoCall();
                      }
                    }}
                    disabled={!videoCallState && connectionState !== 'connected'}
                    aria-label={
                      videoCallState
                        ? 'Encerrar chamada de vídeo sem áudio'
                        : 'Iniciar chamada de vídeo sem áudio'
                    }
                    title={
                      videoCallState
                        ? 'Encerrar vídeo sem áudio'
                        : connectionState !== 'connected'
                        ? 'Conecte-se à Rede Local para abrir vídeo'
                        : 'Chamada de vídeo sem áudio (fixa no topo do chat)'
                    }
                    className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border px-2.5 py-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      videoCallState
                        ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/50'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-teal-700 dark:text-teal-400 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    {videoCallState ? (
                      <X className="w-4 h-4 text-red-600 dark:text-red-400" />
                    ) : (
                      <Video className="w-4 h-4" />
                    )}
                  </button>


                  <button
                    type="button"
                    onClick={() => setSafetyModalPeerId(activeContact.peerId)}
                    className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border bg-white dark:bg-slate-800 px-2.5 sm:px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap ${
                      activeContact.verified
                        ? 'border-slate-200 dark:border-slate-700 text-teal-700 dark:text-teal-400'
                        : 'border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400'
                    }`}
                  >
                    {activeContact.verified ? (
                      <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400" />
                    )}
                    <span className="hidden xl:inline">
                      {activeContact.verified ? 'Verificado' : 'Verificar'}
                    </span>
                  </button>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowChatManageMenu((v) => !v)}
                      title="Opções do contato"
                      aria-label="Opções do contato"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {showChatManageMenu && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          aria-hidden="true"
                          onClick={() => setShowChatManageMenu(false)}
                        />
                        <div className="absolute right-0 mt-1.5 w-68 max-h-[75dvh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-1.5 z-40 space-y-1">
                          <p className="px-3 pt-1 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            Modo de envio
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setComposerMode('local-network');
                              setShowChatManageMenu(false);
                            }}
                            className={`w-full min-h-[38px] flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer text-left ${
                              composerMode === 'local-network'
                                ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                                : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <Radio className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                              <span className="truncate">Rede Local</span>
                            </span>
                            {composerMode === 'local-network' && (
                              <Check className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setComposerMode('offline-packet');
                              setShowChatManageMenu(false);
                            }}
                            className={`w-full min-h-[38px] flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer text-left ${
                              composerMode === 'offline-packet'
                                ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                                : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <PackageCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                              <span className="truncate">Pacote Offline</span>
                            </span>
                            {composerMode === 'offline-packet' && (
                              <Check className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                            )}
                          </button>

                          <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

                          <button
                            type="button"
                            onClick={handleCycleVoiceMask}
                            title="Camuflagem local de voz (anti-biometria vocal)"
                            className={`w-full min-h-[38px] flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer text-left ${
                              activeVoiceMask !== 'off'
                                ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                                : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <AudioWaveform className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                              <span className="truncate">Camuflar Voz</span>
                            </span>
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                              {activeVoiceMask !== 'off' ? activeMaskOption.shortLabel : 'Off'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setViewOnceDraft((v) => !v)}
                            title="Mídia de Visualização Única: autodestrói após o destinatário abrir ou escutar"
                            className={`w-full min-h-[38px] flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer text-left ${
                              viewOnceDraft
                                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                                : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <Flame
                                className={`w-4 h-4 shrink-0 ${
                                  viewOnceDraft
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-teal-700 dark:text-teal-400'
                                }`}
                              />
                              <span className="truncate">Visualização Única</span>
                            </span>
                            <span
                              className={`text-[11px] font-semibold shrink-0 ${
                                viewOnceDraft
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {viewOnceDraft ? '1x Ativa' : 'Off'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setYoutubeOpenByPeer((prev) => ({
                                ...prev,
                                [activeContact.peerId]: !prev[activeContact.peerId],
                              }));
                              setShowChatManageMenu(false);
                            }}
                            className={`w-full min-h-[38px] flex items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer text-left ${
                              isYoutubeOpen
                                ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                                : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <Tv className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                              <span className="truncate">Assistir YouTube juntos</span>
                            </span>
                            {isYoutubeOpen && (
                              <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                                Aberto
                              </span>
                            )}
                          </button>

                          <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

                          <button
                            type="button"
                            onClick={() => {
                              setShowChatManageMenu(false);
                              setShowDecryptModal(true);
                            }}
                            className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left"
                          >
                            <LockOpen className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                            <span>Decifrar pacote offline</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setShowChatManageMenu(false);
                              handleToggleContactMute(activeContact.peerId);
                            }}
                            className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left"
                          >
                            {activeContact.muted ? (
                              <Bell className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                            ) : (
                              <BellOff className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                            )}
                            <span>
                              {activeContact.muted ? 'Ativar notificações' : 'Silenciar notificações'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setShowChatManageMenu(false);
                              setManageModalState({ peerId: activeContact.peerId, action: 'clear' });
                            }}
                            className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left"
                          >
                            <Eraser className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                            <span>Limpar conversa</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowChatManageMenu(false);
                              setManageModalState({ peerId: activeContact.peerId, action: 'delete' });
                            }}
                            className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors cursor-pointer text-left"
                          >
                            <Trash2 className="w-4 h-4 shrink-0" />
                            <span>Apagar contato da lista</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowChatManageMenu(false);
                              setManageModalState({ peerId: activeContact.peerId, action: 'unlink' });
                            }}
                            className="w-full min-h-[38px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer text-left"
                          >
                            <Unlink className="w-4 h-4 shrink-0" />
                            <span>Desvincular silenciosamente</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {videoCallState &&
                videoCallState.peerId === activeContact.peerId &&
                videoCallState.status !== 'incoming' && (
                  <SilentVideoCallPanel
                    peerName={videoCallState.peerName}
                    status={videoCallState.status}
                    durationSec={videoCallDurationSec}
                    transportMode={videoCallState.transportMode}
                    localStream={localVideoStreamState}
                    remoteStream={remoteVideoStreamState}
                    isCameraOn={videoCallState.isCameraOn}
                    isRemoteCameraOn={videoCallState.isRemoteCameraOn}
                    facingMode={videoCallState.facingMode}
                    hasRemoteFrame={videoCallState.hasRemoteFrame}
                    onRemoteCanvasRef={handleSetRemoteVideoCanvas}
                    onAccept={() => void handleAcceptSilentVideoCall()}
                    onReject={handleRejectSilentVideoCall}
                    onHangup={handleHangupSilentVideoCall}
                    onToggleCamera={handleToggleVideoCamera}
                    onSwitchCamera={() => void handleSwitchVideoCamera()}
                  />
                )}

              {isYoutubeOpen && (
                <YouTubeWatchPanel
                  peerName={activeContact.displayName}
                  relayConnected={connectionState === 'connected'}
                  watchState={watchSessions[activeContact.peerId]}
                  onSendSyncEvent={handleSendYouTubeSync}
                  onClosePanel={() =>
                    setYoutubeOpenByPeer((prev) => ({ ...prev, [activeContact.peerId]: false }))
                  }
                />
              )}

              {/* Message Thread (Anchored at bottom like WhatsApp/Telegram; older messages push upward) */}
              <div className="relative flex-1 min-h-0 flex flex-col">
              <div
                ref={threadScrollContainerRef}
                onTouchStart={() => {
                  isUserInteractingScrollRef.current = true;
                  programmaticScrollLockUntilRef.current = 0;
                }}
                onTouchEnd={() => {
                  isUserInteractingScrollRef.current = false;
                }}
                onTouchCancel={() => {
                  isUserInteractingScrollRef.current = false;
                }}
                onPointerDown={() => {
                  isUserInteractingScrollRef.current = true;
                  programmaticScrollLockUntilRef.current = 0;
                }}
                onPointerUp={() => {
                  isUserInteractingScrollRef.current = false;
                }}
                onPointerCancel={() => {
                  isUserInteractingScrollRef.current = false;
                }}
                onWheel={() => {
                  programmaticScrollLockUntilRef.current = 0;
                }}
                onScroll={(e) => {
                  if (!isUserInteractingScrollRef.current && Date.now() < programmaticScrollLockUntilRef.current) {
                    return;
                  }
                  const el = e.currentTarget;
                  if (
                    !isUserInteractingScrollRef.current &&
                    shouldAutoScrollRef.current &&
                    (el.scrollHeight !== lastLayoutMetricsRef.current.scrollHeight ||
                      el.clientHeight !== lastLayoutMetricsRef.current.clientHeight)
                  ) {
                    lastLayoutMetricsRef.current = {
                      scrollHeight: el.scrollHeight,
                      clientHeight: el.clientHeight,
                    };
                    const targetTop = Math.max(0, el.scrollHeight - el.clientHeight);
                    programmaticScrollLockUntilRef.current = Date.now() + 140;
                    el.scrollTop = targetTop;
                    return;
                  }
                  lastLayoutMetricsRef.current = {
                    scrollHeight: el.scrollHeight,
                    clientHeight: el.clientHeight,
                  };
                  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                  const atBottom = distanceFromBottom <= 64;
                  shouldAutoScrollRef.current = atBottom;
                  if (atBottom) {
                    setIsThreadScrolledUp(false);
                    setNewMessagesBelowCount(0);
                  } else if (distanceFromBottom > 120) {
                    setIsThreadScrolledUp(true);
                  }
                }}
                className="flex-1 min-h-0 selo-chat-scroll px-2 py-2.5 sm:px-4 sm:py-4"
              >
                {activeThread.length === 0 ? (
                  <div className="min-h-full w-full flex flex-col justify-center gap-3">
                  <div className="max-w-md mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 text-center space-y-2">
                    <Lock className="w-5 h-5 text-teal-700 dark:text-teal-400 mx-auto" />
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Canal cifrado pronto com {activeContact.displayName}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Escreva abaixo para enviar mensagens, arquivos ou fotos pela <strong>Rede Local</strong>, fazer chamadas de vídeo sem áudio, assistir <strong>YouTube</strong> juntos ou gerar pacotes cifrados offline.
                    </p>
                  </div>
                  {typingPeers[activeContact.peerId] && (
                    <div
                      className="flex items-center gap-2 px-3 py-2 self-start rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs text-emerald-600 dark:text-emerald-400 select-none"
                      aria-live="polite"
                    >
                      <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '150ms' }} />
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '300ms' }} />
                      </span>
                      <span className="text-xs font-semibold tracking-tight">digitando...</span>
                    </div>
                  )}
                  {recordingAudioPeers[activeContact.peerId] && (
                    <div
                      className="flex items-center gap-2 px-3 py-2 self-end ml-auto rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/60 shadow-xs text-red-600 dark:text-red-400 select-none"
                      role="status"
                      aria-live="polite"
                    >
                      <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" aria-hidden="true" />
                      <span className="text-xs font-semibold tracking-tight">...gravando áudio</span>
                    </div>
                  )}
                  </div>
                ) : (
                  <div ref={threadContentRef} className="min-h-full w-full flex flex-col justify-end gap-2.5">
                  {activeThread.map((msg) => {
                    const isOutgoing = msg.direction === 'outgoing';
                    const attMime = (msg.attachment?.mimeType || '').split(';')[0].trim().toLowerCase();
                    const isRegularAudioBubble =
                      Boolean(msg.attachment) &&
                      SAFE_AUDIO_MIMES.has(attMime) &&
                      !msg.attachment?.viewOnce &&
                      !msg.viewOnce &&
                      !msg.attachment?.isViewed &&
                      !msg.isViewed;
                    const isRegularImageBubble =
                      Boolean(msg.attachment) &&
                      isPreviewableImageMime(attMime) &&
                      !msg.attachment?.viewOnce &&
                      !msg.viewOnce &&
                      !msg.attachment?.isViewed &&
                      !msg.isViewed;
                    const isRegularVideoBubble =
                      Boolean(msg.attachment) &&
                      isSafeVideoAttachment(attMime, msg.attachment?.name) &&
                      !msg.attachment?.viewOnce &&
                      !msg.viewOnce &&
                      !msg.attachment?.isViewed &&
                      !msg.isViewed;
                    const trimmedMsgText = msg.plaintext.trim();
                    const isEncryptedPacketText =
                      trimmedMsgText.startsWith('SELO-SS2:') ||
                      trimmedMsgText.startsWith('SELO-SS1:') ||
                      trimmedMsgText.startsWith('SELO-DR3:') ||
                      trimmedMsgText.startsWith('SELO-MSG-V1:');
                    const isPlainTextMessage =
                      !msg.attachment && !msg.youtubeShare && !isEncryptedPacketText;
                    const isIncomingFullText = !isOutgoing && isPlainTextMessage;
                    const showUnreadDividerHere =
                      unreadDividerByPeer?.peerId === selectedPeerId &&
                      unreadDividerByPeer.firstUnreadId === msg.id;
                    return (
                      <React.Fragment key={msg.id}>
                        {showUnreadDividerHere && (
                          <div
                            ref={unreadDividerRef}
                            className="w-full my-1.5 flex items-center gap-2.5 select-none"
                            aria-label="Novas mensagens"
                          >
                            <div className="flex-1 h-px bg-teal-600/35 dark:bg-teal-400/35" />
                            <span className="px-3 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/80 border border-teal-200 dark:border-teal-800/80 text-[11px] font-semibold text-teal-800 dark:text-teal-300 tracking-wide">
                              {unreadDividerByPeer.count === 1
                                ? '1 nova mensagem'
                                : `${unreadDividerByPeer.count} novas mensagens`}
                            </span>
                            <div className="flex-1 h-px bg-teal-600/35 dark:bg-teal-400/35" />
                          </div>
                        )}
                        <div
                          id={`cmsg-${msg.id}`}
                          className={`w-full flex flex-col rounded-xl transition-colors duration-300 ${
                            isOutgoing ? 'items-end' : 'items-start'
                          } ${
                            highlightedChatMsgId === msg.id
                              ? 'bg-teal-500/15 dark:bg-teal-400/15 ring-2 ring-teal-500/40 px-1 py-0.5'
                              : ''
                          }`}
                        >
                        <div
                          className={
                            isRegularAudioBubble || isRegularImageBubble || isRegularVideoBubble
                              ? 'max-w-[94%] sm:max-w-[82%] selo-protected-chat'
                              : isIncomingFullText
                              ? 'w-fit max-w-[85%] sm:max-w-[78%] px-0.5 py-0.5 text-[17px] leading-[1.35] whitespace-pre-wrap break-words text-[#1f1f1f] dark:text-[#e3e3e3] selo-protected-chat'
                              : `w-fit max-w-[85%] sm:max-w-[78%] rounded-2xl px-2.5 py-1.5 text-[17px] leading-[1.35] whitespace-pre-wrap break-words selo-protected-chat ${
                                  isOutgoing
                                    ? 'bg-teal-700 text-slate-50 rounded-br-sm'
                                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[#1f1f1f] dark:text-[#e3e3e3] rounded-bl-sm'
                                }`
                          }
                        >
                          {msg.replyTo && (
                            <button
                              type="button"
                              onClick={() => {
                                const targetEl = document.getElementById(`cmsg-${msg.replyTo!.id}`);
                                if (!targetEl) return;
                                targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                setHighlightedChatMsgId(msg.replyTo!.id);
                                window.setTimeout(() => {
                                  setHighlightedChatMsgId((cur) =>
                                    cur === msg.replyTo!.id ? null : cur
                                  );
                                }, 1400);
                              }}
                              className={`mb-1.5 w-full text-left rounded-lg border-l-2 px-2.5 py-1.5 transition-colors cursor-pointer ${
                                isOutgoing
                                  ? 'border-teal-200 bg-white/15 hover:bg-white/25 text-white'
                                  : 'border-teal-600 dark:border-teal-400 bg-slate-100 dark:bg-slate-800/90 hover:bg-slate-200/80 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100'
                              }`}
                            >
                              <span
                                className={`block text-[11px] font-semibold truncate ${
                                  isOutgoing ? 'text-teal-100' : 'text-teal-700 dark:text-teal-400'
                                }`}
                              >
                                {msg.replyTo.senderName}
                              </span>
                              <span
                                className={`block text-xs line-clamp-2 break-words ${
                                  isOutgoing ? 'text-white/90' : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {msg.replyTo.text}
                              </span>
                            </button>
                          )}
                          {msg.attachment ? (
                            <AttachmentBubble
                              message={msg}
                              isOutgoing={isOutgoing}
                              onConsumeViewOnce={handleConsumeViewOnce}
                              onMediaLoaded={handleThreadMediaLoaded}
                            />
                          ) : msg.youtubeShare ? (
                            <div className="space-y-2 min-w-[210px]">
                              <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
                                <img
                                  src={`https://i.ytimg.com/vi/${msg.youtubeShare.videoId}/mqdefault.jpg`}
                                  alt={msg.youtubeShare.title || 'Vídeo do YouTube'}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/25">
                                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-slate-900 shadow-xs">
                                    <Play className="w-4 h-4 fill-current ml-0.5" />
                                  </span>
                                </div>
                              </div>
                              <p className="text-sm font-semibold leading-snug">
                                {msg.youtubeShare.title || 'Vídeo do YouTube compartilhado'}
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!activeContact) return;
                                  setYoutubeOpenByPeer((prev) => ({
                                    ...prev,
                                    [activeContact.peerId]: true,
                                  }));
                                  void handleSendYouTubeSync({
                                    action: 'load',
                                    videoId: msg.youtubeShare!.videoId,
                                    title: msg.youtubeShare!.title,
                                    time: 0,
                                    sentAt: Date.now(),
                                  });
                                }}
                                className={`min-h-[40px] w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer ${
                                  isOutgoing
                                    ? 'bg-white/15 text-white hover:bg-white/25'
                                    : 'bg-teal-700 text-white hover:bg-teal-800'
                                }`}
                              >
                                <Tv className="w-4 h-4" />
                                <span>Abrir e assistir juntos</span>
                              </button>
                            </div>
                          ) : isEncryptedPacketText ? (
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2 font-medium text-[16px]">
                                <Lock
                                  className={`w-4 h-4 shrink-0 ${
                                    isOutgoing ? 'text-teal-200' : 'text-teal-700 dark:text-teal-400'
                                  }`}
                                />
                                <span>Mensagem Cifrada</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  void copyTextToClipboard(trimmedMsgText).then((ok) => {
                                    if (!ok) return;
                                    setCopiedMsgId(msg.id);
                                    window.setTimeout(() => {
                                      setCopiedMsgId((cur) => (cur === msg.id ? null : cur));
                                    }, 2000);
                                  });
                                }}
                                className={`shrink-0 p-1.5 rounded-lg transition-colors cursor-pointer ${
                                  isOutgoing
                                    ? 'text-white/90 hover:text-white bg-white/15 hover:bg-white/25'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                                }`}
                                title="Copiar código cifrado"
                                aria-label="Copiar código cifrado"
                              >
                                {copiedMsgId === msg.id ? (
                                  <Check className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5 shrink-0" />
                                )}
                              </button>
                            </div>
                          ) : (
                            <span className="block break-words select-text">{msg.plaintext}</span>
                          )}
                        </div>

                        <div
                          className={`mt-1 flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 tabular-nums px-0.5 ${
                            isIncomingFullText ? 'w-full justify-between' : ''
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span>{formatTime(msg.timestamp)}</span>
                            {msg.transport === 'local-network' && (
                              <span
                                className="inline-flex items-center"
                                title={
                                  msg.status === 'read'
                                    ? 'Visualizada'
                                    : msg.status === 'delivered'
                                    ? 'Entregue'
                                    : msg.status === 'received'
                                    ? 'Recebida'
                                    : 'Enviando / Na fila'
                                }
                              >
                                {msg.status === 'read' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
                                ) : msg.status === 'delivered' || msg.status === 'received' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                                ) : (
                                  <Check className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                                )}
                              </span>
                            )}
                            {isOutgoing && msg.transport === 'local-network' ? (
                              <>
                                <span aria-hidden="true">·</span>
                                {confirmDeleteMsgId === msg.id ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void handleDeleteChatMessageForEveryone(
                                          activeContact.peerId,
                                          msg.id
                                        );
                                      }}
                                      className="text-[11px] font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                                    >
                                      Confirmar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteMsgId(null)}
                                      className="text-[11px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                                    >
                                      Cancelar
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteMsgId(msg.id)}
                                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 transition-colors cursor-pointer"
                                    title="Apagar mensagem para todos"
                                    aria-label="Apagar mensagem para todos"
                                  >
                                    <span>Apagar</span>
                                  </button>
                                )}
                              </>
                            ) : msg.status !== 'read' ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {msg.transport === 'offline-packet'
                                    ? 'Pacote offline'
                                    : msg.status === 'delivered'
                                    ? 'Entregue'
                                    : msg.status === 'queued'
                                    ? outbox.some((o) => o.id === msg.id)
                                      ? 'Aguardando sua conexão'
                                      : 'Na caixa cifrada · Entrega ao conectar'
                                    : msg.status === 'peer_offline'
                                    ? 'Destinatário offline na rede'
                                    : msg.status === 'received'
                                    ? 'Recebida'
                                    : 'Enviando...'}
                                </span>
                              </>
                            ) : null}
                            {msg.ratchetStep !== undefined && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Chave #{msg.ratchetStep}</span>
                              </>
                            )}

                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const snippet = msg.attachment
                                  ? msg.attachment.mimeType?.toLowerCase().startsWith('audio/')
                                    ? 'Mensagem de áudio'
                                    : isPreviewableImageMime(msg.attachment.mimeType || '')
                                    ? 'Foto'
                                    : isSafeVideoAttachment(msg.attachment.mimeType || '', msg.attachment.name)
                                    ? msg.attachment.isVideoNote
                                      ? 'Vídeo rápido'
                                      : 'Vídeo'
                                    : msg.attachment.name || 'Arquivo'
                                  : isEncryptedPacketText
                                  ? 'Mensagem Cifrada'
                                  : msg.plaintext.slice(0, 140);
                                setChatReplyTarget({
                                  id: msg.id,
                                  senderName: isOutgoing ? 'Você' : activeContact.displayName,
                                  text: snippet || 'Mensagem',
                                  isOutgoing,
                                });
                                setShowInAppKeyboard(true);
                                window.requestAnimationFrame(() => composerTextareaRef.current?.focus());
                              }}
                              className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-slate-400 hover:text-teal-700 dark:text-slate-500 dark:hover:text-teal-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                              title="Responder mensagem"
                              aria-label="Responder mensagem"
                            >
                              <Reply className="w-3.5 h-3.5 shrink-0" />
                              <span className="text-[11px] font-medium">Responder</span>
                            </button>
                            {isPlainTextMessage && msg.plaintext.trim() && (
                              <button
                                type="button"
                                onClick={() => {
                                  void copyTextToClipboard(msg.plaintext).then((ok) => {
                                    if (!ok) return;
                                    setCopiedMsgId(msg.id);
                                    window.setTimeout(() => {
                                      setCopiedMsgId((cur) => (cur === msg.id ? null : cur));
                                    }, 2000);
                                  });
                                }}
                                className="shrink-0 inline-flex items-center justify-center p-1 rounded-md text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                title="Copiar mensagem"
                                aria-label="Copiar mensagem"
                              >
                                {copiedMsgId === msg.id ? (
                                  <Check className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" />
                                ) : (
                                  <Copy className="w-3 h-3 shrink-0" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                        </div>
                      </React.Fragment>
                    );
                  })}
                  {typingPeers[activeContact.peerId] && (
                    <div
                      className="flex items-center gap-2 px-3 py-2 self-start rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs text-emerald-600 dark:text-emerald-400 select-none"
                      aria-live="polite"
                    >
                      <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '150ms' }} />
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '300ms' }} />
                      </span>
                      <span className="text-xs font-semibold tracking-tight">digitando...</span>
                    </div>
                  )}
                  {recordingAudioPeers[activeContact.peerId] && (
                    <div
                      className="flex items-center gap-2 px-3 py-2 self-end ml-auto rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/60 shadow-xs text-red-600 dark:text-red-400 select-none"
                      role="status"
                      aria-live="polite"
                    >
                      <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" aria-hidden="true" />
                      <span className="text-xs font-semibold tracking-tight">...gravando áudio</span>
                    </div>
                  )}
                  <div ref={threadEndRef} className="h-px shrink-0" aria-hidden="true" />
                  </div>
                )}
              </div>

              {isThreadScrolledUp && activeThread.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    shouldAutoScrollRef.current = true;
                    setIsThreadScrolledUp(false);
                    setNewMessagesBelowCount(0);
                    pinThreadToBottomNow(true);
                  }}
                  aria-label={
                    newMessagesBelowCount > 0
                      ? `Ir para ${newMessagesBelowCount} nova(s) mensagem(ns)`
                      : 'Ir para o fim da conversa'
                  }
                  className="absolute right-3 bottom-3 sm:right-5 sm:bottom-4 z-20 inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-800/95 backdrop-blur-xs shadow-lg px-2.5 py-2 text-slate-700 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 active:scale-95 transition-all cursor-pointer"
                >
                  {newMessagesBelowCount > 0 && (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-teal-700 text-white text-[11px] font-bold tabular-nums inline-flex items-center justify-center">
                      {newMessagesBelowCount > 99 ? '99+' : newMessagesBelowCount}
                    </span>
                  )}
                  <ChevronDown className="w-5 h-5" />
                </button>
              )}
              </div>

              {/* Message & Audio Composer (Always pinned at bottom below thread) */}
              <div
                className={`shrink-0 w-full max-w-full min-w-0 overflow-hidden bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 ${
                  showInAppKeyboard
                    ? isYoutubeOpen
                      ? 'p-2.5 sm:p-3 space-y-2'
                      : 'p-2.5 sm:p-3.5 space-y-2'
                    : isYoutubeOpen
                    ? 'p-2.5 sm:p-3.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] sm:pb-[calc(0.875rem+env(safe-area-inset-bottom))] space-y-2'
                    : 'p-3 sm:p-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-2'
                }`}
              >
                <input
                  ref={fileAttachInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleSendFileAttachment(f);
                    e.target.value = '';
                  }}
                />

                {uploadProgress && (
                  <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 px-3 py-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-teal-900 dark:text-teal-200">
                      <span className="truncate">
                        {uploadProgress.phase === 'encrypting'
                          ? `Cifrando ${uploadProgress.name}...`
                          : `Enviando cifrado: ${uploadProgress.name}`}
                      </span>
                      <span className="tabular-nums shrink-0 font-semibold">
                        {uploadProgress.phase === 'encrypting'
                          ? '...'
                          : `${uploadProgress.percent}%`}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-teal-200/70 dark:bg-teal-900 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-600 dark:bg-emerald-400 transition-all duration-150"
                        style={{
                          width: `${uploadProgress.phase === 'encrypting' ? 12 : Math.max(8, uploadProgress.percent)}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {composerError && (
                  <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
                    {composerError}
                  </p>
                )}

                {!activeContact.verified ? (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-3.5 py-2.5">
                    <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm text-red-800 dark:text-red-200">
                      <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                      <span className="leading-snug">
                        {activeContact.keyChangeBlocked
                          ? 'A chave deste contato mudou. Revise antes de voltar a enviar mensagens.'
                          : 'Mensagens bloqueadas até confirmar este contato.'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeContact.keyChangeBlocked) {
                          setSafetyModalPeerId(activeContact.peerId);
                        } else {
                          handleToggleVerified(activeContact.peerId);
                        }
                        setComposerError('');
                      }}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{activeContact.keyChangeBlocked ? 'Revisar Chave' : 'Verificar'}</span>
                    </button>
                  </div>
                ) : isRecordingAudio ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 px-3.5 py-2">
                    <div className="flex items-center gap-2.5 text-sm font-medium text-red-700 dark:text-red-300">
                      <span className="h-2.5 w-2.5 rounded-full bg-red-600 shrink-0" />
                      <span>{viewOnceDraft ? 'Gravando áudio (1x Única)' : 'Gravando áudio'}</span>
                      <span className="font-mono tabular-nums text-xs text-red-800 dark:text-red-200">
                        {formatDuration(recordingSeconds)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCancelRecordingAudio}
                        className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <X className="w-4 h-4" />
                        <span>Cancelar</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleStopAndSendAudio}
                        className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>Enviar Áudio</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col w-full max-w-full min-w-0 gap-1.5">
                    {chatReplyTarget && (
                      <div className="flex items-center justify-between gap-2 rounded-xl border-l-4 border-teal-600 bg-teal-50/70 dark:bg-teal-950/50 border border-teal-200/70 dark:border-teal-800/60 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-semibold text-teal-800 dark:text-teal-300 truncate flex items-center gap-1">
                            <Reply className="w-3 h-3 shrink-0" />
                            <span>Respondendo a {chatReplyTarget.senderName}</span>
                          </p>
                          <p className="text-xs text-slate-700 dark:text-slate-300 truncate">
                            {chatReplyTarget.text}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setChatReplyTarget(null)}
                          aria-label="Cancelar resposta"
                          className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                    <form onSubmit={handleSendMessage} className="flex items-end gap-[8px] w-full max-w-full min-w-0">
                      <div className="flex-1 min-w-0 min-h-[48px] flex items-end rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus-within:ring-2 focus-within:ring-teal-600 focus-within:bg-white dark:focus-within:bg-slate-950 overflow-hidden">
                        <textarea
                          ref={composerTextareaRef}
                          rows={1}
                          cols={1}
                          value={draftText}
                          inputMode="none"
                          data-selo-local-kb="true"
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          data-form-type="other"
                          data-lpignore="true"
                          onFocus={() => {
                            const pos = composerTextareaRef.current?.selectionEnd ?? draftText.length;
                            setKeyboardCursorPos(pos);
                            setShowInAppKeyboard(true);
                          }}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            const nextPos = e.target.selectionEnd ?? nextVal.length;
                            setDraftText(nextVal);
                            setKeyboardCursorPos(nextPos);
                            if (composerError) setComposerError('');
                            if (composerMode === 'local-network' && activeContact) {
                              notifyTypingActivity(activeContact.peerId, nextVal.trim().length > 0);
                            }
                          }}
                          onKeyUp={(e) => {
                            const pos = (e.target as HTMLTextAreaElement).selectionEnd ?? draftText.length;
                            setKeyboardCursorPos(pos);
                          }}
                          onSelect={(e) => {
                            const pos = (e.target as HTMLTextAreaElement).selectionEnd ?? draftText.length;
                            setKeyboardCursorPos(pos);
                          }}
                          onClick={(e) => {
                            const pos = (e.target as HTMLTextAreaElement).selectionEnd ?? draftText.length;
                            setKeyboardCursorPos(pos);
                            setShowInAppKeyboard(true);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              void handleSendMessage(e);
                            }
                          }}
                          placeholder={
                            composerMode === 'local-network'
                              ? isYoutubeOpen
                                ? `Conversar com ${activeContact.displayName}...`
                                : viewOnceDraft
                                ? 'Mensagem cifrada (1x ativa)'
                                : 'Mensagem cifrada'
                              : 'Pacote offline: escreva para cifrar em texto...'
                          }
                          className="flex-1 min-w-0 w-full min-h-[46px] max-h-32 overflow-y-auto bg-transparent leading-[1.35] pl-3.5 pr-1 py-2.5 text-[16px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none"
                        />
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() => {
                            fileAttachInputRef.current?.click();
                          }}
                          title="Enviar arquivo ou foto"
                          aria-label="Enviar arquivo ou foto"
                          className="h-[46px] w-[40px] flex-none inline-flex items-center justify-center leading-none rounded-r-xl text-teal-700 dark:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer disabled:opacity-45"
                        >
                          <Paperclip className="w-[20px] h-[20px] shrink-0 text-teal-700 dark:text-teal-400 -rotate-45" />
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={connectionState !== 'connected' || sending}
                        onClick={() => {
                          if (!activeContact.verified) {
                            setComposerError('Toque em "Verificar" para liberar o envio de vídeos.');
                            return;
                          }
                          if (composerMode !== 'local-network' || connectionState !== 'connected') {
                            setComposerError('Conecte-se à Rede Local para gravar vídeo.');
                            return;
                          }
                          setComposerError('');
                          setShowInAppKeyboard(false);
                          setIsRecordingVideoNote(true);
                        }}
                        title="Gravar vídeo"
                        aria-label="Gravar vídeo"
                        className="h-[48px] w-[48px] flex-none inline-flex items-center justify-center leading-none rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-45"
                      >
                        <Camera className="w-[20px] h-[20px] shrink-0 text-teal-700 dark:text-teal-400" />
                      </button>
                    {draftText.trim().length > 0 ? (
                      <button
                        type="submit"
                        disabled={sending}
                        aria-label={composerMode === 'local-network' ? 'Enviar mensagem' : 'Cifrar pacote'}
                        title={composerMode === 'local-network' ? 'Enviar' : 'Cifrar'}
                        className="h-[48px] w-[48px] flex-none inline-flex items-center justify-center leading-none rounded-xl bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        {composerMode === 'local-network' ? (
                          <Send className="w-[20px] h-[20px] shrink-0" />
                        ) : (
                          <PackageCheck className="w-[20px] h-[20px] shrink-0" />
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => {
                          if (composerMode !== 'local-network' || connectionState !== 'connected') {
                            setComposerError(
                              'Conecte-se à Rede Local e selecione Rede Local nos 3 pontos para gravar áudio.'
                            );
                            return;
                          }
                          void handleStartRecordingAudio();
                        }}
                        aria-label="Gravar mensagem de áudio"
                        title="Gravar áudio"
                        className={`h-[48px] w-[48px] flex-none inline-flex items-center justify-center leading-none rounded-xl transition-colors cursor-pointer disabled:opacity-45 ${
                          composerMode === 'local-network' && connectionState === 'connected'
                            ? 'bg-teal-700 text-white hover:bg-teal-800'
                            : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-teal-700 dark:text-teal-400 opacity-50'
                        }`}
                      >
                        <Mic className="w-[20px] h-[20px] shrink-0" />
                      </button>
                    )}
                  </form>
                </div>
              )}
              </div>

              {/* Teclado Seguro SeloChat Avançado (Modelo Branco, 100% Privado em RAM) */}
              {showInAppKeyboard && (
                <SeloAdvancedKeyboard
                  value={draftText}
                  cursorPosition={keyboardCursorPos}
                  onChange={handleInAppKeyboardChange}
                  onSubmit={handleInAppKeyboardSubmit}
                  onClose={handleInAppKeyboardClose}
                />
              )}

              {/* Gravador de Vídeo Circular em Alta Qualidade */}
              {isRecordingVideoNote && activeContact && (
                <FullscreenVideoRecorder
                  peerName={activeContact.displayName}
                  viewOnce={viewOnceDraft}
                  onCancel={() => setIsRecordingVideoNote(false)}
                  onSend={async (videoFile) => {
                    const ok = await handleSendFileAttachment(videoFile, undefined, true);
                    if (ok) {
                      setIsRecordingVideoNote(false);
                    }
                    return ok;
                  }}
                />
              )}
            </div>
            );
          })()}
        </main>
      </div>

      {/* Mobile Bottom Tab Navigation (stays anchored at bottom across Conversas, Adicionar, Minha Chave, and Decifrar; hidden inside active chat and full-screen search) */}
      {!showMobileChatOnly && !isSearchOpen && (
      <nav
        className="md:hidden shrink-0 h-[calc(4.15rem+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] px-1.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 gap-1 items-center z-40"
        aria-label="Navegação móvel"
      >
        <button
          type="button"
          onClick={() => setActiveView('chats')}
          className={`relative min-h-[48px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
            activeView === 'chats'
              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400 font-medium'
          }`}
        >
          <span className="relative inline-flex">
            <MessageSquareLock className="w-5 h-5" strokeWidth={activeView === 'chats' ? 2.4 : 2} />
            {totalUnreadCount + pendingRequests.length + pendingGroupInvites.length > 0 && (
              <span
                className={`absolute -top-1 -right-2 h-4 min-w-4 px-1 rounded-full text-[10px] font-bold text-white flex items-center justify-center tabular-nums ${
                  pendingRequests.length + pendingGroupInvites.length > 0
                    ? 'bg-red-600'
                    : 'bg-emerald-600 dark:bg-emerald-500'
                }`}
              >
                {totalUnreadCount + pendingRequests.length + pendingGroupInvites.length > 99
                  ? '99+'
                  : totalUnreadCount + pendingRequests.length + pendingGroupInvites.length}
              </span>
            )}
          </span>
          <span className="text-[10.5px] leading-tight whitespace-nowrap truncate max-w-full">
            Conversas
          </span>
        </button>
        <button
          type="button"
          onClick={() => setShowVaultModal(true)}
          className={`min-h-[48px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
            showVaultModal
              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400 font-medium'
          }`}
        >
          <VaultSafeIcon className="w-5 h-5" />
          <span className="text-[10.5px] leading-tight whitespace-nowrap truncate max-w-full">
            Cofre
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveView('my-key')}
          className={`min-h-[48px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
            activeView === 'my-key'
              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400 font-medium'
          }`}
        >
          <User className="w-5 h-5" strokeWidth={activeView === 'my-key' ? 2.4 : 2} />
          <span className="text-[10.5px] leading-tight whitespace-nowrap truncate max-w-full">
            Meu Perfil
          </span>
        </button>
        <button
          type="button"
          onClick={() => setShowGamesModal(true)}
          className={`relative min-h-[48px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
            showGamesModal || gameSession?.status === 'playing'
              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
              : pendingGameInvites.length > 0
              ? 'text-amber-600 dark:text-amber-400 font-semibold'
              : 'text-slate-500 dark:text-slate-400 font-medium'
          }`}
        >
          <span className="relative inline-flex">
            <Gamepad2
              className="w-5 h-5"
              strokeWidth={showGamesModal || gameSession?.status === 'playing' ? 2.4 : 2}
            />
            {pendingGameInvites.length > 0 && (
              <span className="absolute -top-1 -right-2 h-4 min-w-4 px-1 rounded-full bg-amber-500 text-[10px] font-bold text-slate-950 flex items-center justify-center tabular-nums">
                {pendingGameInvites.length}
              </span>
            )}
          </span>
          <span className="text-[10.5px] leading-tight whitespace-nowrap truncate max-w-full">
            Damas Online
          </span>
        </button>
      </nav>
      )}

      {/* Full-Screen Buscar Chats Overlay */}
      {isSearchOpen && (
        <div
          className={`fixed inset-0 z-50 bg-white dark:bg-slate-950 flex flex-col pt-[env(safe-area-inset-top)] ${
            showSearchKeyboard ? '' : 'pb-[env(safe-area-inset-bottom)]'
          }`}
        >
          <div className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 pt-2 pb-2.5 space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsSearchOpen(false);
                  setShowSearchKeyboard(false);
                  setSearchQuery('');
                  setSearchCursorPos(0);
                }}
                className="min-h-[38px] min-w-[38px] -ml-1 flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Voltar"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex-1 min-w-0 truncate">
                Buscar Chats
              </h2>
              <button
                type="button"
                onClick={clearSearchHistory}
                disabled={searchHistory.length === 0 && !searchQuery.trim()}
                title="Apagar histórico de pesquisa"
                aria-label="Apagar histórico de pesquisa"
                className="min-h-[38px] min-w-[38px] -mr-1 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 flex items-center min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  inputMode="none"
                  data-selo-local-kb="true"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-form-type="other"
                  data-lpignore="true"
                  onFocus={(e) => {
                    const pos = e.currentTarget.selectionEnd ?? searchQuery.length;
                    setSearchCursorPos(pos);
                    setShowSearchKeyboard(true);
                  }}
                  onClick={(e) => {
                    const pos = e.currentTarget.selectionEnd ?? searchQuery.length;
                    setSearchCursorPos(pos);
                    setShowSearchKeyboard(true);
                  }}
                  onSelect={(e) => {
                    const pos = e.currentTarget.selectionEnd ?? searchQuery.length;
                    setSearchCursorPos(pos);
                  }}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    const nextPos = e.target.selectionEnd ?? nextVal.length;
                    setSearchQuery(nextVal);
                    setSearchCursorPos(nextPos);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchQuery.trim().length >= 2) {
                      saveSearchHistoryTerm(searchQuery);
                    }
                  }}
                  placeholder="Buscar chats..."
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-8 text-sm text-[#1f1f1f] dark:text-[#e3e3e3] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white dark:focus:bg-slate-950"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchCursorPos(0);
                    }}
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 absolute right-1.5 cursor-pointer"
                    aria-label="Limpar busca"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Network Signal & Single Oculto / Visível Toggle */}
            <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                {connectionState === 'connected' ? (
                  <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <WifiOff className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                )}
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap truncate">
                  {connectionState === 'connected'
                    ? discoverable
                      ? 'Visível na rede'
                      : 'Rede local conectada'
                    : isNativeCapacitorRuntime() && !isRelayServerAvailable()
                    ? 'Offline (sem servidor)'
                    : connectionState === 'connecting'
                    ? 'Conectando à rede...'
                    : 'Reconectando...'}
                </p>
              </div>

              {connectionState !== 'connected' &&
              isNativeCapacitorRuntime() &&
              !isRelayServerAvailable() ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsSearchOpen(false);
                    setShowSearchKeyboard(false);
                    setShowSettingsModal(true);
                  }}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Configurar</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setDiscoverable((v) => !v)}
                  disabled={connectionState !== 'connected'}
                  className={`min-h-[36px] min-w-[88px] inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                    discoverable
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {discoverable ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span>{discoverable ? 'Visível' : 'Oculto'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {connectionState === 'connected' && nearbyPeers.length > 0 && (
              <div className="p-3 bg-teal-50/40 dark:bg-teal-950/20 space-y-2">
                <p className="text-xs font-semibold text-teal-800 dark:text-teal-300 px-1">
                  Aparelhos próximos na rede ({nearbyPeers.length})
                </p>
                {nearbyPeers.map((peer) => {
                  const alreadyContact = contacts.some((c) => c.peerId === peer.peerId);
                  return (
                    <div
                      key={peer.peerId}
                      className="rounded-xl border border-teal-200/70 dark:border-teal-900/60 bg-white dark:bg-slate-900 px-3 py-2 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-8 w-8 rounded-full bg-teal-700 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                          {peer.displayName.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {peer.displayName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            Visível na rede local
                          </p>
                        </div>
                      </div>
                      {alreadyContact ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveView('chats');
                            setSelectedPeerId(peer.peerId);
                            setIsSearchOpen(false);
                            setShowSearchKeyboard(false);
                          }}
                          className="min-h-[32px] rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                        >
                          Abrir
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const wasRevoked = revokedPeersRef.current.includes(peer.peerId);
                            sendOrQueueHandshake(peer.peerId, wasRevoked);
                            setIsSearchOpen(false);
                            setShowSearchKeyboard(false);
                          }}
                          className="min-h-[32px] inline-flex items-center gap-1 rounded-lg bg-teal-700 hover:bg-teal-800 px-3 text-xs font-medium text-white cursor-pointer shrink-0"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Conectar</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {searchQuery.trim().length < 2 && searchHistory.length > 0 && (
              <div className="p-3 space-y-1">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1 pb-1">
                  Pesquisas recentes
                </p>
                {searchHistory.map((term) => (
                  <div
                    key={term}
                    className="flex items-center gap-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-900 px-2 py-1.5 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery(term);
                        setSearchCursorPos(term.length);
                      }}
                      className="flex-1 min-w-0 flex items-center gap-2.5 text-left text-sm text-slate-800 dark:text-slate-200 cursor-pointer py-1"
                    >
                      <Clock className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                      <span className="truncate">{term}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSearchHistoryTerm(term)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                      aria-label={`Remover "${term}" do histórico`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {searchQuery.trim().length >= 2 &&
              filteredContacts.map((contact) => {
                const isPeerOnline =
                  connectionState === 'connected' &&
                  Boolean(
                    onlinePeers[contact.peerId] ||
                      (contact.theirAliasId && onlinePeers[contact.theirAliasId])
                  );
                return (
                  <button
                    key={contact.peerId}
                    type="button"
                    onClick={() => {
                      saveSearchHistoryTerm(searchQuery);
                      setActiveView('chats');
                      setSelectedPeerId(contact.peerId);
                      setSearchQuery('');
                      setSearchCursorPos(0);
                      setIsSearchOpen(false);
                      setShowSearchKeyboard(false);
                    }}
                    className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors cursor-pointer"
                  >
                    <div className="relative shrink-0">
                      <div className="h-10 w-10 rounded-full bg-teal-700 text-white text-sm font-semibold flex items-center justify-center overflow-hidden">
                        {contact.avatarDataUrl &&
                        isValidSafeAvatarDataUrl(contact.avatarDataUrl) ? (
                          <img
                            src={contact.avatarDataUrl}
                            alt={contact.displayName}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          contact.displayName.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      {isPeerOnline && (
                        <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-950" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#1f1f1f] dark:text-[#e3e3e3] truncate">
                        {contact.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {isPeerOnline
                          ? 'Online'
                          : contact.verified
                          ? 'Contato verificado'
                          : 'Contato salvo'}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0" />
                  </button>
                );
              })}

            {searchQuery.trim().length >= 2 &&
              connectionState === 'connected' &&
              (searchingDirectory || directoryMatches.length > 0) && (
                <div className="p-3 bg-slate-50/70 dark:bg-slate-900/50 space-y-2">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 px-1">
                    {searchingDirectory ? 'Procurando no Selo...' : 'Pessoas encontradas no Selo'}
                  </p>
                  {directoryMatches.map((peer) => {
                    const isPeerOnline = Boolean(
                      peer.online || (connectionState === 'connected' && onlinePeers[peer.peerId])
                    );
                    return (
                    <div
                      key={peer.peerId}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative shrink-0">
                          <div className="h-9 w-9 rounded-full bg-teal-700 text-white text-xs font-semibold flex items-center justify-center">
                            {peer.displayName.slice(0, 2).toUpperCase()}
                          </div>
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-slate-900 ${
                              isPeerOnline ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#1f1f1f] dark:text-[#e3e3e3] truncate">
                            {peer.displayName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {isPeerOnline ? 'Online agora' : 'Offline · Recebe ao entrar'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          saveSearchHistoryTerm(searchQuery);
                          void handleConnectDirectoryPeer(peer);
                          setSearchQuery('');
                          setSearchCursorPos(0);
                          setIsSearchOpen(false);
                          setShowSearchKeyboard(false);
                        }}
                        className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Conectar</span>
                      </button>
                    </div>
                    );
                  })}
                </div>
              )}

            {searchQuery.trim().length < 2 &&
              searchHistory.length === 0 &&
              !(connectionState === 'connected' && nearbyPeers.length > 0) && (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Digite um nome para buscar contatos no Selo.
                </div>
              )}

            {searchQuery.trim().length >= 2 &&
              filteredContacts.length === 0 &&
              !searchingDirectory &&
              directoryMatches.length === 0 && (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  {`Nenhum resultado para "${searchQuery.trim()}".`}
                </div>
              )}
          </div>

          {showSearchKeyboard && (
            <SeloAdvancedKeyboard
              value={searchQuery}
              cursorPosition={searchCursorPos}
              onChange={handleSearchKeyboardChange}
              onSubmit={handleSearchKeyboardSubmit}
              onClose={handleSearchKeyboardClose}
              showSuggestions={true}
            />
          )}
        </div>
      )}

      {/* Modals */}
      {showSettingsModal && (
        <SettingsModal
          appearance={appearance}
          onChangeAppearance={setAppearance}
          pinConfig={pinConfig}
          onPinConfigChange={setPinConfig}
          onLockNow={() => {
            seloSpellEngine.forgetLearnedMemory();
            setShowInAppKeyboard(false);
            setShowSearchKeyboard(false);
            setIsAppLocked(true);
          }}
          notifPermission={notifPermission}
          blindPushEnabled={blindPushEnabled}
          blindPushSupported={isBlindPushSupported()}
          blindPushBusy={blindPushBusy}
          blindPushError={blindPushError}
          onToggleBlindPush={() => void handleToggleBlindPush()}
          searchable={searchable}
          onToggleSearchable={() => setSearchable((v) => !v)}
          onOpenSentinel={() => setShowSentinelModal(true)}
          onOpenMotorDigital={() => setShowMotorDigitalModal(true)}
          apkLatestInfo={apkLatestInfo}
          installedApkInfo={installedApkInfo}
          otaStatus={otaStatus}
          apkUpdateStatus={apkUpdateStatus}
          checkingUpdates={checkingUpdates}
          onCheckUpdates={() => void handleCheckUpdates()}
          onWipeAllLocalData={handleWipeAll}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {showVaultModal && (
        <VaultModal
          identity={identity}
          contacts={contacts}
          messages={messages}
          groups={groups}
          groupMessages={groupMessages}
          pinConfig={pinConfig}
          appearance={appearance}
          searchable={searchable}
          revokedPeers={revokedPeers}
          onRestoreVault={handleRestoreVault}
          onClose={() => setShowVaultModal(false)}
        />
      )}

      {showCreateGroupModal && (
        <CreateGroupModal
          contacts={contacts}
          onCreateGroup={(name, selectedPeerIds, avatarDataUrl) =>
            void handleCreateGroup(name, selectedPeerIds, avatarDataUrl)
          }
          onClose={() => setShowCreateGroupModal(false)}
        />
      )}

      {(showSentinelModal || showMotorDigitalModal) && (() => {
        const pinSec = getPinSecurityStatus();
        const nativeHard = getNativeHardeningStatus();
        const sharedAuditSnapshot = {
          hasIdentity: Boolean(identity),
          contactsCount: contacts.length,
          verifiedContactsCount: contacts.filter((c) => c.verified).length,
          pinEnabled: Boolean(pinConfig?.enabled),
          pinWipeOnMaxAttempts: pinSec.wipeOnMaxAttempts,
          pinLockoutActive: pinSec.isLockedOut,
          pinFailedAttempts: pinSec.failedAttempts,
          pqReady: Boolean(identity?.pqPublicKeyB64 && identity?.pqSecretKeyB64),
          pqContactsCount: contacts.filter((c) => Boolean(c.pqPublicKeyB64)).length,
          keyChangeBlockedCount: contacts.filter((c) => Boolean(c.keyChangeBlocked)).length,
          otaSignaturePinned: nativeHard.otaSignaturePinned,
          webviewHardened: nativeHard.webviewHardened,
          keystoreActive: nativeHard.keystore,
          stripMetadataEnabled: appearance.stripMetadata !== false,
          relayConnected: connectionState === 'connected',
        };
        return (
          <>
            {showSentinelModal && (
              <SeloSentinelModal
                identity={identity}
                auditSnapshot={sharedAuditSnapshot}
                onClose={() => setShowSentinelModal(false)}
              />
            )}
            {showMotorDigitalModal && (
              <SeloMotorDigitalModal
                connectionState={connectionState}
                auditSnapshot={sharedAuditSnapshot}
                onClose={() => setShowMotorDigitalModal(false)}
              />
            )}
          </>
        );
      })()}

      {safetyModalContact && (
        <SafetyVerifyModal
          contact={safetyModalContact}
          onToggleVerified={handleToggleVerified}
          onResetRatchet={handleResetRatchet}
          onRotateAlias={(pid) => void handleRotateContactAlias(pid)}
          onManageContact={(pid) => setManageModalState({ peerId: pid, action: 'unlink' })}
          onClose={() => setSafetyModalPeerId(null)}
        />
      )}

      {manageModalContact && manageModalState && (
        <ContactManageModal
          contact={manageModalContact}
          initialAction={manageModalState.action}
          onClearMessages={handleClearContactMessages}
          onDeleteContact={handleDeleteContact}
          onSilentUnlink={handleSilentUnlinkContact}
          onClose={() => setManageModalState(null)}
        />
      )}

      {showDecryptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-0 sm:p-4">
          <div className="w-full max-w-none sm:max-w-2xl h-dvh sm:h-auto sm:max-h-[92dvh] rounded-none sm:rounded-2xl border-0 sm:border sm:border-slate-200 dark:sm:border-slate-800 bg-white dark:bg-slate-900 px-3 py-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 shadow-xl overflow-y-auto">
            <DecryptPacketPanel
              identity={identity}
              contacts={contacts}
              onUpdateContactRatchet={updateContactRatchet}
              onDecryptedMessage={(msg) => {
                appendMessageIdempotent(msg);
                setSelectedPeerId(msg.contactPeerId);
                setActiveView('chats');
              }}
              isModal
              onClose={() => setShowDecryptModal(false)}
            />
          </div>
        </div>
      )}

      {packetExportData && (
        <PacketExportModal
          recipientName={packetExportData.recipientName}
          packet={packetExportData.packet}
          messageId={packetExportData.messageId}
          onClose={() => setPacketExportData(null)}
        />
      )}



      {showTactileModal && (
        <TactilePulseModal
          contactName={tactileModalTargetNames}
          relayConnected={connectionState === 'connected'}
          sending={sendingTactile}
          receivePhotoBlocked={appearance.backgroundLivePhoto === 'off'}
          onToggleReceivePhotoBlocked={() =>
            setAppearance((prev) => ({
              ...prev,
              backgroundLivePhoto: prev.backgroundLivePhoto === 'off' ? 'always' : 'off',
            }))
          }
          onSendPulse={handleSendTactilePulse}
          onRecipientPhotoChanged={setRecipientSecretPhoto}
          onClose={() => setShowTactileModal(false)}
        />
      )}

      {showGamesModal && (
        <GamesSandboxModal
          myName={identity.displayName}
          contacts={contacts}
          onlinePeers={onlinePeers}
          relayConnected={connectionState === 'connected'}
          session={gameSession}
          pendingInvites={pendingGameInvites}
          onInviteContact={handleInviteToGame}
          onStartLocalMatch={handleStartLocalCheckers}
          onAcceptInvite={handleAcceptGameInvite}
          onDeclineInvite={handleDeclineGameInvite}
          onCancelInvite={handleCancelGameInvite}
          onMakeMove={handleGameMove}
          onSendChat={handleGameChat}
          onResign={handleGameResign}
          onRematch={handleGameRematch}
          onLeaveMatch={handleLeaveGame}
          onSyncGame={handleSyncGame}
          onClose={() => setShowGamesModal(false)}
        />
      )}

      {incomingTactileOverlay && (
        <TactileVisualIndicator
          peerName={incomingTactileOverlay.peerName}
          vibratingNow={incomingTactileOverlay.vibratingNow}
          hardwareTriggered={incomingTactileOverlay.hardwareTriggered}
          hasAudio={incomingTactileOverlay.hasAudio}
          photoDataUrl={incomingTactileOverlay.photoDataUrl}
          onDismiss={dismissIncomingTactileOverlay}
        />
      )}

      {viewingFlashSession && (() => {
        const isOwnViewer = viewingFlashSession.ownerPeerId === identity.peerId;
        const nowTs = Date.now();
        const ownerContact = contacts.find((c) => c.peerId === viewingFlashSession.ownerPeerId);
        const byId = new Map(
          flashes
            .filter(
              (f) => f.ownerPeerId === viewingFlashSession.ownerPeerId && f.expiresAt > nowTs
            )
            .map((f) => [f.id, f])
        );
        const sessionFlashes = viewingFlashSession.flashIds
          .map((id) => byId.get(id))
          .filter((f): f is FlashItem => Boolean(f));
        if (sessionFlashes.length === 0) return null;
        return (
          <FlashViewerModal
            ownerName={isOwnViewer ? identity.displayName : ownerContact?.displayName || sessionFlashes[0].ownerName}
            ownerAvatarDataUrl={isOwnViewer ? identity.avatarDataUrl : ownerContact?.avatarDataUrl}
            flashes={sessionFlashes}
            isOwn={isOwnViewer}
            onMarkViewed={handleMarkFlashViewed}
            onDeleteFlash={isOwnViewer ? handleDeleteOwnFlash : undefined}
            onClose={() => setViewingFlashSession(null)}
          />
        );
      })()}

      <GlobalSeloKeyboardHost />
    </div>
  );
}
