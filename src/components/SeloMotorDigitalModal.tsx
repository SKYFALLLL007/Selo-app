import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Brain,
  Cpu,
  KeyRound,
  Lock,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  seloMotorTelemetry,
  type MotorModuleId,
  type MotorPulseStatus,
  type MotorSnapshot,
  type MotorTraceId,
} from '../lib/seloMotorTelemetry';
import type { LocalAuditSnapshot } from '../lib/seloSentinelAI';
import type { RelayConnectionState } from '../hooks/useLocalRelay';

interface SeloMotorDigitalModalProps {
  connectionState: RelayConnectionState;
  auditSnapshot: LocalAuditSnapshot;
  onClose: () => void;
}

interface ChipDescriptor {
  id: MotorModuleId;
  title: string;
  shortTitle: string;
  subtitle: string;
  roleDescription: string;
  // Coordinates in 800x560 SVG motherboard space
  cx: number;
  cy: number;
  w: number;
  h: number;
  isCenter?: boolean;
  connectedTraces: MotorTraceId[];
}

interface TraceRoute {
  id: MotorTraceId;
  path: string;
  reversePath: string;
  from: MotorModuleId;
  to: MotorModuleId;
}

const CHIPS: ChipDescriptor[] = [
  {
    id: 'core',
    title: 'Núcleo E2EE',
    shortTitle: 'SELO CORE',
    subtitle: 'AES-256-GCM · ECDH P-256',
    roleDescription:
      'Processador criptográfico central. Coordena ECDH P-256 + ML-KEM-768 pós-quântico, derivação HKDF e cifragem AES-256-GCM.',
    cx: 400,
    cy: 275,
    w: 176,
    h: 122,
    isCenter: true,
    connectedTraces: [
      'core-ratchet',
      'core-sandbox',
      'core-vault',
      'core-stealth',
      'sentinel-core',
    ],
  },
  {
    id: 'sentinel',
    title: 'Selo Sentinel AI™',
    shortTitle: 'SENTINEL AI',
    subtitle: 'Defesa Heurística',
    roleDescription:
      'Vigia anomalias em tempo real: bloqueia replays, floods WebSocket, força bruta no PIN, trocas suspeitas de chave e armadilhas honeypot.',
    cx: 400,
    cy: 84,
    w: 162,
    h: 82,
    connectedTraces: ['sentinel-core', 'sentinel-relay', 'sentinel-sandbox'],
  },
  {
    id: 'ratchet',
    title: 'Double Ratchet',
    shortTitle: 'RATCHET DR3',
    subtitle: 'SELO-DR3 · PQ · Pinning',
    roleDescription:
      'Gera uma chave efêmera única por mensagem, aceita entropia híbrida ML-KEM-768 e trava envios se a chave de um contato mudar sem confirmação.',
    cx: 152,
    cy: 126,
    w: 152,
    h: 82,
    connectedTraces: ['core-ratchet', 'ratchet-sealed'],
  },
  {
    id: 'sealed',
    title: 'Sealed Sender',
    shortTitle: 'SEALED SS2',
    subtitle: 'SELO-SS1/SS2 · PQ Híbrido',
    roleDescription:
      'Envelopa pacotes sem expor o remetente ao relé usando ECDH P-256 + ML-KEM-768 e padroniza o tamanho dos blocos.',
    cx: 648,
    cy: 126,
    w: 152,
    h: 82,
    connectedTraces: ['ratchet-sealed', 'sealed-relay'],
  },
  {
    id: 'sandbox',
    title: 'Sandbox & WebView',
    shortTitle: 'SANDBOX',
    subtitle: 'Mídia · CSP · WebView',
    roleDescription:
      'Barra executáveis e remove metadados EXIF de fotos; endurece a WebView Android e aplica CSP estrita contra scripts inline em produção.',
    cx: 138,
    cy: 294,
    w: 148,
    h: 82,
    connectedTraces: ['core-sandbox', 'sentinel-sandbox'],
  },
  {
    id: 'relay',
    title: 'Túnel WS & OTA',
    shortTitle: 'RELAY · OTA',
    subtitle: 'Rede · ECDSA P-256',
    roleDescription:
      'Transporta envelopes cifrados via WebSocket autenticado/anônimo e verifica integridade SHA-256 e assinatura ECDSA nas atualizações OTA.',
    cx: 662,
    cy: 294,
    w: 148,
    h: 82,
    connectedTraces: ['sealed-relay', 'sentinel-relay'],
  },
  {
    id: 'vault',
    title: 'Cofre & PIN',
    shortTitle: 'VAULT PIN',
    subtitle: 'Keystore · Anti-Força Bruta',
    roleDescription:
      'Protege chaves e conversas localmente (Android Keystore / AES-GCM) com PIN PBKDF2, espera progressiva após 5 erros, coação e auto-limpeza opcional.',
    cx: 214,
    cy: 462,
    w: 154,
    h: 82,
    connectedTraces: ['core-vault'],
  },
  {
    id: 'stealth',
    title: 'Pulso Tátil & Sinal',
    shortTitle: 'PULSO · LP1',
    subtitle: 'Pulso Tátil Cifrado',
    roleDescription:
      'Cifra pulsos táteis e áudio ao vivo (SELO-LP1) com proteção ponta a ponta.',
    cx: 586,
    cy: 462,
    w: 154,
    h: 82,
    connectedTraces: ['core-stealth'],
  },
];

