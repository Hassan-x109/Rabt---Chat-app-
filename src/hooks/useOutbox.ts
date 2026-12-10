import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ConversationSummary,
  FullUserProfile,
  MessageAttachment,
  MessageTranscript,
  OutboxItem,
  ParticipantRecord,
} from '../types/chat.ts';
import { sendChatMessage, SendMessageError } from '../services/chatService.ts';
import { deleteMediaByUrl, uploadAudioWithFallback, uploadImageWithFallback } from '../utils/media.ts';
import { formatUserError } from '../utils/errors.ts';

const STORAGE_KEY_PREFIX = 'rabt_outbox_v1_';
const MAX_RETRY_ATTEMPTS = 3;

function extractReadableError(err: unknown): { code?: string; message: string; permanent: boolean } {
  const raw = err as { code?: string; status?: number; message?: string };
  const code = raw?.code;
  const rawMsg = raw?.message || '';
  const lower = rawMsg.toLowerCase();

  const isPermDenied =
    code === 'FORBIDDEN' ||
    code === 'permission-denied' ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied');

  const permanent =
    isPermDenied ||
    code === 'VALIDATION' ||
    code === 'UNSUPPORTED_FILE' ||
    code === 'FILE_TOO_LARGE' ||
    code === 'invalid-argument' ||
    code === 'failed-precondition' ||
    code === 'unauthenticated' ||
    lower.includes('unsupported field value') ||
    raw?.status === 400 ||
    raw?.status === 403 ||
    raw?.status === 413 ||
    raw?.status === 415;

  return {
    code: isPermDenied ? 'FORBIDDEN' : code,
    message: formatUserError(err, 'Failed to send message.'),
    permanent,
  };
}

function loadPersistedTextOutbox(uid: string): OutboxItem[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OutboxItem[];
    return Array.isArray(parsed)
      ? parsed
          .filter((item) => item.state === 'QUEUED' || item.state === 'SENDING')
          .map((item) => ({
            ...item,
            state: 'QUEUED' as const,
            attempts: 0,
            errorMessage: undefined,
          }))
      : [];
  } catch {
    return [];
  }
}

function savePersistedTextOutbox(uid: string, items: OutboxItem[]): void {
  try {
    // Only persist queued text items (media blobs and transient failures stay session-only)
    const serializable = items
      .filter((i) => i.kind === 'TEXT' && (i.state === 'QUEUED' || i.state === 'SENDING'))
      .map(({ mediaBlob: _b, uploadedAttachment: _a, prefetchedTranscript: _t, ...rest }) => rest);
    localStorage.setItem(`${STORAGE_KEY_PREFIX}${uid}`, JSON.stringify(serializable));
  } catch {
    // ignore storage quota errors
  }
}

