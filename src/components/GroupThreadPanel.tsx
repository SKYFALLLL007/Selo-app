import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  Lock,
  LogOut,
  Mic,
  MoreVertical,
  Paperclip,
  Pencil,
  Reply,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  AttachmentBubble,
  isSafeVideoAttachment,
  SAFE_AUDIO_MIMES,
} from './AttachmentBubble';
import { FullscreenVideoRecorder } from './FullscreenVideoRecorder';
import { GroupLiveVideoPanel } from './GroupLiveVideoPanel';
import { SeloAdvancedKeyboard } from './SeloAdvancedKeyboard';
import { compressProfileAvatar } from '../lib/avatar';
import { isPreviewableImageMime, isValidSafeAvatarDataUrl } from '../lib/wirePayload';
import { createVoiceMaskPipeline, type VoiceMaskPipeline } from '../lib/voiceMasking';
import {
  MAX_GROUP_MEMBERS,
  type ChatMessage,
  type Contact,
  type GroupLiveVideoState,
  type GroupMessage,
  type LeaveGroupOptions,
  type ReplyReference,
  type SeloGroup,
  type VoiceMaskPreset,
} from '../types';

export interface GroupUploadProgress {
  name: string;
  percent: number;
  phase: 'encrypting' | 'uploading';
}

interface GroupThreadPanelProps {
  group: SeloGroup;
  messages: GroupMessage[];
  contacts: Contact[];
  myPeerId: string;
  isAppLocked?: boolean;
  connectionState: 'disconnected' | 'connecting' | 'connected';
  voiceMask: VoiceMaskPreset;
  uploadProgress: GroupUploadProgress | null;
  errorText: string;
  onClearError: () => void;
  onBack: () => void;
  onSendMessage: (groupId: string, text: string, replyTo?: ReplyReference) => Promise<void>;
  onSendFile: (
    groupId: string,
    file: File,
    forceViewOnce?: boolean,
    isVideoNote?: boolean
  ) => Promise<boolean>;
  onConsumeViewOnce: (groupId: string, messageId: string) => void;
  onDeleteMessage?: (groupId: string, messageId: string) => void;
  onAddMembers: (groupId: string, peerIds: string[]) => Promise<void>;
  onRemoveMember: (groupId: string, targetPeerId: string) => Promise<void>;
  onRenameGroup: (groupId: string, newName: string) => Promise<void>;
  onUpdateGroupAvatar: (groupId: string, avatarDataUrl: string) => Promise<void>;
  onClearMessages: (groupId: string, clearForAll?: boolean) => Promise<void>;
  onLeaveGroup: (groupId: string, options?: LeaveGroupOptions) => Promise<void>;
  onToggleMute: (groupId: string) => void;
  liveVideo: GroupLiveVideoState | null;
  liveLocalStream: MediaStream | null;
  liveRemoteStream: MediaStream | null;
  onLiveRemoteCanvasRef: (canvas: HTMLCanvasElement | null) => void;
  onStartLiveVideo: (groupId: string) => Promise<void>;
  onAcceptLiveVideo: (groupId: string) => Promise<void>;
  onDismissOrEndLiveVideo: (groupId: string) => void;
  onToggleLiveCamera: () => void;
  onSwitchLiveCamera: () => Promise<void>;
}

function formatMessageTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const GroupThreadPanel: React.FC<GroupThreadPanelProps> = ({
  group,
  messages,
  contacts,
  myPeerId,
  isAppLocked = false,
  connectionState,
  voiceMask,
  uploadProgress,
  errorText,
  onClearError,
  onBack,
  onSendMessage,
  onSendFile,
  onConsumeViewOnce,
  onDeleteMessage,
  onAddMembers,
  onRemoveMember,
  onRenameGroup,
  onUpdateGroupAvatar,
  onClearMessages,
  onLeaveGroup,
  onToggleMute,
  liveVideo,
  liveLocalStream,
  liveRemoteStream,
  onLiveRemoteCanvasRef,
  onStartLiveVideo,
  onAcceptLiveVideo,
  onDismissOrEndLiveVideo,
  onToggleLiveCamera,
  onSwitchLiveCamera,
}) => {
  const [draftText, setDraftText] = useState('');
  const [showInAppKeyboard, setShowInAppKeyboard] = useState(false);
  const [keyboardCursorPos, setKeyboardCursorPos] = useState(0);
  const [sending, setSending] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isRecordingVideoNote, setIsRecordingVideoNote] = useState(false);
  const [localError, setLocalError] = useState('');
  const [isThreadScrolledUp, setIsThreadScrolledUp] = useState(false);
  const [newMessagesBelowCount, setNewMessagesBelowCount] = useState(0);
  const [replyTarget, setReplyTarget] = useState<ReplyReference | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);

  const [showGroupMenu, setShowGroupMenu] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [renameDraft, setRenameDraft] = useState(group.name);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [blockReinvitesOnLeave, setBlockReinvitesOnLeave] = useState(false);
  const [selectedSuccessorId, setSelectedSuccessorId] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearForAll, setClearForAll] = useState(false);
  const [addSelection, setAddSelection] = useState<string[]>([]);
  const [infoError, setInfoError] = useState('');
  const [updatingAvatar, setUpdatingAvatar] = useState(false);

  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileAttachInputRef = useRef<HTMLInputElement | null>(null);
  const groupAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const threadContentRef = useRef<HTMLDivElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef<boolean>(true);
  const isUserInteractingScrollRef = useRef<boolean>(false);
  const programmaticScrollLockUntilRef = useRef<number>(0);
  const lastLayoutMetricsRef = useRef<{ scrollHeight: number; clientHeight: number }>({
    scrollHeight: 0,
    clientHeight: 0,
  });
  const prevThreadMetaRef = useRef<{
    groupId: string;
    locked: boolean;
    count: number;
    lastId: string | null;
    liveOpen: boolean;
  }>({
    groupId: '',
    locked: false,
    count: 0,
    lastId: null,
    liveOpen: false,
  });
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recVoiceMaskRef = useRef<VoiceMaskPipeline | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);

  const isCreator = group.creatorPeerId === myPeerId;
  const activeError = localError || errorText;

  const contactByPeerId = useMemo(() => {
    const map = new Map<string, Contact>();
    for (const c of contacts) map.set(c.peerId, c);
    return map;
  }, [contacts]);

  const linkedOtherCount = useMemo(() => {
    let count = 0;
    for (const m of group.members) {
      if (m.peerId === myPeerId) continue;
      if (contactByPeerId.has(m.peerId)) count += 1;
    }
    return count;
  }, [group.members, myPeerId, contactByPeerId]);

  const otherMembers = useMemo(
    () => group.members.filter((m) => m.peerId !== myPeerId),
    [group.members, myPeerId]
  );

  const totalOtherCount = otherMembers.length;

  const effectiveSuccessorId = useMemo(() => {
    if (otherMembers.length === 0) return '';
    return otherMembers.some((m) => m.peerId === selectedSuccessorId)
      ? selectedSuccessorId
      : otherMembers[0].peerId;
  }, [otherMembers, selectedSuccessorId]);

  const pendingInvites = useMemo(() => group.pendingInvites || [], [group.pendingInvites]);

  const addableContacts = useMemo(() => {
    const existing = new Set([
      ...group.members.map((m) => m.peerId),
      ...pendingInvites.map((m) => m.peerId),
    ]);
    return contacts.filter((c) => !existing.has(c.peerId) && !c.keyChangeBlocked);
  }, [contacts, group.members, pendingInvites]);

  const cleanupAudioRecorder = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (recVoiceMaskRef.current) {
      try {
        recVoiceMaskRef.current.cleanup();
      } catch {
        // Ignore cleanup errors
      }
      recVoiceMaskRef.current = null;
    }
    if (recordingStreamRef.current) {
      try {
        recordingStreamRef.current.getTracks().forEach((t) => t.stop());
      } catch {
        // Ignore stop errors
      }
      recordingStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    recordingChunksRef.current = [];
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
  }, []);

  const lastMessageId = messages.length > 0 ? messages[messages.length - 1].id : null;
  const isLiveOpen = Boolean(liveVideo && liveVideo.groupId === group.id);
  const hasActiveMessages = messages.length > 0;

  const pinThreadToBottomNow = useCallback((smooth = false) => {
    const container = threadScrollRef.current;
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

  useEffect(() => {
    setRenameDraft(group.name);
  }, [group.name]);

  useEffect(() => {
    setReplyTarget(null);
    setHighlightedMsgId(null);
  }, [group.id]);

  const jumpToMessage = useCallback((messageId: string) => {
    const el = document.getElementById(`gmsg-${messageId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    window.setTimeout(() => {
      setHighlightedMsgId((cur) => (cur === messageId ? null : cur));
    }, 1400);
  }, []);

  useEffect(() => {
    return () => {
      cleanupAudioRecorder();
    };
  }, [group.id, cleanupAudioRecorder]);

  useLayoutEffect(() => {
    if (isAppLocked) {
      prevThreadMetaRef.current = {
        groupId: group.id,
        locked: true,
        count: messages.length,
        lastId: lastMessageId,
        liveOpen: isLiveOpen,
      };
      return;
    }

    const prev = prevThreadMetaRef.current;
    const enteredGroup = prev.groupId !== group.id || (prev.locked && !isAppLocked);
    const addedCount = messages.length > prev.count ? messages.length - prev.count : 0;
    const hasNewMessage = prev.lastId !== lastMessageId || addedCount > 0;
    const liveToggled = prev.liveOpen !== isLiveOpen;

    prevThreadMetaRef.current = {
      groupId: group.id,
      locked: false,
      count: messages.length,
      lastId: lastMessageId,
      liveOpen: isLiveOpen,
    };

    if (enteredGroup) {
      shouldAutoScrollRef.current = true;
      setIsThreadScrolledUp(false);
      setNewMessagesBelowCount(0);
      pinThreadToBottomNow(false);
      const rafId = window.requestAnimationFrame(() => {
        if (shouldAutoScrollRef.current && !isUserInteractingScrollRef.current) {
          pinThreadToBottomNow(false);
        }
      });
      const settleTimer = window.setTimeout(() => {
        if (shouldAutoScrollRef.current && !isUserInteractingScrollRef.current) {
          pinThreadToBottomNow(false);
        }
      }, 90);
      return () => {
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(settleTimer);
      };
    }

    if (hasNewMessage) {
      const lastMsg = messages[messages.length - 1];
      if (
        lastMsg?.direction === 'outgoing' ||
        (shouldAutoScrollRef.current && !isUserInteractingScrollRef.current)
      ) {
        shouldAutoScrollRef.current = true;
        setIsThreadScrolledUp(false);
        setNewMessagesBelowCount(0);
        pinThreadToBottomNow(false);
        const rafId = window.requestAnimationFrame(() => {
          if (shouldAutoScrollRef.current && !isUserInteractingScrollRef.current) {
            pinThreadToBottomNow(false);
          }
        });
        return () => window.cancelAnimationFrame(rafId);
      } else {
        setIsThreadScrolledUp(true);
        setNewMessagesBelowCount((count) => count + Math.max(1, addedCount));
      }
    } else if (liveToggled && shouldAutoScrollRef.current && !isUserInteractingScrollRef.current) {
      pinThreadToBottomNow(false);
      const rafId = window.requestAnimationFrame(() => {
        if (shouldAutoScrollRef.current && !isUserInteractingScrollRef.current) {
          pinThreadToBottomNow(false);
        }
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [
    group.id,
    isAppLocked,
    messages,
    messages.length,
    lastMessageId,
    isLiveOpen,
    pinThreadToBottomNow,
  ]);

  useEffect(() => {
    if (isAppLocked) return;
    if (typeof ResizeObserver === 'undefined') return;
    const container = threadScrollRef.current;
    const content = threadContentRef.current;
    if (!container && !content) return;

    const observer = new ResizeObserver(() => {
      if (!shouldAutoScrollRef.current || isUserInteractingScrollRef.current) return;
      const el = threadScrollRef.current;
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
  }, [group.id, isAppLocked, hasActiveMessages]);

  useEffect(() => {
    if (!showInAppKeyboard || isAppLocked) return;
    shouldAutoScrollRef.current = true;
    setIsThreadScrolledUp(false);
    setNewMessagesBelowCount(0);
    const id = window.requestAnimationFrame(() => pinThreadToBottomNow(false));
    const timer = window.setTimeout(() => pinThreadToBottomNow(false), 120);
    return () => {
      window.cancelAnimationFrame(id);
      window.clearTimeout(timer);
    };
  }, [showInAppKeyboard, isAppLocked, pinThreadToBottomNow]);

  useEffect(() => {
    const el = composerTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
    if (showInAppKeyboard && document.activeElement === el) {
      try {
        const clamped = Math.max(0, Math.min(keyboardCursorPos, draftText.length));
        el.setSelectionRange(clamped, clamped);
      } catch {
        // Ignore selection errors
      }
    }
  }, [draftText, keyboardCursorPos, showInAppKeyboard]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    const clean = draftText.trim();
    if (!clean || sending) return;
    const activeReply = replyTarget || undefined;
    setLocalError('');
    onClearError();
    setSending(true);
    setDraftText('');
    setKeyboardCursorPos(0);
    setReplyTarget(null);
    if (liveVideo && liveVideo.status !== 'incoming') {
      setShowInAppKeyboard(false);
      composerTextareaRef.current?.blur();
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement
      ) {
        document.activeElement.blur();
      }
    }
    shouldAutoScrollRef.current = true;
    setIsThreadScrolledUp(false);
    setNewMessagesBelowCount(0);
    try {
      await onSendMessage(group.id, clean, activeReply);
      window.requestAnimationFrame(() => pinThreadToBottomNow(false));
    } finally {
      setSending(false);
    }
  };

  const handleInAppKeyboardChange = useCallback(
    (nextVal: string, nextCursor: number) => {
      setDraftText(nextVal);
      setKeyboardCursorPos(nextCursor);
      if (localError) setLocalError('');
      onClearError();
      window.requestAnimationFrame(() => {
        const el = composerTextareaRef.current;
        if (el) {
          try {
            el.setSelectionRange(nextCursor, nextCursor);
          } catch {
            // Ignore
          }
        }
      });
    },
    [localError, onClearError]
  );

  const handleInAppKeyboardSubmit = useCallback(() => {
    void handleSubmit();
  }, [draftText, sending, group.id, replyTarget]);

  const handleInAppKeyboardClose = useCallback(() => {
    setShowInAppKeyboard(false);
    composerTextareaRef.current?.blur();
  }, []);

  const handleStartRecordingAudio = async () => {
    if (isRecordingAudio || sending) return;
    if (connectionState !== 'connected') {
      setLocalError('Conecte-se à Rede Local para enviar mensagens de áudio.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setLocalError('Seu navegador não suporta gravação de áudio pelo microfone.');
      return;
    }
    setLocalError('');
    onClearError();
    setShowInAppKeyboard(false);
    try {
      const rawStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = rawStream;
      recordingChunksRef.current = [];

      let targetStream = rawStream;
      if (voiceMask !== 'off') {
        const maskPipeline = createVoiceMaskPipeline(rawStream, voiceMask);
        recVoiceMaskRef.current = maskPipeline;
        targetStream = maskPipeline.maskedStream;
      } else {
        recVoiceMaskRef.current = null;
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
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch {
      cleanupAudioRecorder();
      setLocalError('Permita o acesso ao microfone para gravar e enviar áudio.');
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
    if (!rec) return;
    const mime = (rec.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const ext = mime.includes('mp4')
      ? 'm4a'
      : mime.includes('ogg')
      ? 'ogg'
      : 'webm';

    rec.onstop = () => {
      const chunks = [...recordingChunksRef.current];
      cleanupAudioRecorder();
      if (chunks.length === 0) return;
      const blob = new Blob(chunks, { type: mime });
      if (blob.size < 256) return;
      const file = new File([blob], `audio-${Date.now()}.${ext}`, { type: mime });
      setSending(true);
      shouldAutoScrollRef.current = true;
      setIsThreadScrolledUp(false);
      setNewMessagesBelowCount(0);
      void onSendFile(group.id, file, false, false).finally(() => {
        setSending(false);
        window.requestAnimationFrame(() => pinThreadToBottomNow(false));
      });
    };

    if (rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const handleRenameSubmit = async () => {
    const clean = renameDraft.trim();
    if (clean.length < 2) {
      setInfoError('Nome muito curto (mínimo 2 caracteres).');
      return;
    }
    setInfoError('');
    await onRenameGroup(group.id, clean.slice(0, 48));
    setEditingName(false);
  };

  const handleAddSubmit = async () => {
    if (addSelection.length === 0) return;
    if (group.members.length + pendingInvites.length + addSelection.length > MAX_GROUP_MEMBERS) {
      setInfoError(`Limite máximo de ${MAX_GROUP_MEMBERS} pessoas por grupo.`);
      return;
    }
    setInfoError('');
    await onAddMembers(group.id, addSelection);
    setAddSelection([]);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Conversation Header (exact match to 1-on-1 chat header) */}
      <div className="shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-2.5 sm:px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 md:py-3 flex items-center justify-between gap-2 sm:gap-3 relative">
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => {
              setShowInAppKeyboard(false);
              onBack();
            }}
            className="md:hidden min-h-[44px] min-w-[36px] -ml-1.5 flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Voltar para contatos"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setInfoError('');
              setConfirmLeave(false);
              setSelectedSuccessorId(otherMembers[0]?.peerId || '');
              setConfirmClear(false);
              setClearForAll(false);
              setShowInfo(true);
            }}
            className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 text-left cursor-pointer hover:opacity-85 transition-opacity"
          >
            <div className="relative shrink-0">
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-teal-700 text-white flex items-center justify-center overflow-hidden">
                {group.avatarDataUrl && isValidSafeAvatarDataUrl(group.avatarDataUrl) ? (
                  <img
                    src={group.avatarDataUrl}
                    alt={group.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Users className="w-4.5 h-4.5 sm:w-5 sm:h-5" />
                )}
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-sm sm:text-lg font-semibold text-slate-900 dark:text-slate-100 truncate leading-tight">
                  {group.name}
                </h2>
                {group.muted && (
                  <BellOff
                    className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0"
                    aria-label="Grupo silenciado"
                  />
                )}
              </div>
              <div className="text-[15px] text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-snug mt-0.5">
                <span className="whitespace-nowrap">
                  {group.members.length} {group.members.length === 1 ? 'membro' : 'membros'}
                </span>
                <span aria-hidden="true" className="hidden sm:inline shrink-0">·</span>
                <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-medium shrink-0 whitespace-nowrap">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {linkedOtherCount < totalOtherCount
                      ? `${linkedOtherCount}/${totalOtherCount} conectados`
                      : 'Cifrado'}
                  </span>
                </span>
              </div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (liveVideo && liveVideo.groupId === group.id) {
                onDismissOrEndLiveVideo(group.id);
              } else {
                void onStartLiveVideo(group.id);
              }
            }}
            disabled={!(liveVideo && liveVideo.groupId === group.id) && connectionState !== 'connected'}
            aria-label={
              liveVideo && liveVideo.groupId === group.id
                ? liveVideo.role === 'host'
                  ? 'Encerrar transmissão ao vivo para todos'
                  : 'Fechar transmissão ao vivo para mim'
                : 'Iniciar transmissão de vídeo ao vivo no grupo'
            }
            title={
              liveVideo && liveVideo.groupId === group.id
                ? liveVideo.role === 'host'
                  ? 'Encerrar transmissão para todos'
                  : 'Fechar vídeo para mim'
                : connectionState !== 'connected'
                ? 'Conecte-se à Rede Local para iniciar vídeo'
                : 'Transmitir vídeo ao vivo (sem áudio)'
            }
            className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border px-2.5 py-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              liveVideo && liveVideo.groupId === group.id
                ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/50'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-teal-700 dark:text-teal-400 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            {liveVideo && liveVideo.groupId === group.id ? (
              <X className="w-4 h-4 text-red-600 dark:text-red-400" />
            ) : (
              <Video className="w-4 h-4" />
            )}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowGroupMenu((v) => !v)}
              title="Opções do grupo"
              aria-label="Opções do grupo"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {showGroupMenu && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  aria-hidden="true"
                  onClick={() => setShowGroupMenu(false)}
                />
                <div className="absolute right-0 mt-1.5 w-64 max-h-[75dvh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-1.5 z-40 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowGroupMenu(false);
                      setInfoError('');
                      setConfirmLeave(false);
                      setSelectedSuccessorId(otherMembers[0]?.peerId || '');
                      setConfirmClear(false);
                      setClearForAll(false);
                      setShowInfo(true);
                    }}
                    className="w-full min-h-[40px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left"
                  >
                    <Users className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span className="truncate">Membros e informações</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowGroupMenu(false);
                      onToggleMute(group.id);
                    }}
                    className="w-full min-h-[40px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left"
                  >
                    {group.muted ? (
                      <Bell className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                    ) : (
                      <BellOff className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    )}
                    <span className="truncate">
                      {group.muted ? 'Reativar notificações' : 'Silenciar grupo'}
                    </span>
                  </button>

                  <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

                  <button
                    type="button"
                    onClick={() => {
                      setShowGroupMenu(false);
                      setInfoError('');
                      setConfirmLeave(false);
                      setClearForAll(false);
                      setConfirmClear(true);
                      setShowInfo(true);
                    }}
                    className="w-full min-h-[40px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer text-left"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span className="truncate">Limpar Conversas</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowGroupMenu(false);
                      setInfoError('');
                      setConfirmClear(false);
                      setClearForAll(false);
                      setSelectedSuccessorId(otherMembers[0]?.peerId || '');
                      setBlockReinvitesOnLeave(false);
                      setConfirmLeave(true);
                      setShowInfo(true);
                    }}
                    className="w-full min-h-[40px] flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer text-left"
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    <span className="truncate">Sair do grupo</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Live Video Broadcast Panel (host transmits camera, viewers strictly watch) */}
      {liveVideo && liveVideo.groupId === group.id && (
        <GroupLiveVideoPanel
          liveVideo={liveVideo}
          localStream={liveLocalStream}
          remoteStream={liveRemoteStream}
          onRemoteCanvasRef={onLiveRemoteCanvasRef}
          onAccept={() => void onAcceptLiveVideo(group.id)}
          onDismissOrEnd={() => onDismissOrEndLiveVideo(group.id)}
          onToggleCamera={onToggleLiveCamera}
          onSwitchCamera={() => void onSwitchLiveCamera()}
        />
      )}

      {/* Notice when some group members are not direct contacts yet */}
      {linkedOtherCount < totalOtherCount && (
        <div className="shrink-0 px-4 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200/70 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200">
          Alguns membros ainda não estão nos seus contatos diretos — as mensagens são entregues apenas para quem você já conectou as chaves.
        </div>
      )}

      {/* Thread (exact match to 1-on-1 chat scroll area, typography, bubbles & AttachmentBubble) */}
      <div className="flex-1 min-h-0 relative flex flex-col">
        <div
          ref={threadScrollRef}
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
          {messages.length === 0 ? (
            <div className="min-h-full w-full flex flex-col justify-center gap-3">
              <div className="max-w-md mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 text-center space-y-2">
                <Lock className="w-5 h-5 text-teal-700 dark:text-teal-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Grupo cifrado pronto: {group.name}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Envie mensagens, áudios, fotos, vídeos ou arquivos com a mesma criptografia ponta a ponta das conversas individuais.
                </p>
              </div>
            </div>
          ) : (
            <div ref={threadContentRef} className="min-h-full w-full flex flex-col justify-end gap-2.5">
              {messages.map((msg) => {
                if (msg.direction === 'system') {
                  return (
                    <div
                      key={msg.id}
                      id={`gmsg-${msg.id}`}
                      className="w-full flex justify-center py-1"
                    >
                      <span className="max-w-[90%] rounded-full bg-slate-200/75 dark:bg-slate-800/85 border border-slate-300/40 dark:border-slate-700/60 px-3 py-1 text-[12px] font-medium text-slate-600 dark:text-slate-300 text-center leading-snug">
                        {msg.text}
                      </span>
                    </div>
                  );
                }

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
                const isPlainTextMessage = !msg.attachment;
                const isIncomingFullText = !isOutgoing && isPlainTextMessage;

                const adaptedMessage: ChatMessage = {
                  id: msg.id,
                  contactPeerId: group.id,
                  direction: msg.direction,
                  plaintext: msg.text,
                  timestamp: msg.timestamp,
                  transport: 'local-network',
                  status:
                    msg.status === 'sent'
                      ? 'delivered'
                      : msg.status === 'received'
                      ? 'received'
                      : 'queued',
                  attachment: msg.attachment,
                  viewOnce: msg.viewOnce,
                  isViewed: msg.isViewed,
                };

                const senderDisplayLabel = isOutgoing
                  ? 'Você'
                  : contactByPeerId.get(msg.senderPeerId)?.displayName || msg.senderName;
                const snippetText = msg.attachment
                  ? msg.text || msg.attachment.name || 'Anexo'
                  : msg.text.slice(0, 140);
                const isHighlighted = highlightedMsgId === msg.id;

                return (
                  <div
                    key={msg.id}
                    id={`gmsg-${msg.id}`}
                    className={`w-full flex flex-col rounded-xl transition-colors duration-300 ${
                      isOutgoing ? 'items-end' : 'items-start'
                    } ${isHighlighted ? 'bg-teal-500/15 dark:bg-teal-400/15 ring-2 ring-teal-500/40 px-1 py-0.5' : ''}`}
                  >
                    {!isOutgoing && (
                      <span className="text-[16px] font-semibold text-teal-700 dark:text-teal-400 px-0.5 mb-1 truncate max-w-[85%] leading-snug">
                        {senderDisplayLabel}
                      </span>
                    )}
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
                          onClick={() => jumpToMessage(msg.replyTo!.id)}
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
                          message={adaptedMessage}
                          isOutgoing={isOutgoing}
                          onConsumeViewOnce={() => onConsumeViewOnce(group.id, msg.id)}
                          onMediaLoaded={() => {
                            if (shouldAutoScrollRef.current && !isUserInteractingScrollRef.current) {
                              pinThreadToBottomNow(false);
                            }
                          }}
                        />
                      ) : (
                        <span className="block break-words select-text">{msg.text}</span>
                      )}
                    </div>

                    <div
                      className={`mt-1 flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 tabular-nums px-0.5 ${
                        isIncomingFullText ? 'w-full justify-between' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span>{formatMessageTime(msg.timestamp)}</span>
                        <span
                          className="inline-flex items-center"
                          title={
                            msg.status === 'read'
                              ? 'Visualizada'
                              : msg.status === 'sent'
                              ? 'Entregue'
                              : msg.status === 'received'
                              ? 'Recebida'
                              : 'Enviando / Na fila'
                          }
                        >
                          {msg.status === 'read' ? (
                            <CheckCheck className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
                          ) : msg.status === 'sent' || msg.status === 'received' ? (
                            <CheckCheck className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                          ) : (
                            <Check className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                          )}
                        </span>
                        {isOutgoing && onDeleteMessage ? (
                          <>
                            <span aria-hidden="true">·</span>
                            {confirmDeleteMsgId === msg.id ? (
                              <span className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteMsgId(null);
                                    onDeleteMessage(group.id, msg.id);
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
                              {msg.status === 'sent'
                                ? 'Entregue'
                                : msg.status === 'received'
                                ? 'Recebida'
                                : msg.status === 'partial'
                                ? 'Entrega parcial'
                                : 'Enviando...'}
                            </span>
                          </>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTarget({
                            id: msg.id,
                            senderName: senderDisplayLabel,
                            text: snippetText,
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
                    </div>
                  </div>
                );
              })}
              <div ref={threadEndRef} className="h-px shrink-0" aria-hidden="true" />
            </div>
          )}
        </div>

        {isThreadScrolledUp && messages.length > 0 && (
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
                : 'Ir para o final'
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

      {/* Message & Audio Composer (exact match to 1-on-1 chat composer) */}
      <div
        className={`shrink-0 w-full max-w-full min-w-0 overflow-hidden bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 ${
          showInAppKeyboard
            ? 'p-2.5 sm:p-3.5 space-y-2'
            : 'p-3 sm:p-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-2'
        }`}
      >
        <input
          ref={fileAttachInputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              setSending(true);
              shouldAutoScrollRef.current = true;
              setIsThreadScrolledUp(false);
              setNewMessagesBelowCount(0);
              void onSendFile(group.id, f).finally(() => {
                setSending(false);
                window.requestAnimationFrame(() => pinThreadToBottomNow(false));
              });
            }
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
                {uploadProgress.phase === 'encrypting' ? '...' : `${uploadProgress.percent}%`}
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

        {activeError && (
          <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
            {activeError}
          </p>
        )}

        {isRecordingAudio ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 px-3.5 py-2">
            <div className="flex items-center gap-2.5 text-sm font-medium text-red-700 dark:text-red-300">
              <span className="h-2.5 w-2.5 rounded-full bg-red-600 shrink-0" />
              <span>Gravando áudio</span>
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
            {replyTarget && (
              <div className="flex items-center justify-between gap-2 rounded-xl border-l-4 border-teal-600 bg-teal-50/70 dark:bg-teal-950/50 border border-teal-200/70 dark:border-teal-800/60 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-teal-800 dark:text-teal-300 truncate flex items-center gap-1">
                    <Reply className="w-3 h-3 shrink-0" />
                    <span>Respondendo a {replyTarget.senderName}</span>
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-300 truncate">
                    {replyTarget.text}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  aria-label="Cancelar resposta"
                  className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
            <form onSubmit={(e) => void handleSubmit(e)} className="flex items-end gap-[8px] w-full max-w-full min-w-0">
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
                    if (localError) setLocalError('');
                    onClearError();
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
                      void handleSubmit(e);
                    }
                  }}
                  placeholder="Mensagem cifrada"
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
                  if (connectionState !== 'connected') {
                    setLocalError('Conecte-se à Rede Local para gravar vídeo.');
                    return;
                  }
                  setLocalError('');
                  onClearError();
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
                  aria-label="Enviar mensagem"
                  title="Enviar"
                  className="h-[48px] w-[48px] flex-none inline-flex items-center justify-center leading-none rounded-xl bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Send className="w-[20px] h-[20px] shrink-0" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    if (connectionState !== 'connected') {
                      setLocalError('Conecte-se à Rede Local para gravar áudio.');
                      return;
                    }
                    void handleStartRecordingAudio();
                  }}
                  aria-label="Gravar mensagem de áudio"
                  title="Gravar áudio"
                  className={`h-[48px] w-[48px] flex-none inline-flex items-center justify-center leading-none rounded-xl transition-colors cursor-pointer disabled:opacity-45 ${
                    connectionState === 'connected'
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

      {/* Teclado Seguro SeloChat Avançado (mesmo teclado e comportamento do chat 1-a-1) */}
      {showInAppKeyboard && (
        <SeloAdvancedKeyboard
          value={draftText}
          cursorPosition={keyboardCursorPos}
          onChange={handleInAppKeyboardChange}
          onSubmit={handleInAppKeyboardSubmit}
          onClose={handleInAppKeyboardClose}
        />
      )}

      {/* Gravador de Vídeo Circular */}
      {isRecordingVideoNote && (
        <FullscreenVideoRecorder
          peerName={group.name}
          viewOnce={false}
          onCancel={() => setIsRecordingVideoNote(false)}
          onSend={async (videoFile) => {
            const ok = await onSendFile(group.id, videoFile, false, true);
            if (ok) {
              setIsRecordingVideoNote(false);
              shouldAutoScrollRef.current = true;
              setIsThreadScrolledUp(false);
              setNewMessagesBelowCount(0);
              window.requestAnimationFrame(() => pinThreadToBottomNow(false));
            }
            return ok;
          }}
        />
      )}

      {/* Members & Settings Modal (Fullscreen) */}
      {showInfo && (
        <div
          className="fixed inset-0 z-50 h-dvh w-full flex flex-col bg-white dark:bg-slate-900 overflow-hidden"
          role="dialog"
          aria-modal="true"
          aria-label={`Informações do grupo ${group.name}`}
        >
          <div className="shrink-0 px-4 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="max-w-2xl mx-auto w-full flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                aria-label="Voltar"
                className="h-10 w-10 -ml-2 rounded-xl inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0 flex-1">
                {editingName ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={48}
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      className="flex-1 min-w-0 h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-sm text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRenameSubmit()}
                      className="h-9 px-3 rounded-lg bg-teal-700 text-white text-xs font-medium cursor-pointer"
                    >
                      Salvar
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {group.name}
                    </h3>
                    {isCreator && (
                      <button
                        type="button"
                        onClick={() => setEditingName(true)}
                        aria-label="Renomear grupo"
                        className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {group.members.length}/{MAX_GROUP_MEMBERS} membros
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                aria-label="Fechar"
                className="h-10 w-10 -mr-1 rounded-xl inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5">
            <div className="max-w-2xl mx-auto w-full space-y-5">
              <div className="flex flex-col items-center gap-2.5 pt-1 pb-2">
                <div className="h-20 w-20 rounded-full bg-teal-700 text-white flex items-center justify-center overflow-hidden border border-slate-200 dark:border-slate-700">
                  {group.avatarDataUrl && isValidSafeAvatarDataUrl(group.avatarDataUrl) ? (
                    <img
                      src={group.avatarDataUrl}
                      alt={group.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Users className="w-8 h-8" />
                  )}
                </div>
                {isCreator && (
                  <div className="flex items-center gap-2">
                    <input
                      ref={groupAvatarInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setInfoError('');
                        setUpdatingAvatar(true);
                        try {
                          const compressed = await compressProfileAvatar(file);
                          await onUpdateGroupAvatar(group.id, compressed);
                        } catch (err) {
                          setInfoError(
                            err instanceof Error ? err.message : 'Não foi possível alterar a foto do grupo.'
                          );
                        } finally {
                          setUpdatingAvatar(false);
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={updatingAvatar}
                      onClick={() => groupAvatarInputRef.current?.click()}
                      className="min-h-[36px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Camera className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {updatingAvatar
                          ? 'Atualizando...'
                          : group.avatarDataUrl
                          ? 'Alterar foto'
                          : 'Adicionar foto'}
                      </span>
                    </button>
                    {group.avatarDataUrl && (
                      <button
                        type="button"
                        disabled={updatingAvatar}
                        onClick={() => {
                          setInfoError('');
                          void onUpdateGroupAvatar(group.id, '');
                        }}
                        className="min-h-[36px] px-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100/70 dark:hover:bg-rose-950/50 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Remover</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => onToggleMute(group.id)}
                  className={`w-full min-h-[44px] rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    group.muted
                      ? 'border-teal-200 dark:border-teal-900/60 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300 hover:bg-teal-100/70 dark:hover:bg-teal-950/50'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{group.muted ? 'Grupo silenciado (reativar)' : 'Silenciar grupo'}</span>
                  {group.muted ? (
                    <Bell className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <BellOff className="w-3.5 h-3.5 shrink-0" />
                  )}
                </button>
                {!confirmClear ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:border-rose-200 dark:hover:border-rose-900/60 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  >
                    <span>Limpar Conversas</span>
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  </button>
                ) : (
                  <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-3 space-y-2.5">
                    <p className="text-xs font-medium text-rose-900 dark:text-rose-200 leading-relaxed">
                      Apagar permanentemente todas as mensagens, áudios, fotos e arquivos deste grupo?
                    </p>
                    {isCreator && (
                      <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={clearForAll}
                          onChange={(e) => setClearForAll(e.target.checked)}
                          className="w-3.5 h-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-600 cursor-pointer shrink-0"
                        />
                        <span>Limpar também para todos os membros</span>
                      </label>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmClear(false);
                          setClearForAll(false);
                        }}
                        className="flex-1 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const all = isCreator && clearForAll;
                          setConfirmClear(false);
                          setClearForAll(false);
                          setShowInfo(false);
                          void onClearMessages(group.id, all);
                        }}
                        className="flex-1 min-h-[36px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Limpar tudo</span>
                      </button>
                    </div>
                  </div>
                )}

                <p className="text-xs font-medium text-slate-700 dark:text-slate-300 pt-1">
                  Membros
                </p>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {group.members.map((member) => {
                    const isMe = member.peerId === myPeerId;
                    const isMemberCreator = member.peerId === group.creatorPeerId;
                    const linkedContact = contactByPeerId.get(member.peerId);
                    const displayLabel = isMe
                      ? `${member.displayName} (você)`
                      : linkedContact?.displayName || member.displayName;
                    return (
                      <div
                        key={member.peerId}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-slate-900"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {displayLabel}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {isMemberCreator
                              ? 'Administrador'
                              : isMe || linkedContact
                              ? 'Chave direta conectada'
                              : 'Sem contato direto ainda'}
                          </p>
                        </div>
                        {isCreator && !isMe && (
                          <button
                            type="button"
                            onClick={() => void onRemoveMember(group.id, member.peerId)}
                            title="Remover membro"
                            aria-label={`Remover ${displayLabel}`}
                            className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                          >
                            <UserMinus className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {isCreator && pendingInvites.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Aguardando aceite ({pendingInvites.length})
                  </p>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 overflow-hidden">
                    {pendingInvites.map((invited) => {
                      const linked = contactByPeerId.get(invited.peerId);
                      const label = linked?.displayName || invited.displayName;
                      return (
                        <div
                          key={invited.peerId}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                              {label}
                            </p>
                            <p className="text-[11px] text-amber-700 dark:text-amber-300">
                              Convite enviado · aguardando resposta
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void onRemoveMember(group.id, invited.peerId)}
                            title="Cancelar convite"
                            aria-label={`Cancelar convite de ${label}`}
                            className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {isCreator && addableContacts.length > 0 && group.members.length + pendingInvites.length < MAX_GROUP_MEMBERS && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Adicionar contatos
                    </p>
                    {addSelection.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleAddSubmit()}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-700 hover:bg-teal-800 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Adicionar ({addSelection.length})</span>
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {addableContacts.map((contact) => {
                      const checked = addSelection.includes(contact.peerId);
                      return (
                        <button
                          key={contact.peerId}
                          type="button"
                          onClick={() =>
                            setAddSelection((prev) =>
                              prev.includes(contact.peerId)
                                ? prev.filter((id) => id !== contact.peerId)
                                : [...prev, contact.peerId]
                            )
                          }
                          className={`w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left text-sm cursor-pointer transition-colors ${
                            checked
                              ? 'bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <span className="truncate font-medium">{contact.displayName}</span>
                          {checked && <Check className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {infoError && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{infoError}</p>
              )}
            </div>
          </div>

          <div className="shrink-0 px-4 sm:px-6 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 max-h-[60dvh] overflow-y-auto">
            <div className="max-w-2xl mx-auto w-full">
              {!confirmLeave ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSuccessorId(otherMembers[0]?.peerId || '');
                    setBlockReinvitesOnLeave(false);
                    setConfirmLeave(true);
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center justify-center gap-1.5 hover:bg-rose-100/70 dark:hover:bg-rose-950/50 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sair do grupo</span>
                </button>
              ) : isCreator && otherMembers.length > 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-3 space-y-2.5">
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                    Como administrador, escolha se deseja passar o controle para outro membro ou encerrar o grupo para todos:
                  </p>
                  <div className="space-y-1">
                    <label
                      htmlFor={`group-successor-${group.id}`}
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      Novo administrador ao sair
                    </label>
                    <select
                      id={`group-successor-${group.id}`}
                      value={effectiveSuccessorId}
                      onChange={(e) => setSelectedSuccessorId(e.target.value)}
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30"
                    >
                      {otherMembers.map((m) => {
                        const linked = contactByPeerId.get(m.peerId);
                        return (
                          <option key={m.peerId} value={m.peerId}>
                            {linked?.displayName || m.displayName}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={blockReinvitesOnLeave}
                      onChange={(e) => setBlockReinvitesOnLeave(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-600 cursor-pointer shrink-0"
                    />
                    <span>Bloquear novos convites deste grupo</span>
                  </label>
                  <div className="flex flex-col gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        const block = blockReinvitesOnLeave;
                        setConfirmLeave(false);
                        setBlockReinvitesOnLeave(false);
                        setShowInfo(false);
                        void onLeaveGroup(group.id, {
                          mode: 'transfer',
                          newCreatorPeerId: effectiveSuccessorId,
                          ...(block ? { blockReinvites: true } : {}),
                        });
                      }}
                      className="w-full min-h-[40px] rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium px-3 cursor-pointer"
                    >
                      Sair e passar admin
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmLeave(false);
                        setBlockReinvitesOnLeave(false);
                        setShowInfo(false);
                        void onLeaveGroup(group.id, { mode: 'dissolve' });
                      }}
                      className="w-full min-h-[40px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium px-3 cursor-pointer"
                    >
                      Encerrar grupo para todos
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmLeave(false);
                        setBlockReinvitesOnLeave(false);
                      }}
                      className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {!isCreator && (
                    <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none px-0.5">
                      <input
                        type="checkbox"
                        checked={blockReinvitesOnLeave}
                        onChange={(e) => setBlockReinvitesOnLeave(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-600 cursor-pointer shrink-0"
                      />
                      <span>Bloquear novos convites deste grupo</span>
                    </label>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmLeave(false);
                        setBlockReinvitesOnLeave(false);
                      }}
                      className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const block = blockReinvitesOnLeave;
                        setConfirmLeave(false);
                        setBlockReinvitesOnLeave(false);
                        setShowInfo(false);
                        void onLeaveGroup(
                          group.id,
                          isCreator
                            ? { mode: 'dissolve' }
                            : { mode: 'leave', ...(block ? { blockReinvites: true } : {}) }
                        );
                      }}
                      className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer"
                    >
                      Confirmar saída
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