const TRACE_ROUTES: TraceRoute[] = [
  {
    id: 'sentinel-core',
    from: 'sentinel',
    to: 'core',
    path: 'M 400 125 L 400 214',
    reversePath: 'M 400 214 L 400 125',
  },
  {
    id: 'sentinel-sandbox',
    from: 'sentinel',
    to: 'sandbox',
    path: 'M 319 84 L 254 84 L 254 234 L 138 234 L 138 253',
    reversePath: 'M 138 253 L 138 234 L 254 234 L 254 84 L 319 84',
  },
  {
    id: 'sentinel-relay',
    from: 'sentinel',
    to: 'relay',
    path: 'M 481 84 L 546 84 L 546 234 L 662 234 L 662 253',
    reversePath: 'M 662 253 L 662 234 L 546 234 L 546 84 L 481 84',
  },
  {
    id: 'core-ratchet',
    from: 'core',
    to: 'ratchet',
    path: 'M 312 246 L 236 246 L 236 167 L 198 167',
    reversePath: 'M 198 167 L 236 167 L 236 246 L 312 246',
  },
  {
    id: 'ratchet-sealed',
    from: 'ratchet',
    to: 'sealed',
    path: 'M 228 112 L 288 112 L 288 156 L 512 156 L 512 112 L 572 112',
    reversePath: 'M 572 112 L 512 112 L 512 156 L 288 156 L 288 112 L 228 112',
  },
  {
    id: 'sealed-relay',
    from: 'sealed',
    to: 'relay',
    path: 'M 648 167 L 648 210 L 686 210 L 686 253',
    reversePath: 'M 686 253 L 686 210 L 648 210 L 648 167',
  },
  {
    id: 'core-sandbox',
    from: 'core',
    to: 'sandbox',
    path: 'M 312 294 L 212 294',
    reversePath: 'M 212 294 L 312 294',
  },
  {
    id: 'core-vault',
    from: 'core',
    to: 'vault',
    path: 'M 352 336 L 352 406 L 246 406 L 246 421',
    reversePath: 'M 246 421 L 246 406 L 352 406 L 352 336',
  },
  {
    id: 'core-stealth',
    from: 'core',
    to: 'stealth',
    path: 'M 448 336 L 448 406 L 554 406 L 554 421',
    reversePath: 'M 554 421 L 554 406 L 448 406 L 448 336',
  },
];

