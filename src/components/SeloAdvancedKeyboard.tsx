import React, { memo, useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowUp,
  Delete,
  CornerDownLeft,
  ChevronDown,
  Smile,
} from 'lucide-react';
import { seloSpellEngine, type SpellCheckResult } from '../lib/seloSpellEngine';

interface SeloAdvancedKeyboardProps {
  value: string;
  cursorPosition: number;
  onChange: (nextValue: string, nextCursor: number) => void;
  onSubmit: () => void;
  onClose: () => void;
  showSuggestions?: boolean;
  privacyLabel?: string;
}

type KeyboardMode = 'letters' | 'symbols_1' | 'symbols_2' | 'emojis';

const ACCENT_MAP: Record<string, string[]> = {
  a: ['á', 'à', 'ã', 'â', 'a'],
  A: ['Á', 'À', 'Ã', 'Â', 'A'],
  e: ['é', 'ê', 'e'],
  E: ['É', 'Ê', 'E'],
  i: ['í', 'i'],
  I: ['Í', 'I'],
  o: ['ó', 'ô', 'õ', 'o'],
  O: ['Ó', 'Ô', 'Õ', 'O'],
  u: ['ú', 'ü', 'u'],
  U: ['Ú', 'Ü', 'U'],
  c: ['ç', 'c'],
  C: ['Ç', 'C'],
};

const NUMBER_ROW = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const LETTER_ROW_1 = ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'];
const LETTER_ROW_2 = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'];
const LETTER_ROW_3 = ['z', 'x', 'c', 'v', 'b', 'n', 'm'];

const SYMBOLS_1_ROW_2 = ['@', '#', '$', '%', '&', '-', '+', '(', ')', '/'];
const SYMBOLS_1_ROW_3 = ['*', '"', "'", ':', ';', '!', '?', '_', '~'];
const SYMBOLS_1_ROW_4 = ['<', '>', '=', '{', '}', '[', ']'];

const SYMBOLS_2_ROW_2 = ['~', '`', '|', '•', '√', 'π', '÷', '×', '¶', '∆'];
const SYMBOLS_2_ROW_3 = ['£', '¢', '€', '¥', '^', '°', '=', '{', '}'];
const SYMBOLS_2_ROW_4 = ['\\', '©', '®', '™', '✓', '[', ']'];

const POPULAR_EMOJIS = [
  '😂', '❤️', '😍', '🤣', '😊', '😭', '🙏', '😘',
  '👍', '🥰', '😁', '🔥', '🎉', '✨', '👏', '🙌',
  '😅', '😉', '😎', '🤔', '😢', '😡', '😱', '🥳',
  '🤩', '😇', '🤗', '🤝', '👌', '✌️', '🤞', '💪',
  '💔', '💕', '💖', '💯', '✅', '❌', '⭐', '⚡',
  '👀', '🙈', '🙊', '💀', '🤯', '😴', '🤢', '🤧',
  '☕', '🍺', '🍻', '🍕', '🎂', '🌹', '🎁', '🏆',
  '🚀', '📱', '🔒', '🔑', '💬', '📍', '⏰', '🎵',
];

