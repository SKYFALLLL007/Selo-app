import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Zap,
  EyeOff,
  UserX,
  X,
  CheckCircle2,
  Brain,
  Keyboard,
} from 'lucide-react';

interface ProtectionSealProps {
  compact?: boolean;
}

export const ProtectionSeal: React.FC<ProtectionSealProps> = ({ compact = false }) => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        title="Selo de Proteção Criptográfica Ativo"
        aria-label="Abrir garantias do Selo de Proteção Criptográfica"
        className={`inline-flex items-center gap-1.5 rounded-full border transition-all cursor-pointer group select-none whitespace-nowrap shrink-0 ${
          compact
            ? 'px-2 py-0.5 text-[11px] font-semibold border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20'
            : 'px-2.5 py-1 text-xs font-semibold border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 hover:border-emerald-500/50 shadow-xs'
        }`}
      >
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
        </span>
        <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform" />
        <span className="tracking-tight whitespace-nowrap">Selo Protegido</span>
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-none sm:max-w-2xl h-dvh sm:h-auto sm:max-h-[92dvh] rounded-none sm:rounded-3xl border-0 sm:border sm:border-emerald-500/20 dark:sm:border-emerald-500/30 bg-white dark:bg-slate-900 px-3 py-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-7 shadow-2xl space-y-5 overflow-y-auto">
            {/* Header Badge */}
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="relative h-12 w-12 rounded-2xl bg-gradient-to-tr from-teal-700 to-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-700/20 shrink-0">
                  <ShieldCheck className="w-7 h-7" />
                  <span className="absolute -top-1 -right-1 flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-300 opacity-75" />
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-400" />
                  </span>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      Selo de Proteção Criptográfica
                    </h2>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 uppercase tracking-wider">
                      Ativo
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Garantia de ponta a ponta e anonimato auditável neste aparelho
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Status Banner */}
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm text-emerald-900 dark:text-emerald-200 space-y-1">
                <p className="font-semibold">Este aplicativo opera sob criptografia pura de ponta a ponta.</p>
                <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
                  Suas chaves privadas nunca saem do seu dispositivo. Nenhuma conversa é enviada para servidores de armazenamento.
                </p>
              </div>
            </div>

            {/* Cryptographic Pillars */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Camadas de Blindagem do Selo
              </h3>

              <div className="grid gap-2 text-xs">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex items-start gap-3">
                  <div className="h-7 w-7 rounded-lg bg-teal-100 dark:bg-teal-950/80 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Criptografia ECDH P-256 + AES-256-GCM
                    </h4>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                      Padrão de alta segurança da Web Cryptography API do próprio navegador. Cada mensagem tem integridade autenticada.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex items-start gap-3">
                  <div className="h-7 w-7 rounded-lg bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Segredo Futuro Perfeito (Double Ratchet)
                    </h4>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                      As chaves evoluem a cada mensagem e as chaves antigas são destruídas. Mesmo que uma chave fosse exposta, mensagens passadas e futuras continuam seguras.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex items-start gap-3">
                  <div className="h-7 w-7 rounded-lg bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <EyeOff className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Visualização Única Instantânea (1x)
                    </h4>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                      Fotos ou áudios temporários que se autodestroem na hora que o destinatário abre ou escuta pela primeira vez.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex items-start gap-3">
                  <div className="h-7 w-7 rounded-lg bg-teal-100 dark:bg-teal-950/80 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <Brain className="w-4 h-4 animate-pulse" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Selo Sentinel AI™ (Guardian de Segurança)
                    </h4>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                      Monitoramento heurístico autônomo, detecção de anomalias em tempo real e barreiras contra ataques, operando sem comprometer a privacidade E2EE.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex items-start gap-3">
                  <div className="h-7 w-7 rounded-lg bg-purple-100 dark:bg-purple-950/80 text-purple-700 dark:text-purple-400 flex items-center justify-center shrink-0">
                    <UserX className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Anonimato por Design
                    </h4>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                      Zero número de telefone, zero e-mail, zero rastreadores e zero metadados gravados.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex items-start gap-3">
                  <div className="h-7 w-7 rounded-lg bg-teal-100 dark:bg-teal-950/80 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <Keyboard className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Teclado Anônimo com Corretor Local
                    </h4>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                      Bloqueia histórico e envio do teclado externo. O corretor inteligente e o autocompletar rodam 100% na memória do SeloChat sem salvar rastros.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex justify-end pt-1 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold cursor-pointer transition-colors"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
