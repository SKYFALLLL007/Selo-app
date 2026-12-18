import React, { useEffect, useState } from 'react';
import {
  Brain,
  ShieldCheck,
  ShieldAlert,
  Activity,
  Zap,
  RefreshCw,
  CheckCircle2,
  Lock,
  Radio,
  X,
  Cpu,
  Server,
  AlertTriangle
} from 'lucide-react';
import { seloSentinelAI, type SentinelStatus, type SecurityEvent } from '../lib/seloSentinelAI';

interface SeloSentinelModalProps {
  onClose: () => void;
}

export const SeloSentinelModal: React.FC<SeloSentinelModalProps> = ({ onClose }) => {
  const [status, setStatus] = useState<SentinelStatus>(seloSentinelAI.getStatus());
  const [events, setEvents] = useState<SecurityEvent[]>(seloSentinelAI.getEvents());
  const [isAuditing, setIsAuditing] = useState(false);

  useEffect(() => {
    return seloSentinelAI.subscribe((newStatus) => {
      setStatus(newStatus);
      setEvents(seloSentinelAI.getEvents());
    });
  }, []);

  const handleRunAudit = () => {
    setIsAuditing(true);
    setTimeout(() => {
      seloSentinelAI.simulateSecurityAudit();
      setIsAuditing(false);
    }, 800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 bg-gradient-to-r from-teal-500/10 via-indigo-500/10 to-transparent">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-teal-500/20 flex items-center justify-center text-teal-600 dark:text-teal-400">
              <Brain className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                Selo Sentinel AI™
                <span className="text-xs px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 font-medium">
                  Active Shield
                </span>
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Autonomous Threat Intelligence & Heuristic E2EE Guardian
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">

          {/* Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/50 flex flex-col justify-between">
              <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">System Health</span>
                <Activity className="w-4 h-4 text-teal-500" />
              </div>
              <div className="flex items-baseline space-x-2">
                <span className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">{status.systemHealthScore}%</span>
                <span className="text-xs text-teal-600 dark:text-teal-400 font-medium">Optimal</span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/50 flex flex-col justify-between">
              <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Threats Blocked</span>
                <ShieldCheck className="w-4 h-4 text-indigo-500" />
              </div>
              <div className="flex items-baseline space-x-2">
                <span className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">{status.threatsBlockedCount}</span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">Attempts neutralized</span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/50 flex flex-col justify-between">
              <div className="flex items-center justify-between text-zinc-500 dark:text-zinc-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">E2EE Privacy</span>
                <Lock className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="flex items-baseline space-x-2">
                <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400">100% Sealed</span>
                <span className="text-xs text-zinc-500">Zero plaintext read</span>
              </div>
            </div>
          </div>

          {/* Active Shields Banner */}
          <div className="p-4 rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900/50">
            <h3 className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-300 mb-3 flex items-center gap-2">
              <Zap className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              Active Autonomous Protection Layers
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {status.activeShields.map((shield, i) => (
                <div key={i} className="flex items-center space-x-2 text-xs text-zinc-700 dark:text-zinc-300 bg-white dark:bg-zinc-900 px-3 py-2 rounded-lg border border-teal-100 dark:border-teal-900/30">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span className="font-medium">{shield}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Threat Logs / Audit Stream */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <Server className="w-4 h-4 text-zinc-500" />
                Autonomous Security Audit & Telemetry Log
              </h3>
              <button
                onClick={handleRunAudit}
                disabled={isAuditing}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-medium transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isAuditing ? 'animate-spin' : ''}`} />
                <span>{isAuditing ? 'Scanning...' : 'Run Security Probe'}</span>
              </button>
            </div>

            <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-700/50 flex flex-col space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                      {ev.severity === 'high' || ev.severity === 'critical' ? (
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5 text-teal-500" />
                      )}
                      {ev.type}
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-zinc-600 dark:text-zinc-300">{ev.description}</p>
                  <div className="text-[11px] text-teal-600 dark:text-teal-400 font-medium bg-teal-50 dark:bg-teal-950/40 px-2 py-1 rounded">
                    Action: {ev.mitigationAction}
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 flex items-center justify-between text-xs text-zinc-500">
          <span>Protected by Selo Zero-Knowledge AI Architecture</span>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-zinc-200 dark:bg-zinc-800 hover:bg-zinc-300 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 font-medium transition-colors"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
};
