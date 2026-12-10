import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  collection,
  collectionGroup,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  Timestamp,
  updateDoc,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Clock,
  Info,
  LogOut,
  Megaphone,
  Mic,
  Moon,
  Paperclip,
  Pin,
  Plus,
  Search,
  Send,
  Shield,
  Sparkles,
  Users,
  WifiOff,
  X,
  Compass,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { db } from '../firebase.ts';
import {
  ChatMessage,
  ConversationSummary,
  FullUserProfile,
  MessageTask,
  OutboxItem,
  ParticipantRecord,
  ParticipantRole,
  PublicUser,
} from '../types/chat.ts';
import {
  deleteOwnMessage,
  getOrCreatePrivateConversation,
  loadOlderMessages,
  mapMessage,
  mapPublicUser,
  mapTask,
  markConversationReadAndDelivered,
  releaseScheduledMessage,
  runVoiceNoteTranscription,
  searchActiveUsers,
  searchMessagesAcrossConversations,
  setTypingState,
} from '../services/chatService.ts';
import { computeMessageDeliveryState } from '../domain/receiptStatus.ts';
import { evaluateQuietHours } from '../domain/quietHours.ts';
import { useOutbox } from '../hooks/useOutbox.ts';
import { compressImageToWebP, formatDaySeparator, formatTimeShort } from '../utils/media.ts';
import { formatUserError } from '../utils/errors.ts';
import { Avatar } from './Avatar.tsx';
import { MessageBubble } from './MessageBubble.tsx';
import { InfoPanel, TasksPanel } from './ChatPanels.tsx';
import {
  DiscoverChannelsModal,
  MakeTaskModal,
  NewGroupChannelModal,
  ReportModal,
} from './Dialogs.tsx';

function toDate(val: unknown): Date {
  if (val instanceof Date) return val;
  if (val instanceof Timestamp) return val.toDate();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate();
  }
  return new Date();
}