function formatBytesCompact(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatClock(ts: number): string {
  if (!ts) return '--:--:--';
  return new Date(ts).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getChipStatusTone(
  chipId: MotorModuleId,
  modStatus: MotorPulseStatus,
  isRecentlyActive: boolean,
  connectionState: RelayConnectionState,
  auditSnapshot: LocalAuditSnapshot
): {
  stroke: string;
  ledFill: string;
  glowClass: string;
  stateLabel: string;
} {
  if (modStatus === 'blocked') {
    return {
      stroke: '#F43F5E',
      ledFill: '#FB7185',
      glowClass: 'text-rose-400',
      stateLabel: 'Ameaça barrada',
    };
  }
  if (modStatus === 'warn' || (chipId === 'relay' && connectionState === 'disconnected')) {
    return {
      stroke: '#F59E0B',
      ledFill: '#FBBF24',
      glowClass: 'text-amber-400',
      stateLabel: chipId === 'relay' ? 'Modo offline' : 'Atenção',
    };
  }
  if (isRecentlyActive) {
    return {
      stroke: '#22D3EE',
      ledFill: '#67E8F9',
      glowClass: 'text-cyan-300',
      stateLabel: 'Processando agora',
    };
  }
  if (chipId === 'vault' && auditSnapshot.pinLockoutActive) {
    return {
      stroke: '#F43F5E',
      ledFill: '#FB7185',
      glowClass: 'text-rose-400',
      stateLabel: 'Bloqueio anti-força bruta',
    };
  }
  if (chipId === 'ratchet' && (auditSnapshot.keyChangeBlockedCount ?? 0) > 0) {
    return {
      stroke: '#F43F5E',
      ledFill: '#FB7185',
      glowClass: 'text-rose-400',
      stateLabel: 'Troca de chave travada',
    };
  }
  if (chipId === 'vault' && !auditSnapshot.pinEnabled) {
    return {
      stroke: '#38BDF8',
      ledFill: '#38BDF8',
      glowClass: 'text-sky-300',
      stateLabel: 'Cofre ativo (sem PIN)',
    };
  }
  return {
    stroke: '#0EA5E9',
    ledFill: '#10B981',
    glowClass: 'text-emerald-400',
    stateLabel: 'Ativo e protegido',
  };
}

function ChipIcon({ id, className }: { id: MotorModuleId; className?: string }) {
  switch (id) {
    case 'core':
      return <Cpu className={className} />;
    case 'ratchet':
      return <KeyRound className={className} />;
    case 'sealed':
      return <ShieldCheck className={className} />;
    case 'sandbox':
      return <ShieldAlert className={className} />;
    case 'vault':
      return <Lock className={className} />;
    case 'relay':
      return <Wifi className={className} />;
    case 'sentinel':
      return <Brain className={className} />;
    case 'stealth':
      return <Sparkles className={className} />;
  }
}

export const SeloMotorDigitalModal: React.FC<SeloMotorDigitalModalProps> = ({
  connectionState,
  auditSnapshot,
  onClose,
}) => {
  const [snap, setSnap] = useState<MotorSnapshot>(() => seloMotorTelemetry.getSnapshot());
  const [selectedChip, setSelectedChip] = useState<MotorModuleId>('core');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const unsub = seloMotorTelemetry.subscribe((next) => {
      setSnap(next);
      setNowMs(Date.now());
    });
    return unsub;
  }, []);

  const auditSnapshotRef = useRef(auditSnapshot);
  auditSnapshotRef.current = auditSnapshot;

  // Auto-run real hardware check on open + continuous live watchdog pulses while modal stays open
  useEffect(() => {
    let cancelled = false;
    let cycle = 0;

    void seloMotorTelemetry.runRealDiagnostic(auditSnapshotRef.current);

    const watchdogTimer = window.setInterval(() => {
      if (cancelled) return;
      cycle += 1;
      void seloMotorTelemetry.runWatchdogTick(cycle, auditSnapshotRef.current);
    }, 1050);

    const uiClock = window.setInterval(() => {
      if (!cancelled) setNowMs(Date.now());
    }, 220);

    return () => {
      cancelled = true;
      window.clearInterval(watchdogTimer);
      window.clearInterval(uiClock);
    };
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const selectedDescriptor = useMemo(
    () => CHIPS.find((c) => c.id === selectedChip) || CHIPS[0],
    [selectedChip]
  );
  const selectedStats = snap.modules[selectedChip];
  const isSelectedRecent =
    selectedStats.lastActiveAt > 0 && nowMs - selectedStats.lastActiveAt < 1800;
  const selectedTone = getChipStatusTone(
    selectedChip,
    selectedStats.lastStatus,
    isSelectedRecent,
    connectionState,
    auditSnapshot
  );

  const selectedRealtimeFacts = useMemo(() => {
    switch (selectedChip) {
      case 'core':
        return [
          `Identidade ECDH P-256: ${auditSnapshot.hasIdentity ? 'Carregada' : 'Pendente'}`,
          `Camada pós-quântica ML-KEM-768: ${auditSnapshot.pqReady ? 'Ativa' : 'Em preparação'}`,
          `Latência WebCrypto: ${snap.lastCryptoLatencyMs ? `${snap.lastCryptoLatencyMs} ms` : 'Aguardando teste'}`,
        ];
      case 'ratchet':
        return [
          `Contatos verificados: ${auditSnapshot.verifiedContactsCount}/${auditSnapshot.contactsCount}`,
          `Trava de troca de chave: ${
            (auditSnapshot.keyChangeBlockedCount ?? 0) > 0
              ? `${auditSnapshot.keyChangeBlockedCount} bloqueio(s) ativo(s)`
              : 'Ativa (nenhuma violação)'
          }`,
          'Entropia híbrida PQ compatível com SELO-DR3',
        ];
      case 'sealed':
        return [
          `Envelopes PQ SELO-SS2: ${auditSnapshot.pqContactsCount ?? 0}/${auditSnapshot.contactsCount} contato(s) com chave PQ`,
          'Cabeçalho SELO-SS1/SS2 sem remetente visível ao relé',
          'Blocos padronizados contra análise de tamanho',
        ];
      case 'sandbox':
        return [
          `Remoção automática de EXIF/metadados: ${auditSnapshot.stripMetadataEnabled ? 'Ativa' : 'Desativada'}`,
          `WebView Android endurecida: ${auditSnapshot.webviewHardened ? 'Sim (APK nativo)' : 'Web / PWA (CSP estrita em produção)'}`,
          'Bloqueio automático de executáveis e scripts',
        ];
      case 'vault':
        return [
          `Bloqueio por PIN local: ${auditSnapshot.pinEnabled ? 'Ativo' : 'Desativado'}`,
          `Escudo anti-força bruta: ${
            auditSnapshot.pinLockoutActive
              ? 'Em espera progressiva agora'
              : auditSnapshot.pinWipeOnMaxAttempts
              ? 'Espera progressiva + auto-limpeza (10 erros)'
              : 'Espera progressiva após 5 erros'
          }`,
          `Armazenamento cifrado: ${auditSnapshot.keystoreActive ? 'Android Keystore (hardware)' : 'AES-256-GCM (WebCrypto)'}`,
        ];
      case 'relay':
        return [
          `Estado atual da rede: ${
            connectionState === 'connected'
              ? 'Conectado'
              : connectionState === 'connecting'
              ? 'Conectando'
              : 'Offline'
          }`,
          `Assinatura ECDSA de OTA: ${
            auditSnapshot.otaSignaturePinned
              ? 'Chave pública fixada no APK'
              : 'SHA-256 ativo (aguardando chave ECDSA opcional)'
          }`,
          'Canal autenticado + canal anônimo monitorados',
        ];
      case 'sentinel':
        return [
          `Ameaças bloqueadas registradas: ${snap.threatsBlockedCount}`,
          'Proteção contra replay, flood, força bruta e troca de chave',
        ];
      case 'stealth':
        return [
          'Criptografia ponta a ponta SELO-LP1 (AES-256-GCM)',
          'Canal efêmero cifrado para pulso tátil e foto ao vivo',
        ];
    }
  }, [selectedChip, auditSnapshot, connectionState, snap.lastCryptoLatencyMs, snap.threatsBlockedCount]);

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-[#040915] text-slate-100 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Selo Motor Digital"
    >
      {/* Top Telemetry Bar */}
      <header className="shrink-0 flex items-center justify-between gap-3 px-3.5 sm:px-6 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] border-b border-sky-950/80 bg-[#060D1E]/95 backdrop-blur-md">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
            <Cpu className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-white truncate">
              Selo Motor Digital
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400 font-mono tabular-nums">
              <span className="inline-flex items-center gap-1 text-cyan-300">
                {connectionState === 'connected' ? (
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>
                  {connectionState === 'connected'
                    ? 'Rede conectada'
                    : connectionState === 'connecting'
                    ? 'Conectando'
                    : 'Offline'}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>Operações: {snap.totalOps}</span>
              <span aria-hidden="true">·</span>
              <span className={snap.threatsBlockedCount > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                Bloqueios: {snap.threatsBlockedCount}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar Motor Digital"
          className="shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900/80 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Main Split Stage: Motherboard Canvas + Live Inspector */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Motherboard PCB Canvas (positioned higher on mobile to leave full room below) */}
        <div className="relative shrink-0 h-[35dvh] min-h-[210px] max-h-[290px] lg:h-full lg:max-h-none lg:flex-1 flex items-start lg:items-center justify-center px-2 pt-1.5 pb-1 sm:p-4 overflow-hidden bg-[radial-gradient(circle_at_50%_45%,rgba(14,165,233,0.14),rgba(4,9,21,0.98)_72%)]">
          <svg
            viewBox="12 18 776 516"
            className="w-full h-full max-w-[920px] max-h-full select-none"
            role="img"
            aria-label="Diagrama interativo em placa digital dos módulos do Selo"
          >
            <defs>
              <pattern id="selo-pcb-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                <path
                  d="M 32 0 L 0 0 0 32"
                  fill="none"
                  stroke="rgba(56,189,248,0.06)"
                  strokeWidth="1"
                />
                <circle cx="0" cy="0" r="1" fill="rgba(56,189,248,0.14)" />
              </pattern>
              <radialGradient id="selo-core-glow" cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor="rgba(34,211,238,0.28)" />
                <stop offset="100%" stopColor="rgba(15,23,42,0.94)" />
              </radialGradient>
              <filter id="selo-neon-blur" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* PCB Background Grid & Decorative Outer Bus Lines */}
            <rect x="16" y="22" width="768" height="508" rx="18" fill="url(#selo-pcb-grid)" stroke="rgba(14,165,233,0.18)" strokeWidth="1.2" />

            {/* Subtle background peripheral PCB copper lines */}
            <g stroke="rgba(56,189,248,0.13)" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <path d="M 34 62 L 88 62 L 108 82" />
              <path d="M 34 74 L 82 74 L 102 94" />
              <path d="M 766 62 L 712 62 L 692 82" />
              <path d="M 766 74 L 718 74 L 698 94" />
              <path d="M 34 498 L 96 498 L 122 472" />
              <path d="M 766 498 L 704 498 L 678 472" />
              <path d="M 48 190 L 48 390" />
              <path d="M 752 190 L 752 390" />
              <circle cx="34" cy="62" r="3" />
              <circle cx="34" cy="74" r="3" />
              <circle cx="766" cy="62" r="3" />
              <circle cx="766" cy="74" r="3" />
              <circle cx="34" cy="498" r="3" />
              <circle cx="766" cy="498" r="3" />
            </g>

            {/* Real Signal Traces */}
            {TRACE_ROUTES.map((route, routeIdx) => {
              const traceState = snap.activeTraces[route.id];
              const isTraceActive = Boolean(traceState && traceState.until > nowMs);
              const isSelectedConn =
                selectedDescriptor.connectedTraces.includes(route.id);
              const involvesRelayOffline =
                (route.from === 'relay' || route.to === 'relay') &&
                connectionState === 'disconnected';

              const activeColor =
                traceState?.status === 'blocked'
                  ? '#F43F5E'
                  : traceState?.status === 'warn' || involvesRelayOffline
                  ? '#F59E0B'
                  : '#22D3EE';

              const baseColor = isSelectedConn
                ? 'rgba(56,189,248,0.52)'
                : involvesRelayOffline
                ? 'rgba(245,158,11,0.22)'
                : 'rgba(14,165,233,0.30)';

              const motionPath =
                traceState?.direction === 'reverse' ? route.reversePath : route.path;

              return (
                <g key={route.id}>
                  {/* Copper base trace */}
                  <path
                    d={route.path}
                    fill="none"
                    stroke={baseColor}
                    strokeWidth={isSelectedConn ? 3 : 2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {/* Continuous live standby current on powered modules */}
                  {!reducedMotion && !involvesRelayOffline && !isTraceActive && (
                    <circle
                      r="3.2"
                      fill="#38BDF8"
                      opacity="0.72"
                      filter="url(#selo-neon-blur)"
                    >
                      <animateMotion
                        dur={`${2.5 + (routeIdx % 3) * 0.35}s`}
                        repeatCount="indefinite"
                        path={routeIdx % 2 === 0 ? route.path : route.reversePath}
                      />
                    </circle>
                  )}
                  {/* Illuminated surge trace on active real operations */}
                  {isTraceActive && (
                    <>
                      <path
                        d={route.path}
                        fill="none"
                        stroke={activeColor}
                        strokeWidth="3.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        filter="url(#selo-neon-blur)"
                        opacity="0.95"
                      />
                      {!reducedMotion && (
                        <circle
                          r="5.5"
                          fill="#FFFFFF"
                          stroke={activeColor}
                          strokeWidth="2.5"
                          filter="url(#selo-neon-blur)"
                        >
                          <animateMotion dur="0.68s" repeatCount="indefinite" path={motionPath} />
                        </circle>
                      )}
                    </>
                  )}
                </g>
              );
            })}

            {/* Microchips */}
            {CHIPS.map((chip) => {
              const mod = snap.modules[chip.id];
              const isSelected = selectedChip === chip.id;
              const isRecent = mod.lastActiveAt > 0 && nowMs - mod.lastActiveAt < 1800;
              const tone = getChipStatusTone(
                chip.id,
                mod.lastStatus,
                isRecent,
                connectionState,
                auditSnapshot
              );

              const x = chip.cx - chip.w / 2;
              const y = chip.cy - chip.h / 2;
              const pinCountX = chip.isCenter ? 10 : 8;
              const pinCountY = chip.isCenter ? 6 : 4;

              return (
                <g
                  key={chip.id}
                  onClick={() => setSelectedChip(chip.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedChip(chip.id);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`Selecionar módulo ${chip.title}`}
                  className="cursor-pointer focus:outline-none"
                >
                  {/* Chip IC Pins (Top & Bottom) */}
                  {Array.from({ length: pinCountX }).map((_, idx) => {
                    const px = x + 16 + ((chip.w - 32) / Math.max(1, pinCountX - 1)) * idx;
                    return (
                      <g key={`px-${idx}`}>
                        <line
                          x1={px}
                          y1={y - 8}
                          x2={px}
                          y2={y}
                          stroke={isRecent ? tone.stroke : 'rgba(56,189,248,0.45)'}
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        />
                        <line
                          x1={px}
                          y1={y + chip.h}
                          x2={px}
                          y2={y + chip.h + 8}
                          stroke={isRecent ? tone.stroke : 'rgba(56,189,248,0.45)'}
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        />
                      </g>
                    );
                  })}

                  {/* Chip IC Pins (Left & Right) */}
                  {Array.from({ length: pinCountY }).map((_, idx) => {
                    const py = y + 16 + ((chip.h - 32) / Math.max(1, pinCountY - 1)) * idx;
                    return (
                      <g key={`py-${idx}`}>
                        <line
                          x1={x - 8}
                          y1={py}
                          x2={x}
                          y2={py}
                          stroke={isRecent ? tone.stroke : 'rgba(56,189,248,0.45)'}
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        />
                        <line
                          x1={x + chip.w}
                          y1={py}
                          x2={x + chip.w + 8}
                          y2={py}
                          stroke={isRecent ? tone.stroke : 'rgba(56,189,248,0.45)'}
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        />
                      </g>
                    );
                  })}

                  {/* Outer selection / active glow ring */}
                  {(isSelected || isRecent) && (
                    <rect
                      x={x - 4}
                      y={y - 4}
                      width={chip.w + 8}
                      height={chip.h + 8}
                      rx={chip.isCenter ? 18 : 14}
                      fill="none"
                      stroke={isRecent ? tone.stroke : '#38BDF8'}
                      strokeWidth={isRecent ? 2.2 : 1.5}
                      opacity={isRecent ? 0.9 : 0.65}
                      filter={isRecent ? 'url(#selo-neon-blur)' : undefined}
                    />
                  )}

                  {/* Microchip Body */}
                  <rect
                    x={x}
                    y={y}
                    width={chip.w}
                    height={chip.h}
                    rx={chip.isCenter ? 14 : 11}
                    fill={chip.isCenter ? 'url(#selo-core-glow)' : '#09152B'}
                    stroke={isSelected || isRecent ? tone.stroke : 'rgba(56,189,248,0.38)'}
                    strokeWidth={chip.isCenter ? 2.2 : 1.6}
                  />

                  {/* Inner die inset */}
                  <rect
                    x={x + 6}
                    y={y + 6}
                    width={chip.w - 12}
                    height={chip.h - 12}
                    rx={chip.isCenter ? 10 : 8}
                    fill="none"
                    stroke="rgba(148,163,184,0.14)"
                    strokeWidth="1"
                  />

                  {/* Live Status LED */}
                  <circle
                    cx={x + chip.w - 18}
                    cy={y + 18}
                    r={isRecent ? 5.2 : 4}
                    fill={tone.ledFill}
                    filter={isRecent ? 'url(#selo-neon-blur)' : undefined}
                  />

                  {/* Chip Title */}
                  <text
                    x={chip.cx}
                    y={chip.isCenter ? chip.cy - 10 : chip.cy - 8}
                    textAnchor="middle"
                    fill="#F8FAFC"
                    fontSize={chip.isCenter ? 16 : 13}
                    fontWeight="700"
                    fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                  >
                    {chip.shortTitle}
                  </text>

                  {/* Chip Subtitle */}
                  <text
                    x={chip.cx}
                    y={chip.isCenter ? chip.cy + 11 : chip.cy + 10}
                    textAnchor="middle"
                    fill="#7DD3FC"
                    fontSize={chip.isCenter ? 11.5 : 10}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {chip.subtitle}
                  </text>

                  {/* Live Ops Counter */}
                  <text
                    x={chip.cx}
                    y={chip.isCenter ? chip.cy + 34 : chip.cy + 27}
                    textAnchor="middle"
                    fill={isRecent ? '#67E8F9' : '#94A3B8'}
                    fontSize="10.5"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {mod.opsCount} ops
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Right / Bottom Inspector & Live Signal Stream */}
        <aside className="flex-1 min-h-0 w-full lg:flex-none lg:w-[370px] lg:h-full border-t lg:border-t-0 lg:border-l border-sky-950/80 bg-[#060E20] flex flex-col overflow-y-auto lg:overflow-hidden">
          {/* Selected Chip Inspector */}
          <div className="shrink-0 p-3 sm:p-4 border-b border-sky-950/70 space-y-2 sm:space-y-3">
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-cyan-300 shrink-0">
                  <ChipIcon id={selectedDescriptor.id} className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white leading-tight">
                    {selectedDescriptor.title}
                  </h3>
                  <p className="text-[11px] font-mono text-sky-300/80 leading-tight mt-0.5">
                    {selectedDescriptor.subtitle}
                  </p>
                </div>
              </div>
              <span className={`text-xs font-semibold shrink-0 text-right ${selectedTone.glowClass}`}>
                {selectedTone.stateLabel}
              </span>
            </div>

            <p className="text-xs text-slate-300 leading-snug sm:leading-relaxed">
              {selectedDescriptor.roleDescription}
            </p>

            {/* Unboxed Tabular Metrics */}
            <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-slate-800/80">
              <div>
                <div className="text-[11px] text-slate-400">Operações</div>
                <div className="text-sm font-mono font-bold text-white tabular-nums">
                  {selectedStats.opsCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Tráfego</div>
                <div className="text-sm font-mono font-bold text-cyan-300 tabular-nums">
                  {formatBytesCompact(selectedStats.bytesProcessed)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Último pulso</div>
                <div className="text-sm font-mono font-bold text-slate-200 tabular-nums">
                  {formatClock(selectedStats.lastActiveAt)}
                </div>
              </div>
            </div>

            <div className="space-y-0.5 text-[11px] text-slate-400 leading-snug">
              {selectedRealtimeFacts.map((fact) => (
                <div key={fact}>
                  · {fact}
                </div>
              ))}
            </div>
          </div>

          {/* Live Signal Stream */}
          <div className="shrink-0 lg:flex-1 lg:min-h-0 flex flex-col lg:overflow-hidden">
            <div className="shrink-0 flex items-center justify-between px-3.5 sm:px-4 py-2 border-b border-sky-950/60">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Activity className="w-3.5 h-3.5 text-cyan-400" />
                <span>Sinais ao Vivo na Placa</span>
              </div>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {snap.recentPulses.length} eventos
              </span>
            </div>

            <div className="lg:flex-1 lg:overflow-y-auto px-3.5 sm:px-4 py-2 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-1.5">
              {snap.recentPulses.length === 0 ? (
                <div className="py-8 text-center space-y-2">
                  <Radio className="w-6 h-6 text-slate-600 mx-auto" />
                  <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                    Monitorando em tempo real. Novos pacotes, mensagens e bloqueios de segurança aparecerão aqui automaticamente.
                  </p>
                </div>
              ) : (
                snap.recentPulses.map((ev) => {
                  const chipMeta = CHIPS.find((c) => c.id === ev.module);
                  const toneText =
                    ev.status === 'blocked'
                      ? 'text-rose-400'
                      : ev.status === 'warn'
                      ? 'text-amber-300'
                      : 'text-cyan-300';

                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelectedChip(ev.module)}
                      className="w-full text-left py-2 border-b border-slate-800/60 last:border-b-0 hover:bg-sky-950/30 rounded-lg px-2 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {ev.direction === 'out' ? (
                            <ArrowUpRight className={`w-3.5 h-3.5 shrink-0 ${toneText}`} />
                          ) : ev.direction === 'in' ? (
                            <ArrowDownLeft className={`w-3.5 h-3.5 shrink-0 ${toneText}`} />
                          ) : ev.direction === 'block' ? (
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                          ) : (
                            <Activity className={`w-3.5 h-3.5 shrink-0 ${toneText}`} />
                          )}
                          <span className="text-xs font-semibold text-slate-100 truncate">
                            {ev.label}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                          {formatClock(ev.timestamp)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400 pl-5">
                        <span className={toneText}>{chipMeta?.shortTitle || ev.module}</span>
                        {ev.bytes ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatBytesCompact(ev.bytes)}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
