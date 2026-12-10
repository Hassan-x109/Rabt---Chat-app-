import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  startAfter,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import {
  AdminAuditAction,
  AdminAuditRecord,
  ChatMessage,
  ConversationSummary,
  FullUserProfile,
  MessageAttachment,
  MessageTask,
  MessageTranscript,
  ParticipantRecord,
  ParticipantRole,
  PublicUser,
  ReportEvidenceRecord,
  ReportReason,
  ReportRecord,
  ReportStatus,
  StatusFeedGroup,
  StatusViewRecord,
  ThemeMode,
  UserStatusItem,
  WallpaperPreset,
} from '../types/chat.ts';
import { scamDetector } from '../domain/scamDetector.ts';
import { looksLikeOtpLeak } from '../domain/otpLeakDetector.ts';
import { evaluateQuietHours } from '../domain/quietHours.ts';
import { getPolymorphicMessagePreview } from '../domain/receiptStatus.ts';
import { deleteMediaByUrl, sha256Hex } from '../utils/media.ts';

export const BOOTSTRAP_ADMIN_EMAIL = 'hassanzahid066@gmail.com';

function toDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Date) return val;
  if (val instanceof Timestamp) return val.toDate();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate();
  }
  return null;
}

export function mapPublicUser(data: DocumentData): PublicUser {
  return {
    uid: data.uid,
    displayName: data.displayName || 'User',
    displayNameLower: data.displayNameLower || (data.displayName || 'user').toLowerCase(),
    bio: data.bio || '',
    avatarUrl: data.avatarUrl || '',
    coverUrl: data.coverUrl || '',
    role: data.role === 'ADMIN' ? 'ADMIN' : 'USER',
    active: data.active !== false,
    deactivatedReason: data.deactivatedReason || '',
    online: Boolean(data.online),
    lastSeenAt: toDate(data.lastSeenAt),
    quietHoursEnabled: Boolean(data.quietHoursEnabled),
    quietStart: data.quietStart || '23:00',
    quietEnd: data.quietEnd || '07:00',
    timeZone: data.timeZone || 'Asia/Karachi',
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export function mapMessage(data: DocumentData): ChatMessage {
  return {
    id: data.id,
    conversationId: data.conversationId,
    senderId: data.senderId,
    senderName: data.senderName || 'User',
    kind: data.kind || 'TEXT',
    content: data.content || '',
    clientMessageId: data.clientMessageId || data.id,
    status: data.status || 'SENT',
    urgent: Boolean(data.urgent),
    scheduledFor: toDate(data.scheduledFor),
    sentAt: toDate(data.sentAt),
    deleted: Boolean(data.deleted),
    deletedAt: toDate(data.deletedAt),
    scamScore: typeof data.scamScore === 'number' ? data.scamScore : 0,
    scamReasons: Array.isArray(data.scamReasons) ? data.scamReasons : [],
    attachment: data.attachment || null,
    transcript: data.transcript || null,
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export function mapTask(data: DocumentData): MessageTask {
  return {
    id: data.id,
    conversationId: data.conversationId,
    messageId: data.messageId,
    createdBy: data.createdBy,
    assigneeId: data.assigneeId || null,
    title: data.title,
    dueAt: toDate(data.dueAt) || new Date(),
    reminderSent: Boolean(data.reminderSent),
    completed: Boolean(data.completed),
    completedAt: toDate(data.completedAt),
    completedBy: data.completedBy || null,
    createdAt: toDate(data.createdAt),
  };
}

export async function ensureUserProvisioned(
  uid: string,
  email: string,
  displayName: string,
  photoUrl?: string | null
): Promise<void> {
  const pubRef = doc(db, 'users_public', uid);
  const privRef = doc(db, 'users_private', uid);

  let pubSnap;
  try {
    pubSnap = await getDoc(pubRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users_public/${uid}`);
  }

  const isBootstrapAdmin = email.trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;

  if (!pubSnap.exists()) {
    const cleanName = (displayName || email.split('@')[0] || 'User').trim().slice(0, 60);
    const safeName = cleanName.length >= 2 ? cleanName : `${cleanName} User`.slice(0, 60);
    const emailHash = email.trim() ? await sha256Hex(email) : '';
    const batch = writeBatch(db);

    if (isBootstrapAdmin) {
      batch.set(doc(db, 'admins', uid), {
        email: email.trim().toLowerCase(),
        createdAt: serverTimestamp(),
      });
    }

    batch.set(pubRef, {
      uid,
      displayName: safeName,
      displayNameLower: safeName.toLowerCase(),
      bio: '',
      avatarUrl: photoUrl && photoUrl.length <= 500 ? photoUrl : '',
      coverUrl: '',
      role: isBootstrapAdmin ? 'ADMIN' : 'USER',
      active: true,
      online: true,
      lastSeenAt: serverTimestamp(),
      quietHoursEnabled: false,
      quietStart: '23:00',
      quietEnd: '07:00',
      timeZone: 'Asia/Karachi',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(privRef, {
      uid,
      email: email.trim() || `${uid}@users.rabt.local`,
      emailLower: (email.trim() || `${uid}@users.rabt.local`).toLowerCase(),
      theme: 'DARK',
      accentColor: '#2563eb',
      wallpaperPreset: 'none',
      wallpaperUrl: '',
      allowTranscription: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users_public/${uid}`);
    }

    if (emailHash) {
      try {
        const idxRef = doc(db, 'user_email_index', emailHash);
        const idxSnap = await getDoc(idxRef);
        if (!idxSnap.exists()) {
          await setDoc(idxRef, {
            uid,
            createdAt: serverTimestamp(),
          });
        }
      } catch {
        // Best-effort email lookup index
      }
    }
  } else {
    const pubData = pubSnap.data();
    if (pubData?.active === false) {
      return; // Do not update presence if deactivated
    }

    try {
      const privSnap = await getDoc(privRef);
      if (!privSnap.exists()) {
        await setDoc(privRef, {
          uid,
          email: email.trim() || `${uid}@users.rabt.local`,
          emailLower: (email.trim() || `${uid}@users.rabt.local`).toLowerCase(),
          theme: 'DARK',
          accentColor: '#2563eb',
          wallpaperPreset: 'none',
          wallpaperUrl: '',
          allowTranscription: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users_private/${uid}`);
    }

    try {
      await updateDoc(pubRef, {
        online: true,
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users_public/${uid}`);
    }
  }
}

export async function setPresenceStatus(uid: string, online: boolean): Promise<void> {
  const pubRef = doc(db, 'users_public', uid);
  try {
    await updateDoc(pubRef, {
      online,
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort on unload
  }
}

export async function updateProfileSettings(
  uid: string,
  updates: {
    displayName?: string;
    bio?: string;
    avatarUrl?: string;
    coverUrl?: string;
    quietHoursEnabled?: boolean;
    quietStart?: string;
    quietEnd?: string;
    timeZone?: string;
    theme?: ThemeMode;
    accentColor?: string;
    wallpaperPreset?: WallpaperPreset;
    wallpaperUrl?: string;
    allowTranscription?: boolean;
  }
): Promise<void> {
  const batch = writeBatch(db);
  const pubUpdates: Record<string, unknown> = {};
  const privUpdates: Record<string, unknown> = {};

  if (updates.displayName !== undefined) {
    const clean = updates.displayName.trim();
    if (!clean) throw new Error('Please enter your display name (2 to 60 characters).');
    if (clean.length < 2) throw new Error('Your display name is too short. Use at least 2 characters.');
    if (clean.length > 60) throw new Error('Your display name is too long (maximum 60 characters).');
    pubUpdates.displayName = clean;
    pubUpdates.displayNameLower = clean.toLowerCase();
  }
  if (updates.bio !== undefined) {
    const cleanBio = updates.bio.trim();
    if (cleanBio.length > 200) throw new Error('Your bio is too long (maximum 200 characters).');
    pubUpdates.bio = cleanBio;
  }
  if (updates.avatarUrl !== undefined) pubUpdates.avatarUrl = updates.avatarUrl;
  if (updates.coverUrl !== undefined) pubUpdates.coverUrl = updates.coverUrl;
  if (updates.quietHoursEnabled !== undefined) pubUpdates.quietHoursEnabled = updates.quietHoursEnabled;
  if (updates.quietStart !== undefined) pubUpdates.quietStart = updates.quietStart;
  if (updates.quietEnd !== undefined) pubUpdates.quietEnd = updates.quietEnd;
  if (updates.quietHoursEnabled && updates.quietStart && updates.quietEnd && updates.quietStart === updates.quietEnd) {
    throw new Error('Quiet hours start and end times cannot be the same.');
  }
  if (updates.timeZone !== undefined) pubUpdates.timeZone = updates.timeZone;

  if (updates.theme !== undefined) privUpdates.theme = updates.theme;
  if (updates.accentColor !== undefined) privUpdates.accentColor = updates.accentColor;
  if (updates.wallpaperPreset !== undefined) privUpdates.wallpaperPreset = updates.wallpaperPreset;
  if (updates.wallpaperUrl !== undefined) privUpdates.wallpaperUrl = updates.wallpaperUrl;
  if (updates.allowTranscription !== undefined) privUpdates.allowTranscription = updates.allowTranscription;

  if (Object.keys(pubUpdates).length > 0) {
    pubUpdates.updatedAt = serverTimestamp();
    batch.update(doc(db, 'users_public', uid), pubUpdates);
  }
  if (Object.keys(privUpdates).length > 0) {
    privUpdates.updatedAt = serverTimestamp();
    batch.update(doc(db, 'users_private', uid), privUpdates);
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users_public/${uid}`);
  }
}

export async function searchActiveUsers(queryStr: string, currentUid: string): Promise<PublicUser[]> {
  const q = queryStr.trim().toLowerCase();
  if (q.length < 2) return [];

  const results: PublicUser[] = [];
  const seen = new Set<string>();

  if (q.includes('@')) {
    try {
      const hash = await sha256Hex(q);
      const idxSnap = await getDoc(doc(db, 'user_email_index', hash));
      if (idxSnap.exists()) {
        const uid = idxSnap.data().uid as string;
        if (uid && uid !== currentUid) {
          const userSnap = await getDoc(doc(db, 'users_public', uid));
          if (userSnap.exists() && userSnap.data().active === true) {
            const u = mapPublicUser(userSnap.data());
            results.push(u);
            seen.add(u.uid);
          }
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, 'user_email_index');
    }
  }

  try {
    const snap = await getDocs(
      query(collection(db, 'users_public'), where('active', '==', true), limit(50))
    );
    for (const d of snap.docs) {
      const u = mapPublicUser(d.data());
      if (u.uid !== currentUid && !seen.has(u.uid) && u.displayNameLower.includes(q)) {
        results.push(u);
        seen.add(u.uid);
      }
      if (results.length >= 20) break;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users_public');
  }

  return results.slice(0, 20);
}

export async function getOrCreatePrivateConversation(
  currentUser: FullUserProfile,
  otherUserId: string
): Promise<string> {
  if (currentUser.uid === otherUserId) {
    throw new Error('You cannot start a private conversation with yourself.');
  }

  const otherSnap = await getDoc(doc(db, 'users_public', otherUserId));
  if (!otherSnap.exists() || otherSnap.data().active !== true) {
    throw new Error('This user account could not be found or has been deactivated.');
  }
  const otherUser = mapPublicUser(otherSnap.data());

  const sorted = [currentUser.uid, otherUserId].sort();
  const convId = `priv_${sorted[0]}_${sorted[1]}`;
  const convRef = doc(db, 'conversations', convId);
  const myPartRef = doc(db, 'conversations', convId, 'participants', currentUser.uid);
  const myPartSnap = await getDoc(myPartRef);

  if (myPartSnap.exists()) {
    return convId;
  }

  const [myContactSnap, theirContactSnap] = await Promise.all([
    getDoc(doc(db, 'users_public', currentUser.uid, 'contacts', otherUser.uid)),
    getDoc(doc(db, 'users_public', otherUser.uid, 'contacts', currentUser.uid)),
  ]);

  const batch = writeBatch(db);
  batch.set(convRef, {
    id: convId,
    type: 'PRIVATE',
    name: '',
    nameLower: '',
    description: '',
    privateKey: `${sorted[0]}:${sorted[1]}`,
    createdBy: currentUser.uid,
    memberCount: 2,
    lastMessagePreview: 'Private chat started',
    lastMessageAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'conversations', convId, 'participants', currentUser.uid), {
    userId: currentUser.uid,
    conversationId: convId,
    role: 'OWNER',
    conversationType: 'PRIVATE',
    conversationName: otherUser.displayName,
    otherUserId: otherUser.uid,
    unreadCount: 0,
    lastDeliveredAt: serverTimestamp(),
    lastReadAt: serverTimestamp(),
    joinedAt: serverTimestamp(),
    lastMessageAt: serverTimestamp(),
    lastMessagePreview: 'Private chat started',
  });

  batch.set(doc(db, 'conversations', convId, 'participants', otherUser.uid), {
    userId: otherUser.uid,
    conversationId: convId,
    role: 'MEMBER',
    conversationType: 'PRIVATE',
    conversationName: currentUser.displayName,
    otherUserId: currentUser.uid,
    unreadCount: 0,
    lastDeliveredAt: serverTimestamp(),
    lastReadAt: serverTimestamp(),
    joinedAt: serverTimestamp(),
    lastMessageAt: serverTimestamp(),
    lastMessagePreview: 'Private chat started',
  });

  // Authorize mutual 24-hour status visibility
  if (!myContactSnap.exists()) {
    batch.set(doc(db, 'users_public', currentUser.uid, 'contacts', otherUser.uid), {
      contactUid: otherUser.uid,
      conversationId: convId,
      createdAt: serverTimestamp(),
    });
  }
  if (!theirContactSnap.exists()) {
    batch.set(doc(db, 'users_public', otherUser.uid, 'contacts', currentUser.uid), {
      contactUid: currentUser.uid,
      conversationId: convId,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}`);
  }
  return convId;
}

export async function createGroupOrChannel(
  currentUser: FullUserProfile,
  type: 'GROUP' | 'CHANNEL',
  name: string,
  description: string,
  memberIds: string[]
): Promise<string> {
  const cleanName = name.trim();
  if (!cleanName) {
    throw new Error(`Please enter a name for your ${type === 'GROUP' ? 'group' : 'channel'} (2 to 80 characters).`);
  }
  if (cleanName.length < 2) {
    throw new Error(`The ${type === 'GROUP' ? 'group' : 'channel'} name is too short. Use at least 2 characters.`);
  }
  if (cleanName.length > 80) {
    throw new Error('The name is too long (maximum 80 characters).');
  }
  const cleanDesc = description.trim();
  if (cleanDesc.length > 300) {
    throw new Error('The description is too long (maximum 300 characters).');
  }
  const uniqueMembers = Array.from(new Set(memberIds.filter((id) => id && id !== currentUser.uid)));

  const convId = `${type.toLowerCase()}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const batch = writeBatch(db);

  const initPreview = `${currentUser.displayName} created this ${type.toLowerCase()}`;
  batch.set(doc(db, 'conversations', convId), {
    id: convId,
    type,
    name: cleanName,
    nameLower: cleanName.toLowerCase(),
    description: cleanDesc,
    createdBy: currentUser.uid,
    memberCount: 1 + uniqueMembers.length,
    lastMessagePreview: initPreview,
    lastMessageAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'conversations', convId, 'participants', currentUser.uid), {
    userId: currentUser.uid,
    conversationId: convId,
    role: 'OWNER',
    conversationType: type,
    conversationName: cleanName,
    unreadCount: 0,
    lastDeliveredAt: serverTimestamp(),
    lastReadAt: serverTimestamp(),
    joinedAt: serverTimestamp(),
    lastMessageAt: serverTimestamp(),
    lastMessagePreview: initPreview,
  });

  for (const mId of uniqueMembers) {
    batch.set(doc(db, 'conversations', convId, 'participants', mId), {
      userId: mId,
      conversationId: convId,
      role: 'MEMBER',
      conversationType: type,
      conversationName: cleanName,
      unreadCount: 1,
      lastDeliveredAt: Timestamp.fromMillis(0),
      lastReadAt: Timestamp.fromMillis(0),
      joinedAt: serverTimestamp(),
      lastMessageAt: serverTimestamp(),
      lastMessagePreview: initPreview,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}`);
  }

  const sysMsgId = `sys_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  try {
    await setDoc(doc(db, 'conversations', convId, 'messages', sysMsgId), {
      id: sysMsgId,
      conversationId: convId,
      senderId: currentUser.uid,
      senderName: 'System',
      kind: 'SYSTEM',
      content: initPreview,
      clientMessageId: sysMsgId,
      status: 'SENT',
      urgent: false,
      sentAt: serverTimestamp(),
      deleted: false,
      scamScore: 0,
      scamReasons: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if initial welcome system banner could not be written
  }
  return convId;
}

export async function discoverUnjoinedChannels(
  queryStr: string,
  joinedIds: Set<string>
): Promise<ConversationSummary[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'conversations'), where('type', '==', 'CHANNEL'), limit(40))
    );
    const q = queryStr.trim().toLowerCase();
    const list: ConversationSummary[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      if (joinedIds.has(data.id)) continue;
      if (q && !(data.nameLower || '').includes(q)) continue;
      list.push({
        id: data.id,
        type: 'CHANNEL',
        name: data.name || 'Channel',
        description: data.description || '',
        createdBy: data.createdBy,
        memberCount: data.memberCount || 1,
        myRole: 'MEMBER',
        lastMessagePreview: data.lastMessagePreview || '',
        lastMessageAt: toDate(data.lastMessageAt) || new Date(),
        unreadCount: 0,
      });
    }
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'conversations');
  }
}

export async function joinChannel(conv: ConversationSummary, user: FullUserProfile): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'conversations', conv.id, 'participants', user.uid), {
    userId: user.uid,
    conversationId: conv.id,
    role: 'MEMBER',
    conversationType: 'CHANNEL',
    conversationName: conv.name,
    unreadCount: 0,
    lastDeliveredAt: serverTimestamp(),
    lastReadAt: serverTimestamp(),
    joinedAt: serverTimestamp(),
    lastMessageAt: serverTimestamp(),
    lastMessagePreview: conv.lastMessagePreview || '',
  });
  batch.update(doc(db, 'conversations', conv.id), {
    memberCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${conv.id}/participants/${user.uid}`);
  }
}

export async function updateConversationDetails(
  convId: string,
  name: string,
  description: string,
  participants: ParticipantRecord[]
): Promise<void> {
  const cleanName = name.trim();
  if (!cleanName || cleanName.length < 2 || cleanName.length > 80) {
    throw new Error('Name must be between 2 and 80 characters.');
  }
  const cleanDesc = description.trim();
  if (cleanDesc.length > 300) {
    throw new Error('Description cannot exceed 300 characters.');
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'conversations', convId), {
    name: cleanName,
    nameLower: cleanName.toLowerCase(),
    description: cleanDesc,
    updatedAt: serverTimestamp(),
  });
  for (const p of participants) {
    batch.update(doc(db, 'conversations', convId, 'participants', p.userId), {
      conversationName: cleanName,
    });
  }
  await batch.commit();
}

export async function addMembersToConversation(
  conv: ConversationSummary,
  actor: FullUserProfile,
  usersToAdd: PublicUser[]
): Promise<void> {
  if (usersToAdd.length === 0) return;
  const batch = writeBatch(db);
  const names = usersToAdd.map((u) => u.displayName).join(', ');
  const sysText = `${actor.displayName} added ${names}`;

  for (const u of usersToAdd) {
    batch.set(doc(db, 'conversations', conv.id, 'participants', u.uid), {
      userId: u.uid,
      conversationId: conv.id,
      role: 'MEMBER',
      conversationType: conv.type,
      conversationName: conv.name,
      unreadCount: 1,
      lastDeliveredAt: Timestamp.fromMillis(0),
      lastReadAt: Timestamp.fromMillis(0),
      joinedAt: serverTimestamp(),
      lastMessageAt: serverTimestamp(),
      lastMessagePreview: sysText.slice(0, 200),
    });
  }

  batch.update(doc(db, 'conversations', conv.id), {
    memberCount: increment(usersToAdd.length),
    lastMessagePreview: sysText.slice(0, 200),
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const sysMsgId = `sys_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  batch.set(doc(db, 'conversations', conv.id, 'messages', sysMsgId), {
    id: sysMsgId,
    conversationId: conv.id,
    senderId: actor.uid,
    senderName: 'System',
    kind: 'SYSTEM',
    content: sysText,
    clientMessageId: sysMsgId,
    status: 'SENT',
    urgent: false,
    sentAt: serverTimestamp(),
    deleted: false,
    scamScore: 0,
    scamReasons: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
}

export async function removeMemberFromConversation(
  convId: string,
  actor: FullUserProfile,
  targetUser: ParticipantRecord
): Promise<void> {
  const batch = writeBatch(db);
  const sysText = `${actor.displayName} removed ${targetUser.user?.displayName || 'member'}`;
  batch.delete(doc(db, 'conversations', convId, 'participants', targetUser.userId));
  batch.update(doc(db, 'conversations', convId), {
    memberCount: increment(-1),
    lastMessagePreview: sysText.slice(0, 200),
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  const sysMsgId = `sys_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  batch.set(doc(db, 'conversations', convId, 'messages', sysMsgId), {
    id: sysMsgId,
    conversationId: convId,
    senderId: actor.uid,
    senderName: 'System',
    kind: 'SYSTEM',
    content: sysText,
    clientMessageId: sysMsgId,
    status: 'SENT',
    urgent: false,
    sentAt: serverTimestamp(),
    deleted: false,
    scamScore: 0,
    scamReasons: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function changeParticipantRole(
  convId: string,
  targetUid: string,
  role: 'ADMIN' | 'MEMBER'
): Promise<void> {
  await updateDoc(doc(db, 'conversations', convId, 'participants', targetUid), { role });
}

export async function leaveGroupOrChannel(
  convId: string,
  actor: FullUserProfile,
  participants: ParticipantRecord[]
): Promise<void> {
  const me = participants.find((p) => p.userId === actor.uid);
  if (!me) return;
  const others = participants
    .filter((p) => p.userId !== actor.uid)
    .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());

  const batch = writeBatch(db);
  if (me.role === 'OWNER' && others.length > 0) {
    const nextAdmin = others.find((p) => p.role === 'ADMIN') || others[0];
    batch.update(doc(db, 'conversations', convId, 'participants', nextAdmin.userId), {
      role: 'OWNER',
    });
  }

  const sysText = `${actor.displayName} left`;
  if (others.length > 0) {
    const sysMsgId = `sys_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    batch.set(doc(db, 'conversations', convId, 'messages', sysMsgId), {
      id: sysMsgId,
      conversationId: convId,
      senderId: actor.uid,
      senderName: 'System',
      kind: 'SYSTEM',
      content: sysText,
      clientMessageId: sysMsgId,
      status: 'SENT',
      urgent: false,
      sentAt: serverTimestamp(),
      deleted: false,
      scamScore: 0,
      scamReasons: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'conversations', convId), {
      memberCount: increment(-1),
      lastMessagePreview: sysText,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  batch.delete(doc(db, 'conversations', convId, 'participants', actor.uid));
  await batch.commit();
}

export interface SendMessageError extends Error {
  code: 'OTP_WARNING' | 'QUIET_HOURS' | 'VALIDATION' | 'FORBIDDEN';
  details?: {
    until?: string;
    untilIso?: string;
    name?: string;
    reason?: string;
  };
}

function makeSendError(
  code: SendMessageError['code'],
  message: string,
  details?: SendMessageError['details']
): SendMessageError {
  const err = new Error(message) as SendMessageError;
  err.code = code;
  err.details = details;
  return err;
}

export async function sendChatMessage(params: {
  conversation: ConversationSummary;
  participants: ParticipantRecord[];
  sender: FullUserProfile;
  clientMessageId: string;
  kind: 'TEXT' | 'IMAGE' | 'AUDIO';
  content: string;
  urgent?: boolean;
  deliverAt?: Date | null;
  confirmOtp?: boolean;
  quietHoursChoice?: 'SCHEDULE' | 'URGENT' | null;
  attachment?: MessageAttachment | null;
  prefetchedTranscript?: MessageTranscript | null;
}): Promise<ChatMessage> {
  const {
    conversation,
    participants,
    sender,
    clientMessageId,
    kind,
    content,
    attachment,
    prefetchedTranscript,
  } = params;

  const trimmed = content.trim();
  if (kind === 'TEXT') {
    if (trimmed.length < 1) {
      throw makeSendError('VALIDATION', 'Please type a message before sending.');
    }
    if (trimmed.length > 4000) {
      throw makeSendError('VALIDATION', 'Your message is too long (maximum 4000 characters). Shorten it before sending.');
    }
  }
  if ((kind === 'IMAGE' || kind === 'AUDIO') && trimmed.length > 1000) {
    throw makeSendError('VALIDATION', 'Your caption is too long (maximum 1000 characters).');
  }

  // Idempotency check using deterministic clientMessageId as message doc id
  const msgRef = doc(db, 'conversations', conversation.id, 'messages', clientMessageId);
  const existingSnap = await getDoc(msgRef);
  if (existingSnap.exists()) {
    return mapMessage(existingSnap.data());
  }

  // Check OTP leak warning for outgoing text/caption or transcribed voice note
  const voiceTranscriptText = prefetchedTranscript?.text?.trim() || '';
  const captionOtp = Boolean(trimmed && looksLikeOtpLeak(trimmed));
  const voiceOtp = Boolean(voiceTranscriptText && looksLikeOtpLeak(voiceTranscriptText));
  if ((captionOtp || voiceOtp) && !params.confirmOtp) {
    throw makeSendError(
      'OTP_WARNING',
      voiceOtp
        ? 'This voice note mentions a one-time code (OTP). Never share codes with anyone.'
        : 'This looks like a one-time code (OTP). Never share codes with anyone.',
      voiceOtp ? { reason: voiceTranscriptText.slice(0, 140) } : undefined
    );
  }

  let effectiveUrgent = Boolean(params.urgent) || params.quietHoursChoice === 'URGENT';
  let effectiveDeliverAt = params.deliverAt || null;

  // Check recipient Quiet Hours for PRIVATE chats
  if (
    conversation.type === 'PRIVATE' &&
    !effectiveUrgent &&
    !effectiveDeliverAt &&
    params.quietHoursChoice !== 'SCHEDULE' &&
    conversation.otherUser
  ) {
    const qh = evaluateQuietHours({
      enabled: conversation.otherUser.quietHoursEnabled,
      start: conversation.otherUser.quietStart || '23:00',
      end: conversation.otherUser.quietEnd || '07:00',
      timeZone: conversation.otherUser.timeZone || 'Asia/Karachi',
    });
    if (qh.isQuiet && qh.quietUntil && qh.quietUntilFormatted) {
      throw makeSendError(
        'QUIET_HOURS',
        `${conversation.otherUser.displayName} is in quiet hours until ${qh.quietUntilFormatted}.`,
        {
          until: qh.quietUntilFormatted,
          untilIso: qh.quietUntil.toISOString(),
          name: conversation.otherUser.displayName,
        }
      );
    }
  }

  if (params.quietHoursChoice === 'SCHEDULE' && !effectiveDeliverAt && conversation.otherUser) {
    const qh = evaluateQuietHours({
      enabled: conversation.otherUser.quietHoursEnabled,
      start: conversation.otherUser.quietStart || '23:00',
      end: conversation.otherUser.quietEnd || '07:00',
      timeZone: conversation.otherUser.timeZone || 'Asia/Karachi',
    });
    effectiveDeliverAt = qh.quietUntil || new Date(Date.now() + 60_000);
  }

  if (effectiveDeliverAt) {
    const diffMs = effectiveDeliverAt.getTime() - Date.now();
    if (diffMs < 25_000 || diffMs > 30 * 86_400_000) {
      throw makeSendError('VALIDATION', 'Scheduled delivery must be between 30 seconds and 30 days from now.');
    }
  }

  const convAgeDays = conversation.createdAt ? (Date.now() - conversation.createdAt.getTime()) / 86_400_000 : 0;
  const textToEvaluate = [trimmed, voiceTranscriptText].filter(Boolean).join('\n');
  const scamEval = scamDetector.evaluate(textToEvaluate, convAgeDays);

  const isScheduled = Boolean(effectiveDeliverAt);
  const status = isScheduled ? 'SCHEDULED' : 'SENT';

  const isVoiceNote = Boolean(attachment?.voiceNote);
  const hasDonePrefetch = Boolean(prefetchedTranscript && prefetchedTranscript.status === 'DONE');
  const transcriptObj =
    isVoiceNote && sender.allowTranscription
      ? hasDonePrefetch
        ? prefetchedTranscript
        : { status: 'PENDING', text: '', language: '', provider: 'gemini-3.5-transcribe', attempts: 0 }
      : null;

  const docPayload: Record<string, unknown> = {
    id: clientMessageId,
    conversationId: conversation.id,
    senderId: sender.uid,
    senderName: sender.displayName,
    kind,
    content: trimmed,
    clientMessageId,
    status,
    urgent: effectiveUrgent,
    scheduledFor: effectiveDeliverAt ? Timestamp.fromDate(effectiveDeliverAt) : null,
    sentAt: isScheduled ? null : serverTimestamp(),
    deleted: false,
    deletedAt: null,
    scamScore: scamEval.score,
    scamReasons: scamEval.reasons,
    attachment: attachment || null,
    transcript: transcriptObj,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(msgRef, docPayload);

  if (!isScheduled) {
    const preview = getPolymorphicMessagePreview({ kind, content: trimmed, deleted: false }).slice(0, 200);
    batch.update(doc(db, 'conversations', conversation.id), {
      lastMessagePreview: preview,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const p of participants) {
      if (p.userId === sender.uid) {
        batch.update(doc(db, 'conversations', conversation.id, 'participants', p.userId), {
          lastReadAt: serverTimestamp(),
          lastDeliveredAt: serverTimestamp(),
          lastMessageAt: serverTimestamp(),
          lastMessagePreview: preview,
          unreadCount: 0,
        });
      } else {
        batch.update(doc(db, 'conversations', conversation.id, 'participants', p.userId), {
          unreadCount: increment(1),
          lastMessageAt: serverTimestamp(),
          lastMessagePreview: preview,
        });
      }
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${conversation.id}/messages/${clientMessageId}`);
  }

  const createdMsg: ChatMessage = {
    id: clientMessageId,
    conversationId: conversation.id,
    senderId: sender.uid,
    senderName: sender.displayName,
    kind,
    content: trimmed,
    clientMessageId,
    status,
    urgent: effectiveUrgent,
    scheduledFor: effectiveDeliverAt,
    sentAt: isScheduled ? null : new Date(),
    deleted: false,
    scamScore: scamEval.score,
    scamReasons: scamEval.reasons,
    attachment: attachment || null,
    transcript: transcriptObj as ChatMessage['transcript'],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  // Trigger background Gemini transcription only if not already transcribed pre-send
  if (isVoiceNote && sender.allowTranscription && attachment?.fileId && !hasDonePrefetch) {
    void runVoiceNoteTranscription(
      conversation.id,
      clientMessageId,
      attachment.fileId,
      convAgeDays,
      attachment.url,
      attachment.mimeType
    );
  }

  return createdMsg;
}

export async function runVoiceNoteTranscription(
  conversationId: string,
  messageId: string,
  fileId: string,
  conversationAgeDays = 0,
  attachmentUrl?: string,
  attachmentMimeType?: string
): Promise<void> {
  const maxAttempts = 3;
  let lastError = 'Transcription failed';

  const isInline = fileId.startsWith('inline_') && attachmentUrl?.startsWith('data:');
  const inlineBase64 = isInline && attachmentUrl ? attachmentUrl.split(',')[1] || '' : '';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(
          isInline
            ? { fileId, audioBase64: inlineBase64, mimeType: attachmentMimeType || 'audio/webm' }
            : { fileId }
        ),
      });

      if (resp.ok) {
        const data = (await resp.json()) as { text: string; language: string; provider: string };
        const evalResult = scamDetector.evaluate(data.text, conversationAgeDays);
        await updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
          transcript: {
            status: 'DONE',
            text: data.text,
            language: data.language,
            provider: data.provider,
            attempts: attempt,
          },
          scamScore: evalResult.score,
          scamReasons: evalResult.reasons,
          updatedAt: serverTimestamp(),
        });
        return;
      }

      const errData = await resp.json().catch(() => ({
        message: 'Could not transcribe this voice note right now.',
      }));
      lastError = errData.message || 'Could not transcribe this voice note right now.';

      if (resp.status === 429) {
        const retryAfterSec = Number(resp.headers.get('retry-after')) || 2;
        await new Promise((r) => setTimeout(r, Math.min(10, retryAfterSec) * 1000));
      } else {
        await new Promise((r) => setTimeout(r, 1200 * attempt));
      }
    } catch {
      lastError = 'Network interrupted while transcribing this voice note.';
      await new Promise((r) => setTimeout(r, 1200 * attempt));
    }
  }

  try {
    await updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
      transcript: {
        status: 'FAILED',
        text: '',
        language: '',
        provider: 'gemini-3.5-transcribe',
        attempts: maxAttempts,
        error: lastError.slice(0, 450),
      },
      updatedAt: serverTimestamp(),
    });
  } catch {
    // ignore if message deleted
  }
}

