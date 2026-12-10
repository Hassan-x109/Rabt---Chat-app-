/**
 * Normalizes Firebase Auth, Firestore, media upload, browser device,
 * and API errors into clear, actionable plain-English guidance that explains
 * what went wrong with the user's input or request and what to do next.
 */
export function formatUserError(
  err: unknown,
  fallback = 'Something went wrong. Please check your input and try again.'
): string {
  if (!err) return fallback;

  let rawMsg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
      ? (err as { message: string }).message
      : fallback;

  let rawCode =
    typeof err === 'object' && err !== null && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';

  const rawName =
    typeof err === 'object' && err !== null && 'name' in err && typeof (err as { name?: unknown }).name === 'string'
      ? (err as { name: string }).name
      : '';

  const rawStatus =
    typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : undefined;

  // Unwrap structured JSON thrown by handleFirestoreError
  if (rawMsg.trim().startsWith('{') && rawMsg.includes('"error":')) {
    try {
      const parsed = JSON.parse(rawMsg) as { error?: string; code?: string };
      if (parsed.error && typeof parsed.error === 'string') {
        rawMsg = parsed.error;
      }
      if (!rawCode && parsed.code && typeof parsed.code === 'string') {
        rawCode = parsed.code;
      }
    } catch {
      // keep rawMsg
    }
  }

  // Extract embedded Firebase Auth/Firestore codes like "(auth/invalid-email)"
  if (!rawCode) {
    const authCodeMatch = /\((auth\/[a-z0-9-]+|firestore\/[a-z0-9-]+)\)/i.exec(rawMsg);
    if (authCodeMatch) {
      rawCode = authCodeMatch[1].toLowerCase();
    }
  }

  rawMsg = rawMsg.replace(/^FirebaseError:\s*/i, '').replace(/^Firebase:\s*/i, '').trim();
  const lower = rawMsg.toLowerCase();

  // --- Firebase Authentication Errors ---
  if (rawCode === 'auth/invalid-email' || rawCode === 'auth/missing-email') {
    return 'Please enter a valid email address (for example, name@example.com).';
  }
  if (rawCode === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Switch to Sign In or use Continue with Google.';
  }
  if (rawCode === 'auth/user-not-found') {
    return 'No account matches this email address. Check for typos or switch to Create Account.';
  }
  if (rawCode === 'auth/wrong-password' || rawCode === 'auth/invalid-credential') {
    return 'Incorrect email or password. Double-check your credentials and try again.';
  }
  if (rawCode === 'auth/missing-password') {
    return 'Please enter your password.';
  }
  if (rawCode === 'auth/weak-password' || rawCode === 'auth/password-does-not-meet-requirements') {
    return 'Your password is too weak. Use 8 to 72 characters with a mix of letters and numbers.';
  }
  if (rawCode === 'auth/too-many-requests') {
    return 'Too many unsuccessful attempts. Please wait a minute before trying again.';
  }
  if (rawCode === 'auth/requires-recent-login') {
    return 'For your security, please sign out and sign back in before changing your password.';
  }
  if (rawCode === 'auth/user-disabled') {
    return 'This account has been deactivated by an administrator.';
  }
  if (rawCode === 'auth/popup-blocked') {
    return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
  }
  if (rawCode === 'auth/popup-closed-by-user' || rawCode === 'auth/cancelled-popup-request') {
    return 'Google sign-in was cancelled before finishing. Click Continue with Google to try again.';
  }
  if (rawCode === 'auth/unauthorized-domain') {
    return `This domain (${typeof window !== 'undefined' ? window.location.hostname : 'current host'}) is not authorized for sign-in in Firebase Auth settings.`;
  }
  if (rawCode === 'auth/operation-not-allowed') {
    return 'Email/password sign-in is disabled in Firebase Auth. Use Continue with Google or enable Email/Password sign-in.';
  }
  if (rawCode === 'auth/network-request-failed') {
    return 'Could not reach the sign-in service. Check your internet connection and try again.';
  }
  if (rawCode === 'auth/expired-action-code' || rawCode === 'auth/invalid-action-code') {
    return 'This verification link has expired or was already used. Request a new one.';
  }

  // --- Browser Device / Microphone / File Errors ---
  if (
    rawName === 'NotAllowedError' ||
    rawName === 'PermissionDeniedError' ||
    lower.includes('permission dismissed') ||
    lower.includes('microphone permission denied')
  ) {
    return 'Microphone access was blocked. Allow microphone permission in your browser settings and try again.';
  }
  if (rawName === 'NotFoundError' || rawName === 'DevicesNotFoundError') {
    return 'No microphone was found on this device. Connect a microphone and try again.';
  }
  if (rawName === 'NotReadableError' || rawName === 'TrackStartError') {
    return 'Your microphone is busy in another app. Close other recording or call apps and try again.';
  }

  // --- Firestore & Permission Errors ---
  if (
    rawCode === 'permission-denied' ||
    rawCode === 'FORBIDDEN' ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied')
  ) {
    return 'You do not have permission to perform this action, or your membership has changed.';
  }
  if (lower.includes('unsupported field value: undefined') || rawCode === 'invalid-argument') {
    return 'Some of the information you entered is invalid or incomplete. Please check your input and try again.';
  }
  if (rawCode === 'not-found' || rawCode === 'NOT_FOUND') {
    return 'This item could not be found—it may have been deleted or moved.';
  }
  if (rawCode === 'already-exists') {
    return 'This item already exists.';
  }
  if (rawCode === 'resource-exhausted' || rawCode === 'RATE_LIMITED' || rawStatus === 429) {
    return 'Too many requests right now. Please wait a few seconds and try again.';
  }
  if (rawCode === 'failed-precondition' || lower.includes('requires an index')) {
    return 'This view is temporarily unavailable. Please try again in a moment.';
  }
  if (rawCode === 'unauthenticated' || lower.includes('unauthenticated')) {
    return 'Your session has expired. Please sign in again.';
  }

  // --- Media & Network Errors ---
  if (rawCode === 'FILE_TOO_LARGE' || rawStatus === 413) {
    return rawMsg && !lower.includes('http ')
      ? rawMsg
      : 'This file is too large. Images can be up to 5 MB and audio files up to 10 MB.';
  }
  if (rawCode === 'UNSUPPORTED_FILE' || rawStatus === 415) {
    return rawMsg && !lower.includes('http ')
      ? rawMsg
      : 'Unsupported file type. Choose an image (JPG, PNG, WebP, GIF) or audio file (MP3, WebM, OGG, M4A, WAV).';
  }
  if (lower.includes('timed out') || lower.includes('abort') || rawCode === 'deadline-exceeded') {
    return 'The upload or request timed out because your connection is slow. Please try again.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    rawCode === 'unavailable'
  ) {
    return 'Unable to reach the server. Check your internet connection and try again.';
  }
  if (/upload failed \(http \d+\)/i.test(rawMsg) || /^http \d{3}$/i.test(rawMsg)) {
    return 'The server could not process this file right now. Please check the file format and try again.';
  }

  if (!rawMsg) return fallback;

  // Strip noisy internal Firebase paths/fields/codes if an unexpected error slipped through
  const cleaned = rawMsg
    .replace(/\(auth\/[a-z0-9-]+\)\.?/gi, '')
    .replace(/\(found in field [^)]+\)/gi, '')
    .replace(/in document [a-zA-Z0-9_/-]+/gi, '')
    .trim();

  if (!cleaned) return fallback;
  return cleaned.length > 180 ? `${cleaned.slice(0, 177)}…` : cleaned;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmailInput(email: string): string | null {
  const clean = email.trim();
  if (!clean) return 'Please enter your email address.';
  if (clean.length > 254 || !EMAIL_REGEX.test(clean)) {
    return 'Please enter a valid email address (for example, name@example.com).';
  }
  return null;
}

