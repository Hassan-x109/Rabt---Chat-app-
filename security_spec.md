# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **PII Isolation**: Raw user emails and private preferences reside in `/users_private/{userId}`, readable only by the owner or verified admins. `/users_public/{userId}` never stores raw emails.
2. **No Self-Privilege Escalation**: Users cannot create or update their `role` to `ADMIN`, nor can they reactivate a deactivated account (`active == false`).
3. **Immediate Deactivation Enforcement**: Once `/users_public/{uid}.active` is `false`, every Firestore read/write by that `uid` is denied.
4. **Master Gate Membership**: Messages, tasks, typing indicators, and non-channel conversation metadata require an existing participant document at `/conversations/{cid}/participants/{uid}`.
5. **Channel Broadcast Guard**: In `CHANNEL` conversations, only `OWNER` or `ADMIN` participants can create messages or emit typing indicators; `MEMBER` subscribers are strictly read-only in the timeline (can only join/leave or report).
6. **Scheduled Message Confidentiality**: Messages with `status == 'SCHEDULED'` are readable only by their `senderId`.
7. **Privacy-Preserving Moderation**: Admins have NO read access to `/conversations/{cid}/messages` unless they are a member. Admins only inspect `/reports/{rid}` and `/reports/{rid}/evidence/{eid}`.
8. **Immutable Audit Log & Terminal Reports**: `/admin_audit_log` entries are append-only (`update`/`delete` forbidden). Once a report is `RESOLVED` or `DISMISSED`, non-admins cannot alter it and terminal status transitions are locked.
9. **Status Contact Privacy**: `/users_public/{ownerUid}/statuses` are readable only by `ownerUid` or users listed in `/users_public/{ownerUid}/contacts/{viewerUid}`.
10. **Strict Timestamp & ID Integrity**: All document IDs match `^[a-zA-Z0-9_-]{1,128}$`, and all `createdAt` / `updatedAt` fields must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Yield `PERMISSION_DENIED`)
1. **Role Escalation on Registration**: Creating `/users_public/{uid}` with `{ role: "ADMIN" }` as a regular user.
2. **Self-Reactivation**: Updating `/users_public/{uid}` with `{ active: true }` when `active == false`.
3. **Ghost Field Shadow Update**: Updating `/users_public/{uid}` with `{ displayName: "Ali", isVerified: true }`.
4. **Email Spoofing Admin Bypass**: Authenticating with `email_verified: false` and attempting admin read on `/admin_audit_log`.
5. **PII Scraping**: Authenticated non-owner calling `list` or `get` on `/users_private/{otherUid}`.
6. **Non-Member Message Snooping**: Calling `get`/`list` on `/conversations/{cid}/messages` without a `/participants/{uid}` doc.
7. **Channel Subscriber Post Spoof**: A `MEMBER` subscriber creating a message in a `CHANNEL` conversation.
8. **Scheduled Message Peeking**: Recipient attempting `get` on a `SCHEDULED` message belonging to another sender.
9. **Admin Snooping on Private Chat**: Admin calling `get`/`list` on `/conversations/{cid}/messages` for a chat they are not a member of.
10. **Self-Reporting & Forged Reporter**: Creating `/reports/{rid}` with `reporterId: "{otherUid}"` or `reportedUserId == request.auth.uid`.
11. **Resource Poisoning (1MB Bio)**: Creating `/users_public/{uid}` with a 5000-character `bio` (> 200 limit).
12. **Audit Log Tampering**: Updating or deleting an existing `/admin_audit_log/{logId}` entry.