export function ChatWorkspace({
  profile,
  onLogout,
  onToast,
  dataSaverMode,
}: {
  profile: FullUserProfile;
  onLogout: () => void;
  onToast: (kind: 'info' | 'success' | 'error' | 'reminder', msg: string) => void;
  dataSaverMode: boolean;
}) {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const navigate = useNavigate();

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [participantsByConv, setParticipantsByConv] = useState<Record<string, ParticipantRecord[]>>({});
  const {
    outboxItems,
    isOnline,
    enqueueMessage,
    resolveAction,
    retryFailed,
    removeOutboxItem,
  } = useOutbox({
    profile,
    conversations,
    participantsByConv,
    onToast,
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [scheduledMessages, setScheduledMessages] = useState<ChatMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<ChatMessage[]>([]);
  const [oldestCursor, setOldestCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [tasks, setTasks] = useState<MessageTask[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);

  // Sidebar search state (People + Messages)
  const [searchQuery, setSearchQuery] = useState('');
  const [peopleResults, setPeopleResults] = useState<PublicUser[]>([]);
  const [messageResults, setMessageResults] = useState<Array<{ conversation: ConversationSummary; message: ChatMessage }>>([]);
  const [searching, setSearching] = useState(false);

  // Panels & Modals
  const [showTasksPanel, setShowTasksPanel] = useState(false);
  const [showInfoPanel, setShowInfoPanel] = useState(false);
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [showDiscoverModal, setShowDiscoverModal] = useState(false);
  const [taskModalMessage, setTaskModalMessage] = useState<ChatMessage | null>(null);
  const [reportModalMessage, setReportModalMessage] = useState<ChatMessage | null>(null);

  // Composer state
  const [composerText, setComposerText] = useState('');
  const [urgentToggle, setUrgentToggle] = useState(false);
  const [showScheduler, setShowScheduler] = useState(false);
  const [deliverAtInput, setDeliverAtInput] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordCancelRef = useRef(false);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === conversationId) || null,
    [conversations, conversationId]
  );

  // Listen to user's conversation participations via collectionGroup
  useEffect(() => {
    const q = query(
      collectionGroup(db, 'participants'),
      where('userId', '==', profile.uid),
      limit(80)
    );

    const unsub = onSnapshot(
      q,
      async (snap) => {
        const rawList = snap.docs.map((d) => d.data());
        const summaries: ConversationSummary[] = await Promise.all(
          rawList.map(async (p) => {
            let convData: DocumentData | null = null;
            let otherUser: PublicUser | null = null;
            try {
              const cSnap = await getDoc(doc(db, 'conversations', p.conversationId));
              if (cSnap.exists()) convData = cSnap.data();
              if (p.conversationType === 'PRIVATE' && p.otherUserId) {
                const uSnap = await getDoc(doc(db, 'users_public', p.otherUserId));
                if (uSnap.exists()) otherUser = mapPublicUser(uSnap.data());
              }
            } catch {
              // ignore transient
            }

            // Mark delivered when online and connected
            if (p.unreadCount > 0) {
              void markConversationReadAndDelivered(p.conversationId, profile.uid, false);
            }

            const qh = otherUser
              ? evaluateQuietHours({
                  enabled: otherUser.quietHoursEnabled,
                  start: otherUser.quietStart || '23:00',
                  end: otherUser.quietEnd || '07:00',
                  timeZone: otherUser.timeZone || 'Asia/Karachi',
                })
              : null;

            return {
              id: p.conversationId,
              type: p.conversationType,
              name:
                p.conversationType === 'PRIVATE'
                  ? otherUser?.displayName || p.conversationName || 'Private Chat'
                  : convData?.name || p.conversationName || 'Chat',
              description: convData?.description || '',
              createdBy: convData?.createdBy || '',
              memberCount: convData?.memberCount || 2,
              myRole: (p.role as ParticipantRole) || 'MEMBER',
              otherUserId: p.otherUserId || '',
              otherUser,
              lastMessagePreview: convData?.lastMessagePreview || p.lastMessagePreview || '',
              lastMessageAt: toDate(convData?.lastMessageAt || p.lastMessageAt),
              createdAt: convData?.createdAt ? toDate(convData.createdAt) : null,
              unreadCount: p.unreadCount || 0,
              quietUntil: qh?.isQuiet ? qh.quietUntilFormatted : null,
            };
          })
        );

        summaries.sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime());
        setConversations(summaries);
      },
      (err) => {
        console.error('Conversations listener error:', err);
      }
    );

    return unsub;
  }, [profile.uid]);

  // Listen to active conversation's peer user doc live (for live presence & quiet hours updates)
  useEffect(() => {
    if (!activeConv || activeConv.type !== 'PRIVATE' || !activeConv.otherUserId) return;
    const otherId = activeConv.otherUserId;
    const unsub = onSnapshot(doc(db, 'users_public', otherId), (snap) => {
      if (!snap.exists()) return;
      const u = mapPublicUser(snap.data());
      const qh = evaluateQuietHours({
        enabled: u.quietHoursEnabled,
        start: u.quietStart || '23:00',
        end: u.quietEnd || '07:00',
        timeZone: u.timeZone || 'Asia/Karachi',
      });
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConv.id
            ? { ...c, name: u.displayName, otherUser: u, quietUntil: qh.isQuiet ? qh.quietUntilFormatted : null }
            : c
        )
      );
    });
    return unsub;
  }, [activeConv?.id, activeConv?.type, activeConv?.otherUserId]);

  // Listen to active conversation participants (for receipts, members, info panel)
  useEffect(() => {
    if (!conversationId) return;
    const unsub = onSnapshot(
      query(collection(db, 'conversations', conversationId, 'participants'), limit(100)),
      async (snap) => {
        const records: ParticipantRecord[] = await Promise.all(
          snap.docs.map(async (d) => {
            const data = d.data();
            let user: PublicUser | null = null;
            try {
              const uSnap = await getDoc(doc(db, 'users_public', data.userId));
              if (uSnap.exists()) user = mapPublicUser(uSnap.data());
            } catch {
              // ignore
            }
            return {
              userId: data.userId,
              conversationId: data.conversationId,
              role: data.role as ParticipantRole,
              conversationType: data.conversationType,
              conversationName: data.conversationName || '',
              otherUserId: data.otherUserId || '',
              unreadCount: data.unreadCount || 0,
              lastDeliveredAt: toDate(data.lastDeliveredAt),
              lastReadAt: toDate(data.lastReadAt),
              joinedAt: toDate(data.joinedAt),
              lastMessageAt: toDate(data.lastMessageAt),
              lastMessagePreview: data.lastMessagePreview || '',
              user,
            };
          })
        );
        setParticipantsByConv((prev) => ({ ...prev, [conversationId]: records }));
      }
    );
    return unsub;
  }, [conversationId]);

  // Listen to active conversation messages, scheduled messages, tasks, and typing
  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      setScheduledMessages([]);
      setOlderMessages([]);
      setTasks([]);
      setTypingUsers([]);
      return;
    }

    setOlderMessages([]);
    setOldestCursor(null);
    setHasMoreOlder(false);

    const unsubMsgs = onSnapshot(
      query(
        collection(db, 'conversations', conversationId, 'messages'),
        where('status', '==', 'SENT'),
        orderBy('sentAt', 'desc'),
        limit(50)
      ),
      (snap) => {
        const list = snap.docs.map((d) => mapMessage(d.data())).reverse();
        setMessages(list);
        if (snap.docs.length > 0) {
          setOldestCursor(snap.docs[snap.docs.length - 1]);
          setHasMoreOlder(snap.docs.length === 50);
        } else {
          setHasMoreOlder(false);
        }

        if (document.visibilityState === 'visible') {
          void markConversationReadAndDelivered(conversationId, profile.uid, true);
        }
      },
      (err) => {
        console.error('Messages listener error:', err);
        onToast('error', formatUserError(err, 'Unable to load messages.'));
      }
    );

    const unsubSched = onSnapshot(
      query(
        collection(db, 'conversations', conversationId, 'messages'),
        where('senderId', '==', profile.uid),
        limit(50)
      ),
      (snap) => {
        const scheduled = snap.docs
          .map((d) => mapMessage(d.data()))
          .filter((m) => m.status === 'SCHEDULED');
        setScheduledMessages(scheduled);
      },
      (err) => {
        console.error('Scheduled messages listener error:', err);
      }
    );

    const unsubTasks = onSnapshot(
      query(
        collection(db, 'conversations', conversationId, 'tasks'),
        where('conversationId', '==', conversationId),
        limit(100)
      ),
      (snap) => {
        setTasks(snap.docs.map((d) => mapTask(d.data())));
      },
      (err) => {
        console.error('Tasks listener error:', err);
      }
    );

    const unsubTyping = onSnapshot(
      query(collection(db, 'conversations', conversationId, 'typing'), limit(20)),
      (snap) => {
        const now = Date.now();
        const activeTypers: string[] = [];
        for (const d of snap.docs) {
          const data = d.data();
          if (data.userId === profile.uid) continue;
          const updatedAt = toDate(data.updatedAt);
          if (data.typing && now - updatedAt.getTime() < 7000) {
            activeTypers.push(data.displayName || 'Someone');
          }
        }
        setTypingUsers(activeTypers);
      },
      (err) => {
        console.error('Typing listener error:', err);
      }
    );

    return () => {
      unsubMsgs();
      unsubSched();
      unsubTasks();
      unsubTyping();
    };
  }, [conversationId, profile.uid]);

  // Mark read when tab becomes visible
  useEffect(() => {
    if (!conversationId) return;
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void markConversationReadAndDelivered(conversationId, profile.uid, true);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [conversationId, profile.uid]);

  // Auto-scroll to bottom when near bottom
  useEffect(() => {
    if (isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, outboxItems.length]);

  // Background job 1: Every 15 seconds, release due scheduled messages (FR-18)
  useEffect(() => {
    if (!conversationId || scheduledMessages.length === 0) return;
    const check = () => {
      const now = Date.now();
      const parts = participantsByConv[conversationId] || [];
      for (const msg of scheduledMessages) {
        if (msg.scheduledFor && msg.scheduledFor.getTime() <= now) {
          void releaseScheduledMessage(conversationId, msg, parts);
        }
      }
    };
    check();
    const timer = setInterval(check, 15_000);
    return () => clearInterval(timer);
  }, [conversationId, scheduledMessages, participantsByConv]);

  // Background job 2: Every 60 seconds, send 30-min due-soon task reminders (FR-19)
  useEffect(() => {
    if (!conversationId || tasks.length === 0) return;
    const check = () => {
      const now = Date.now();
      for (const task of tasks) {
        if (task.completed || task.reminderSent) continue;
        const diffMs = task.dueAt.getTime() - now;
        if (diffMs > 0 && diffMs <= 30 * 60_000) {
          const isTarget =
            task.assigneeId === profile.uid ||
            task.createdBy === profile.uid ||
            !task.assigneeId;
          if (isTarget) {
            onToast('reminder', `⏰ Due soon: ${task.title}`);
            void updateDoc(doc(db, 'conversations', conversationId, 'tasks', task.id), {
              reminderSent: true,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    };
    check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [conversationId, tasks, profile.uid, onToast]);

  // Debounced Sidebar Search (People + Messages + Transcripts)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setPeopleResults([]);
      setMessageResults([]);
      return;
    }
    let active = true;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const [users, msgs] = await Promise.all([
          searchActiveUsers(q, profile.uid),
          searchMessagesAcrossConversations(q, conversations),
        ]);
        if (active) {
          setPeopleResults(users);
          setMessageResults(msgs);
        }
      } finally {
        if (active) setSearching(false);
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [searchQuery, profile.uid, conversations]);

  const handleStartPrivateChat = async (otherUid: string) => {
    try {
      const cid = await getOrCreatePrivateConversation(profile, otherUid);
      setSearchQuery('');
      navigate(`/c/${cid}`);
    } catch (err) {
      onToast('error', formatUserError(err, 'Cannot start chat.'));
    }
  };

  const handleLoadOlder = async () => {
    if (!conversationId || !oldestCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await loadOlderMessages(conversationId, oldestCursor);
      setOlderMessages((prev) => [...res.messages, ...prev]);
      setOldestCursor(res.firstDoc);
      setHasMoreOlder(res.hasMore);
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to load history.'));
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleTypingChange = useCallback(
    (val: string) => {
      setComposerText(val);
      if (!activeConv) return;
      if (activeConv.type === 'CHANNEL' && activeConv.myRole === 'MEMBER') return;

      const now = Date.now();
      if (val.trim().length > 0 && now - lastTypingEmitRef.current > 2500) {
        lastTypingEmitRef.current = now;
        void setTypingState(activeConv.id, profile.uid, profile.displayName, true);
      }
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        void setTypingState(activeConv.id, profile.uid, profile.displayName, false);
      }, 5000);
    },
    [activeConv, profile.uid, profile.displayName]
  );

  const parseValidatedScheduleIso = (): { ok: true; iso: string | null } | { ok: false } => {
    if (!showScheduler) return { ok: true, iso: null };
    if (!deliverAtInput) {
      onToast('error', 'Choose a scheduled date and time, or close the scheduler to send immediately.');
      return { ok: false };
    }
    const parsed = new Date(deliverAtInput);
    if (Number.isNaN(parsed.getTime())) {
      onToast('error', 'The scheduled date and time is invalid. Please pick a valid date and time.');
      return { ok: false };
    }
    const diffMs = parsed.getTime() - Date.now();
    if (diffMs < 25_000 || diffMs > 30 * 86_400_000) {
      onToast('error', 'Scheduled delivery must be between 30 seconds and 30 days from now.');
      return { ok: false };
    }
    return { ok: true, iso: parsed.toISOString() };
  };

  const handleSendText = () => {
    if (!activeConv) return;
    const text = composerText.trim();
    if (!text) {
      if (composerText.length > 0 || showScheduler) {
        onToast('error', 'Please type a message before sending.');
      }
      return;
    }
    if (text.length > 4000) {
      onToast('error', `Your message is too long (${text.length}/4000 characters). Shorten it before sending.`);
      return;
    }

    const sched = parseValidatedScheduleIso();
    if (!sched.ok) return;

    enqueueMessage({
      conversationId: activeConv.id,
      kind: 'TEXT',
      content: text,
      urgent: urgentToggle,
      deliverAt: sched.iso,
    });

    setComposerText('');
    setUrgentToggle(false);
    setShowScheduler(false);
    setDeliverAtInput('');
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    void setTypingState(activeConv.id, profile.uid, profile.displayName, false);
  };

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeConv) return;

    if (file.size === 0) {
      onToast('error', 'The selected file is empty. Please choose a valid photo or audio file.');
      return;
    }

    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const imageExts = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif']);
    const audioExts = new Set(['mp3', 'webm', 'ogg', 'm4a', 'wav', 'aac', 'opus']);
    const isImage = file.type.startsWith('image/') || (!file.type.startsWith('audio/') && imageExts.has(ext));
    const isAudio = file.type.startsWith('audio/') || (!isImage && audioExts.has(ext));

    if (!isImage && !isAudio) {
      onToast(
        'error',
        `"${file.name}" is not a supported file type. Please attach a photo (JPG, PNG, WebP, GIF) or audio file (MP3, WebM, OGG, M4A, WAV).`
      );
      return;
    }

    if (isImage && file.size > 20 * 1024 * 1024) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      onToast('error', `This photo is too large (${mb} MB). Choose a photo smaller than 20 MB.`);
      return;
    }
    if (isAudio && file.size > 10 * 1024 * 1024) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      onToast('error', `This audio file is too large (${mb} MB). Maximum audio size is 10 MB.`);
      return;
    }

    const caption = composerText.trim();
    if (caption.length > 1000) {
      onToast('error', `Your caption is too long (${caption.length}/1000 characters). Keep captions under 1000 characters.`);
      return;
    }

    const sched = parseValidatedScheduleIso();
    if (!sched.ok) return;

    try {
      if (isImage) {
        const { blob, fileName } = await compressImageToWebP(file, dataSaverMode);
        enqueueMessage({
          conversationId: activeConv.id,
          kind: 'IMAGE',
          content: caption,
          urgent: urgentToggle,
          deliverAt: sched.iso,
          mediaBlob: blob,
          mediaFileName: fileName,
        });
      } else {
        enqueueMessage({
          conversationId: activeConv.id,
          kind: 'AUDIO',
          content: caption,
          urgent: urgentToggle,
          deliverAt: sched.iso,
          mediaBlob: file,
          mediaFileName: file.name,
          voiceNote: false,
        });
      }
      setComposerText('');
      setUrgentToggle(false);
      setShowScheduler(false);
      setDeliverAtInput('');
    } catch (err) {
      onToast('error', formatUserError(err, 'Could not prepare this file. Try a JPG, PNG, WebP, or supported audio file.'));
    }
  };

  const startRecording = async () => {
    if (!activeConv) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onToast('error', 'Voice recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      recordChunksRef.current = [];
      recordCancelRef.current = false;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
        ? 'audio/ogg;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 }
      );
      mediaRecorderRef.current = recorder;

      const startedAt = Date.now();
      let elapsed = 0;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordCancelRef.current) return;
        if (recordChunksRef.current.length === 0) {
          onToast('error', 'No audio was captured. Hold and speak for at least 1 second.');
          return;
        }
        const actualMime =
          recorder.mimeType || mimeType || recordChunksRef.current[0]?.type || 'audio/webm';
        const blob = new Blob(recordChunksRef.current, { type: actualMime });
        if (blob.size < 32) {
          onToast('error', 'Your recording was empty. Please speak closer to the microphone and try again.');
          return;
        }
        const ext = actualMime.includes('mp4')
          ? 'm4a'
          : actualMime.includes('ogg')
          ? 'ogg'
          : 'webm';
        const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000) || elapsed);
        enqueueMessage({
          conversationId: activeConv.id,
          kind: 'AUDIO',
          content: '',
          urgent: urgentToggle,
          mediaBlob: blob,
          mediaFileName: `voice-note.${ext}`,
          voiceNote: true,
          durationSec,
        });
        setUrgentToggle(false);
      };

      recorder.start(250);
      setRecording(true);
      setRecordSeconds(0);

      const interval = setInterval(() => {
        elapsed += 1;
        setRecordSeconds(elapsed);
        if (elapsed >= 120) {
          clearInterval(interval);
          if (mediaRecorderRef.current?.state === 'recording') {
            mediaRecorderRef.current.stop();
            setRecording(false);
          }
        }
      }, 1000);

      recorder.addEventListener('stop', () => clearInterval(interval), { once: true });
    } catch (err) {
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
      onToast('error', formatUserError(err, 'Could not access your microphone. Check browser permissions and try again.'));
    }
  };

  const stopRecording = (cancel: boolean) => {
    recordCancelRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
    setRecordSeconds(0);
  };

  const allDisplayedMessages = useMemo(() => {
    const merged = [...olderMessages, ...messages];
    const seen = new Set<string>();
    return merged.filter((m) => {
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
  }, [olderMessages, messages]);

  const activeOutbox = useMemo(
    () => outboxItems.filter((o) => o.conversationId === conversationId),
    [outboxItems, conversationId]
  );

  const joinedChannelIds = useMemo(() => new Set(conversations.map((c) => c.id)), [conversations]);
  const activeParticipants = conversationId ? participantsByConv[conversationId] || [] : [];
  const isReadOnlyChannel = activeConv?.type === 'CHANNEL' && activeConv.myRole === 'MEMBER';

  const wallpaperClass =
    profile.wallpaperPreset && profile.wallpaperPreset !== 'custom'
      ? `wallpaper-${profile.wallpaperPreset}`
      : '';

  const pendingOutboxCount = outboxItems.filter((o) => o.state === 'QUEUED' || o.state === 'SENDING').length;

  return (
    <div className="h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* LEFT SIDEBAR (340px desktop, full screen on <760px when no conversation selected) */}
      <aside
        className={`${
          conversationId ? 'hidden md:flex' : 'flex'
        } w-full md:w-[340px] shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 h-full`}
      >
        {/* User Bar */}
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('/profile')}
            className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-85 transition-opacity"
          >
            <Avatar src={profile.avatarUrl} name={profile.displayName} size="md" online />
            <div className="min-w-0">
              <div className="font-display font-semibold text-sm truncate">{profile.displayName}</div>
              <div className="text-[11px] text-slate-500 truncate">Profile &amp; Settings</div>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/status')}
              title="Status Updates"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1"
            >
              <Sparkles className="w-4 h-4" />
              <span className="hidden sm:inline">Status</span>
            </button>
            {profile.role === 'ADMIN' && (
              <button
                type="button"
                onClick={() => navigate('/admin')}
                title="Admin Console"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Shield className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              title="Logout"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Connection & Outbox Banner */}
        {(!isOnline || pendingOutboxCount > 0) && (
          <div className="px-4 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              {!isOnline ? 'Offline · Reconnecting…' : 'Syncing outbox…'}
            </span>
            {pendingOutboxCount > 0 && (
              <span className="font-mono tabular-nums">{pendingOutboxCount} waiting</span>
            )}
          </div>
        )}

        {/* Search People & Messages */}
        <div className="p-3 space-y-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search people or messages..."
              className="w-full pl-9 pr-8 py-2 rounded-xl text-sm bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setShowNewGroupModal(true)}
              className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Group / Channel
            </button>
            <button
              type="button"
              onClick={() => setShowDiscoverModal(true)}
              className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5" />
              Discover channels
            </button>
          </div>
        </div>

        {/* Search Results OR Conversation List */}
        <div className="flex-1 overflow-y-auto">
          {searchQuery.trim().length >= 2 ? (
            <div className="p-3 space-y-4">
              {searching && <div className="text-xs text-slate-400 px-1">Searching…</div>}

              <div>
                <div className="text-[11px] font-semibold text-slate-400 px-1 mb-1.5">People</div>
                {peopleResults.length === 0 ? (
                  <div className="text-xs text-slate-500 px-1">No matching active users.</div>
                ) : (
                  <div className="space-y-1">
                    {peopleResults.map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => void handleStartPrivateChat(u.uid)}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left"
                      >
                        <Avatar src={u.avatarUrl} name={u.displayName} size="sm" online={u.online} />
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{u.displayName}</div>
                          <div className="text-[11px] text-slate-500 truncate">Start private chat</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="text-[11px] font-semibold text-slate-400 px-1 mb-1.5">
                  Messages &amp; Transcripts
                </div>
                {messageResults.length === 0 ? (
                  <div className="text-xs text-slate-500 px-1">No matching messages.</div>
                ) : (
                  <div className="space-y-1">
                    {messageResults.map(({ conversation, message }) => (
                      <button
                        key={message.id}
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          navigate(`/c/${conversation.id}`);
                        }}
                        className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left space-y-0.5"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span className="truncate">{conversation.name}</span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {formatTimeShort(message.sentAt)}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {message.content || message.transcript?.text}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : conversations.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No conversations yet</p>
              <p className="text-xs text-slate-500">
                Search for a classmate or colleague above to start a private chat, or create a group.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {conversations.map((conv) => {
                const selected = conv.id === conversationId;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => navigate(`/c/${conv.id}`)}
                    className={`w-full px-4 py-3 flex items-center gap-3 text-left transition-colors ${
                      selected
                        ? 'bg-slate-100 dark:bg-slate-800/90'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <Avatar
                      src={conv.otherUser?.avatarUrl}
                      name={conv.name}
                      size="md"
                      type={conv.type}
                      online={conv.type === 'PRIVATE' ? conv.otherUser?.online : false}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold truncate inline-flex items-center gap-1.5">
                          {conv.type === 'GROUP' && <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                          {conv.type === 'CHANNEL' && <Megaphone className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                          <span className="truncate">{conv.name}</span>
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono tabular-nums shrink-0">
                          {formatTimeShort(conv.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {conv.lastMessagePreview || 'No messages yet'}
                        </span>
                        {conv.unreadCount > 0 && (
                          <span
                            className="px-1.5 py-0.5 rounded-full text-[10px] font-bold text-white font-mono tabular-nums shrink-0"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* MAIN CONVERSATION AREA */}
      <main
        className={`${
          conversationId ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 h-full relative`}
      >
        {!activeConv ? (
          <div className="flex-1 flex items-center justify-center p-8 text-center">
            <div className="max-w-md space-y-3">
              <h2 className="font-display text-2xl font-bold">Select a conversation</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Choose an existing chat on the left, search for people by name or email, or discover public broadcast channels.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Conversation Header */}
            <header className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="md:hidden p-1.5 -ml-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Back to chats"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <Avatar
                  src={activeConv.otherUser?.avatarUrl}
                  name={activeConv.name}
                  size="md"
                  type={activeConv.type}
                  online={activeConv.type === 'PRIVATE' ? activeConv.otherUser?.online : false}
                />
                <div className="min-w-0">
                  <div className="font-display font-semibold text-sm truncate">{activeConv.name}</div>
                  <div className="text-xs text-slate-500 truncate">
                    {typingUsers.length > 0 ? (
                      <span className="font-medium text-blue-500">
                        {typingUsers.join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing…
                      </span>
                    ) : activeConv.type === 'PRIVATE' ? (
                      activeConv.otherUser?.online ? (
                        'Online'
                      ) : activeConv.otherUser?.lastSeenAt ? (
                        `Last seen ${activeConv.otherUser.lastSeenAt.toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      ) : (
                        'Offline'
                      )
                    ) : (
                      `${activeParticipants.length || activeConv.memberCount} members`
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowTasksPanel((s) => !s);
                    setShowInfoPanel(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    showTasksPanel
                      ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Pin className="w-3.5 h-3.5" />
                  <span>Tasks</span>
                  {tasks.filter((t) => !t.completed).length > 0 && (
                    <span className="font-mono tabular-nums">
                      ({tasks.filter((t) => !t.completed).length})
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowInfoPanel((s) => !s);
                    setShowTasksPanel(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    showInfoPanel
                      ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Info className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Info</span>
                </button>
              </div>
            </header>

            {/* Quiet Hours Header Banner */}
            {activeConv.type === 'PRIVATE' && activeConv.quietUntil && (
              <div className="px-4 py-2 bg-indigo-50 dark:bg-indigo-950/40 border-b border-indigo-200 dark:border-indigo-900/60 text-xs text-indigo-700 dark:text-indigo-300 flex items-center gap-2 shrink-0">
                <Moon className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {activeConv.name} is in quiet hours until {activeConv.quietUntil}. Non-urgent messages can be scheduled.
                </span>
              </div>
            )}

            <div className="flex-1 flex min-h-0">
              {/* Message List + Composer Column */}
              <div className="flex-1 flex flex-col min-w-0">
                <div
                  ref={scrollContainerRef}
                  onScroll={() => {
                    const el = scrollContainerRef.current;
                    if (!el) return;
                    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
                  }}
                  className={`flex-1 overflow-y-auto p-4 sm:p-6 space-y-3 bg-cover bg-center ${wallpaperClass}`}
                  style={
                    profile.wallpaperPreset === 'custom' && profile.wallpaperUrl
                      ? { backgroundImage: `url(${profile.wallpaperUrl})` }
                      : undefined
                  }
                >
                  {hasMoreOlder && (
                    <div className="flex justify-center pb-2">
                      <button
                        type="button"
                        disabled={loadingOlder}
                        onClick={() => void handleLoadOlder()}
                        className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 shadow-xs hover:bg-white dark:hover:bg-slate-800"
                      >
                        {loadingOlder ? 'Loading…' : 'Load older messages'}
                      </button>
                    </div>
                  )}

                  {allDisplayedMessages.map((msg, idx) => {
                    const msgDate = msg.sentAt || msg.createdAt || new Date();
                    const prevDate =
                      idx > 0 ? allDisplayedMessages[idx - 1].sentAt || allDisplayedMessages[idx - 1].createdAt : null;
                    const dayLabel = formatDaySeparator(msgDate);
                    const prevDayLabel = prevDate ? formatDaySeparator(prevDate) : null;
                    const showSeparator = idx === 0 || dayLabel !== prevDayLabel;

                    return (
                      <React.Fragment key={msg.id}>
                        {showSeparator && (
                          <div className="flex justify-center my-3">
                            <span className="px-3 py-1 rounded-lg text-[11px] font-medium bg-slate-200/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                              {dayLabel}
                            </span>
                          </div>
                        )}
                        <MessageBubble
                          message={msg}
                          isMine={msg.senderId === profile.uid}
                          conversationType={activeConv.type}
                          receiptState={computeMessageDeliveryState(msg, activeParticipants)}
                          dataSaverMode={dataSaverMode}
                          onMakeTask={(m) => setTaskModalMessage(m)}
                          onDelete={(m) =>
                            void deleteOwnMessage(activeConv.id, m).catch((e) =>
                              onToast('error', formatUserError(e, 'Delete failed.'))
                            )
                          }
                          onReport={(m) => setReportModalMessage(m)}
                          onRetryTranscript={(m) => {
                            if (m.attachment?.fileId) {
                              void runVoiceNoteTranscription(
                                activeConv.id,
                                m.id,
                                m.attachment.fileId,
                                0,
                                m.attachment.url,
                                m.attachment.mimeType
                              ).catch((err) => {
                                onToast('error', formatUserError(err, 'Voice transcription failed.'));
                              });
                            } else {
                              onToast('error', 'Audio file is unavailable for transcription.');
                            }
                          }}
                          onCopy={(text) => {
                            void navigator.clipboard?.writeText(text);
                            onToast('success', 'Copied to clipboard.');
                          }}
                        />
                      </React.Fragment>
                    );
                  })}

                  {/* Sender's Scheduled Messages Section */}
                  {scheduledMessages.length > 0 && (
                    <div className="pt-4 space-y-2">
                      <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider text-right">
                        Scheduled ({scheduledMessages.length})
                      </div>
                      {scheduledMessages.map((sm) => (
                        <div key={sm.id} className="flex justify-end min-w-0">
                          <div className="w-fit max-w-[85%] sm:max-w-[68%] min-w-0 overflow-hidden rounded-2xl px-3.5 py-2.5 border border-dashed border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 text-xs space-y-1">
                            <div className="flex items-center justify-between gap-3 text-slate-500">
                              <span className="inline-flex items-center gap-1 font-mono min-w-0 truncate">
                                <Clock className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">Scheduled · {sm.scheduledFor?.toLocaleString()}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => void deleteOwnMessage(activeConv.id, sm)}
                                className="text-red-500 hover:underline font-semibold shrink-0"
                              >
                                Cancel
                              </button>
                            </div>
                            <p className="text-sm text-slate-800 dark:text-slate-200 break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
                              {sm.content || (sm.kind === 'IMAGE' ? 'Photo attachment' : 'Voice note')}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Outbox Items Section (FR-20) */}
                  {activeOutbox.length > 0 && (
                    <div className="pt-2 space-y-2">
                      {activeOutbox.map((item) => (
                        <div key={item.clientMessageId} className="flex justify-end min-w-0">
                          <div className="w-fit max-w-[85%] sm:max-w-[65%] min-w-0 overflow-hidden rounded-2xl px-3.5 py-2.5 border border-dashed border-amber-400 dark:border-amber-700 bg-white/95 dark:bg-slate-900/95 text-xs space-y-2 shadow-xs">
                            <div className="text-sm text-slate-900 dark:text-slate-100 break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
                              {item.content
                                ? item.content
                                : item.kind === 'IMAGE'
                                ? 'Photo attachment'
                                : item.voiceNote
                                ? 'Voice note'
                                : 'Audio attachment'}
                            </div>

                            {item.state === 'QUEUED' && (
                              <div className="space-y-1 min-w-0">
                                <div className="flex items-center justify-between gap-2 text-amber-600 dark:text-amber-400">
                                  <span className="inline-flex items-center gap-1.5 min-w-0">
                                    <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                                    <span className="truncate">
                                      {isOnline
                                        ? `Retrying${item.attempts > 0 ? ` (${item.attempts}/3)` : ''}…`
                                        : 'Waiting for internet…'}
                                    </span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => removeOutboxItem(item.clientMessageId)}
                                    className="text-[11px] underline text-slate-500 hover:text-red-500 shrink-0"
                                  >
                                    Cancel
                                  </button>
                                </div>
                                {item.errorMessage && (
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 break-words [overflow-wrap:anywhere]">
                                    {formatUserError(item.errorMessage, 'Waiting to retry.')}
                                  </div>
                                )}
                              </div>
                            )}

                            {item.state === 'SENDING' && (
                              <div className="text-slate-500">Sending…</div>
                            )}

                            {item.state === 'NEEDS_ACTION' && item.actionType === 'OTP_WARNING' && (
                              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 space-y-2">
                                <div className="font-semibold text-amber-800 dark:text-amber-300 flex items-start gap-1.5">
                                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                  <span>
                                    {item.kind === 'AUDIO'
                                      ? 'Voice note contains a one-time verification code (OTP)'
                                      : 'Looks like a one-time verification code'}
                                  </span>
                                </div>
                                {item.actionPayload?.reason && (
                                  <p
                                    dir="auto"
                                    className="text-[11px] text-amber-900/90 dark:text-amber-200/90 bg-amber-100/70 dark:bg-amber-900/30 px-2 py-1 rounded break-words [overflow-wrap:anywhere]"
                                  >
                                    {item.actionPayload.reason}
                                  </p>
                                )}
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => resolveAction(item.clientMessageId, 'CANCEL')}
                                    className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-medium"
                                  >
                                    Don&apos;t send
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => resolveAction(item.clientMessageId, 'CONFIRM_OTP')}
                                    className="px-2.5 py-1 rounded-md text-white font-semibold"
                                    style={{ backgroundColor: 'var(--accent)' }}
                                  >
                                    Send anyway
                                  </button>
                                </div>
                              </div>
                            )}

                            {item.state === 'NEEDS_ACTION' && item.actionType === 'QUIET_HOURS' && (
                              <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 space-y-2">
                                <div className="font-semibold text-indigo-800 dark:text-indigo-300 flex items-start gap-1.5">
                                  <Moon className="w-4 h-4 shrink-0 mt-0.5" />
                                  <span>{item.actionPayload?.name} is in quiet hours until {item.actionPayload?.until}</span>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => resolveAction(item.clientMessageId, 'SCHEDULE_QUIET')}
                                    className="px-2.5 py-1 rounded-md text-white font-semibold"
                                    style={{ backgroundColor: 'var(--accent)' }}
                                  >
                                    Deliver at {item.actionPayload?.until}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => resolveAction(item.clientMessageId, 'URGENT_QUIET')}
                                    className="px-2.5 py-1 rounded-md bg-orange-600 text-white font-semibold"
                                  >
                                    Send now (urgent)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => resolveAction(item.clientMessageId, 'CANCEL')}
                                    className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}

                            {item.state === 'FAILED' && (
                              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 space-y-2 min-w-0 overflow-hidden">
                                <div className="text-xs leading-snug break-words [overflow-wrap:anywhere]">
                                  {formatUserError(item.errorMessage, 'Message could not be sent.')}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => retryFailed(item.clientMessageId)}
                                    className="px-2.5 py-1 rounded-md bg-red-600 text-white font-semibold hover:bg-red-700"
                                  >
                                    Retry
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeOutboxItem(item.clientMessageId)}
                                    className="px-2.5 py-1 rounded-md border border-red-300 dark:border-red-800 hover:bg-red-100/50 dark:hover:bg-red-900/30"
                                  >
                                    Dismiss
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>

                {/* COMPOSER */}
                <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shrink-0 space-y-2">
                  {isReadOnlyChannel ? (
                    <div className="py-2 text-center text-xs text-slate-500">
                      Only channel admins can post here
                    </div>
                  ) : recording ? (
                    <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60">
                      <div className="flex items-center gap-2.5 text-sm font-mono tabular-nums text-red-600 dark:text-red-400">
                        <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
                        <span>
                          {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, '0')} / 2:00
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => stopRecording(true)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => stopRecording(false)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--accent)' }}
                        >
                          Send voice note
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {showScheduler && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                          <span className="font-medium">Deliver later (30s – 30d ahead):</span>
                          <div className="flex items-center gap-2">
                            <input
                              type="datetime-local"
                              value={deliverAtInput}
                              onChange={(e) => setDeliverAtInput(e.target.value)}
                              className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setShowScheduler(false);
                                setDeliverAtInput('');
                              }}
                              className="text-slate-400 hover:text-slate-700"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex items-end gap-2">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*,audio/*"
                          className="hidden"
                          onChange={(e) => void handleAttachFile(e)}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          title="Attach image or audio"
                          className="p-2.5 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                        >
                          <Paperclip className="w-5 h-5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setShowScheduler((s) => !s)}
                          title="Send later"
                          className={`p-2.5 rounded-xl shrink-0 ${
                            showScheduler
                              ? 'bg-blue-500/15 text-blue-500'
                              : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Clock className="w-5 h-5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setUrgentToggle((u) => !u)}
                          title="Mark urgent (bypasses quiet hours)"
                          className={`px-2.5 py-2.5 rounded-xl text-xs font-bold shrink-0 ${
                            urgentToggle
                              ? 'bg-orange-500/20 text-orange-600 dark:text-orange-400 ring-1 ring-orange-500'
                              : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          ❗
                        </button>

                        <textarea
                          value={composerText}
                          onChange={(e) => handleTypingChange(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              handleSendText();
                            }
                          }}
                          rows={1}
                          maxLength={4000}
                          placeholder="Write a message… (Enter sends, Shift+Enter new line)"
                          className="flex-1 resize-none px-3.5 py-2.5 rounded-xl text-sm bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 max-h-32"
                        />

                        {composerText.trim() ? (
                          <button
                            type="button"
                            onClick={handleSendText}
                            aria-label="Send message"
                            className="p-2.5 rounded-xl text-white shrink-0 transition-opacity hover:opacity-90"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            <Send className="w-5 h-5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void startRecording()}
                            aria-label="Record voice note"
                            title="Record voice note (up to 120s)"
                            className="p-2.5 rounded-xl text-white shrink-0 transition-opacity hover:opacity-90"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            <Mic className="w-5 h-5" />
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Right-hand Panels */}
              {showTasksPanel && (
                <TasksPanel
                  conversationId={activeConv.id}
                  tasks={tasks}
                  participants={activeParticipants}
                  profile={profile}
                  onClose={() => setShowTasksPanel(false)}
                  onToast={onToast}
                />
              )}
              {showInfoPanel && (
                <InfoPanel
                  conversation={activeConv}
                  participants={activeParticipants}
                  profile={profile}
                  onClose={() => setShowInfoPanel(false)}
                  onLeft={() => {
                    setShowInfoPanel(false);
                    navigate('/');
                  }}
                  onToast={onToast}
                />
              )}
            </div>
          </>
        )}
      </main>

      {/* Dialogs */}
      {showNewGroupModal && (
        <NewGroupChannelModal
          profile={profile}
          onClose={() => setShowNewGroupModal(false)}
          onCreated={(cid) => navigate(`/c/${cid}`)}
          onToast={onToast}
        />
      )}

      {showDiscoverModal && (
        <DiscoverChannelsModal
          profile={profile}
          joinedIds={joinedChannelIds}
          onClose={() => setShowDiscoverModal(false)}
          onJoined={(cid) => navigate(`/c/${cid}`)}
          onToast={onToast}
        />
      )}

      {taskModalMessage && activeConv && (
        <MakeTaskModal
          conversationId={activeConv.id}
          message={taskModalMessage}
          participants={activeParticipants}
          profile={profile}
          onClose={() => setTaskModalMessage(null)}
          onToast={onToast}
        />
      )}

      {reportModalMessage && activeConv && (
        <ReportModal
          conversationId={activeConv.id}
          initialMessage={reportModalMessage}
          messages={allDisplayedMessages}
          profile={profile}
          onClose={() => setReportModalMessage(null)}
          onToast={onToast}
        />
      )}
    </div>
  );
}
