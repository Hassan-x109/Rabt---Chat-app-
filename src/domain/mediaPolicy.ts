export type MediaCategory = 'IMAGE' | 'AUDIO';

export interface MagicByteValidationResult {
  valid: boolean;
  category?: MediaCategory;
  detectedMimeType?: string;
  extension?: string;
  errorCode?: 'UNSUPPORTED_FILE' | 'FILE_TOO_LARGE';
  message?: string;
}

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB after client compression
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VOICE_NOTE_SECONDS = 120;

export function detectMagicMime(bytes: Uint8Array): { mimeType: string; category: MediaCategory; extension: string } | null {
  if (!bytes || bytes.length < 4) return null;

  // Executable / script rejection (MZ / PE, ELF, Mach-O, Shebang)
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return null; // Windows PE/EXE
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return null; // ELF
  if (bytes[0] === 0x23 && bytes[1] === 0x21) return null; // #! script

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: 'image/jpeg', category: 'IMAGE', extension: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mimeType: 'image/png', category: 'IMAGE', extension: 'png' };
  }

  // GIF: GIF87a or GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { mimeType: 'image/gif', category: 'IMAGE', extension: 'gif' };
  }

  // RIFF container: WebP (WEBP) or WAV (WAVE)
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46
  ) {
    if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
      return { mimeType: 'image/webp', category: 'IMAGE', extension: 'webp' };
    }
    if (bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45) {
      return { mimeType: 'audio/wav', category: 'AUDIO', extension: 'wav' };
    }
  }

  // WebM / Matroska: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { mimeType: 'audio/webm', category: 'AUDIO', extension: 'webm' };
  }

  // OGG: 4F 67 67 53 (OggS)
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
    return { mimeType: 'audio/ogg', category: 'AUDIO', extension: 'ogg' };
  }

  // MP3: ID3 (49 44 33) or MPEG frame sync (FF FB / FF F3 / FF F2 / FF E3)
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && (bytes[1] === 0xfb || bytes[1] === 0xf3 || bytes[1] === 0xf2 || bytes[1] === 0xe3))
  ) {
    return { mimeType: 'audio/mpeg', category: 'AUDIO', extension: 'mp3' };
  }

  // MP4 / M4A: 'ftyp' at byte 4..7
  if (
    bytes.length >= 8 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return { mimeType: 'audio/mp4', category: 'AUDIO', extension: 'm4a' };
  }

  return null;
}

export function validateUploadedFile(
  bytes: Uint8Array,
  expectedCategory?: MediaCategory
): MagicByteValidationResult {
  const detected = detectMagicMime(bytes);
  if (!detected) {
    if (!bytes || bytes.length < 4) {
      return {
        valid: false,
        errorCode: 'UNSUPPORTED_FILE',
        message: 'This file is empty or corrupted. Choose a valid JPG, PNG, WebP, GIF, MP3, WebM, OGG, M4A, or WAV file.',
      };
    }
    return {
      valid: false,
      errorCode: 'UNSUPPORTED_FILE',
      message: 'Unsupported or unsafe file format. Only JPG, PNG, WebP, GIF photos and MP3, WebM, OGG, M4A, WAV audio files are allowed.',
    };
  }

  if (expectedCategory && detected.category !== expectedCategory) {
    return {
      valid: false,
      errorCode: 'UNSUPPORTED_FILE',
      message:
        expectedCategory === 'IMAGE'
          ? 'Expected a photo (JPG, PNG, WebP, or GIF), but the selected file is an audio file.'
          : 'Expected an audio file (MP3, WebM, OGG, M4A, or WAV), but the selected file is an image.',
    };
  }

  const maxAllowed = detected.category === 'IMAGE' ? MAX_IMAGE_BYTES : MAX_AUDIO_BYTES;
  if (bytes.length > maxAllowed) {
    const sizeMb = (bytes.length / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      errorCode: 'FILE_TOO_LARGE',
      message:
        detected.category === 'IMAGE'
          ? `Your photo is too large (${sizeMb} MB). Maximum photo size is 5 MB.`
          : `Your audio file is too large (${sizeMb} MB). Maximum audio size is 10 MB.`,
    };
  }

  return {
    valid: true,
    category: detected.category,
    detectedMimeType: detected.mimeType,
    extension: detected.extension,
  };
}
