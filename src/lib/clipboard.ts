export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof window !== 'undefined') {
    try {
      const bridge = (
        window as unknown as { SeloAndroid?: { copySensitiveText?: (value: string) => boolean } }
      ).SeloAndroid;
      if (bridge && typeof bridge.copySensitiveText === 'function' && bridge.copySensitiveText(text)) {
        return true;
      }
    } catch {
      // Fallback below
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for WebViews / restricted contexts
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.className = 'fixed -left-[9999px] -top-[9999px] opacity-0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export async function readTextFromClipboard(
  fallbackInput?: HTMLTextAreaElement | HTMLInputElement | null
): Promise<{ ok: true; text: string } | { ok: false; empty?: boolean }> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim().length > 0) {
        return { ok: true, text };
      }
      return { ok: false, empty: true };
    } catch {
      // Fallback below for Android WebView / restricted contexts
    }
  }

  if (typeof document !== 'undefined' && fallbackInput) {
    try {
      const prevValue = fallbackInput.value;
      fallbackInput.focus();
      fallbackInput.select();
      const pasted = document.execCommand('paste');
      if (pasted && fallbackInput.value && fallbackInput.value !== prevValue) {
        return { ok: true, text: fallbackInput.value };
      }
    } catch {
      // Ignore execCommand failure
    }
  }

  return { ok: false };
}
