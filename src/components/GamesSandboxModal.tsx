import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crown,
  Flag,
  Gamepad2,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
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
import type { Contact } from '../types';
import type { VoiceCallStatus } from './VoiceCallBar';

export interface GameChatMessage {
  id: string;
  sender: 'me' | 'peer' | 'system';
  senderName: string;
  text: string;
  timestamp: number;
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
  callState: {
    callId: string;
    peerId: string;
    peerName: string;
    status: VoiceCallStatus;
    isMuted: boolean;
  } | null;
  callDurationSec: number;
  onInviteContact: (contact: Contact) => void;
  onStartLocalMatch: () => void;
  onAcceptInvite: (gameId: string, peerId: string) => void;
  onDeclineInvite: (gameId: string, peerId: string) => void;
  onCancelInvite: () => void;
  onMakeMove: (from: [number, number], to: [number, number]) => void;
  onSendChat: (text: string) => void;
  onResign: () => void;
  onRematch: () => void;
  onLeaveMatch: () => void;
  onSyncGame?: () => void;
  onStartVoiceCall: (contact: Contact) => void;
  onAcceptVoiceCall: () => void;
  onRejectVoiceCall: () => void;
  onHangupVoiceCall: () => void;
  onToggleCallMute: () => void;
  onClose: () => void;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCallSec(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const GamesSandboxModal: React.FC<GamesSandboxModalProps> = ({
  myName,
  contacts,
  onlinePeers,
  relayConnected,
  session,
  pendingInvites,
  callState,
  callDurationSec,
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
  onStartVoiceCall,
  onAcceptVoiceCall,
  onRejectVoiceCall,
  onHangupVoiceCall,
  onToggleCallMute,
  onClose,
}) => {
  const [selectedSquare, setSelectedSquare] = useState<[number, number] | null>(null);
  const [chatDraft, setChatDraft] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [lobbyError, setLobbyError] = useState('');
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

  const lastSoundStateRef = useRef<{
    gameId: string;
    moveCount: number;
    winner: CheckerColor | null;
    chatLen: number;
    kingCount: number;
  } | null>(null);

  const totalKings = useMemo(() => {
    if (!session) return 0;
    let kings = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (session.gameState.board[r][c]?.isKing) kings += 1;
      }
    }
    return kings;
  }, [session]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [session?.chat.length]);

