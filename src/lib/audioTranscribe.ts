import { buildApiUrl } from './serverEndpoint';

function normalizeAudioMime(rawMime: string): string {
  const base = rawMime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  return base || 'audio/webm';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de áudio.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Falha ao codificar áudio para transcrição.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.readAsDataURL(blob);
  });
}

export async function transcribeAudioBlob(blob: Blob, mimeHint?: string): Promise<string> {
  const audioBase64 = await blobToBase64(blob);
  const mimeType = normalizeAudioMime(mimeHint || blob.type || 'audio/webm');

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 30_000);

  try {
    const res = await fetch(buildApiUrl('/api/audio/transcribe'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64, mimeType }),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => ({}))) as {
      transcript?: string;
      error?: string;
    };

    if (!res.ok) {
      throw new Error(data.error || 'Não foi possível transcrever este áudio.');
    }

    const clean = (data.transcript || '').trim();
    return clean || '[Sem fala audível]';
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Tempo esgotado ao transcrever o áudio. Tente novamente.');
    }
    throw err instanceof Error
      ? err
      : new Error('Falha de conexão ao transcrever o áudio.');
  } finally {
    window.clearTimeout(timeout);
  }
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function stopSpeakingText(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore synthesis cancel errors
  }
}

export function speakTextMessage(text: string, onDone?: () => void): void {
  if (!isSpeechSynthesisSupported()) {
    onDone?.();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pt-BR';
    utterance.rate = 0.98;
    utterance.onend = () => onDone?.();
    utterance.onerror = () => onDone?.();
    window.speechSynthesis.speak(utterance);
  } catch {
    onDone?.();
  }
}
