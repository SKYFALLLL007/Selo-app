import React, { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  ShieldCheck,
  ShieldAlert,
  Activity,
  Zap,
  RefreshCw,
  CheckCircle2,
  Lock,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { computeRelayAuthProof } from '../lib/crypto';
import {
  seloSentinelAI,
  type LocalAuditSnapshot,
  type SecurityEvent,
  type SentinelEventType,
  type SentinelStatus,
} from '../lib/seloSentinelAI';
import { buildApiUrl, isRelayServerAvailable } from '../lib/serverEndpoint';
import type { UserIdentity } from '../types';

interface SeloSentinelModalProps {
  identity?: UserIdentity | null;
  auditSnapshot?: LocalAuditSnapshot;
  onClose: () => void;
}

export const SeloSentinelModal: React.FC<SeloSentinelModalProps> = ({
  identity,
  auditSnapshot,
  onClose,
}) => {
  const [status, setStatus] = useState<SentinelStatus>(seloSentinelAI.getStatus());
  const [events, setEvents] = useState<SecurityEvent[]>(seloSentinelAI.getEvents());
  const [isAuditing, setIsAuditing] = useState(false);

  const syncServerTelemetry = useCallback(async () => {
    if (!isRelayServerAvailable() || !identity) return;
    try {
      const chRes = await fetch(buildApiUrl('/api/auth/challenge'), {
        cache: 'no-store',
        signal: AbortSignal.timeout(3000),
      });
      if (!chRes.ok) return;
      const chData = (await chRes.json()) as {
        ok?: boolean;
        nonce?: string;
        serverPublicKeyJwk?: UserIdentity['publicKeyJwk'];
      };
      if (!chData.ok || !chData.nonce || !chData.serverPublicKeyJwk) return;

      const proof = await computeRelayAuthProof(
        identity.privateKeyJwk,
        chData.serverPublicKeyJwk,
        chData.nonce,
        identity.peerId
      );

      const tokRes = await fetch(buildApiUrl('/api/sentinel/token'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          peerId: identity.peerId,
          publicKeyJwk: identity.publicKeyJwk,
          nonce: chData.nonce,
          proof,
        }),
        signal: AbortSignal.timeout(3000),
      });
      if (!tokRes.ok) return;
      const tokData = (await tokRes.json()) as { ok?: boolean; token?: string };
      if (!tokData.ok || !tokData.token) return;

      const res = await fetch(buildApiUrl('/api/sentinel/events'), {
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${tokData.token}`,
        },
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        events?: Array<{
          id: string;
          timestamp: number;
          type: SentinelEventType;
          severity: 'low' | 'medium' | 'high' | 'critical';
          source: string;
          description: string;
          mitigationAction: string;
        }>;
      };
      if (data.ok && Array.isArray(data.events)) {
        seloSentinelAI.mergeServerEvents(data.events);
      }
    } catch {
      // Offline or relay unavailable; keep local telemetry intact
    }
  }, [identity]);

  useEffect(() => {
    const unsub = seloSentinelAI.subscribe((newStatus) => {
      setStatus(newStatus);
      setEvents(seloSentinelAI.getEvents());
    });
    void syncServerTelemetry();
    return unsub;
  }, [syncServerTelemetry]);

  const handleRunAudit = async () => {
    setIsAuditing(true);
    await syncServerTelemetry();
    seloSentinelAI.runRealSecurityAudit(auditSnapshot);
    setIsAuditing(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 bg-gradient-to-r from-teal-500/10 via-indigo-500/10 to-transparent">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-teal-500/20 flex items-center justify-center text-teal-600 dark:text-teal-400">
              <Brain className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                Selo Sentinel AI™
                <span className="text-xs px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 font-medium">
                  Escudo Ativo
                </span>
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Defesa em Tempo Real, Sandbox de Anexos & Guardião E2EE
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 rounded-xl text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Grade de Métricas */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/50 flex flex-col justify-between">
              <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Saúde do Sistema</span>
                <Activity className="w-4 h-4 text-teal-500" />
              </div>
              <div className="flex items-baseline space-x-2">
                <span className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                  {status.systemHealthScore}%
                </span>
                <span className="text-xs text-teal-600 dark:text-teal-400 font-medium">Ótimo</span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/50 flex flex-col justify-between">
              <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Ameaças Bloqueadas</span>
                <ShieldCheck className="w-4 h-4 text-indigo-500" />
              </div>
              <div className="flex items-baseline space-x-2">
                <span className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                  {status.threatsBlockedCount}
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  Bloqueios reais
                </span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/50 flex flex-col justify-between">
              <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Privacidade E2EE</span>
                <Lock className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="flex items-baseline space-x-2">
                <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                  100% Selado
                </span>
                <span className="text-xs text-zinc-500">Zero texto exposto</span>
              </div>
            </div>
          </div>

          {/* Escudos Ativos */}
          <div className="p-4 rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900/50">
            <h3 className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-300 mb-3 flex items-center gap-2">
              <Zap className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Camadas de Proteção Reais Ativas
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {status.activeShields.map((shield, i) => (
                <div
                  key={i}
                  className="flex items-center space-x-2 text-xs text-zinc-700 dark:text-zinc-300 bg-white dark:bg-zinc-900 px-3 py-2 rounded-lg border border-teal-100 dark:border-teal-900/30"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span className="font-medium">{shield}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Logs de Auditoria / Telemetria */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <Server className="w-4 h-4 text-zinc-500" />
                Registro Real de Bloqueios & Auditoria
              </h3>
              <div className="flex items-center gap-2">
                {events.length > 0 && (
                  <button
                    type="button"
                    onClick={() => seloSentinelAI.clearLogs()}
                    title="Limpar registros"
                    className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpar</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleRunAudit()}
                  disabled={isAuditing}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isAuditing ? 'animate-spin' : ''}`} />
                  <span>{isAuditing ? 'Verificando...' : 'Verificar Agora'}</span>
                </button>
              </div>
            </div>

            {events.length === 0 ? (
              <div className="p-5 rounded-xl bg-zinc-50 dark:bg-zinc-800/30 border border-zinc-200/80 dark:border-zinc-700/50 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Nenhuma ameaça ou anomalia detectada. O monitoramento em tempo real permanece ativo.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {events.map((ev) => (
                  <div
                    key={ev.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-700/50 flex flex-col space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                        {ev.severity === 'high' || ev.severity === 'critical' ? (
                          <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                        )}
                        <span>{ev.type}</span>
                        <span className="text-[10px] font-normal text-zinc-500 dark:text-zinc-400">
                          · {ev.source}
                        </span>
                      </span>
                      <span className="text-[10px] text-zinc-400 shrink-0">
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <p className="text-zinc-600 dark:text-zinc-300">{ev.description}</p>
                    <div className="text-[11px] text-teal-600 dark:text-teal-400 font-medium bg-teal-50 dark:bg-teal-950/40 px-2 py-1 rounded">
                      Ação: {ev.mitigationAction}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Rodapé */}
        <div className="px-6 py-4 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 flex items-center justify-between text-xs text-zinc-500">
          <span>Protegido pela Arquitetura Zero-Knowledge do Selo</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 font-medium transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