export async function deleteOwnMessage(conversationId: string, msg: ChatMessage): Promise<void> {
  if (msg.status === 'SCHEDULED') {
    await deleteDoc(doc(db, 'conversations', conversationId, 'messages', msg.id));
    if (msg.attachment?.url) {
      await deleteMediaByUrl(msg.attachment.url);
    }
    return;
  }

  await updateDoc(doc(db, 'conversations', conversationId, 'messages', msg.id), {
    deleted: true,
    deletedAt: serverTimestamp(),
    content: '',
    attachment: null,
    updatedAt: serverTimestamp(),
  });

  if (msg.attachment?.url) {
    await deleteMediaByUrl(msg.attachment.url);
  }
}

export async function releaseScheduledMessage(
  conversationId: string,
  msg: ChatMessage,
  participants: ParticipantRecord[]
): Promise<void> {
  const preview = getPolymorphicMessagePreview({ kind: msg.kind, content: msg.content, deleted: false }).slice(0, 200);
  const batch = writeBatch(db);
  batch.update(doc(db, 'conversations', conversationId, 'messages', msg.id), {
    status: 'SENT',
    sentAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'conversations', conversationId), {
    lastMessagePreview: preview,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  for (const p of participants) {
    if (p.userId !== msg.senderId) {
      batch.update(doc(db, 'conversations', conversationId, 'participants', p.userId), {
        unreadCount: increment(1),
        lastMessageAt: serverTimestamp(),
        lastMessagePreview: preview,
      });
    }
  }
  await batch.commit();
}

export async function markConversationReadAndDelivered(
  conversationId: string,
  uid: string,
  markRead: boolean
): Promise<void> {
  const pRef = doc(db, 'conversations', conversationId, 'participants', uid);
  try {
    if (markRead) {
      await updateDoc(pRef, {
        unreadCount: 0,
        lastDeliveredAt: serverTimestamp(),
        lastReadAt: serverTimestamp(),
      });
    } else {
      await updateDoc(pRef, {
        lastDeliveredAt: serverTimestamp(),
      });
    }
  } catch {
    // ignore if participant removed
  }
}

export async function loadOlderMessages(
  conversationId: string,
  cursorDoc: QueryDocumentSnapshot<DocumentData>
): Promise<{ messages: ChatMessage[]; firstDoc: QueryDocumentSnapshot<DocumentData> | null; hasMore: boolean }> {
  const snap = await getDocs(
    query(
      collection(db, 'conversations', conversationId, 'messages'),
      where('status', '==', 'SENT'),
      orderBy('sentAt', 'desc'),
      startAfter(cursorDoc),
      limit(50)
    )
  );
  const docs = snap.docs;
  const messages = docs.map((d) => mapMessage(d.data())).reverse();
  return {
    messages,
    firstDoc: docs.length > 0 ? docs[docs.length - 1] : null,
    hasMore: docs.length === 50,
  };
}

export async function searchMessagesAcrossConversations(
  queryStr: string,
  conversations: ConversationSummary[]
): Promise<Array<{ conversation: ConversationSummary; message: ChatMessage }>> {
  const q = queryStr.trim().toLowerCase();
  if (q.length < 2) return [];

  const matches: Array<{ conversation: ConversationSummary; message: ChatMessage }> = [];
  for (const conv of conversations.slice(0, 20)) {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'conversations', conv.id, 'messages'),
          where('status', '==', 'SENT'),
          orderBy('sentAt', 'desc'),
          limit(50)
        )
      );
      for (const d of snap.docs) {
        const msg = mapMessage(d.data());
        if (msg.deleted) continue;
        const textMatch = msg.content.toLowerCase().includes(q);
        const transcriptMatch = (msg.transcript?.text || '').toLowerCase().includes(q);
        if (textMatch || transcriptMatch) {
          matches.push({ conversation: conv, message: msg });
        }
        if (matches.length >= 50) return matches;
      }
    } catch {
      // skip inaccessible
    }
  }
  return matches;
}

