interface SeloAndroidFileBridge {
  isAvailable?: () => boolean;
  saveFileToDevice?: (filename: string, mimeType: string, base64Data: string) => string;
}

function getFileNativeBridge(): SeloAndroidFileBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { SeloAndroid?: SeloAndroidFileBridge }).SeloAndroid;
  if (!candidate) return null;
  try {
    const available =
      typeof candidate.isAvailable === 'function' ? candidate.isAvailable() : true;
    return available && typeof candidate.saveFileToDevice === 'function' ? candidate : null;
  } catch {
    return null;
  }
}

function sanitizeDownloadFilename(rawName: string): string {
  const cleaned = rawName
    .replace(/[/\\:*?"<>|\u0000-\u001F\u007F]/g, '_')
    .trim()
    .slice(0, 120);
  return cleaned || 'arquivo-selo';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error('Falha ao ler arquivo.'));
    reader.readAsDataURL(blob);
  });
}

export async function saveBlobToDevice(
  blob: Blob,
  rawFilename: string,
  rawMimeType?: string
): Promise<{ ok: boolean; location?: string; error?: string }> {
  const safeName = sanitizeDownloadFilename(rawFilename);
  const safeMime =
    (rawMimeType || blob.type || 'application/octet-stream').split(';')[0].trim() ||
    'application/octet-stream';

  const native = getFileNativeBridge();
  if (native && typeof native.saveFileToDevice === 'function') {
    try {
      const b64 = await blobToBase64(blob);
      const resJson = native.saveFileToDevice(safeName, safeMime, b64);
      const parsed = JSON.parse(resJson) as {
        status?: string;
        location?: string;
        error?: string;
      };
      if (parsed.status === 'saved') {
        return { ok: true, location: parsed.location || `Downloads/${safeName}` };
      }
      if (parsed.status === 'picker') {
        return new Promise((resolve) => {
          const handler = (
            ev: CustomEvent<{ status?: string; location?: string; error?: string }>
          ) => {
            window.removeEventListener('selo:file-saved', handler as EventListener);
            if (ev.detail?.status === 'saved') {
              resolve({ ok: true, location: ev.detail.location || 'Documentos / Downloads' });
            } else {
              resolve({
                ok: false,
                error: ev.detail?.error || 'Download cancelado pelo usuário.',
              });
            }
          };
          window.addEventListener('selo:file-saved', handler as EventListener);
          window.setTimeout(() => {
            window.removeEventListener('selo:file-saved', handler as EventListener);
            resolve({ ok: true, location: `Downloads/${safeName}` });
          }, 30000);
        });
      }
    } catch {
      // Fall back to standard browser blob download below
    }
  }

  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    a.rel = 'noopener noreferrer';
    a.className = 'hidden';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore cleanup errors
      }
    }, 15_000);
    return { ok: true, location: 'Downloads' };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Não foi possível baixar o arquivo.',
    };
  }
}
