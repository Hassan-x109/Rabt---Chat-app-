export type UserRole = 'USER' | 'ADMIN';
export type ThemeMode = 'LIGHT' | 'DARK';
export type WallpaperPreset = 'none' | 'sunset' | 'ocean' | 'forest' | 'night' | 'paper' | 'custom';

export type ConversationType = 'PRIVATE' | 'GROUP' | 'CHANNEL';
export type ParticipantRole = 'OWNER' | 'ADMIN' | 'MEMBER';
export type MessageKind = 'TEXT' | 'IMAGE' | 'AUDIO' | 'SYSTEM';
export type MessageStatus = 'SCHEDULED' | 'SENT';
export type DeliveryReceiptState = 'SCHEDULED' | 'SENT' | 'DELIVERED' | 'READ';
export type TranscriptStatus = 'PENDING' | 'DONE' | 'FAILED';

export type ReportReason = 'SCAM' | 'HARASSMENT' | 'SPAM' | 'IMPERSONATION' | 'OTHER';
export type ReportStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';
export type AdminAuditAction =
  | 'VIEW_REPORT'
  | 'VIEW_REPORT_MEDIA'
  | 'RESOLVE_REPORT'
  | 'DISMISS_REPORT'
  | 'DEACTIVATE_USER'
  | 'REACTIVATE_USER';

export interface PublicUser {
  uid: string;
  displayName: string;
  displayNameLower: string;
  bio?: string;
  avatarUrl?: string;
  coverUrl?: string;
  role: UserRole;
  active: boolean;
  deactivatedReason?: string;
  online: boolean;
  lastSeenAt?: Date | null;
  quietHoursEnabled: boolean;
  quietStart?: string;
  quietEnd?: string;
  timeZone: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface PrivateUser {
  uid: string;
  email: string;
  emailLower: string;
  theme: ThemeMode;
  accentColor: string;
  wallpaperPreset: WallpaperPreset;
  wallpaperUrl?: string;
  allowTranscription: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface FullUserProfile extends PublicUser {
  email: string;
  theme: ThemeMode;
  accentColor: string;
  wallpaperPreset: WallpaperPreset;
  wallpaperUrl?: string;
  allowTranscription: boolean;
}

export interface ConversationSummary {
  id: string;
  type: ConversationType;
  name: string;
  description?: string;
  createdBy: string;
  memberCount: number;
  myRole: ParticipantRole;
  otherUserId?: string;
  otherUser?: PublicUser | null;
  lastMessagePreview: string;
  lastMessageAt: Date;
  createdAt?: Date | null;
  unreadCount: number;
  quietUntil?: string | null;
}

export interface ParticipantRecord {
  userId: string;
  conversationId: string;
  role: ParticipantRole;
  conversationType: ConversationType;
  conversationName?: string;
  otherUserId?: string;
  unreadCount: number;
  lastDeliveredAt: Date;
  lastReadAt: Date;
  joinedAt: Date;
  lastMessageAt: Date;
  lastMessagePreview?: string;
  user?: PublicUser | null;
}

export interface MessageAttachment {
  fileId: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  durationSec?: number;
  voiceNote: boolean;
  originalName: string;
}

export interface MessageTranscript {
  status: TranscriptStatus;
  text?: string;
  language?: string;
  provider?: string;
  attempts: number;
  error?: string;
}

export interface ScamWarning {
  score: number;
  reasons: string[];
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  kind: MessageKind;
  content: string;
  clientMessageId: string;
  status: MessageStatus;
  urgent: boolean;
  scheduledFor?: Date | null;
  sentAt?: Date | null;
  deleted: boolean;
  deletedAt?: Date | null;
  scamScore: number;
  scamReasons: string[];
  attachment?: MessageAttachment | null;
  transcript?: MessageTranscript | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface MessageTask {
  id: string;
  conversationId: string;
  messageId: string;
  createdBy: string;
  assigneeId?: string | null;
  title: string;
  dueAt: Date;
  reminderSent: boolean;
  completed: boolean;
  completedAt?: Date | null;
  completedBy?: string | null;
  createdAt?: Date | null;
}

export interface UserStatusItem {
  id: string;
  userId: string;
  type: 'TEXT' | 'IMAGE';
  text?: string;
  backgroundColor?: string;
  imageUrl?: string;
  caption?: string;
  viewCount: number;
  createdAt: Date;
  expiresAt: Date;
}

export interface StatusFeedGroup {
  user: PublicUser;
  items: UserStatusItem[];
  hasUnseen: boolean;
  isMine: boolean;
}

export interface StatusViewRecord {
  viewerId: string;
  viewerName: string;
  viewerAvatar?: string;
  viewedAt: Date;
}

export interface OutboxItem {
  clientMessageId: string;
  conversationId: string;
  kind: 'TEXT' | 'IMAGE' | 'AUDIO';
  content: string;
  urgent: boolean;
  deliverAt?: string | null;
  confirmOtp?: boolean;
  quietHoursChoice?: 'SCHEDULE' | 'URGENT' | null;
  state: 'QUEUED' | 'SENDING' | 'NEEDS_ACTION' | 'FAILED';
  actionType?: 'OTP_WARNING' | 'QUIET_HOURS' | null;
  actionPayload?: {
    until?: string;
    untilIso?: string;
    name?: string;
    reason?: string;
  };
  errorMessage?: string;
  attempts: number;
  nextRetryAt: number;
  createdAt: number;
  // Memory-only media blob and pre-send transcription for retry / OTP confirmation
  mediaBlob?: Blob;
  mediaFileName?: string;
  voiceNote?: boolean;
  durationSec?: number;
  uploadedAttachment?: MessageAttachment | null;
  prefetchedTranscript?: MessageTranscript | null;
}

export interface ReportRecord {
  id: string;
  reporterId: string;
  reporterName?: string;
  reportedUserId: string;
  reportedUserName?: string;
  conversationId: string;
  reason: ReportReason;
  details: string;
  status: ReportStatus;
  reviewedBy?: string | null;
  reviewedAt?: Date | null;
  resolutionNote?: string | null;
  createdAt: Date;
}

export interface ReportEvidenceRecord {
  id: string;
  reportId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  messageType: MessageKind;
  contentSnapshot: string;
  transcriptSnapshot?: string;
  attachmentUrl?: string;
  attachmentMimeType?: string;
  sentAt: Date;
}

export interface AdminAuditRecord {
  id: string;
  adminId: string;
  adminEmail?: string;
  action: AdminAuditAction;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: Date;
}

export interface ToastItem {
  id: string;
  kind: 'info' | 'success' | 'error' | 'reminder';
  message: string;
}
