/**
 * Client-side image compression to WebP (max 1600px, or 960px in data-saver mode)
 * and SHA-256 email hashing for privacy-preserving user lookup.
 */
export async function compressImageToWebP(
  file: File,
  dataSaverMode: boolean
): Promise<{ blob: Blob; fileName: string }> {
  const maxSide = dataSaverMode ? 960 : 1600;
  const img = new Image();
  const objectUrl = URL.createObjectURL(file);

  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () =>
        reject(new Error('Could not open this image. Try a standard JPG, PNG, or WebP photo.'));
      img.src = objectUrl;
    });

    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const targetWidth = Math.max(1, Math.round(img.width * scale));
    const targetHeight = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not prepare this photo in your browser. Please try again.');
    }
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', dataSaverMode ? 0.72 : 0.85)
    );

    if (!webpBlob) {
      throw new Error('Could not process this photo for upload. Please try a different image.');
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    return {
      blob: webpBlob,
      fileName: `${baseName}.webp`,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value.trim().toLowerCase());
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface UploadedMediaResponse {
  fileId: string;
  url: string;
  mimeType: string;
  category: 'IMAGE' | 'AUDIO';
  sizeBytes: number;
  originalName: string;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read your media file. Please choose or record it again.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read your media file. Please choose or record it again.'));
    reader.readAsDataURL(blob);
  });
}

export async function uploadMediaFile(
  blob: Blob,
  fileName: string,
  ownerUid: string,
  scope: 'avatar' | 'cover' | 'wallpaper' | 'message' | 'status',
  expectedCategory: 'IMAGE' | 'AUDIO'
): Promise<UploadedMediaResponse> {
  const formData = new FormData();
  formData.append('file', blob, fileName);
  formData.append('ownerUid', ownerUid);
  formData.append('scope', scope);
  formData.append('expectedCategory', expectedCategory);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);

  let primaryError: Error & { code?: string; status?: number } | null = null;
  try {
    const response = await fetch('/api/media/upload', {
      method: 'POST',
      body: formData,
      credentials: 'same-origin',
      signal: controller.signal,
    });

    if (response.ok) {
      return response.json();
    }

    const fallbackCode =
      response.status === 413
        ? 'FILE_TOO_LARGE'
        : response.status === 415
        ? 'UNSUPPORTED_FILE'
        : response.status === 400
        ? 'VALIDATION'
        : 'STORAGE_UNAVAILABLE';
    const fallbackMessage =
      response.status === 413
        ? 'This file is too large. Photos can be up to 5 MB and audio files up to 10 MB.'
        : response.status === 415
        ? 'Unsupported file format. Choose a JPG, PNG, WebP, GIF photo or MP3, WebM, OGG, M4A, WAV audio file.'
        : response.status === 400
        ? 'Please select a valid photo or audio file and try again.'
        : 'Could not upload your file right now. Please try again.';
    const err = await response
      .json()
      .catch(() => ({ code: fallbackCode, message: fallbackMessage }));
    const error = new Error(err.message || fallbackMessage) as Error & {
      code?: string;
      status?: number;
    };
    error.code = err.code || fallbackCode;
    error.status = response.status;
    if (error.code === 'UNSUPPORTED_FILE' || error.code === 'FILE_TOO_LARGE' || error.code === 'VALIDATION') {
      throw error;
    }
    primaryError = error;
  } catch (err) {
    const e = err as Error & { code?: string; status?: number };
    if (e.code === 'UNSUPPORTED_FILE' || e.code === 'FILE_TOO_LARGE' || e.code === 'VALIDATION') {
      throw e;
    }
    const msg =
      e.name === 'AbortError'
        ? 'Media upload timed out because your connection is slow. Please try again.'
        : e.message || 'Could not reach the server during upload. Check your connection and try again.';
    const error = new Error(msg) as Error & { code?: string; status?: number };
    error.code = 'STORAGE_UNAVAILABLE';
    primaryError = error;
  } finally {
    clearTimeout(timeout);
  }

  // Fallback to JSON base64 upload if multipart upload timed out or stalled
  try {
    const dataUrl = await blobToDataUrl(blob);
    const jsonController = new AbortController();
    const jsonTimeout = setTimeout(() => jsonController.abort(), 20_000);
    try {
      const jsonResp = await fetch('/api/media/upload-json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        signal: jsonController.signal,
        body: JSON.stringify({
          base64Data: dataUrl,
          fileName,
          ownerUid,
          scope,
          expectedCategory,
        }),
      });
      if (jsonResp.ok) {
        return jsonResp.json();
      }
      const errData = await jsonResp.json().catch(() => null);
      if (errData?.code === 'UNSUPPORTED_FILE' || errData?.code === 'FILE_TOO_LARGE') {
        const rejectErr = new Error(errData.message) as Error & { code?: string; status?: number };
        rejectErr.code = errData.code;
        rejectErr.status = jsonResp.status;
        throw rejectErr;
      }
    } finally {
      clearTimeout(jsonTimeout);
    }
  } catch (fallbackErr) {
    const fe = fallbackErr as Error & { code?: string };
    if (fe.code === 'UNSUPPORTED_FILE' || fe.code === 'FILE_TOO_LARGE') {
      throw fallbackErr;
    }
  }

  throw primaryError || Object.assign(new Error('Media upload failed.'), { code: 'STORAGE_UNAVAILABLE' });
}