export function validatePasswordInput(password: string, label = 'Password'): string | null {
  if (!password) return `Please enter your ${label.toLowerCase()}.`;
  if (password.length < 8) {
    return `${label} is too short (${password.length} characters). Use at least 8 characters.`;
  }
  if (password.length > 72) {
    return `${label} is too long (${password.length} characters). Keep it to 72 characters or fewer.`;
  }
  return null;
}

export function validateDisplayNameInput(name: string): string | null {
  const clean = name.trim();
  if (!clean) return 'Please enter your display name (2 to 60 characters).';
  if (clean.length < 2) {
    return 'Your display name is too short. Use at least 2 characters.';
  }
  if (clean.length > 60) {
    return `Your display name is too long (${clean.length}/60 characters).`;
  }
  return null;
}

export function validateImageFileInput(file: File): string | null {
  if (file.size === 0) {
    return 'The selected image file is empty. Please choose another photo.';
  }
  if (file.size > 20 * 1024 * 1024) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return `This image is too large (${mb} MB). Choose a photo smaller than 20 MB.`;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const allowedExts = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif']);
  if (!file.type.startsWith('image/') && !allowedExts.has(ext)) {
    return `"${file.name}" is not a supported image. Please choose a JPG, PNG, WebP, or GIF photo.`;
  }
  return null;
}
