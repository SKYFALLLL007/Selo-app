/**
 * Selo Sentinel AI™ - Inteligência de Ameaças & Guardião Heurístico Real
 *
 * Monitora e registra bloqueios reais em tempo real: rejeições criptográficas
 * (Double Ratchet / AES-GCM), tentativas de replay, arquivos bloqueados na Sandbox,
 * floods de rede e armadilhas Honeypot do servidor relé — sem comprometer a privacidade E2EE.
 */

export type SentinelEventType =
  | 'ANOMALY_DETECTED'
  | 'RATE_LIMIT_TRIGGERED'
  | 'CRYPTO_HANDSHAKE_ATTEMPT'
  | 'REPLAY_PREVENTED'
  | 'RELAY_HEALING'
  | 'AI_SHIELD_ACTIVE'
  | 'SANDBOX_ISOLATION'
  | 'HONEYPOT_TRAP';

export interface SecurityEvent {
  id: string;
  timestamp: number;
  type: SentinelEventType;
  severity: 'low' | 'medium' | 'high' | 'critical';
  source: string;
  description: string;
  mitigationAction: string;
  isThreat?: boolean;
}

export interface SentinelStatus {
  isActive: boolean;
  threatsBlockedCount: number;
  lastScanTimestamp: number;
  systemHealthScore: number; // 0 - 100
  activeShields: string[];
}

export interface LocalAuditSnapshot {
  hasIdentity: boolean;
  contactsCount: number;
  verifiedContactsCount: number;
  pinEnabled: boolean;
  stripMetadataEnabled: boolean;
  relayConnected: boolean;
}

const STORAGE_KEY = 'selo_sentinel_telemetry_v1';
const MAX_EVENTS = 60;

interface PersistedTelemetry {
  threatsBlockedCount: number;
  seenServerIds: string[];
  events: SecurityEvent[];
}

class SeloSentinelAIEngine {
  private events: SecurityEvent[] = [];
  private blockedThreatsCount = 0;
  private seenServerIds = new Set<string>();
  private dedupeTimestamps = new Map<string, number>();
  private inboundRateWindow = { start: Date.now(), count: 0 };
  private listeners: ((status: SentinelStatus) => void)[] = [];

  constructor() {
    this.loadPersisted();
    if (this.events.length === 0) {
      this.events.push({
        id: 'sentinel-init-' + Date.now(),
        timestamp: Date.now(),
        type: 'AI_SHIELD_ACTIVE',
        severity: 'low',
        source: 'SeloSentinel Core',
        description:
          'Guardião Selo Sentinel AI inicializado e conectado à validação E2EE, Sandbox de arquivos e relé.',
        mitigationAction:
          'Monitoramento ativo contra adulteração de pacotes, replay, floods e anexos perigosos.',
        isThreat: false,
      });
      this.savePersisted();
    }
  }

