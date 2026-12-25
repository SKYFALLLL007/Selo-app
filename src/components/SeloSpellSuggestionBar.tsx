import React from 'react';
import { Check, Sparkles, ShieldCheck } from 'lucide-react';
import type { SpellCheckResult } from '../lib/seloSpellEngine';

interface SeloSpellSuggestionBarProps {
  result: SpellCheckResult | null;
  visible: boolean;
  onApply: (replacement: string, start: number, end: number) => void;
  onDismiss?: () => void;
}

export const SeloSpellSuggestionBar: React.FC<SeloSpellSuggestionBarProps> = ({
  result,
  visible,
  onApply,
}) => {
  if (!visible || !result || result.suggestions.length === 0) {
    return null;
  }

  const { rawWord, startIndex, endIndex, hasError, isPrefix, suggestions } = result;

  // Filtra sugestões únicas
  const uniqueSuggestions = Array.from(new Set(suggestions)).slice(0, 3);
  if (uniqueSuggestions.length === 0) return null;

  return (
    <div
      className="flex items-center justify-between gap-1.5 px-3 py-1.5 bg-slate-100/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800/80 text-xs select-none transition-all duration-150 animate-in fade-in slide-in-from-bottom-1"
      role="toolbar"
      aria-label="Sugestões de palavras do corretor anônimo"
    >
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 min-w-0 flex-1">
        {uniqueSuggestions.map((sug, idx) => {
          const isRaw = sug.toLowerCase() === rawWord.toLowerCase();
          const isTopFix = idx === 0 && (hasError || isPrefix);

          return (
            <button
              key={`${sug}-${idx}`}
              type="button"
              onMouseDown={(e) => {
                // Impede que o botão roube o foco antes do clique ser processado
                e.preventDefault();
              }}
              onClick={() => onApply(sug, startIndex, endIndex)}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-medium transition-all shrink-0 cursor-pointer active:scale-95 ${
                isTopFix
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs font-semibold'
                  : isRaw
                  ? 'bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                  : 'bg-white hover:bg-slate-50 dark:bg-slate-800/80 dark:hover:bg-slate-700/80 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
              }`}
              title={
                isTopFix
                  ? `Corrigir "${rawWord}" para "${sug}"`
                  : isRaw
                  ? `Manter "${rawWord}" como está`
                  : `Inserir "${sug}"`
              }
            >
              {isTopFix && (hasError ? <Check className="w-3 h-3 shrink-0" /> : <Sparkles className="w-3 h-3 shrink-0" />)}
              <span className="truncate max-w-[120px]">{sug}</span>
            </button>
          );
        })}
      </div>

      <div
        className="hidden sm:inline-flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-medium shrink-0 ml-1 opacity-80"
        title="Corretor e autocompletar 100% local e anônimo: zero histórico, sem internet e sem salvar em disco"
      >
        <ShieldCheck className="w-3 h-3" />
        <span className="hidden md:inline">Anônimo</span>
      </div>
    </div>
  );
};
