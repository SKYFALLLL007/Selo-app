import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SeloAdvancedKeyboard } from './SeloAdvancedKeyboard';

type EditableElement = HTMLInputElement | HTMLTextAreaElement;

const IGNORED_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'file',
  'submit',
  'button',
  'reset',
  'image',
  'hidden',
  'range',
  'color',
]);

function isGlobalKeyboardEligible(target: EventTarget | null): target is EditableElement {
  if (!(target instanceof HTMLElement)) return false;
  if (target.dataset.seloLocalKb === 'true') return false;

  if (target instanceof HTMLTextAreaElement) {
    return !target.readOnly && !target.disabled;
  }

  if (target instanceof HTMLInputElement) {
    const t = (target.type || 'text').toLowerCase();
    if (IGNORED_INPUT_TYPES.has(t)) return false;
    return !target.readOnly && !target.disabled;
  }

  return false;
}

export const GlobalSeloKeyboardHost: React.FC = () => {
  const [activeEl, setActiveEl] = useState<EditableElement | null>(null);
  const [value, setValue] = useState('');
  const [cursorPos, setCursorPos] = useState(0);

  const activeElRef = useRef<EditableElement | null>(null);
  const keyboardContainerRef = useRef<HTMLDivElement | null>(null);

  const closeKeyboard = useCallback(() => {
    const el = activeElRef.current;
    activeElRef.current = null;
    setActiveEl(null);
    if (el && document.activeElement === el) {
      el.blur();
    }
  }, []);

  const syncFromElement = useCallback((el: EditableElement) => {
    el.setAttribute('inputmode', 'none');
    el.setAttribute('autocomplete', 'off');
    el.setAttribute('autocorrect', 'off');
    el.setAttribute('autocapitalize', 'off');
    el.setAttribute('spellcheck', 'false');

    activeElRef.current = el;
    setActiveEl(el);
    const val = el.value ?? '';
    let pos = val.length;
    try {
      if (typeof el.selectionEnd === 'number') {
        pos = el.selectionEnd;
      }
    } catch {
      // Ignore for types without selectionEnd
    }
    setValue(val);
    setCursorPos(pos);
  }, []);

  useEffect(() => {
    const handleActivate = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && keyboardContainerRef.current?.contains(target)) {
        return;
      }
      if (isGlobalKeyboardEligible(target)) {
        syncFromElement(target);
      }
    };

    const handleSelectionOrInput = (e: Event) => {
      const el = activeElRef.current;
      if (!el || e.target !== el) return;
      const val = el.value ?? '';
      let pos = val.length;
      try {
        if (typeof el.selectionEnd === 'number') pos = el.selectionEnd;
      } catch {
        // Ignore
      }
      setValue(val);
      setCursorPos(pos);
    };

    const handleFocusOut = () => {
      window.requestAnimationFrame(() => {
        const current = activeElRef.current;
        if (!current) return;
        if (!document.body.contains(current)) {
          activeElRef.current = null;
          setActiveEl(null);
          return;
        }
        const focused = document.activeElement;
        if (focused !== current && (!focused || !keyboardContainerRef.current?.contains(focused))) {
          activeElRef.current = null;
          setActiveEl(null);
        }
      });
    };

    document.addEventListener('pointerdown', handleActivate, true);
    document.addEventListener('focusin', handleActivate, true);
    document.addEventListener('input', handleSelectionOrInput, true);
    document.addEventListener('click', handleSelectionOrInput, true);
    document.addEventListener('focusout', handleFocusOut, true);

    return () => {
      document.removeEventListener('pointerdown', handleActivate, true);
      document.removeEventListener('focusin', handleActivate, true);
      document.removeEventListener('input', handleSelectionOrInput, true);
      document.removeEventListener('click', handleSelectionOrInput, true);
      document.removeEventListener('focusout', handleFocusOut, true);
    };
  }, [syncFromElement]);

  useLayoutEffect(() => {
    if (!activeEl) return;
    if (!document.body.contains(activeEl)) {
      activeElRef.current = null;
      setActiveEl(null);
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      try {
        activeEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch {
        // Ignore
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeEl]);

  const handleChange = useCallback((nextVal: string, nextCursor: number) => {
    const el = activeElRef.current;
    if (!el || !document.body.contains(el)) return;

    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    nativeSetter?.call(el, nextVal);

    try {
      el.setSelectionRange(nextCursor, nextCursor);
    } catch {
      // Ignore input types that do not support selectionRange
    }

    el.dispatchEvent(new Event('input', { bubbles: true }));
    setValue(nextVal);
    setCursorPos(nextCursor);

    if (nextCursor >= nextVal.length - 1) {
      if (el instanceof HTMLTextAreaElement) {
        el.scrollTop = el.scrollHeight;
      } else {
        el.scrollLeft = el.scrollWidth;
      }
    }
  }, []);

  const handleSubmit = useCallback(() => {
    const el = activeElRef.current;
    if (!el) return;

    if (el instanceof HTMLTextAreaElement) {
      const currentVal = el.value ?? '';
      let pos = currentVal.length;
      try {
        if (typeof el.selectionEnd === 'number') pos = el.selectionEnd;
      } catch {
        // Ignore
      }
      const nextVal = currentVal.slice(0, pos) + '\n' + currentVal.slice(pos);
      handleChange(nextVal, pos + 1);
      return;
    }

    const form = el.form;
    if (form && typeof form.requestSubmit === 'function') {
      form.requestSubmit();
    }
    closeKeyboard();
  }, [closeKeyboard, handleChange]);

  if (!activeEl) return null;

  const isSecret =
    activeEl instanceof HTMLInputElement &&
    (activeEl.type === 'password' || activeEl.type === 'url' || activeEl.type === 'email');

  return (
    <div
      ref={keyboardContainerRef}
      className="fixed inset-x-0 bottom-0 z-[120] shadow-[0_-8px_24px_rgba(15,23,42,0.14)]"
    >
      <SeloAdvancedKeyboard
        value={value}
        cursorPosition={cursorPos}
        onChange={handleChange}
        onSubmit={handleSubmit}
        onClose={closeKeyboard}
        showSuggestions={!isSecret}
        privacyLabel="Teclado Seguro SeloChat · Protegido no aparelho"
      />
    </div>
  );
};
