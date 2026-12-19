import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crown,
  Flag,
  Gamepad2,
  MessageSquare,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  countPieces,
  getLegalMovesForSquare,
  getLegalMovesForState,
  isDarkSquare,
  playCheckerSound,
  type CheckerColor,
  type CheckersGameState,
} from '../lib/checkersEngine';
import { isValidSafeAudioDataUrl } from '../lib/wirePayload';
import type { Contact } from '../types';

export interface GameChatMessage {
  id: string;
  sender: 'me' | 'peer' | 'system';
  senderName: string;
  text: string;
  timestamp: number;
  audioDataUrl?: string;
  audioDurationSec?: number;
}

export interface OnlineCheckersSession {
  gameId: string;
  mode: 'online' | 'local';
  peerId: string;
  peerName: string;
  myColor: CheckerColor;
  status: 'waiting' | 'incoming-invite' | 'playing' | 'finished';
  gameState: CheckersGameState;
  seq: number;
  chat: GameChatMessage[];
  syncStatus?: 'synced' | 'syncing' | 'reconnecting';
  lastSyncedAt?: number;
}

interface GamesSandboxModalProps {
  myName: string;
  contacts: Contact[];
  onlinePeers: Record<string, boolean>;
  relayConnected: boolean;
  session: OnlineCheckersSession | null;
  pendingInvites: Array<{
    gameId: string;
    peerId: string;
    peerName: string;
    receivedAt: number;
  }>;
  onInviteContact: (contact: Contact) => void;
  onStartLocalMatch: () => void;
  onAcceptInvite: (gameId: string, peerId: string) => void;
  onDeclineInvite: (gameId: string, peerId: string) => void;
  onCancelInvite: () => void;
  onMakeMove: (from: [number, number], to: [number, number]) => void;
  onSendChat: (text: string, audio?: { dataUrl: string; durationSec: number }) => void;
  onResign: () => void;
  onRematch: () => void;
  onLeaveMatch: () => void;
  onSyncGame?: () => void;
  onClose: () => void;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatAudioSec(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const GamesSandboxModal: React.FC<GamesSandboxModalProps> = ({
  myName,
  contacts,
  onlinePeers,
  relayConnected,
  session,
  pendingInvites,
  onInviteContact,
  onStartLocalMatch,
  onAcceptInvite,
  onDeclineInvite,
  onCancelInvite,
  onMakeMove,
  onSendChat,
  onResign,
  onRematch,
  onLeaveMatch,
  onSyncGame,
  onClose,
}) => {
  const [selectedSquare, setSelectedSquare] = useState<[number, number] | null>(null);
  const [chatDraft, setChatDraft] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [lobbyError, setLobbyError] = useState('');
  const [mobileTab, setMobileTab] = useState<'board' | 'chat'>('board');
  const [unreadChatCount, setUnreadChatCount] = useState(0);

  // Audio recording state for in-game chat
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingVoiceSeconds, setRecordingVoiceSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState('');
  const voiceRecTimerRef = useRef<number | null>(null);
  const voiceMediaRecRef = useRef<MediaRecorder | null>(null);
  const voiceRecChunksRef = useRef<Blob[]>([]);
  const voiceStreamRef = useRef<MediaStream | null>(null);

  // Audio playback state
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);

  const sortedContacts = useMemo(() => {
    return [...contacts].sort((a, b) => {
      const aOnline = Boolean(onlinePeers[a.peerId] || (a.theirAliasId && onlinePeers[a.theirAliasId]));
      const bOnline = Boolean(onlinePeers[b.peerId] || (b.theirAliasId && onlinePeers[b.theirAliasId]));
      if (aOnline !== bOnline) return aOnline ? -1 : 1;
      return a.displayName.localeCompare(b.displayName, 'pt-BR');
    });
  }, [contacts, onlinePeers]);

  // Clear selection when turn or board changes
  useEffect(() => {
    if (session?.gameState.mustContinueFrom) {
      setSelectedSquare(session.gameState.mustContinueFrom);
    } else {
      setSelectedSquare(null);
    }
  }, [session?.gameState.moveCount, session?.gameState.turn, session?.gameId, session?.gameState.mustContinueFrom]);

  // Reset unread chat when switching to chat tab
  useEffect(() => {
    if (mobileTab === 'chat') {
      setUnreadChatCount(0);
    }
  }, [mobileTab]);

  // Track unread chat while on board tab
  useEffect(() => {
    if (!session?.chat.length) return;
    const last = session.chat[session.chat.length - 1];
    if (last && last.sender === 'peer' && mobileTab === 'board') {
      setUnreadChatCount((c) => c + 1);
    }
  }, [session?.chat.length, mobileTab]);

  const lastSoundStateRef = useRef<{
    gameId: string;
    moveCount: number;
    winner: CheckerColor | null;
    chatLen: number;
    kingCount: number;
  } | null>(null);

  const totalKings = useMemo(() => {
    if (!session) return 0;
    let k = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (session.gameState.board[r][c]?.isKing) k++;
      }
    }
    return k;
  }, [session]);

  // Audio cue triggers
  useEffect(() => {
    if (!session || !soundEnabled) return;
    const prev = lastSoundStateRef.current;
    const curr = {
      gameId: session.gameId,
      moveCount: session.gameState.moveCount,
      winner: session.gameState.winner,
      chatLen: session.chat.length,
      kingCount: totalKings,
    };
    lastSoundStateRef.current = curr;

    if (!prev || prev.gameId !== curr.gameId) return;

    if (curr.winner && !prev.winner) {
      playCheckerSound('win');
      return;
    }
    if (curr.kingCount > prev.kingCount) {
      playCheckerSound('king');
      return;
    }
    if (curr.moveCount > prev.moveCount) {
      const lastMove = session.gameState.lastMove;
      if (lastMove?.captured) {
        playCheckerSound('capture');
      } else {
        playCheckerSound('move');
      }
      return;
    }
    if (curr.chatLen > prev.chatLen) {
      const latestMsg = session.chat[session.chat.length - 1];
      if (latestMsg && latestMsg.sender === 'peer') {
        playCheckerSound('chat');
      }
    }
  }, [session, soundEnabled, totalKings]);

  const opponentContact = useMemo(() => {
    if (!session || session.mode !== 'online') return null;
    return contacts.find((c) => c.peerId === session.peerId) || null;
  }, [contacts, session]);

  const isOpponentOnline = useMemo(() => {
    if (!opponentContact || !relayConnected) return false;
    return Boolean(
      onlinePeers[opponentContact.peerId] ||
        (opponentContact.theirAliasId && onlinePeers[opponentContact.theirAliasId])
    );
  }, [opponentContact, onlinePeers, relayConnected]);

  const isMyTurn = useMemo(() => {
    if (!session || session.status !== 'playing') return false;
    if (session.mode === 'local') return true;
    return session.gameState.turn === session.myColor;
  }, [session]);

  const legalMovesForTurn = useMemo(() => {
    if (!session || session.status !== 'playing') return [];
    return getLegalMovesForState(session.gameState);
  }, [session]);

  const mandatoryPieceKeys = useMemo(() => {
    const keys = new Set<string>();
    if (!isMyTurn) return keys;
    const hasCaptures = legalMovesForTurn.some((m) => m.captured !== null);
    if (!hasCaptures) return keys;
    for (const m of legalMovesForTurn) {
      if (m.captured) {
        keys.add(`${m.from[0]},${m.from[1]}`);
      }
    }
    return keys;
  }, [isMyTurn, legalMovesForTurn]);

  const legalTargetsForSelected = useMemo(() => {
    const map = new Map<string, boolean>();
    if (!session || session.status !== 'playing' || !selectedSquare || !isMyTurn) {
      return map;
    }
    const [sr, sc] = selectedSquare;
    const moves = getLegalMovesForSquare(session.gameState, sr, sc);
    for (const m of moves) {
      map.set(`${m.to[0]},${m.to[1]}`, Boolean(m.captured));
    }
    return map;
  }, [session, selectedSquare, isMyTurn]);

  const pieceCounts = useMemo(() => {
    if (!session) return { light: 12, dark: 12 };
    return countPieces(session.gameState.board);
  }, [session]);

  // Auto-scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [session?.chat]);

  // Voice recording handlers for in-game chat
  const handleStartVoiceRecording = async () => {
    if (isRecordingVoice || !relayConnected) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : 'audio/webm';
      const rec = new MediaRecorder(stream, { mimeType: mime });
      voiceMediaRecRef.current = rec;
      voiceRecChunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          voiceRecChunksRef.current.push(e.data);
        }
      };
      rec.start(100);
      setVoiceError('');
      setIsRecordingVoice(true);
      setRecordingVoiceSeconds(0);
      voiceRecTimerRef.current = window.setInterval(() => {
        setRecordingVoiceSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setVoiceError('Permita acesso ao microfone para gravar áudio no chat.');
    }
  };

  const handleCancelVoiceRecording = () => {
    if (voiceRecTimerRef.current !== null) {
      clearInterval(voiceRecTimerRef.current);
      voiceRecTimerRef.current = null;
    }
    if (voiceStreamRef.current) {
      voiceStreamRef.current.getTracks().forEach((t) => t.stop());
      voiceStreamRef.current = null;
    }
    voiceMediaRecRef.current = null;
    voiceRecChunksRef.current = [];
    setIsRecordingVoice(false);
    setRecordingVoiceSeconds(0);
  };

  const handleStopAndSendVoice = () => {
    const rec = voiceMediaRecRef.current;
    const duration = Math.max(1, recordingVoiceSeconds);
    if (!rec) {
      handleCancelVoiceRecording();
      return;
    }
    rec.onstop = () => {
      const chunks = [...voiceRecChunksRef.current];
      handleCancelVoiceRecording();
      if (chunks.length === 0) return;
      const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
      if (blob.size < 100) return;
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = reader.result as string;
        if (dataUrl) {
          onSendChat('', { dataUrl, durationSec: duration });
        }
      };
      reader.readAsDataURL(blob);
    };
    if (rec.state !== 'inactive') {
      rec.stop();
    } else {
      handleCancelVoiceRecording();
    }
  };

  const handleTogglePlayAudio = (id: string, dataUrl: string) => {
    if (playingAudioId === id) {
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
      }
      setPlayingAudioId(null);
      return;
    }
    if (!isValidSafeAudioDataUrl(dataUrl)) {
      setPlayingAudioId(null);
      return;
    }
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
    }
    const audio = new Audio(dataUrl);
    audioPlayerRef.current = audio;
    setPlayingAudioId(id);
    audio.onended = () => {
      setPlayingAudioId(null);
    };
    audio.onerror = () => {
      setPlayingAudioId(null);
    };
    audio.play().catch(() => setPlayingAudioId(null));
  };

  // Cleanup media & audio on unmount
  useEffect(() => {
    return () => {
      handleCancelVoiceRecording();
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        audioPlayerRef.current = null;
      }
    };
  }, []);

  const handleSquareTap = (r: number, c: number) => {
    if (!session || session.status !== 'playing' || !isMyTurn) return;

    if (selectedSquare) {
      const targetKey = `${r},${c}`;
      if (legalTargetsForSelected.has(targetKey)) {
        onMakeMove(selectedSquare, [r, c]);
        setSelectedSquare(null);
        return;
      }
    }

    const piece = session.gameState.board[r][c];
    const activeTurnColor = session.mode === 'local' ? session.gameState.turn : session.myColor;
    if (piece && piece.color === activeTurnColor) {
      if (session.gameState.mustContinueFrom) {
        const [mr, mc] = session.gameState.mustContinueFrom;
        if (r === mr && c === mc) {
          setSelectedSquare([r, c]);
        }
        return;
      }
      const moves = getLegalMovesForSquare(session.gameState, r, c);
      if (moves.length > 0) {
        setSelectedSquare([r, c]);
      } else {
        setSelectedSquare(null);
      }
      return;
    }

    if (!session.gameState.mustContinueFrom) {
      setSelectedSquare(null);
    }
  };

  const handleSendChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = chatDraft.trim();
    if (!clean) return;
    onSendChat(clean);
    setChatDraft('');
  };

  const flipBoard = session?.mode === 'online' && session.myColor === 'dark';
  const rowIndices = flipBoard ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const colIndices = flipBoard ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-slate-100 h-dvh w-dvw overflow-hidden select-none pb-[env(safe-area-inset-bottom)]"
      role="dialog"
      aria-modal="true"
      aria-label="Sandbox de Damas Online"
    >
      {/* Fixed Fullscreen Top Bar */}
      <header className="shrink-0 min-h-14 pt-[env(safe-area-inset-top)] px-3 sm:px-4 border-b border-slate-800 flex items-center justify-between gap-2 sm:gap-3 bg-slate-900/95 z-10">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Gamepad2 className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-white truncate">
              Damas Online
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 truncate flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>
                {session
                  ? session.mode === 'local'
                    ? 'Mesa local'
                    : `Partida com ${session.peerName}`
                  : 'Criptografado ponta a ponta'}
              </span>
            </p>
          </div>
        </div>

        {/* Mobile View Switcher Tab (Tabuleiro / Chat) */}
        {session && (session.status === 'playing' || session.status === 'finished') && (
          <div className="flex items-center gap-1 bg-slate-800/90 p-0.5 rounded-xl lg:hidden">
            <button
              type="button"
              onClick={() => setMobileTab('board')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mobileTab === 'board'
                  ? 'bg-teal-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Tabuleiro
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('chat')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer relative ${
                mobileTab === 'chat'
                  ? 'bg-teal-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Chat
              {unreadChatCount > 0 && (
                <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-500 text-[10px] font-bold text-slate-950">
                  {unreadChatCount}
                </span>
              )}
            </button>
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? 'Silenciar sons do jogo' : 'Ativar sons do jogo'}
            title={soundEnabled ? 'Sons do tabuleiro ativados' : 'Sons silenciados'}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-800/80 text-slate-300 hover:bg-slate-700 cursor-pointer transition-colors"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Minimizar ou fechar jogos"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-800/80 text-slate-300 hover:bg-slate-700 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Fullscreen Body */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {/* Pending Invites Banner */}
        {pendingInvites.length > 0 && (!session || session.status !== 'playing') && (
          <div className="p-3 bg-slate-900 border-b border-slate-800 space-y-2 shrink-0">
            {pendingInvites.map((inv) => (
              <div
                key={inv.gameId}
                className="rounded-xl border border-emerald-600/60 bg-emerald-950/40 p-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-emerald-200">
                    {inv.peerName} convidou você para uma partida de Damas
                  </p>
                  <p className="text-xs text-emerald-400/80">
                    Com chat de áudio e texto criptografados
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAcceptInvite(inv.gameId, inv.peerId)}
                    className="min-h-[36px] rounded-xl bg-teal-600 hover:bg-teal-500 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                  >
                    Aceitar e Jogar
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeclineInvite(inv.gameId, inv.peerId)}
                    className="min-h-[36px] rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                  >
                    Recusar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 1. Lobby when no active session */}
        {(!session || session.status === 'incoming-invite') && (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 max-w-4xl mx-auto w-full space-y-6">
            {lobbyError && (
              <div className="rounded-xl bg-red-950/60 border border-red-800 px-4 py-3 text-xs text-red-300">
                {lobbyError}
              </div>
            )}

            {/* Quick Match Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-teal-950 text-teal-400 border border-teal-800/80 flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Partida Local (2 Jogadores)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Jogue na mesma tela do celular alternando os turnos
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Ideal para jogar frente a frente com outra pessoa no mesmo aparelho, sem necessidade de internet ou rede.
                </p>
                <button
                  type="button"
                  onClick={onStartLocalMatch}
                  className="w-full min-h-[42px] rounded-xl bg-teal-600 hover:bg-teal-500 font-semibold text-xs sm:text-sm text-white transition-colors cursor-pointer"
                >
                  Jogar no Mesmo Aparelho
                </button>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-teal-950 text-teal-400 border border-teal-800/80 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Partida Online Privada
                    </h3>
                    <p className="text-xs text-slate-400">
                      Criptografia ECDH P-256 + AES-256-GCM
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Convide qualquer contato da sua lista abaixo. Tabuleiro e mensagens sincronizados em tempo real com auto-reconexão.
                </p>
                <div className="text-xs text-emerald-400 font-medium">
                  {relayConnected ? '● Rede Local Conectada' : '○ Sem conexão na rede local'}
                </div>
              </div>
            </div>

            {/* Contacts list to invite */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                  Convidar Contato do Selo
                </h4>
                <span className="text-xs text-slate-400">
                  {contacts.length} {contacts.length === 1 ? 'contato' : 'contatos'}
                </span>
              </div>

              {sortedContacts.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-200">
                    Nenhum contato adicionado ainda
                  </p>
                  <p className="text-xs text-slate-400">
                    Adicione um contato no Selo para jogar Damas online, ou teste agora usando o modo local de 2 jogadores acima.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 overflow-hidden bg-slate-900/60">
                  {sortedContacts.map((c) => {
                    const online =
                      relayConnected &&
                      Boolean(onlinePeers[c.peerId] || (c.theirAliasId && onlinePeers[c.theirAliasId]));
                    return (
                      <div
                        key={c.peerId}
                        className="px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-9 w-9 rounded-full bg-slate-800 text-slate-100 text-xs font-semibold flex items-center justify-center shrink-0 border border-slate-700">
                            {c.displayName.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              {c.displayName}
                            </p>
                            <p className="text-xs text-slate-400 truncate">
                              {online ? 'Online agora · Pronto para jogar' : 'Offline no momento'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (!relayConnected) {
                              setLobbyError('Conecte-se à Rede Local para enviar convites online.');
                              return;
                            }
                            setLobbyError('');
                            onInviteContact(c);
                          }}
                          disabled={!relayConnected}
                          className="min-h-[38px] rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-45 px-4 py-1.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                        >
                          Convidar
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2. Waiting invite response state */}
        {session && session.status === 'waiting' && (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="h-14 w-14 rounded-2xl bg-teal-950 border border-teal-800 text-teal-400 flex items-center justify-center animate-pulse">
              <Gamepad2 className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-white">
                Aguardando {session.peerName} aceitar o convite...
              </h3>
              <p className="text-xs text-slate-400 max-w-sm">
                Uma notificação com a solicitação da partida foi enviada para o aparelho do adversário.
              </p>
            </div>
            <button
              type="button"
              onClick={onCancelInvite}
              className="min-h-[40px] px-5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer transition-colors"
            >
              Cancelar Convite
            </button>
          </div>
        )}

        {/* 3. Active / Finished Checkers Match in Fullscreen (Fixed, No Scroll) */}
        {session && (session.status === 'playing' || session.status === 'finished') && (
          <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 gap-3 lg:gap-5 p-2 sm:p-4 overflow-hidden">
            {/* Board Column: 100% Fixed, Zero Page Scroll */}
            <div
              className={`${
                mobileTab === 'board' ? 'flex' : 'hidden'
              } lg:flex lg:col-span-7 flex-col items-center justify-between h-full min-h-0 overflow-hidden py-1 w-full`}
            >
              {/* Top Player Bar (Opponent / Dark) */}
              <div className="w-full max-w-[min(100%,calc(100dvh-175px))] flex items-center justify-between gap-2 px-1 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`h-4 w-4 sm:h-5 sm:w-5 rounded-full border-2 shrink-0 ${
                      (flipBoard ? 'light' : 'dark') === 'light'
                        ? 'bg-amber-50 border-amber-300'
                        : 'bg-slate-800 border-slate-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-white truncate">
                      {session.mode === 'local'
                        ? flipBoard
                          ? 'Jogador 1 (Claras)'
                          : 'Jogador 2 (Escuras)'
                        : session.peerName}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      {session.mode === 'online'
                        ? `${isOpponentOnline ? 'Online' : 'Conectando'} · ${
                            flipBoard ? pieceCounts.light : pieceCounts.dark
                          } peças`
                        : `${flipBoard ? pieceCounts.light : pieceCounts.dark} peças`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {session.mode === 'online' && (
                    <button
                      type="button"
                      onClick={onSyncGame}
                      title="Ressincronizar partida com o adversário automaticamente"
                      className="min-h-[28px] inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-800 bg-slate-800/80 text-[11px] font-medium text-slate-300 hover:bg-slate-700 cursor-pointer transition-colors"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${session.syncStatus === 'syncing' ? 'animate-spin text-teal-400' : ''}`}
                      />
                      <span>{session.syncStatus === 'syncing' ? 'Sincronizando...' : 'Sincronizar'}</span>
                    </button>
                  )}

                  {session.status === 'playing' &&
                    session.gameState.turn === (flipBoard ? 'light' : 'dark') && (
                      <span className="text-xs font-semibold text-amber-400 tabular-nums">
                        Vez de jogar
                      </span>
                    )}
                </div>
              </div>

              {/* Fixed 8x8 Checkers Board */}
              <div
                className="w-full max-w-[min(94vw,calc(100dvh-175px))] aspect-square rounded-xl p-1.5 sm:p-2 bg-[#3E2723] shadow-2xl border border-[#5D4037] select-none shrink-0"
                role="grid"
                aria-label="Tabuleiro de Damas 8 por 8"
              >
                <div className="w-full h-full grid grid-cols-8 grid-rows-8 rounded-md overflow-hidden border border-[#2C1A16]">
                  {rowIndices.map((r) =>
                    colIndices.map((c) => {
                      const darkSq = isDarkSquare(r, c);
                      const piece = session.gameState.board[r][c];
                      const isSelected =
                        selectedSquare !== null && selectedSquare[0] === r && selectedSquare[1] === c;
                      const targetCapture = legalTargetsForSelected.get(`${r},${c}`);
                      const isLegalTarget = targetCapture !== undefined;
                      const isMandatory = mandatoryPieceKeys.has(`${r},${c}`);
                      const isLastMoveSq =
                        session.gameState.lastMove &&
                        ((session.gameState.lastMove.from[0] === r &&
                          session.gameState.lastMove.from[1] === c) ||
                          (session.gameState.lastMove.to[0] === r &&
                            session.gameState.lastMove.to[1] === c));

                      return (
                        <button
                          key={`${r}-${c}`}
                          type="button"
                          disabled={!darkSq}
                          onClick={() => handleSquareTap(r, c)}
                          aria-label={`Casa ${r + 1},${c + 1}${
                            piece
                              ? ` com peça ${piece.color === 'light' ? 'clara' : 'escura'}${
                                  piece.isKing ? ' dama' : ''
                                }`
                              : ''
                          }`}
                          className={`relative w-full h-full flex items-center justify-center transition-colors focus:outline-none ${
                            darkSq
                              ? isLegalTarget
                                ? 'bg-[#6D4C3D] cursor-pointer'
                                : isLastMoveSq
                                ? 'bg-[#5A4032] cursor-pointer'
                                : 'bg-[#4E342E] cursor-pointer'
                              : 'bg-[#EADBC8] cursor-default'
                          }`}
                        >
                          {/* Valid destination dot/ring */}
                          {isLegalTarget && !piece && (
                            <span
                              className={`pointer-events-none rounded-full transition-transform ${
                                targetCapture
                                  ? 'h-4 w-4 sm:h-5 sm:w-5 border-2 border-amber-300 bg-amber-400/40 scale-105'
                                  : 'h-3 w-3 sm:h-3.5 sm:w-3.5 bg-emerald-400/80 shadow-xs'
                              }`}
                            />
                          )}

                          {/* Piece */}
                          {piece && (
                            <span
                              className={`relative w-[78%] h-[78%] rounded-full flex items-center justify-center transition-transform duration-150 ${
                                piece.color === 'light'
                                  ? 'bg-gradient-to-b from-[#FFFDF9] to-[#E5D5BE] border-2 border-[#B89F7D] text-amber-800 shadow-[0_3px_0_#9E8361]'
                                  : 'bg-gradient-to-b from-slate-700 to-slate-900 border-2 border-slate-500 text-amber-300 shadow-[0_3px_0_#0F172A]'
                              } ${
                                isSelected
                                  ? 'ring-3 ring-emerald-400 scale-105'
                                  : isMandatory
                                  ? 'ring-2 ring-amber-400/90'
                                  : ''
                              }`}
                            >
                              <span
                                className={`w-[68%] h-[68%] rounded-full border flex items-center justify-center ${
                                  piece.color === 'light'
                                    ? 'border-[#CBB596]/70'
                                    : 'border-slate-600/80'
                                }`}
                              >
                                {piece.isKing && (
                                  <Crown className="w-3 h-3 sm:w-4 sm:h-4 fill-current" />
                                )}
                              </span>
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Bottom Player Bar (You / Light) */}
              <div className="w-full max-w-[min(100%,calc(100dvh-175px))] flex items-center justify-between gap-2 px-1 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`h-4 w-4 sm:h-5 sm:w-5 rounded-full border-2 shrink-0 ${
                      (flipBoard ? 'dark' : 'light') === 'light'
                        ? 'bg-amber-50 border-amber-300'
                        : 'bg-slate-800 border-slate-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-white truncate">
                      {session.mode === 'local' ? 'Jogador 1 (Claras)' : `${myName} (Você)`}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      {flipBoard ? pieceCounts.dark : pieceCounts.light} peças · Rodada #{session.gameState.moveCount}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {session.status === 'playing' ? (
                    session.mode === 'local' ? (
                      <span className="text-xs font-semibold text-teal-400">
                        Vez: {session.gameState.turn === 'light' ? 'Claras' : 'Escuras'}
                      </span>
                    ) : isMyTurn ? (
                      <span className="text-xs font-semibold text-emerald-400">
                        {session.gameState.mustContinueFrom ? 'Continue capturando!' : 'Sua vez'}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">Aguardando jogada...</span>
                    )
                  ) : null}

                  {session.status === 'finished' ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={onRematch}
                        className="min-h-[30px] inline-flex items-center gap-1 rounded-lg bg-teal-600 hover:bg-teal-500 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Revanche</span>
                      </button>
                      <button
                        type="button"
                        onClick={onLeaveMatch}
                        className="min-h-[30px] rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-700 cursor-pointer"
                      >
                        Sair
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      {session.mode === 'local' ? (
                        <button
                          type="button"
                          onClick={onRematch}
                          className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-700 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reiniciar</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onResign}
                          className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-red-900 bg-red-950/60 px-2.5 py-1 text-xs font-medium text-red-300 hover:bg-red-900 cursor-pointer"
                        >
                          <Flag className="w-3 h-3" />
                          <span>Desistir</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onLeaveMatch}
                        className="min-h-[30px] rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-700 cursor-pointer"
                      >
                        Sair
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Chat Column: Fullscreen and Fixed with Audio + Dual Action Composer */}
            <div
              className={`${
                mobileTab === 'chat' ? 'flex' : 'hidden'
              } lg:flex lg:col-span-5 flex-col h-full min-h-0 rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden w-full`}
            >
              {/* Chat Header */}
              <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-950/60 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <MessageSquare className="w-4 h-4 text-teal-400 shrink-0" />
                  <span className="text-xs font-semibold text-white truncate">
                    Chat da Partida
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400 shrink-0">
                    {session.mode === 'online' ? 'Cifrado · E2EE' : 'Notas locais'}
                  </span>
                  {/* Quick return button on mobile */}
                  <button
                    type="button"
                    onClick={() => setMobileTab('board')}
                    className="lg:hidden text-xs font-medium text-teal-400 hover:text-teal-300 cursor-pointer"
                  >
                    Voltar ao Tabuleiro
                  </button>
                </div>
              </div>

              {/* Message List */}
              <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
                {session.chat.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-4">
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {session.mode === 'online'
                        ? `Envie mensagens de texto ou use o microfone abaixo para conversar com ${session.peerName} durante a partida!`
                        : 'Modo local ativo no mesmo aparelho. Para jogar online com chat, convide um contato.'}
                    </p>
                  </div>
                ) : (
                  session.chat.map((m) => (
                    <div
                      key={m.id}
                      className={`flex flex-col ${
                        m.sender === 'me'
                          ? 'items-end'
                          : m.sender === 'system'
                          ? 'items-center'
                          : 'items-start'
                      }`}
                    >
                      {m.sender === 'system' ? (
                        <span className="text-[11px] text-slate-400 py-0.5 text-center px-2">
                          {m.text}
                        </span>
                      ) : (
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs sm:text-sm shadow-xs ${
                            m.sender === 'me'
                              ? 'bg-teal-700 text-white'
                              : 'bg-slate-800 border border-slate-700 text-slate-100'
                          }`}
                        >
                          {/* Audio Player in Chat */}
                          {m.audioDataUrl ? (
                            <div className="flex items-center gap-2.5 py-0.5 min-w-[140px]">
                              <button
                                type="button"
                                onClick={() => handleTogglePlayAudio(m.id, m.audioDataUrl!)}
                                className="h-8 w-8 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                              >
                                {playingAudioId === m.id ? (
                                  <Pause className="w-4 h-4 fill-current" />
                                ) : (
                                  <Play className="w-4 h-4 fill-current ml-0.5" />
                                )}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <Volume2 className="w-3.5 h-3.5 opacity-90 shrink-0" />
                                  <span className="text-xs font-semibold">Áudio de voz</span>
                                </div>
                                {m.audioDurationSec ? (
                                  <span className="text-[10px] opacity-80 tabular-nums">
                                    {formatAudioSec(m.audioDurationSec)}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          ) : (
                            <p className="break-words leading-relaxed">{m.text}</p>
                          )}
                          <span
                            className={`block text-[10px] mt-0.5 tabular-nums ${
                              m.sender === 'me' ? 'text-teal-200/80 text-right' : 'text-slate-400'
                            }`}
                          >
                            {formatTime(m.timestamp)}
                          </span>
                        </div>
                      )}
                    </div>
                  ))
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Chat Composer with Dual Mic/Send Action Button */}
              {session.mode === 'online' && (
                <div className="p-2 border-t border-slate-800 bg-slate-950/80 shrink-0 space-y-1.5">
                  {voiceError && (
                    <p className="text-[11px] text-amber-300 px-1">{voiceError}</p>
                  )}
                  {isRecordingVoice ? (
                    <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-red-950/40 border border-red-800">
                      <div className="flex items-center gap-2 text-xs font-semibold text-red-300">
                        <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />
                        <span>Gravando áudio</span>
                        <span className="font-mono tabular-nums text-red-200">
                          {formatAudioSec(recordingVoiceSeconds)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleCancelVoiceRecording}
                          className="px-2.5 py-1 text-xs rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={handleStopAndSendVoice}
                          className="px-3 py-1 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-500 text-white cursor-pointer inline-flex items-center gap-1"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>Enviar Áudio</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form
                      onSubmit={handleSendChatSubmit}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={chatDraft}
                        onChange={(e) => setChatDraft(e.target.value)}
                        placeholder="Mensagem rápida no jogo..."
                        maxLength={300}
                        className="flex-1 min-h-[40px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />

                      {/* Same button spot handles Send if has text, or Mic if empty */}
                      {chatDraft.trim().length > 0 ? (
                        <button
                          type="submit"
                          disabled={!relayConnected}
                          aria-label="Enviar mensagem de texto"
                          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl bg-teal-600 hover:bg-teal-500 text-white cursor-pointer shrink-0 disabled:opacity-40 shadow-xs transition-colors"
                        >
                          <Send className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleStartVoiceRecording}
                          disabled={!relayConnected}
                          title="Gravar mensagem de áudio"
                          aria-label="Gravar áudio no chat"
                          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl bg-teal-600 hover:bg-teal-500 text-white cursor-pointer shrink-0 disabled:opacity-40 shadow-xs transition-colors"
                        >
                          <Mic className="w-4 h-4" />
                        </button>
                      )}
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