const MAX_INLINE_AUDIO_BYTES = 650 * 1024;
const MAX_INLINE_IMAGE_BYTES = 550 * 1024;

export async function uploadAudioWithFallback(
  blob: Blob,
  fileName: string,
  ownerUid: string
): Promise<UploadedMediaResponse> {
  try {
    return await uploadMediaFile(blob, fileName, ownerUid, 'message', 'AUDIO');
  } catch (err) {
    const uploadErr = err as Error & { code?: string; status?: number };
    const isClientRejection =
      uploadErr.code === 'UNSUPPORTED_FILE' ||
      uploadErr.code === 'FILE_TOO_LARGE' ||
      uploadErr.code === 'VALIDATION';

    if (isClientRejection || blob.size > MAX_INLINE_AUDIO_BYTES) {
      throw err;
    }

    const dataUrl = await blobToDataUrl(blob);
    const cleanMime = (blob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    return {
      fileId: `inline_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
      url: dataUrl,
      mimeType: cleanMime,
      category: 'AUDIO',
      sizeBytes: blob.size,
      originalName: fileName,
    };
  }
}

export async function uploadImageWithFallback(
  blob: Blob,
  fileName: string,
  ownerUid: string
): Promise<UploadedMediaResponse> {
  try {
    return await uploadMediaFile(blob, fileName, ownerUid, 'message', 'IMAGE');
  } catch (err) {
    const uploadErr = err as Error & { code?: string };
    const isClientRejection =
      uploadErr.code === 'UNSUPPORTED_FILE' ||
      uploadErr.code === 'FILE_TOO_LARGE' ||
      uploadErr.code === 'VALIDATION';

    if (isClientRejection || blob.size > MAX_INLINE_IMAGE_BYTES) {
      throw err;
    }

    const dataUrl = await blobToDataUrl(blob);
    return {
      fileId: `inline_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
      url: dataUrl,
      mimeType: blob.type || 'image/webp',
      category: 'IMAGE',
      sizeBytes: blob.size,
      originalName: fileName,
    };
  }
}

export async function deleteMediaByUrl(url?: string | null): Promise<void> {
  if (!url) return;
  const match = /\/api\/media\/([a-zA-Z0-9_-]+)/.exec(url);
  if (!match) return;
  await fetch(`/api/media/${match[1]}`, { method: 'DELETE', credentials: 'same-origin' }).catch(() => {});
}

export function extractFileIdFromUrl(url?: string | null): string | null {
  if (!url) return null;
  const match = /\/api\/media\/([a-zA-Z0-9_-]+)/.exec(url);
  return match ? match[1] : null;
}

export function formatTimeShort(date?: Date | null): string {
  if (!date) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDaySeparator(date: Date): string {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