export async function setTypingState(
  conversationId: string,
  uid: string,
  displayName: string,
  typing: boolean
): Promise<void> {
  const tRef = doc(db, 'conversations', conversationId, 'typing', uid);
  try {
    await setDoc(tRef, {
      userId: uid,
      displayName,
      typing,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // ignore in read-only channels
  }
}

export async function createTaskFromMessage(params: {
  conversationId: string;
  messageId: string;
  creator: FullUserProfile;
  title: string;
  dueAt: Date;
  assigneeId?: string | null;
}): Promise<void> {
  const taskId = `task_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const cleanTitle = params.title.trim();
  if (!cleanTitle) throw new Error('Please enter a task title (1 to 200 characters).');
  if (cleanTitle.length > 200) throw new Error('Your task title is too long (maximum 200 characters).');

  const batch = writeBatch(db);
  batch.set(doc(db, 'conversations', params.conversationId, 'tasks', taskId), {
    id: taskId,
    conversationId: params.conversationId,
    messageId: params.messageId,
    createdBy: params.creator.uid,
    assigneeId: params.assigneeId || null,
    title: cleanTitle,
    dueAt: Timestamp.fromDate(params.dueAt),
    reminderSent: false,
    completed: false,
    completedAt: null,
    completedBy: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const sysMsgId = `sys_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  batch.set(doc(db, 'conversations', params.conversationId, 'messages', sysMsgId), {
    id: sysMsgId,
    conversationId: params.conversationId,
    senderId: params.creator.uid,
    senderName: 'System',
    kind: 'SYSTEM',
    content: `${params.creator.displayName} created task: "${cleanTitle}"`,
    clientMessageId: sysMsgId,
    status: 'SENT',
    urgent: false,
    sentAt: serverTimestamp(),
    deleted: false,
    scamScore: 0,
    scamReasons: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
}

export async function toggleTaskCompletion(
  conversationId: string,
  task: MessageTask,
  actor: FullUserProfile
): Promise<void> {
  const nextCompleted = !task.completed;
  const batch = writeBatch(db);
  batch.update(doc(db, 'conversations', conversationId, 'tasks', task.id), {
    completed: nextCompleted,
    completedAt: nextCompleted ? serverTimestamp() : null,
    completedBy: nextCompleted ? actor.uid : null,
    updatedAt: serverTimestamp(),
  });
  if (nextCompleted) {
    const sysMsgId = `sys_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    batch.set(doc(db, 'conversations', conversationId, 'messages', sysMsgId), {
      id: sysMsgId,
      conversationId,
      senderId: actor.uid,
      senderName: 'System',
      kind: 'SYSTEM',
      content: `${actor.displayName} completed task: "${task.title}"`,
      clientMessageId: sysMsgId,
      status: 'SENT',
      urgent: false,
      sentAt: serverTimestamp(),
      deleted: false,
      scamScore: 0,
      scamReasons: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function deleteTask(conversationId: string, taskId: string): Promise<void> {
  await deleteDoc(doc(db, 'conversations', conversationId, 'tasks', taskId));
}

export async function postTextStatus(uid: string, text: string, backgroundColor: string): Promise<void> {
  const clean = text.trim();
  if (!clean) throw new Error('Please write something for your status (1 to 300 characters).');
  if (clean.length > 300) throw new Error('Your status text is too long (maximum 300 characters).');
  const statusId = `st_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await setDoc(doc(db, 'users_public', uid, 'statuses', statusId), {
    id: statusId,
    userId: uid,
    type: 'TEXT',
    text: clean,
    backgroundColor: backgroundColor || '#1e3a8a',
    viewCount: 0,
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromDate(expiresAt),
  });
}

export async function postImageStatus(uid: string, imageUrl: string, caption: string): Promise<void> {
  const statusId = `st_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await setDoc(doc(db, 'users_public', uid, 'statuses', statusId), {
    id: statusId,
    userId: uid,
    type: 'IMAGE',
    imageUrl,
    caption: caption.trim().slice(0, 300),
    viewCount: 0,
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromDate(expiresAt),
  });
}

export async function fetchStatusFeed(currentUser: FullUserProfile): Promise<StatusFeedGroup[]> {
  const nowMs = Date.now();
  const contactsSnap = await getDocs(query(collection(db, 'users_public', currentUser.uid, 'contacts'), limit(50)));
  const ownerIds = [currentUser.uid, ...contactsSnap.docs.map((d) => d.data().contactUid as string)];
  const uniqueOwners = Array.from(new Set(ownerIds));

  const groups: StatusFeedGroup[] = [];
  for (const ownerId of uniqueOwners) {
    try {
      const [uSnap, stSnap] = await Promise.all([
        getDoc(doc(db, 'users_public', ownerId)),
        getDocs(query(collection(db, 'users_public', ownerId, 'statuses'), where('userId', '==', ownerId), limit(20))),
      ]);
      if (!uSnap.exists()) continue;
      const owner = mapPublicUser(uSnap.data());
      const activeItems: UserStatusItem[] = [];
      for (const d of stSnap.docs) {
        const data = d.data();
        const expiresAt = toDate(data.expiresAt) || new Date();
        if (expiresAt.getTime() <= nowMs) {
          // Clean up expired own status
          if (ownerId === currentUser.uid) {
            void deleteStatusItem(ownerId, data.id, data.imageUrl);
          }
          continue;
        }
        activeItems.push({
          id: data.id,
          userId: data.userId,
          type: data.type,
          text: data.text || '',
          backgroundColor: data.backgroundColor || '#1e3a8a',
          imageUrl: data.imageUrl || '',
          caption: data.caption || '',
          viewCount: data.viewCount || 0,
          createdAt: toDate(data.createdAt) || new Date(),
          expiresAt,
        });
      }

      activeItems.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

      if (activeItems.length === 0) continue;

      let hasUnseen = false;
      if (ownerId !== currentUser.uid) {
        for (const item of activeItems) {
          const vSnap = await getDoc(doc(db, 'users_public', ownerId, 'statuses', item.id, 'views', currentUser.uid));
          if (!vSnap.exists()) {
            hasUnseen = true;
            break;
          }
        }
      }

      groups.push({
        user: owner,
        items: activeItems,
        hasUnseen,
        isMine: ownerId === currentUser.uid,
      });
    } catch {
      // skip
    }
  }

  return groups.sort((a, b) => {
    if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
    if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
    return 0;
  });
}

export async function recordStatusView(ownerId: string, statusId: string, viewer: FullUserProfile): Promise<void> {
  if (ownerId === viewer.uid) return;
  const viewRef = doc(db, 'users_public', ownerId, 'statuses', statusId, 'views', viewer.uid);
  const existing = await getDoc(viewRef);
  if (existing.exists()) return;

  const batch = writeBatch(db);
  batch.set(viewRef, {
    viewerId: viewer.uid,
    viewerName: viewer.displayName,
    viewerAvatar: viewer.avatarUrl || '',
    viewedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'users_public', ownerId, 'statuses', statusId), {
    viewCount: increment(1),
  });
  await batch.commit();
}

export async function fetchStatusViewers(ownerId: string, statusId: string): Promise<StatusViewRecord[]> {
  const snap = await getDocs(
    query(collection(db, 'users_public', ownerId, 'statuses', statusId, 'views'), orderBy('viewedAt', 'desc'), limit(50))
  );
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      viewerId: data.viewerId,
      viewerName: data.viewerName,
      viewerAvatar: data.viewerAvatar || '',
      viewedAt: toDate(data.viewedAt) || new Date(),
    };
  });
}

export async function deleteStatusItem(ownerId: string, statusId: string, imageUrl?: string): Promise<void> {
  await deleteDoc(doc(db, 'users_public', ownerId, 'statuses', statusId));
  if (imageUrl) await deleteMediaByUrl(imageUrl);
}

export async function submitUserReport(params: {
  reporter: FullUserProfile;
  reportedUserId: string;
  reportedUserName: string;
  conversationId: string;
  reason: ReportReason;
  details: string;
  selectedMessages: ChatMessage[];
}): Promise<void> {
  const { reporter, reportedUserId, reportedUserName, conversationId, reason, details, selectedMessages } = params;
  if (reporter.uid === reportedUserId) {
    throw new Error('You cannot report your own account.');
  }
  const cleanDetails = details.trim();
  if (cleanDetails.length < 5 || cleanDetails.length > 500) {
    throw new Error('Please explain what happened (5 to 500 characters) before submitting your report.');
  }
  if (selectedMessages.length < 1 || selectedMessages.length > 20) {
    throw new Error('Please select 1 to 20 messages to attach as evidence.');
  }

  const reportId = `rep_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const batch = writeBatch(db);

  batch.set(doc(db, 'reports', reportId), {
    id: reportId,
    reporterId: reporter.uid,
    reporterName: reporter.displayName,
    reportedUserId,
    reportedUserName,
    conversationId,
    reason,
    details: details.trim().slice(0, 500),
    status: 'OPEN',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (const msg of selectedMessages) {
    const evId = `ev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const evidencePayload: Record<string, unknown> = {
      id: evId,
      reportId,
      messageId: msg.id,
      senderId: msg.senderId,
      senderName: msg.senderName,
      messageType: msg.kind,
      contentSnapshot: msg.deleted ? 'This message was deleted' : (msg.content || '').slice(0, 4500),
      sentAt: Timestamp.fromDate(msg.sentAt || msg.createdAt || new Date()),
    };
    if (msg.transcript?.text) {
      evidencePayload.transcriptSnapshot = msg.transcript.text.slice(0, 4500);
    }
    if (msg.attachment?.url) {
      if (msg.attachment.url.length <= 500) {
        evidencePayload.attachmentUrl = msg.attachment.url;
      }
      evidencePayload.attachmentMimeType = msg.attachment.mimeType;
    }
    batch.set(doc(db, 'reports', reportId, 'evidence', evId), evidencePayload);
  }

  await batch.commit();
}

// --- Admin Service Functions ---
export async function logAdminAction(
  admin: FullUserProfile,
  action: AdminAuditAction,
  targetType: string,
  targetId: string,
  details: string
): Promise<void> {
  const logId = `log_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  await setDoc(doc(db, 'admin_audit_log', logId), {
    id: logId,
    adminId: admin.uid,
    adminEmail: admin.email,
    action,
    targetType,
    targetId,
    details: details.slice(0, 500),
    createdAt: serverTimestamp(),
  });
}

export async function fetchAdminDashboardData(): Promise<{
  users: (PublicUser & { email?: string })[];
  reports: ReportRecord[];
  auditLogs: AdminAuditRecord[];
  stats: { registeredUsers: number; onlineNow: number; openReports: number };
}> {
  const [pubSnap, privSnap, repSnap, logSnap] = await Promise.all([
    getDocs(query(collection(db, 'users_public'), limit(200))),
    getDocs(query(collection(db, 'users_private'), limit(200))),
    getDocs(query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(100))),
    getDocs(query(collection(db, 'admin_audit_log'), orderBy('createdAt', 'desc'), limit(100))),
  ]);

  const emailByUid = new Map<string, string>();
  for (const d of privSnap.docs) {
    emailByUid.set(d.data().uid, d.data().email);
  }

  const users = pubSnap.docs.map((d) => {
    const u = mapPublicUser(d.data());
    return { ...u, email: emailByUid.get(u.uid) || '' };
  });

  const reports: ReportRecord[] = repSnap.docs.map((d) => {
    const data = d.data();
    return {
      id: data.id,
      reporterId: data.reporterId,
      reporterName: data.reporterName || data.reporterId,
      reportedUserId: data.reportedUserId,
      reportedUserName: data.reportedUserName || data.reportedUserId,
      conversationId: data.conversationId,
      reason: data.reason,
      details: data.details,
      status: data.status,
      reviewedBy: data.reviewedBy || null,
      reviewedAt: toDate(data.reviewedAt),
      resolutionNote: data.resolutionNote || '',
      createdAt: toDate(data.createdAt) || new Date(),
    };
  });

  const auditLogs: AdminAuditRecord[] = logSnap.docs.map((d) => {
    const data = d.data();
    return {
      id: data.id,
      adminId: data.adminId,
      adminEmail: data.adminEmail || '',
      action: data.action,
      targetType: data.targetType,
      targetId: data.targetId,
      details: data.details,
      createdAt: toDate(data.createdAt) || new Date(),
    };
  });

  return {
    users,
    reports,
    auditLogs,
    stats: {
      registeredUsers: users.length,
      onlineNow: users.filter((u) => u.online && u.active).length,
      openReports: reports.filter((r) => r.status === 'OPEN').length,
    },
  };
}

export async function fetchReportEvidence(
  admin: FullUserProfile,
  reportId: string
): Promise<ReportEvidenceRecord[]> {
  const snap = await getDocs(
    query(collection(db, 'reports', reportId, 'evidence'), where('reportId', '==', reportId), limit(25))
  );
  await logAdminAction(admin, 'VIEW_REPORT', 'REPORT', reportId, `Viewed ${snap.docs.length} evidence snapshot(s)`);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: data.id,
      reportId: data.reportId,
      messageId: data.messageId,
      senderId: data.senderId,
      senderName: data.senderName,
      messageType: data.messageType,
      contentSnapshot: data.contentSnapshot,
      transcriptSnapshot: data.transcriptSnapshot || '',
      attachmentUrl: data.attachmentUrl || '',
      attachmentMimeType: data.attachmentMimeType || '',
      sentAt: toDate(data.sentAt) || new Date(),
    };
  });
}

export async function resolveOrDismissReport(params: {
  admin: FullUserProfile;
  report: ReportRecord;
  action: 'RESOLVE' | 'DISMISS';
  note: string;
  deactivateUser: boolean;
}): Promise<void> {
  const { admin, report, action, note, deactivateUser } = params;
  const nextStatus: ReportStatus = action === 'RESOLVE' ? 'RESOLVED' : 'DISMISSED';
  const batch = writeBatch(db);

  batch.update(doc(db, 'reports', report.id), {
    status: nextStatus,
    reviewedBy: admin.uid,
    reviewedAt: serverTimestamp(),
    resolutionNote: note.trim().slice(0, 500) || nextStatus,
    updatedAt: serverTimestamp(),
  });

  if (deactivateUser) {
    const targetSnap = await getDoc(doc(db, 'users_public', report.reportedUserId));
    if (targetSnap.exists() && targetSnap.data().role !== 'ADMIN') {
      batch.update(doc(db, 'users_public', report.reportedUserId), {
        active: false,
        online: false,
        deactivatedReason: `Deactivated via report ${report.id}: ${note.trim().slice(0, 200)}`,
        updatedAt: serverTimestamp(),
      });
    }
  }

  await batch.commit();
  await logAdminAction(
    admin,
    action === 'RESOLVE' ? 'RESOLVE_REPORT' : 'DISMISS_REPORT',
    'REPORT',
    report.id,
    `${nextStatus}: ${note.trim().slice(0, 300)}`
  );
  if (deactivateUser) {
    await logAdminAction(
      admin,
      'DEACTIVATE_USER',
      'USER',
      report.reportedUserId,
      `Deactivated during report ${report.id}: ${note.trim().slice(0, 200)}`
    );
  }
}

export async function toggleUserActiveByAdmin(
  admin: FullUserProfile,
  targetUser: PublicUser,
  activate: boolean,
  reason = ''
): Promise<void> {
  if (targetUser.role === 'ADMIN') {
    throw new Error('Administrator accounts cannot be deactivated.');
  }
  await updateDoc(doc(db, 'users_public', targetUser.uid), {
    active: activate,
    online: activate ? targetUser.online : false,
    deactivatedReason: activate ? '' : reason.trim().slice(0, 300) || 'Deactivated by administrator',
    updatedAt: serverTimestamp(),
  });
  await logAdminAction(
    admin,
    activate ? 'REACTIVATE_USER' : 'DEACTIVATE_USER',
    'USER',
    targetUser.uid,
    activate ? 'Reactivated account' : reason.trim().slice(0, 300) || 'Deactivated by administrator'
  );
}

export async function fetchUserJoinedParticipations(uid: string): Promise<ParticipantRecord[]> {
  const snap = await getDocs(
    query(collectionGroup(db, 'participants'), where('userId', '==', uid), limit(100))
  );
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      userId: data.userId,
      conversationId: data.conversationId,
      role: data.role as ParticipantRole,
      conversationType: data.conversationType,
      conversationName: data.conversationName || '',
      otherUserId: data.otherUserId || '',
      unreadCount: data.unreadCount || 0,
      lastDeliveredAt: toDate(data.lastDeliveredAt) || new Date(0),
      lastReadAt: toDate(data.lastReadAt) || new Date(0),
      joinedAt: toDate(data.joinedAt) || new Date(),
      lastMessageAt: toDate(data.lastMessageAt) || new Date(),
      lastMessagePreview: data.lastMessagePreview || '',
    };
  });
}