async function transcribeBeforeSend(attachment: MessageAttachment): Promise<MessageTranscript | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const isInline = attachment.fileId.startsWith('inline_') && attachment.url?.startsWith('data:');
    const inlineBase64 = isInline ? attachment.url.split(',')[1] || '' : '';
    const resp = await fetch('/api/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      signal: controller.signal,
      body: JSON.stringify(
        isInline
          ? { fileId: attachment.fileId, audioBase64: inlineBase64, mimeType: attachment.mimeType || 'audio/webm' }
          : { fileId: attachment.fileId }
      ),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { text?: string; language?: string; provider?: string };
    const text = (data.text || '').trim();
    if (!text) return null;
    return {
      status: 'DONE',
      text,
      language: data.language || 'en',
      provider: data.provider || 'gemini-3.5-transcribe',
      attempts: 1,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function useOutbox(params: {
  profile: FullUserProfile | null;
  conversations: ConversationSummary[];
  participantsByConv: Record<string, ParticipantRecord[]>;
  onToast: (kind: 'info' | 'success' | 'error' | 'reminder', msg: string) => void;
}) {
  const { profile, conversations, participantsByConv, onToast } = params;
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const processingRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!profile) {
      setItems([]);
      return;
    }
    setItems(loadPersistedTextOutbox(profile.uid));
  }, [profile?.uid]);

  useEffect(() => {
    if (!profile) return;
    savePersistedTextOutbox(profile.uid, items);
  }, [items, profile]);

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const processItem = useCallback(
    async (item: OutboxItem) => {
      if (!profile) return;
      if (processingRef.current.has(item.clientMessageId)) return;
      const conv = conversations.find((c) => c.id === item.conversationId);
      if (!conv) return;

      processingRef.current.add(item.clientMessageId);
      setItems((prev) =>
        prev.map((x) => (x.clientMessageId === item.clientMessageId ? { ...x, state: 'SENDING' } : x))
      );

      try {
        let attachment: MessageAttachment | null = item.uploadedAttachment || null;
        if (!attachment) {
          if (item.kind === 'IMAGE' && item.mediaBlob) {
            const uploaded = await uploadImageWithFallback(
              item.mediaBlob,
              item.mediaFileName || 'image.webp',
              profile.uid
            );
            attachment = {
              fileId: uploaded.fileId,
              url: uploaded.url,
              mimeType: uploaded.mimeType,
              sizeBytes: uploaded.sizeBytes,
              voiceNote: false,
              originalName: uploaded.originalName,
            };
          } else if (item.kind === 'AUDIO' && item.mediaBlob) {
            const uploaded = await uploadAudioWithFallback(
              item.mediaBlob,
              item.mediaFileName || 'voice-note.webm',
              profile.uid
            );
            attachment = {
              fileId: uploaded.fileId,
              url: uploaded.url,
              mimeType: uploaded.mimeType,
              sizeBytes: uploaded.sizeBytes,
              voiceNote: Boolean(item.voiceNote),
              originalName: uploaded.originalName,
              ...(typeof item.durationSec === 'number' ? { durationSec: item.durationSec } : {}),
            };
          }
        }

        // Pre-transcribe voice notes before committing so spoken OTPs are caught before delivery
        let prefetchedTranscript: MessageTranscript | null = item.prefetchedTranscript || null;
        if (
          profile.allowTranscription &&
          item.kind === 'AUDIO' &&
          item.voiceNote &&
          attachment &&
          !prefetchedTranscript &&
          !item.confirmOtp
        ) {
          prefetchedTranscript = await transcribeBeforeSend(attachment);
        }

        if (attachment || prefetchedTranscript) {
          setItems((prev) =>
            prev.map((x) =>
              x.clientMessageId === item.clientMessageId
                ? {
                    ...x,
                    ...(attachment ? { uploadedAttachment: attachment } : {}),
                    ...(prefetchedTranscript ? { prefetchedTranscript } : {}),
                  }
                : x
            )
          );
        }

        const participants = participantsByConv[conv.id] || [];
        await sendChatMessage({
          conversation: conv,
          participants,
          sender: profile,
          clientMessageId: item.clientMessageId,
          kind: item.kind,
          content: item.content,
          urgent: item.urgent,
          deliverAt: item.deliverAt ? new Date(item.deliverAt) : null,
          confirmOtp: item.confirmOtp,
          quietHoursChoice: item.quietHoursChoice,
          attachment,
          prefetchedTranscript: profile.allowTranscription ? prefetchedTranscript : null,
        });

        setItems((prev) => prev.filter((x) => x.clientMessageId !== item.clientMessageId));
      } catch (err) {
        const sErr = err as SendMessageError & { status?: number; code?: string };
        if (sErr.code === 'OTP_WARNING' || sErr.code === 'QUIET_HOURS') {
          setItems((prev) =>
            prev.map((x) =>
              x.clientMessageId === item.clientMessageId
                ? {
                    ...x,
                    state: 'NEEDS_ACTION',
                    actionType: sErr.code as 'OTP_WARNING' | 'QUIET_HOURS',
                    actionPayload: sErr.details,
                    errorMessage: sErr.message,
                  }
                : x
            )
          );
        } else {
          const parsed = extractReadableError(err);
          const nextAttempts = item.attempts + 1;
          if (parsed.permanent || nextAttempts >= MAX_RETRY_ATTEMPTS) {
            setItems((prev) =>
              prev.map((x) =>
                x.clientMessageId === item.clientMessageId
                  ? { ...x, state: 'FAILED', attempts: nextAttempts, errorMessage: parsed.message }
                  : x
              )
            );
            onToast('error', parsed.message);
          } else {
            // Network or transient error -> exponential backoff (2s doubling)
            const delayMs = Math.min(16_000, 2000 * Math.pow(2, nextAttempts - 1));
            setItems((prev) =>
              prev.map((x) =>
                x.clientMessageId === item.clientMessageId
                  ? {
                      ...x,
                      state: 'QUEUED',
                      attempts: nextAttempts,
                      nextRetryAt: Date.now() + delayMs,
                      errorMessage: parsed.message || 'Waiting for connection…',
                    }
                  : x
              )
            );
          }
        }
      } finally {
        processingRef.current.delete(item.clientMessageId);
      }
    },
    [profile, conversations, participantsByConv, onToast]
  );

  // Flush queued items when online and retry timer arrives
  useEffect(() => {
    if (!profile || !isOnline) return;
    const tick = () => {
      const now = Date.now();
      for (const item of items) {
        if (item.state === 'QUEUED' && item.nextRetryAt <= now) {
          void processItem(item);
        }
      }
    };
    tick();
    const timer = setInterval(tick, 1500);
    return () => clearInterval(timer);
  }, [items, isOnline, profile, processItem]);

  // Immediately flush when browser transitions back online
  useEffect(() => {
    if (isOnline && profile) {
      setItems((prev) =>
        prev.map((x) => (x.state === 'QUEUED' ? { ...x, nextRetryAt: Date.now() } : x))
      );
    }
  }, [isOnline, profile]);

  const enqueueMessage = useCallback(
    (payload: Omit<OutboxItem, 'clientMessageId' | 'state' | 'attempts' | 'nextRetryAt' | 'createdAt'>) => {
      const item: OutboxItem = {
        ...payload,
        clientMessageId: crypto.randomUUID().replace(/-/g, ''),
        state: 'QUEUED',
        attempts: 0,
        nextRetryAt: Date.now(),
        createdAt: Date.now(),
      };
      setItems((prev) => [...prev, item]);
      if (isOnline) {
        setTimeout(() => void processItem(item), 10);
      }
    },
    [isOnline, processItem]
  );

  const resolveAction = useCallback(
    (clientMessageId: string, resolution: 'CONFIRM_OTP' | 'SCHEDULE_QUIET' | 'URGENT_QUIET' | 'CANCEL') => {
      if (resolution === 'CANCEL') {
        setItems((prev) => {
          const target = prev.find((x) => x.clientMessageId === clientMessageId);
          if (target?.uploadedAttachment?.url) {
            void deleteMediaByUrl(target.uploadedAttachment.url);
          }
          return prev.filter((x) => x.clientMessageId !== clientMessageId);
        });
        return;
      }
      setItems((prev) =>
        prev.map((x) => {
          if (x.clientMessageId !== clientMessageId) return x;
          const updated: OutboxItem = {
            ...x,
            state: 'QUEUED',
            actionType: null,
            errorMessage: undefined,
            nextRetryAt: Date.now(),
          };
          if (resolution === 'CONFIRM_OTP') updated.confirmOtp = true;
          if (resolution === 'SCHEDULE_QUIET') {
            updated.quietHoursChoice = 'SCHEDULE';
            updated.deliverAt = x.actionPayload?.untilIso || null;
          }
          if (resolution === 'URGENT_QUIET') {
            updated.quietHoursChoice = 'URGENT';
            updated.urgent = true;
          }
          return updated;
        })
      );
    },
    []
  );

  const retryFailed = useCallback((clientMessageId: string) => {
    setItems((prev) =>
      prev.map((x) =>
        x.clientMessageId === clientMessageId
          ? { ...x, state: 'QUEUED', attempts: 0, nextRetryAt: Date.now(), errorMessage: undefined }
          : x
      )
    );
  }, []);

  const removeOutboxItem = useCallback((clientMessageId: string) => {
    setItems((prev) => {
      const target = prev.find((x) => x.clientMessageId === clientMessageId);
      if (target?.uploadedAttachment?.url) {
        void deleteMediaByUrl(target.uploadedAttachment.url);
      }
      return prev.filter((x) => x.clientMessageId !== clientMessageId);
    });
  }, []);

  return {
    outboxItems: items,
    isOnline,
    enqueueMessage,
    resolveAction,
    retryFailed,
    removeOutboxItem,
  };
}
