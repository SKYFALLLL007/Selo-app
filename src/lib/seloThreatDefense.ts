/**
 * Selo Threat Defense Engine (Sandbox & Honeypot Guard)
 *
 * Inspeciona anexos antes da abertura/envio na Sandbox E2EE e registra
 * bloqueios reais no Selo Sentinel AI™.
 */

import { seloSentinelAI } from './seloSentinelAI';
import { seloMotorTelemetry } from './seloMotorTelemetry';

export interface SandboxInspectionResult {
  isSafe: boolean;
  sanitizedFilename: string;
  threatLevel: 'none' | 'low' | 'medium' | 'high';
  details: string;
}

const DANGEROUS_EXTENSIONS = [
  '.exe',
  '.bat',
  '.cmd',
  '.scr',
  '.pif',
  '.jar',
  '.apk.1',
  '.sh',
  '.vbs',
  '.vbe',
  '.ps1',
  '.msi',
  '.com',
  '.hta',
  '.cpl',
  '.dll',
];

const DANGEROUS_MIMES = new Set([
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-executable',
  'application/x-dosexec',
  'application/x-sh',
  'application/x-csh',
  'application/x-bat',
  'text/javascript',
  'application/javascript',
]);

class SeloThreatDefenseEngine {
  /**
   * Sandbox Isolation Inspector:
   * Verifica arquivos recebidos ou prestes a serem enviados antes de gravar ou abrir.
   */
  public inspectFileInSandbox(
    filename: string,
    mimeType: string,
    sizeBytes: number,
    direction: 'incoming' | 'outgoing' = 'incoming'
  ): SandboxInspectionResult {
    const cleanName = (filename || 'arquivo')
      .replace(/\0/g, '')
      .replace(/[^a-zA-Z0-9_.\-() ]/g, '_')
      .trim() || 'arquivo';

    const lowerName = cleanName.toLowerCase();
    const lowerMime = (mimeType || '').split(';')[0].trim().toLowerCase();
    const directionLabel = direction === 'incoming' ? 'Anexo Recebido' : 'Anexo de Envio';

    const matchedExt = DANGEROUS_EXTENSIONS.find((ext) => lowerName.endsWith(ext));
    const isDangerousMime = DANGEROUS_MIMES.has(lowerMime);

    if (matchedExt || isDangerousMime) {
      const reason = matchedExt
        ? `Extensão executável/script perigosa (${matchedExt}) bloqueada pela Sandbox.`
        : `Tipo de arquivo executável/script (${lowerMime}) bloqueado pela Sandbox.`;

      seloSentinelAI.recordThreat({
        type: 'SANDBOX_ISOLATION',
        severity: 'high',
        source: directionLabel,
        description: `${reason} Arquivo "${cleanName}" foi barrado.`,
        mitigationAction:
          'Execução e armazenamento bloqueados automaticamente na Sandbox isolada.',
        dedupeKey: `sandbox-ext:${direction}:${cleanName}`,
        dedupeMs: 4_000,
      });

      return {
        isSafe: false,
        sanitizedFilename: cleanName,
        threatLevel: 'high',
        details: reason,
      };
    }

    if (sizeBytes > 100 * 1024 * 1024) {
      const reason = `Arquivo "${cleanName}" excede o limite seguro da Sandbox (${Math.round(sizeBytes / (1024 * 1024))} MB).`;
      seloSentinelAI.recordThreat({
        type: 'SANDBOX_ISOLATION',
        severity: 'medium',
        source: directionLabel,
        description: reason,
        mitigationAction: 'Payload excessivo descartado sem gravar em disco.',
        dedupeKey: `sandbox-size:${direction}:${cleanName}`,
        dedupeMs: 4_000,
      });

      return {
        isSafe: false,
        sanitizedFilename: cleanName,
        threatLevel: 'medium',
        details: reason,
      };
    }

    seloMotorTelemetry.emit({
      module: 'sandbox',
      trace: 'core-sandbox',
      traceDirection: direction === 'incoming' ? 'reverse' : 'forward',
      direction: direction === 'incoming' ? 'in' : 'out',
      label: `Sandbox aprovou ${cleanName}`,
      bytes: sizeBytes,
      status: 'active',
    });

    return {
      isSafe: true,
      sanitizedFilename: cleanName,
      threatLevel: 'none',
      details: 'Arquivo inspecionado e aprovado na Sandbox E2EE.',
    };
  }
}

export const seloThreatDefense = new SeloThreatDefenseEngine();