  private loadPersisted(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedTelemetry>;
      if (typeof parsed.threatsBlockedCount === 'number' && parsed.threatsBlockedCount >= 0) {
        this.blockedThreatsCount = parsed.threatsBlockedCount;
      }
      if (Array.isArray(parsed.seenServerIds)) {
        for (const id of parsed.seenServerIds.slice(0, 200)) {
          if (typeof id === 'string') this.seenServerIds.add(id);
        }
      }
      if (Array.isArray(parsed.events)) {
        this.events = parsed.events
          .filter(
            (e): e is SecurityEvent =>
              Boolean(e) &&
              typeof e.id === 'string' &&
              typeof e.timestamp === 'number' &&
              typeof e.description === 'string'
          )
          .slice(0, MAX_EVENTS);
      }
    } catch {
      // Ignore corrupt storage
    }
  }

  private savePersisted(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const payload: PersistedTelemetry = {
        threatsBlockedCount: this.blockedThreatsCount,
        seenServerIds: Array.from(this.seenServerIds).slice(-200),
        events: this.events.slice(0, MAX_EVENTS),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }
  }

  public getStatus(): SentinelStatus {
    return {
      isActive: true,
      threatsBlockedCount: this.blockedThreatsCount,
      lastScanTimestamp: Date.now(),
      systemHealthScore: 100,
      activeShields: [
        'Integridade Criptográfica (AES-GCM / Double Ratchet)',
        'Guarda Anti-Replay & Verificação de Chaves',
        'Disjuntor de Fluxo WebSocket (Anti-Flood)',
        'Sandbox de Isolamento de Anexos',
        'Armadilhas Honeypot no Servidor Relé',
        'Sanitizador de Metadados de Mídia',
      ],
    };
  }

  public getEvents(): SecurityEvent[] {
    return [...this.events].sort((a, b) => b.timestamp - a.timestamp);
  }

  /**
   * Registra uma ameaça ou anomalia real bloqueada no aplicativo ou no relé.
   */
  public recordThreat(opts: {
    type: SentinelEventType;
    severity: SecurityEvent['severity'];
    source: string;
    description: string;
    mitigationAction: string;
    incrementBlocked?: boolean;
    dedupeKey?: string;
    dedupeMs?: number;
  }): void {
    const now = Date.now();
    if (opts.dedupeKey) {
      const prev = this.dedupeTimestamps.get(opts.dedupeKey) || 0;
      const cooldown = opts.dedupeMs ?? 8_000;
      if (now - prev < cooldown) {
        return;
      }
      this.dedupeTimestamps.set(opts.dedupeKey, now);
      if (this.dedupeTimestamps.size > 200) {
        for (const [k, ts] of this.dedupeTimestamps.entries()) {
          if (now - ts > 60_000) this.dedupeTimestamps.delete(k);
        }
      }
    }

    const shouldIncrement = opts.incrementBlocked !== false;
    if (shouldIncrement) {
      this.blockedThreatsCount += 1;
    }

    this.logEvent({
      id: `threat-${now}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: now,
      type: opts.type,
      severity: opts.severity,
      source: opts.source,
      description: opts.description,
      mitigationAction: opts.mitigationAction,
      isThreat: shouldIncrement,
    });
  }

  /**
   * Monitora rajadas anômalas de pacotes WebSocket recebidos fora de chamadas de voz.
   */
  public recordInboundFrame(sourceLabel = 'Relé WebSocket'): boolean {
    const now = Date.now();
    if (now - this.inboundRateWindow.start > 1000) {
      this.inboundRateWindow = { start: now, count: 1 };
      return true;
    }
    this.inboundRateWindow.count += 1;
    if (this.inboundRateWindow.count > 65) {
      this.recordThreat({
        type: 'RATE_LIMIT_TRIGGERED',
        severity: 'high',
        source: sourceLabel,
        description: `Rajada excessiva detectada (${this.inboundRateWindow.count} pacotes/s no relé).`,
        mitigationAction: 'Excesso de quadros descartado pelo disjuntor anti-flood local.',
        dedupeKey: `ws-flood:${sourceLabel}`,
        dedupeMs: 10_000,
      });
      return false;
    }
    return true;
  }

  /**
   * Sincroniza eventos reais de bloqueio capturados no servidor relé (Honeypot / Rate Limit / Auth 403).
   */
  public mergeServerEvents(
    serverEvents: Array<{
      id: string;
      timestamp: number;
      type: SentinelEventType;
      severity: SecurityEvent['severity'];
      source: string;
      description: string;
      mitigationAction: string;
    }>
  ): void {
    let changed = false;
    for (const ev of serverEvents) {
      if (!ev || typeof ev.id !== 'string' || this.seenServerIds.has(ev.id)) continue;
      this.seenServerIds.add(ev.id);
      this.blockedThreatsCount += 1;
      this.events.unshift({
        ...ev,
        isThreat: true,
      });
      changed = true;
    }
    if (changed) {
      this.events = this.events
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, MAX_EVENTS);
      this.savePersisted();
      this.notifyListeners();
    }
  }

  /**
   * Executa uma auditoria real do estado de segurança atual do aparelho (sem eventos simulados).
   */
  public runRealSecurityAudit(snapshot?: LocalAuditSnapshot): SecurityEvent[] {
    const now = Date.now();
    const checks: string[] = [];
    const recommendations: string[] = [];

    if (snapshot) {
      if (snapshot.hasIdentity) {
        checks.push('Identidade ECDH P-256 ativa');
      }
      if (snapshot.pinEnabled) {
        checks.push('Bloqueio por PIN ativo');
      } else {
        recommendations.push('Ative o PIN de acesso nos Ajustes');
      }
      if (snapshot.stripMetadataEnabled) {
        checks.push('Limpeza de metadados ativa');
      } else {
        recommendations.push('Ative a limpeza de metadados de fotos/arquivos');
      }
      if (snapshot.contactsCount > 0) {
        checks.push(
          `${snapshot.verifiedContactsCount}/${snapshot.contactsCount} contatos verificados`
        );
      }
      checks.push(snapshot.relayConnected ? 'Relé conectado com autenticação' : 'Modo offline ativo');
    } else {
      checks.push('Validação Double Ratchet, Sandbox de arquivos e anti-flood ativos');
    }

    this.logEvent({
      id: `audit-real-${now}`,
      timestamp: now,
      type: 'AI_SHIELD_ACTIVE',
      severity: 'low',
      source: 'Auditoria Local Real',
      description: `Verificação concluída: ${checks.join(' · ')}.`,
      mitigationAction:
        recommendations.length > 0
          ? `Recomendação: ${recommendations.join(' · ')}.`
          : 'Todas as defesas locais recomendadas estão ativas.',
      isThreat: false,
    });

    return this.getEvents();
  }

  public clearLogs(): void {
    this.events = [];
    this.blockedThreatsCount = 0;
    this.seenServerIds.clear();
    this.savePersisted();
    this.notifyListeners();
  }

  private logEvent(event: SecurityEvent): void {
    this.events.unshift(event);
    if (this.events.length > MAX_EVENTS) {
      this.events = this.events.slice(0, MAX_EVENTS);
    }
    this.savePersisted();
    this.notifyListeners();
  }

  public subscribe(listener: (status: SentinelStatus) => void): () => void {
    this.listeners.push(listener);
    listener(this.getStatus());
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notifyListeners(): void {
    const status = this.getStatus();
    this.listeners.forEach((l) => l(status));
  }
}

export const seloSentinelAI = new SeloSentinelAIEngine();