  useEffect(() => {
    if (!session) {
      lastSoundStateRef.current = null;
      return;
    }
    const prev = lastSoundStateRef.current;
    const curr = {
      gameId: session.gameId,
      moveCount: session.gameState.moveCount,
      winner: session.gameState.winner,
      chatLen: session.chat.length,
      kingCount: totalKings,
    };
    lastSoundStateRef.current = curr;

    if (!prev || prev.gameId !== curr.gameId || !soundEnabled) {
      return;
    }
    if (curr.winner && !prev.winner) {
      playCheckerSound('win');
      return;
    }
    if (curr.moveCount > prev.moveCount) {
      if (curr.kingCount > prev.kingCount) {
        playCheckerSound('king');
      } else if (session.gameState.lastMove?.captured) {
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

  const callWithOpponent = useMemo(() => {
    if (!callState || !session || session.mode !== 'online') return null;
    return callState.peerId === session.peerId ? callState : null;
  }, [callState, session]);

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
    if (!session || !selectedSquare || !isMyTurn) return new Map<string, boolean>();
    const moves = getLegalMovesForSquare(session.gameState, selectedSquare[0], selectedSquare[1]);
    const map = new Map<string, boolean>();
    for (const m of moves) {
      map.set(`${m.to[0]},${m.to[1]}`, Boolean(m.captured));
    }
    return map;
  }, [session, selectedSquare, isMyTurn]);

  const pieceCounts = useMemo(() => {
    if (!session) return { light: 12, dark: 12 };
    return countPieces(session.gameState.board);
  }, [session]);

  const handleSquareTap = (r: number, c: number) => {
    if (!session || session.status !== 'playing' || !isMyTurn) return;

    const targetKey = `${r},${c}`;
    if (selectedSquare && legalTargetsForSelected.has(targetKey)) {
      onMakeMove(selectedSquare, [r, c]);
      return;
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

  const renderVoiceButtonArea = () => {
    if (!session || session.mode !== 'online' || !opponentContact) return null;

    if (callState && callState.peerId !== session.peerId) {
      return (
        <span className="text-xs text-amber-600 dark:text-amber-400 font-medium whitespace-nowrap">
          Chamada ativa em outro chat
        </span>
      );
    }

    if (callWithOpponent?.status === 'incoming') {
      return (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onAcceptVoiceCall}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Atender Voz</span>
          </button>
          <button
            type="button"
            onClick={onRejectVoiceCall}
            aria-label="Recusar chamada de voz"
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 hover:bg-red-100 cursor-pointer"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      );
    }

    if (callWithOpponent) {
      return (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleCallMute}
            aria-label={callWithOpponent.isMuted ? 'Ativar microfone' : 'Silenciar microfone'}
            title={callWithOpponent.isMuted ? 'Microfone silenciado' : 'Microfone ativo'}
            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              callWithOpponent.isMuted
                ? 'border-amber-400 bg-amber-400 text-slate-950 hover:bg-amber-300'
                : 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900'
            }`}
          >
            {callWithOpponent.isMuted ? (
              <MicOff className="w-3.5 h-3.5" />
            ) : (
              <Mic className="w-3.5 h-3.5" />
            )}
            <span className="tabular-nums">
              {callWithOpponent.status === 'connected'
                ? formatCallSec(callDurationSec)
                : callWithOpponent.status === 'outgoing'
                ? 'Chamando...'
                : 'Conectando...'}
            </span>
          </button>
          <button
            type="button"
            onClick={onHangupVoiceCall}
            aria-label="Encerrar chamada de voz"
            title="Desligar microfone/chamada"
            className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      );
    }

    return (
      <button
        type="button"
        onClick={() => onStartVoiceCall(opponentContact)}
        disabled={!relayConnected}
        title={
          relayConnected
            ? `Ativar microfone e chamada de voz com ${opponentContact.displayName}`
            : 'Conecte-se à Rede Local para ativar chamada de voz'
        }
        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-teal-600/30 bg-teal-50 dark:bg-teal-950/70 px-3 py-1.5 text-xs font-semibold text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-900 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
      >
        <Mic className="w-3.5 h-3.5" />
        <span>Ativar Voz</span>
      </button>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Sandbox de Jogos Privados"
    >
      <div className="w-full max-w-5xl max-h-[95dvh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Top Bar */}
        <header className="shrink-0 px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-950/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Gamepad2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                Sandbox de Jogos · Damas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  {session
                    ? session.mode === 'local'
                      ? 'Mesa local no mesmo aparelho'
                      : `Partida cifrada com ${session.peerName}`
                    : 'Ambiente isolado e criptografado ponta a ponta'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {renderVoiceButtonArea()}

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              aria-label={soundEnabled ? 'Silenciar sons do jogo' : 'Ativar sons do jogo'}
              title={soundEnabled ? 'Sons do tabuleiro ativados' : 'Sons silenciados'}
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Minimizar ou fechar jogos"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">
          {/* 1. Pending Invites Banner */}
          {pendingInvites.length > 0 && (!session || session.status !== 'playing') && (
            <div className="mb-4 space-y-2">
              {pendingInvites.map((inv) => (
                <div
                  key={inv.gameId}
                  className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/40 p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">
                      {inv.peerName} convidou você para uma partida de Damas
                    </p>
                    <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
                      Com chat e voz criptografados dentro da sandbox
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAcceptInvite(inv.gameId, inv.peerId)}
                      className="min-h-[40px] rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                    >
                      Aceitar e Jogar
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeclineInvite(inv.gameId, inv.peerId)}
                      className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                    >
                      Recusar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 2. Lobby when no active session */}
          {!session && (
            <div className="max-w-2xl mx-auto space-y-6 py-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-1">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Damas Online (2 Jogadores)
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Escolha um contato para iniciar uma mesa cifrada com mini chat e microfone ao vivo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onStartLocalMatch}
                  className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Users className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>Jogar 2 no mesmo aparelho</span>
                </button>
              </div>

              {lobbyError && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400" role="alert">
                  {lobbyError}
                </p>
              )}

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Convidar Contato do Selo
                  </h4>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {relayConnected ? 'Rede Local Conectada' : 'Sem conexão na rede local'}
                  </span>
                </div>

                {sortedContacts.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-6 text-center space-y-2">
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                      Nenhum contato adicionado ainda
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Adicione um contato no Selo para jogar Damas online, ou teste agora usando o modo de 2 jogadores no mesmo aparelho acima.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-950/40">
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
                            <div className="h-9 w-9 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center shrink-0">
                              {c.displayName.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {c.displayName}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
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
                            className="min-h-[40px] rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-45 px-4 py-2 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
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

          {/* 3. Waiting for opponent acceptance */}
          {session && session.status === 'waiting' && (
            <div className="max-w-md mx-auto py-12 text-center space-y-5">
              <div className="mx-auto h-14 w-14 rounded-2xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 flex items-center justify-center">
                <Gamepad2 className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Aguardando {session.peerName} aceitar...
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Um convite criptografado foi enviado. Assim que {session.peerName} aceitar no Selo dele, o tabuleiro abrirá automaticamente.
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onCancelInvite}
                  className="min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 px-5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar Convite
                </button>
              </div>
            </div>
          )}

          {/* 4. Active / Finished Checkers Match + Mini Chat */}
          {session && (session.status === 'playing' || session.status === 'finished') && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Board Column */}
              <div className="lg:col-span-7 flex flex-col items-center space-y-3">
                {/* Top Player Bar (Opponent or Dark/Top player) */}
                <div className="w-full max-w-[440px] flex items-center justify-between gap-3 px-1">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`h-5 w-5 rounded-full border-2 shrink-0 ${
                        (flipBoard ? 'light' : 'dark') === 'light'
                          ? 'bg-amber-50 border-amber-300'
                          : 'bg-slate-800 border-slate-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {session.mode === 'local'
                          ? flipBoard
                            ? 'Jogador 1 (Claras)'
                            : 'Jogador 2 (Escuras)'
                          : session.peerName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {session.mode === 'online'
                          ? `${isOpponentOnline ? 'Online' : 'Conectando'} · ${
                              flipBoard ? pieceCounts.light : pieceCounts.dark
                            } peças`
                          : `${flipBoard ? pieceCounts.light : pieceCounts.dark} peças restantes`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {session.mode === 'online' && (
                      <button
                        type="button"
                        onClick={onSyncGame}
                        title="Ressincronizar partida com o adversário automaticamente"
                        className="min-h-[28px] inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer transition-colors"
                      >
                        <RefreshCw className={`w-3 h-3 ${session.syncStatus === 'syncing' ? 'animate-spin text-teal-600 dark:text-teal-400' : ''}`} />
                        <span>{session.syncStatus === 'syncing' ? 'Sincronizando...' : 'Sincronizar'}</span>
                      </button>
                    )}

                    {session.status === 'playing' &&
                      session.gameState.turn === (flipBoard ? 'light' : 'dark') && (
                        <span className="text-xs font-semibold text-amber-700 dark:text-amber-300 tabular-nums">
                          Vez de jogar
                        </span>
                      )}
                  </div>
                </div>

                {session.mode === 'online' && !isOpponentOnline && session.status === 'playing' && (
                  <div className="w-full max-w-[440px] px-3 py-1.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/70 border border-amber-200 dark:border-amber-800 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
                    <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                    <span>Conexão do adversário oscilando. A partida será reconectada automaticamente.</span>
                  </div>
                )}

                {/* 8x8 Checkers Board */}
                <div
                  className="w-full max-w-[440px] aspect-square rounded-xl p-2 sm:p-2.5 bg-[#3E2723] shadow-lg border border-[#5D4037] select-none"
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
                            aria-label={`Casa ${r + 1},${c + 1}${piece ? ` com peça ${piece.color === 'light' ? 'clara' : 'escura'}${piece.isKing ? ' dama' : ''}` : ''}`}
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
                                    ? 'h-5 w-5 border-2 border-amber-300 bg-amber-400/40 scale-105'
                                    : 'h-3.5 w-3.5 bg-emerald-400/80 shadow-xs'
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
                                    <Crown className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current" />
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

                {/* Bottom Player Bar (You or Light/Bottom player) */}
                <div className="w-full max-w-[440px] flex items-center justify-between gap-3 px-1">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`h-5 w-5 rounded-full border-2 shrink-0 ${
                        (flipBoard ? 'dark' : 'light') === 'light'
                          ? 'bg-amber-50 border-amber-300'
                          : 'bg-slate-800 border-slate-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {session.mode === 'local'
                          ? 'Jogador 1 (Claras)'
                          : `${myName} (Você)`}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {flipBoard ? pieceCounts.dark : pieceCounts.light} peças · Jogada #{session.gameState.moveCount}
                      </p>
                    </div>
                  </div>

                  {session.status === 'playing' && (
                    <div className="flex items-center gap-2 shrink-0">
                      {session.mode === 'local' ? (
                        <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                          Vez: {session.gameState.turn === 'light' ? 'Claras' : 'Escuras'}
                        </span>
                      ) : isMyTurn ? (
                        <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          {session.gameState.mustContinueFrom
                            ? 'Continue capturando!'
                            : 'Sua vez'}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          Aguardando jogada...
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Winner / Actions Strip */}
                {session.status === 'finished' ? (
                  <div className="w-full max-w-[440px] rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-emerald-950 dark:text-emerald-100">
                        {session.mode === 'local'
                          ? `Vitória das ${session.gameState.winner === 'light' ? 'Claras' : 'Escuras'}!`
                          : session.gameState.winner === session.myColor
                          ? 'Você venceu a partida!'
                          : `${session.peerName} venceu a partida.`}
                      </p>
                      <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
                        {session.gameState.winReason === 'resign'
                          ? 'Encerrada por desistência'
                          : session.gameState.winReason === 'no-moves'
                          ? 'Adversário sem movimentos válidos'
                          : 'Todas as peças adversárias capturadas'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={onRematch}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Revanche</span>
                      </button>
                      <button
                        type="button"
                        onClick={onLeaveMatch}
                        className="min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                      >
                        Sair
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="w-full max-w-[440px] flex items-center justify-between gap-2 pt-1">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {mandatoryPieceKeys.size > 0
                        ? 'Captura obrigatória destacada em dourado.'
                        : 'Toque em uma peça para ver jogadas válidas.'}
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      {session.mode === 'local' ? (
                        <button
                          type="button"
                          onClick={onRematch}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reiniciar</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onResign}
                          className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          <span>Desistir</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onLeaveMatch}
                        className="min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Sair
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Mini Chat & Voice Status Column */}
              <div className="lg:col-span-5 flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 h-[320px] lg:h-[480px] overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900">
                  <div className="flex items-center gap-2 min-w-0">
                    <MessageSquare className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      Chat da Partida
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                    {session.mode === 'online' ? 'Sem rastro · E2EE' : 'Notas locais'}
                  </span>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
                  {session.chat.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-4">
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {session.mode === 'online'
                          ? `Converse rapidamente com ${session.peerName} durante o jogo ou toque em "Ativar Voz" acima para usar o microfone.`
                          : 'Modo local ativo no mesmo aparelho. Para jogar à distância com chat e voz, convide um contato online.'}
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
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 py-0.5">
                            {m.text}
                          </span>
                        ) : (
                          <div
                            className={`max-w-[85%] rounded-xl px-3 py-1.5 text-xs sm:text-sm ${
                              m.sender === 'me'
                                ? 'bg-teal-700 text-white'
                                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            <p className="break-words">{m.text}</p>
                            <span
                              className={`block text-[10px] mt-0.5 tabular-nums ${
                                m.sender === 'me'
                                  ? 'text-teal-100/80 text-right'
                                  : 'text-slate-400 dark:text-slate-500'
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

                {session.mode === 'online' && (
                  <form
                    onSubmit={handleSendChatSubmit}
                    className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={chatDraft}
                      onChange={(e) => setChatDraft(e.target.value)}
                      placeholder="Mensagem rápida no jogo..."
                      maxLength={300}
                      className="flex-1 min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="submit"
                      disabled={!chatDraft.trim() || !relayConnected}
                      aria-label="Enviar mensagem no chat do jogo"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-45 text-white cursor-pointer shrink-0"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
