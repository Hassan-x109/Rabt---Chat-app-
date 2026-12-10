/**
 * Firestore Security Rules — Dirty Dozen Red-Team Verification Spec
 * Documents all 12 adversarial payloads designed to break Identity, Integrity, and State
 * and maps each to the exact Firestore rule guard that rejects it with PERMISSION_DENIED.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Role Escalation on Registration',
    path: '/users_public/attackerUid',
    operation: 'create',
    payload: { uid: 'attackerUid', displayName: 'Attacker', role: 'ADMIN', active: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: "incoming().role == 'USER' || (incoming().role == 'ADMIN' && isAdmin())",
  },
  {
    id: 2,
    name: 'Self-Reactivation After Deactivation',
    path: '/users_public/bannedUid',
    operation: 'update',
    payload: { active: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'existing().active == true && incoming().active == existing().active',
  },
  {
    id: 3,
    name: 'Ghost Field Shadow Update',
    path: '/users_public/userUid',
    operation: 'update',
    payload: { displayName: 'Ali', isVerified: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidPublicUser() hasOnly() + affectedKeys().hasOnly()',
  },
  {
    id: 4,
    name: 'Email Spoofing Admin Bypass (Unverified Token)',
    path: '/admin_audit_log/log1',
    operation: 'list',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerified() requires request.auth.token.email_verified == true',
  },
  {
    id: 5,
    name: 'PII Scraping on Private User Collection',
    path: '/users_private/victimUid',
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'allow get: if isOwner(userId) || isAdmin()',
  },
  {
    id: 6,
    name: 'Non-Member Message Snooping',
    path: '/conversations/conv1/messages/msg1',
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isParticipant(conversationId) Master Gate',
  },
  {
    id: 7,
    name: 'Channel Subscriber Post Spoof',
    path: '/conversations/channel1/messages/msg1',
    operation: 'create',
    payload: { senderId: 'subscriberUid', kind: 'TEXT', content: 'Spam broadcast' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: "conversation.type != 'CHANNEL' || isConversationAdmin(conversationId)",
  },
  {
    id: 8,
    name: 'Scheduled Message Peeking by Recipient',
    path: '/conversations/conv1/messages/sched1',
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: "resource.data.status == 'SENT' || resource.data.senderId == request.auth.uid",
  },
  {
    id: 9,
    name: 'Admin Snooping on Private Chat',
    path: '/conversations/private1/messages',
    operation: 'list',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isParticipant(conversationId) does NOT include isAdmin() override',
  },
  {
    id: 10,
    name: 'Self-Reporting / Forged Reporter',
    path: '/reports/rep1',
    operation: 'create',
    payload: { reporterId: 'otherUid', reportedUserId: 'otherUid', reason: 'SCAM' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().reporterId == request.auth.uid && data.reporterId != data.reportedUserId',
  },
  {
    id: 11,
    name: 'Resource Poisoning (Oversized Bio)',
    path: '/users_public/userUid',
    operation: 'update',
    payload: { bio: 'x'.repeat(5000) },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidPublicUser() enforces data.bio.size() <= 200',
  },
  {
    id: 12,
    name: 'Audit Log Tampering',
    path: '/admin_audit_log/log1',
    operation: 'delete',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByRule: 'No allow update or allow delete exists on /admin_audit_log',
  },
];