const SeloAdvancedKeyboardInner: React.FC<SeloAdvancedKeyboardProps> = ({
  value,
  cursorPosition,
  onChange,
  onSubmit,
  onClose,
  showSuggestions = true,
  privacyLabel = 'Teclado Seguro SeloChat · Sem histórico',
}) => {
  const [mode, setMode] = useState<KeyboardMode>('letters');
  const [shiftState, setShiftState] = useState<'off' | 'once' | 'caps'>('off');
  const [accentKey, setAccentKey] = useState<{ char: string; options: string[] } | null>(null);
  const [spellResult, setSpellResult] = useState<SpellCheckResult | null>(null);
  const [pressedKey, setPressedKey] = useState<string | null>(null);

  const valueRef = useRef(value);
  const cursorRef = useRef(cursorPosition);
  valueRef.current = value;
  cursorRef.current = cursorPosition;

  const shiftRef = useRef(shiftState);
  shiftRef.current = shiftState;

  const pendingAccentTouchesRef = useRef<
    Map<number, { char: string; timer: number; fired: boolean }>
  >(new Map());

  const backspaceHoldTimerRef = useRef<number | null>(null);
  const backspaceRepeatTimerRef = useRef<number | null>(null);
  const isBackspaceHoldingRef = useRef(false);

  const spellDebounceRef = useRef<number | null>(null);
  const lastShiftTapRef = useRef<number>(0);

  const triggerHapticLight = useCallback(() => {
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(5);
      }
    } catch {
      // Ignora erro
    }
  }, []);

  // Análise de sugestões assíncrona (debounced) para nunca travar a digitação nem o apagar contínuo
  useEffect(() => {
    if (!showSuggestions) {
      setSpellResult(null);
      return;
    }
    if (spellDebounceRef.current) window.clearTimeout(spellDebounceRef.current);
    const delay = isBackspaceHoldingRef.current ? 140 : 45;
    spellDebounceRef.current = window.setTimeout(() => {
      const res = seloSpellEngine.analyze(valueRef.current, cursorRef.current);
      setSpellResult(res);
    }, delay);

    return () => {
      if (spellDebounceRef.current) window.clearTimeout(spellDebounceRef.current);
    };
  }, [value, cursorPosition, showSuggestions]);

  // Aplica sugestão APENAS quando o usuário toca nela (nunca interfere por conta própria)
  const applySuggestion = useCallback(
    (replacement: string, start: number, end: number) => {
      triggerHapticLight();
      seloSpellEngine.learnWord(replacement, true);
      const currentVal = valueRef.current;
      const before = currentVal.slice(0, start);
      const after = currentVal.slice(end);
      const space = after.startsWith(' ') ? '' : ' ';
      const nextVal = `${before}${replacement}${space}${after}`;
      const nextPos = before.length + replacement.length + space.length;

      valueRef.current = nextVal;
      cursorRef.current = nextPos;
      onChange(nextVal, nextPos);
    },
    [onChange, triggerHapticLight]
  );

  // Mantém a palavra escrita pelo usuário, aprende na RAM da sessão e evita repetir correções indesejadas
  const handleKeepAndLearnWord = useCallback(
    (rawWord: string, unwantedSuggestion?: string) => {
      triggerHapticLight();
      seloSpellEngine.learnWord(rawWord, true);
      if (unwantedSuggestion && unwantedSuggestion.toLowerCase() !== rawWord.toLowerCase()) {
        seloSpellEngine.avoidCorrection(rawWord, unwantedSuggestion);
      }
      const res = seloSpellEngine.analyze(valueRef.current, cursorRef.current);
      setSpellResult(res);
    },
    [triggerHapticLight]
  );

  // Insere caractere na posição do cursor de forma instantânea
  const handleInsertChar = useCallback(
    (char: string) => {
      const currentVal = valueRef.current;
      const currentPos = Math.min(Math.max(0, cursorRef.current), currentVal.length);

      // Ao finalizar uma palavra (espaço ou pontuação), aprende na RAM efêmera se não for erro conhecido
      if (showSuggestions && (char === ' ' || char === ',' || char === '.' || char === '!' || char === '?')) {
        const { word } = seloSpellEngine.extractWordAtCursor(currentVal, currentPos);
        if (word.length >= 2) {
          seloSpellEngine.learnWord(word, false);
        }
      }

      const before = currentVal.slice(0, currentPos);
      const after = currentVal.slice(currentPos);
      const nextVal = before + char + after;
      const nextPos = currentPos + char.length;

      valueRef.current = nextVal;
      cursorRef.current = nextPos;
      onChange(nextVal, nextPos);

      if (shiftRef.current === 'once') {
        setShiftState('off');
      }
    },
    [onChange, showSuggestions]
  );

  // Apaga 1 caractere ou emoji completo (seguro contra closures antigas e pares substitutos UTF-16)
  const performDelete = useCallback(() => {
    const currentVal = valueRef.current;
    const currentPos = Math.min(Math.max(0, cursorRef.current), currentVal.length);
    if (currentPos <= 0 || currentVal.length === 0) return;

    const codeUnits = Array.from(currentVal.slice(0, currentPos));
    let removed = codeUnits.pop();
    while (removed === '\uFE0F' && codeUnits.length > 0) {
      removed = codeUnits.pop();
    }
    while (codeUnits.length > 0 && codeUnits[codeUnits.length - 1] === '\u200D') {
      codeUnits.pop();
      if (codeUnits.length > 0) {
        let prev = codeUnits.pop();
        while (prev === '\uFE0F' && codeUnits.length > 0) {
          prev = codeUnits.pop();
        }
      }
    }

    const before = codeUnits.join('');
    const after = currentVal.slice(currentPos);
    const nextVal = before + after;
    const nextPos = before.length;

    valueRef.current = nextVal;
    cursorRef.current = nextPos;
    onChange(nextVal, nextPos);
  }, [onChange]);

  const stopBackspace = useCallback(() => {
    isBackspaceHoldingRef.current = false;
    setPressedKey((k) => (k === 'BACKSPACE' ? null : k));
    if (backspaceHoldTimerRef.current) {
      window.clearTimeout(backspaceHoldTimerRef.current);
      backspaceHoldTimerRef.current = null;
    }
    if (backspaceRepeatTimerRef.current) {
      window.clearInterval(backspaceRepeatTimerRef.current);
      backspaceRepeatTimerRef.current = null;
    }
    // Atualiza sugestão logo após soltar o botão apagar
    if (showSuggestions) {
      const res = seloSpellEngine.analyze(valueRef.current, cursorRef.current);
      setSpellResult(res);
    }
  }, [showSuggestions]);

  const startBackspace = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignora caso pointer capture não seja suportado
      }

      stopBackspace();
      triggerHapticLight();
      setPressedKey('BACKSPACE');
      performDelete();

      // Pressionar e segurar apaga continuamente sem parar até soltar
      backspaceHoldTimerRef.current = window.setTimeout(() => {
        isBackspaceHoldingRef.current = true;
        backspaceRepeatTimerRef.current = window.setInterval(() => {
          performDelete();
        }, 48);
      }, 240);
    },
    [performDelete, stopBackspace, triggerHapticLight]
  );

  useEffect(() => {
    const handleWindowBlur = () => {
      stopBackspace();
      pendingAccentTouchesRef.current.forEach((entry) => {
        window.clearTimeout(entry.timer);
      });
      pendingAccentTouchesRef.current.clear();
    };
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      stopBackspace();
      pendingAccentTouchesRef.current.forEach((entry) => {
        window.clearTimeout(entry.timer);
      });
      pendingAccentTouchesRef.current.clear();
      if (spellDebounceRef.current) window.clearTimeout(spellDebounceRef.current);
    };
  }, [stopBackspace]);

  const handleShiftPress = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      triggerHapticLight();
      const now = Date.now();
      if (now - lastShiftTapRef.current < 320 && shiftRef.current !== 'caps') {
        setShiftState('caps');
      } else {
        setShiftState((prev) => (prev === 'off' ? 'once' : 'off'));
      }
      lastShiftTapRef.current = now;
    },
    [triggerHapticLight]
  );

  const flushPendingAccentTouches = useCallback(() => {
    const map = pendingAccentTouchesRef.current;
    if (map.size === 0) return;
    map.forEach((entry, pid) => {
      window.clearTimeout(entry.timer);
      if (!entry.fired) {
        handleInsertChar(entry.char);
      }
      map.delete(pid);
    });
  }, [handleInsertChar]);

  const handleLetterPointerDown = useCallback(
    (rawKey: string, e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      // Se o usuário já está tocando a próxima tecla antes de soltar a anterior (digitação rápida com 2 dedos),
      // confirma imediatamente a tecla anterior para nunca perder ou trocar letras.
      flushPendingAccentTouches();

      const displayChar = shiftRef.current !== 'off' ? rawKey.toUpperCase() : rawKey.toLowerCase();
      setPressedKey(rawKey);

      const accents = ACCENT_MAP[displayChar];
      if (!accents) {
        // Sem acento -> insere imediatamente no toque (0ms de atraso)
        handleInsertChar(displayChar);
        return;
      }

      // Tecla com acento -> rastreia por pointerId para digitação rápida ou segurar para acentos
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignora
      }

      const pid = e.pointerId;
      const timer = window.setTimeout(() => {
        const current = pendingAccentTouchesRef.current.get(pid);
        if (!current) return;
        current.fired = true;
        triggerHapticLight();
        setAccentKey({ char: current.char, options: accents });
      }, 320);

      pendingAccentTouchesRef.current.set(pid, {
        char: displayChar,
        timer,
        fired: false,
      });
    },
    [flushPendingAccentTouches, handleInsertChar, triggerHapticLight]
  );

  const handleLetterPointerUp = useCallback(
    (rawKey: string, e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      setPressedKey((k) => (k === rawKey ? null : k));

      const entry = pendingAccentTouchesRef.current.get(e.pointerId);
      if (entry) {
        window.clearTimeout(entry.timer);
        pendingAccentTouchesRef.current.delete(e.pointerId);
        if (!entry.fired) {
          handleInsertChar(entry.char);
        }
      }
    },
    [handleInsertChar]
  );

  const handleLetterPointerCancel = useCallback(
    (rawKey: string, e: React.PointerEvent<HTMLButtonElement>) => {
      setPressedKey((k) => (k === rawKey ? null : k));
      const entry = pendingAccentTouchesRef.current.get(e.pointerId);
      if (entry) {
        window.clearTimeout(entry.timer);
        pendingAccentTouchesRef.current.delete(e.pointerId);
      }
    },
    []
  );

  const handleInstantKeyDown = useCallback(
    (keyId: string, charToInsert: string, e: React.PointerEvent) => {
      e.preventDefault();
      setPressedKey(keyId);
      handleInsertChar(charToInsert);
    },
    [handleInsertChar]
  );

  // Lista única de sugestões limpas para a barra superior (nunca altera nada sem o usuário clicar)
  const visibleSuggestions: string[] = [];
  if (showSuggestions && spellResult && spellResult.suggestions.length > 0) {
    const rawLower = spellResult.rawWord.toLowerCase();
    // Mostra palavra principal sugerida e alternativas distintas
    for (const s of spellResult.suggestions) {
      if (s && !visibleSuggestions.some((x) => x.toLowerCase() === s.toLowerCase())) {
        visibleSuggestions.push(s);
      }
    }
    // Garante que se todas as sugestões forem iguais ao que foi digitado, ainda exibe de forma limpa
    if (visibleSuggestions.length === 1 && visibleSuggestions[0].toLowerCase() === rawLower && spellResult.isValid) {
      // mantém apenas 1 sugestão válida ou vazio discreto
    }
  }

  const activeSymbolsRow2 = mode === 'symbols_1' ? SYMBOLS_1_ROW_2 : SYMBOLS_2_ROW_2;
  const activeSymbolsRow3 = mode === 'symbols_1' ? SYMBOLS_1_ROW_3 : SYMBOLS_2_ROW_3;
  const activeSymbolsRow4 = mode === 'symbols_1' ? SYMBOLS_1_ROW_4 : SYMBOLS_2_ROW_4;

  return (
    <div
      className="w-full shrink-0 bg-[#ececee] border-t border-[#d8d8db] text-[#111111] select-none pb-[max(0.5rem,env(safe-area-inset-bottom))] z-50 touch-manipulation font-sans"
      style={{
        touchAction: 'manipulation',
        fontFamily: 'Roboto, "Noto Sans", system-ui, -apple-system, sans-serif',
      }}
      role="region"
      aria-label="Teclado Seguro SeloChat"
      onPointerDown={(e) => {
        // Impede que tocar na área do teclado tire o foco do input ativo
        if ((e.target as HTMLElement).tagName !== 'BUTTON') {
          e.preventDefault();
        }
      }}
    >
      {/* Barra de Sugestões Superior (Estilo Samsung Branco - Apenas sugere sem interferir) */}
      <div className="flex items-center justify-between border-b border-[#dcdcdf] bg-[#f4f4f6] h-10 px-1.5 gap-1">
        <div className="flex items-center flex-1 min-w-0 h-full overflow-x-auto no-scrollbar divide-x divide-[#dedee2]">
          {showSuggestions && visibleSuggestions.length > 0 && spellResult ? (
            <>
              {visibleSuggestions.slice(0, spellResult.hasError ? 2 : 3).map((sug, idx) => (
                <button
                  key={`${sug}-${idx}`}
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    applySuggestion(sug, spellResult.startIndex, spellResult.endIndex);
                  }}
                  className={`flex-1 min-w-[72px] h-full px-2 flex items-center justify-center text-[15px] cursor-pointer active:bg-[#e2e2e5] transition-colors truncate ${
                    idx === 0 && spellResult.hasError
                      ? 'font-semibold text-[#111111]'
                      : 'font-normal text-[#2b2b2b]'
                  }`}
                  title={`Inserir "${sug}"`}
                >
                  <span className="truncate">{sug}</span>
                </button>
              ))}
              {spellResult.hasError &&
                !visibleSuggestions.some(
                  (s) => s.toLowerCase() === spellResult.rawWord.toLowerCase()
                ) && (
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      handleKeepAndLearnWord(spellResult.rawWord, spellResult.primarySuggestion);
                    }}
                    className="min-w-[68px] max-w-[115px] h-full px-2 flex items-center justify-center text-[13px] font-medium text-[#555558] cursor-pointer active:bg-[#e2e2e5] transition-colors truncate"
                    title={`Aprender "${spellResult.rawWord}" nesta sessão e evitar esta correção`}
                  >
                    <span className="truncate">+ {spellResult.rawWord}</span>
                  </button>
                )}
            </>
          ) : (
            <div className="flex-1 flex items-center px-2.5 text-[12px] text-[#6b6b70] font-normal">
              <span className="truncate">
                {showSuggestions ? 'Sugestões em Português (BR)' : privacyLabel}
              </span>
            </div>
          )}
        </div>

        {/* Botão para fechar teclado sem abrir teclado do sistema */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            triggerHapticLight();
            const active = document.activeElement as HTMLElement | null;
            if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
              active.blur();
            }
            onClose();
          }}
          className="w-9 h-8 rounded-md flex items-center justify-center text-[#4a4a4e] active:bg-[#dedee2] transition-colors cursor-pointer shrink-0"
          title="Fechar teclado"
          aria-label="Fechar teclado"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
      </div>

      {/* Menu Flutuante de Acentuação (quando segura vogal ou C) */}
      {accentKey && (
        <div className="flex items-center justify-center gap-1.5 px-2 py-1.5 bg-[#e2e2e5] border-b border-[#cfcfd4] shadow-md">
          {accentKey.options.map((acc) => (
            <button
              key={acc}
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                handleInsertChar(acc);
                setAccentKey(null);
              }}
              className="min-w-[40px] h-11 px-2.5 rounded-[6px] bg-white active:bg-[#e3e3e6] text-[#111111] font-normal text-[22px] flex items-center justify-center cursor-pointer shadow-[0_1px_1.5px_rgba(0,0,0,0.24)]"
            >
              {acc}
            </button>
          ))}
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              setAccentKey(null);
            }}
            className="px-3 h-11 rounded-[6px] bg-[#d0d1d4] text-[#111111] text-xs font-semibold cursor-pointer shadow-[0_1px_1.2px_rgba(0,0,0,0.2)]"
          >
            ✕
          </button>
        </div>
      )}

      {/* Corpo das Teclas — Modelo Branco idêntico à foto */}
      <div className="flex flex-col gap-[8px] px-1 pt-2 pb-1 max-w-xl mx-auto">
        {mode === 'letters' ? (
          <>
            {/* Linha 1: 1 2 3 4 5 6 7 8 9 0 */}
            <div className="flex justify-center gap-[5px]">
              {NUMBER_ROW.map((n) => (
                <button
                  key={n}
                  type="button"
                  onPointerDown={(e) => handleInstantKeyDown(`n-${n}`, n, e)}
                  onPointerUp={() => setPressedKey(null)}
                  onPointerCancel={() => setPressedKey(null)}
                  className={`flex-1 min-w-0 h-[42px] rounded-[6px] text-[#111111] font-normal text-[22px] leading-none shadow-[0_1px_1px_rgba(0,0,0,0.24)] flex items-center justify-center cursor-pointer transition-colors ${
                    pressedKey === `n-${n}` ? 'bg-[#dedee1]' : 'bg-white'
                  }`}
                >
                  <span>{n}</span>
                </button>
              ))}
            </div>

            {/* Linha 2: q w e r t y u i o p */}
            <div className="flex justify-center gap-[5px]">
              {LETTER_ROW_1.map((k) => {
                const displayChar = shiftState !== 'off' ? k.toUpperCase() : k;
                return (
                  <button
                    key={k}
                    type="button"
                    onPointerDown={(e) => handleLetterPointerDown(k, e)}
                    onPointerUp={(e) => handleLetterPointerUp(k, e)}
                    onPointerCancel={(e) => handleLetterPointerCancel(k, e)}
                    className={`flex-1 min-w-0 h-[47px] rounded-[6px] text-[#111111] font-normal text-[24px] leading-none shadow-[0_1px_1px_rgba(0,0,0,0.24)] flex items-center justify-center cursor-pointer transition-colors ${
                      pressedKey === k ? 'bg-[#dedee1]' : 'bg-white'
                    }`}
                  >
                    <span>{displayChar}</span>
                  </button>
                );
              })}
            </div>

            {/* Linha 3: a s d f g h j k l (centralizada como na foto) */}
            <div className="flex justify-center gap-[5px] px-[5%]">
              {LETTER_ROW_2.map((k) => {
                const displayChar = shiftState !== 'off' ? k.toUpperCase() : k;
                return (
                  <button
                    key={k}
                    type="button"
                    onPointerDown={(e) => handleLetterPointerDown(k, e)}
                    onPointerUp={(e) => handleLetterPointerUp(k, e)}
                    onPointerCancel={(e) => handleLetterPointerCancel(k, e)}
                    className={`flex-1 min-w-0 h-[47px] rounded-[6px] text-[#111111] font-normal text-[24px] leading-none shadow-[0_1px_1px_rgba(0,0,0,0.24)] flex items-center justify-center cursor-pointer transition-colors ${
                      pressedKey === k ? 'bg-[#dedee1]' : 'bg-white'
                    }`}
                  >
                    <span>{displayChar}</span>
                  </button>
                );
              })}
            </div>

            {/* Linha 4: ⇧ z x c v b n m ⌫ */}
            <div className="flex justify-center gap-[5px]">
              <button
                type="button"
                onPointerDown={handleShiftPress}
                className={`w-[13.2%] min-w-[42px] h-[47px] rounded-[6px] flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.2)] transition-colors ${
                  shiftState === 'caps'
                    ? 'bg-[#111111] text-white'
                    : shiftState === 'once'
                    ? 'bg-[#bcbdc2] text-[#111111]'
                    : 'bg-[#d0d1d4] text-[#111111]'
                }`}
                title="Shift"
                aria-label="Shift / Maiúsculas"
              >
                <ArrowUp className={`w-[22px] h-[22px] ${shiftState !== 'off' ? 'stroke-[2.4]' : 'stroke-[1.7]'}`} />
              </button>

              {LETTER_ROW_3.map((k) => {
                const displayChar = shiftState !== 'off' ? k.toUpperCase() : k;
                return (
                  <button
                    key={k}
                    type="button"
                    onPointerDown={(e) => handleLetterPointerDown(k, e)}
                    onPointerUp={(e) => handleLetterPointerUp(k, e)}
                    onPointerCancel={(e) => handleLetterPointerCancel(k, e)}
                    className={`flex-1 min-w-0 h-[47px] rounded-[6px] text-[#111111] font-normal text-[24px] leading-none shadow-[0_1px_1px_rgba(0,0,0,0.24)] flex items-center justify-center cursor-pointer transition-colors ${
                      pressedKey === k ? 'bg-[#dedee1]' : 'bg-white'
                    }`}
                  >
                    <span>{displayChar}</span>
                  </button>
                );
              })}

              {/* Botão Apagar — Pressionar e segurar apaga continuamente sem parar */}
              <button
                type="button"
                onPointerDown={startBackspace}
                onPointerUp={stopBackspace}
                onPointerCancel={stopBackspace}
                onLostPointerCapture={stopBackspace}
                className={`w-[13.2%] min-w-[42px] h-[47px] rounded-[6px] text-[#111111] flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.2)] transition-colors ${
                  pressedKey === 'BACKSPACE' ? 'bg-[#b9babf]' : 'bg-[#d0d1d4]'
                }`}
                title="Apagar"
                aria-label="Apagar"
              >
                <Delete className="w-[22px] h-[22px] stroke-[1.7]" />
              </button>
            </div>
          </>
        ) : mode === 'emojis' ? (
          /* Painel de Emojis Mais Usados */
          <div className="h-[207px] flex flex-col gap-[6px]">
            <div className="h-[30px] flex items-center justify-between px-1">
              <span className="text-[12px] font-medium text-[#555558]">
                Emojis mais usados
              </span>
              <button
                type="button"
                onPointerDown={startBackspace}
                onPointerUp={stopBackspace}
                onPointerCancel={stopBackspace}
                onLostPointerCapture={stopBackspace}
                className={`px-3 h-[28px] rounded-[6px] text-[#111111] flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.2)] transition-colors ${
                  pressedKey === 'BACKSPACE' ? 'bg-[#b9babf]' : 'bg-[#d0d1d4]'
                }`}
                title="Apagar"
                aria-label="Apagar"
              >
                <Delete className="w-[18px] h-[18px] stroke-[1.7]" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-8 gap-[5px] pr-0.5 content-start">
              {POPULAR_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onPointerDown={(e) => handleInstantKeyDown(`em-${emoji}`, emoji, e)}
                  onPointerUp={() => setPressedKey(null)}
                  onPointerCancel={() => setPressedKey(null)}
                  className={`h-[40px] rounded-[6px] text-[24px] leading-none flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.16)] transition-colors ${
                    pressedKey === `em-${emoji}` ? 'bg-[#dedee1]' : 'bg-white'
                  }`}
                >
                  <span>{emoji}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* Modo Símbolos (!#1) */
          <>
            <div className="flex justify-center gap-[5px]">
              {NUMBER_ROW.map((n) => (
                <button
                  key={n}
                  type="button"
                  onPointerDown={(e) => handleInstantKeyDown(`sn-${n}`, n, e)}
                  onPointerUp={() => setPressedKey(null)}
                  onPointerCancel={() => setPressedKey(null)}
                  className={`flex-1 min-w-0 h-[42px] rounded-[6px] text-[#111111] font-normal text-[22px] leading-none shadow-[0_1px_1px_rgba(0,0,0,0.24)] flex items-center justify-center cursor-pointer ${
                    pressedKey === `sn-${n}` ? 'bg-[#dedee1]' : 'bg-white'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>

            <div className="flex justify-center gap-[5px]">
              {activeSymbolsRow2.map((s) => (
                <button
                  key={s}
                  type="button"
                  onPointerDown={(e) => handleInstantKeyDown(`s2-${s}`, s, e)}
                  onPointerUp={() => setPressedKey(null)}
                  onPointerCancel={() => setPressedKey(null)}
                  className={`flex-1 min-w-0 h-[47px] rounded-[6px] text-[#111111] font-normal text-[22px] leading-none shadow-[0_1px_1px_rgba(0,0,0,0.24)] flex items-center justify-center cursor-pointer ${
                    pressedKey === `s2-${s}` ? 'bg-[#dedee1]' : 'bg-white'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            <div className="flex justify-center gap-[5px] px-[2%]">
              {activeSymbolsRow3.map((s) => (
                <button
                  key={s}
                  type="button"
                  onPointerDown={(e) => handleInstantKeyDown(`s3-${s}`, s, e)}
                  onPointerUp={() => setPressedKey(null)}
                  onPointerCancel={() => setPressedKey(null)}
                  className={`flex-1 min-w-0 h-[47px] rounded-[6px] text-[#111111] font-normal text-[22px] leading-none shadow-[0_1px_1px_rgba(0,0,0,0.24)] flex items-center justify-center cursor-pointer ${
                    pressedKey === `s3-${s}` ? 'bg-[#dedee1]' : 'bg-white'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            <div className="flex justify-center gap-[5px]">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  triggerHapticLight();
                  setMode((prev) => (prev === 'symbols_1' ? 'symbols_2' : 'symbols_1'));
                }}
                className="w-[13.2%] min-w-[42px] h-[47px] rounded-[6px] bg-[#d0d1d4] active:bg-[#b9babf] text-[#111111] font-normal text-[14px] flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.2)]"
              >
                {mode === 'symbols_1' ? '1/2' : '2/2'}
              </button>

              {activeSymbolsRow4.map((s) => (
                <button
                  key={s}
                  type="button"
                  onPointerDown={(e) => handleInstantKeyDown(`s4-${s}`, s, e)}
                  onPointerUp={() => setPressedKey(null)}
                  onPointerCancel={() => setPressedKey(null)}
                  className={`flex-1 min-w-0 h-[47px] rounded-[6px] text-[#111111] font-normal text-[22px] leading-none shadow-[0_1px_1px_rgba(0,0,0,0.24)] flex items-center justify-center cursor-pointer ${
                    pressedKey === `s4-${s}` ? 'bg-[#dedee1]' : 'bg-white'
                  }`}
                >
                  {s}
                </button>
              ))}

              <button
                type="button"
                onPointerDown={startBackspace}
                onPointerUp={stopBackspace}
                onPointerCancel={stopBackspace}
                onLostPointerCapture={stopBackspace}
                className={`w-[13.2%] min-w-[42px] h-[47px] rounded-[6px] text-[#111111] flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.2)] ${
                  pressedKey === 'BACKSPACE' ? 'bg-[#b9babf]' : 'bg-[#d0d1d4]'
                }`}
                title="Apagar"
                aria-label="Apagar"
              >
                <Delete className="w-[22px] h-[22px] stroke-[1.7]" />
              </button>
            </div>
          </>
        )}

        {/* Linha 5 (Idêntica à foto): !#1, 🙂, ,, [ Português (BR) ], ., ↵ */}
        <div className="flex justify-center items-center gap-[5px]">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              triggerHapticLight();
              setMode((prev) =>
                prev === 'symbols_1' || prev === 'symbols_2' ? 'letters' : 'symbols_1'
              );
            }}
            className="w-[13.5%] min-w-[44px] h-[47px] rounded-[6px] bg-[#d0d1d4] active:bg-[#b9babf] text-[#111111] font-normal text-[16px] flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.2)]"
          >
            {mode === 'symbols_1' || mode === 'symbols_2' ? 'ABC' : '!#1'}
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              triggerHapticLight();
              setMode((prev) => (prev === 'emojis' ? 'letters' : 'emojis'));
            }}
            className={`w-[10.5%] min-w-[36px] h-[47px] rounded-[6px] active:bg-[#b9babf] text-[#111111] flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.2)] transition-colors ${
              mode === 'emojis' ? 'bg-[#bcbdc2]' : 'bg-[#d0d1d4]'
            }`}
            title={mode === 'emojis' ? 'Voltar às letras' : 'Emojis'}
            aria-label={mode === 'emojis' ? 'Voltar às letras' : 'Emojis'}
          >
            <Smile className="w-[21px] h-[21px] stroke-[1.7]" />
          </button>

          <button
            type="button"
            onPointerDown={(e) => handleInstantKeyDown('COMMA', ',', e)}
            onPointerUp={() => setPressedKey(null)}
            onPointerCancel={() => setPressedKey(null)}
            className={`w-[9.5%] min-w-[34px] h-[47px] rounded-[6px] text-[#111111] font-normal text-[23px] leading-none flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.24)] ${
              pressedKey === 'COMMA' ? 'bg-[#dedee1]' : 'bg-white'
            }`}
          >
            ,
          </button>

          <button
            type="button"
            onPointerDown={(e) => handleInstantKeyDown('SPACE', ' ', e)}
            onPointerUp={() => setPressedKey(null)}
            onPointerCancel={() => setPressedKey(null)}
            className={`flex-1 h-[47px] rounded-[6px] text-[#111111] font-normal text-[14px] flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.24)] ${
              pressedKey === 'SPACE' ? 'bg-[#dedee1]' : 'bg-white'
            }`}
          >
            <span>Português (BR)</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => handleInstantKeyDown('DOT', '.', e)}
            onPointerUp={() => setPressedKey(null)}
            onPointerCancel={() => setPressedKey(null)}
            className={`w-[9.5%] min-w-[34px] h-[47px] rounded-[6px] text-[#111111] font-normal text-[23px] leading-none flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.24)] ${
              pressedKey === 'DOT' ? 'bg-[#dedee1]' : 'bg-white'
            }`}
          >
            .
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              triggerHapticLight();
              onSubmit();
            }}
            className="w-[14.5%] min-w-[48px] h-[47px] rounded-[6px] bg-[#d0d1d4] active:bg-[#b9babf] text-[#111111] flex items-center justify-center cursor-pointer shadow-[0_1px_1px_rgba(0,0,0,0.2)]"
            title="Enviar / Confirmar"
            aria-label="Enter ou Enviar"
          >
            <CornerDownLeft className="w-[22px] h-[22px] stroke-[1.7]" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const SeloAdvancedKeyboard = memo(SeloAdvancedKeyboardInner);
