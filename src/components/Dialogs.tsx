import React, { useEffect, useState } from 'react';
import { X, Search, Users, Megaphone, Check, AlertTriangle } from 'lucide-react';
import {
  ChatMessage,
  ConversationSummary,
  FullUserProfile,
  ParticipantRecord,
  PublicUser,
  ReportReason,
} from '../types/chat.ts';
import {
  createGroupOrChannel,
  createTaskFromMessage,
  discoverUnjoinedChannels,
  joinChannel,
  searchActiveUsers,
  submitUserReport,
} from '../services/chatService.ts';
import { Avatar } from './Avatar.tsx';
import { formatTimeShort } from '../utils/media.ts';
import { formatUserError } from '../utils/errors.ts';

function useEscapeClose(onClose: () => void) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);
}

export function NewGroupChannelModal({
  profile,
  onClose,
  onCreated,
  onToast,
}: {
  profile: FullUserProfile;
  onClose: () => void;
  onCreated: (convId: string) => void;
  onToast: (kind: 'info' | 'success' | 'error' | 'reminder', msg: string) => void;
}) {
  useEscapeClose(onClose);
  const [type, setType] = useState<'GROUP' | 'CHANNEL'>('GROUP');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [userQuery, setUserQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUser[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<PublicUser[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const t = setTimeout(async () => {
      if (userQuery.trim().length < 2) {
        setSearchResults([]);
        return;
      }
      const res = await searchActiveUsers(userQuery, profile.uid);
      setSearchResults(res);
    }, 250);
    return () => clearTimeout(t);
  }, [userQuery, profile.uid]);

  const toggleUser = (u: PublicUser) => {
    setSelectedUsers((prev) =>
      prev.some((x) => x.uid === u.uid) ? prev.filter((x) => x.uid !== u.uid) : [...prev, u]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanDesc = description.trim();
    if (!cleanName) {
      onToast('error', `Please enter a name for your ${type === 'GROUP' ? 'group' : 'channel'} (2 to 80 characters).`);
      return;
    }
    if (cleanName.length < 2) {
      onToast('error', `The ${type === 'GROUP' ? 'group' : 'channel'} name is too short. Use at least 2 characters.`);
      return;
    }
    if (cleanName.length > 80) {
      onToast('error', `The name is too long (${cleanName.length}/80 characters).`);
      return;
    }
    if (cleanDesc.length > 300) {
      onToast('error', `The description is too long (${cleanDesc.length}/300 characters).`);
      return;
    }
    setSubmitting(true);
    try {
      const convId = await createGroupOrChannel(
        profile,
        type,
        name,
        description,
        selectedUsers.map((u) => u.uid)
      );
      onToast('success', `${type === 'GROUP' ? 'Group' : 'Channel'} created.`);
      onCreated(convId);
      onClose();
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to create group or channel.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold">New Group or Channel</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setType('GROUP')}
              className={`inline-flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-colors ${
                type === 'GROUP'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              <Users className="w-4 h-4" />
              Group
            </button>
            <button
              type="button"
              onClick={() => setType('CHANNEL')}
              className={`inline-flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-colors ${
                type === 'CHANNEL'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              <Megaphone className="w-4 h-4" />
              Broadcast Channel
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Name (max 80 chars)
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder={type === 'GROUP' ? 'SE-311 Study Group' : 'Department Announcements'}
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Description (optional, max 300 chars)
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={300}
              rows={2}
              placeholder="Purpose or guidelines..."
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Add Initial Members ({selectedUsers.length} selected)
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search active users by name or email..."
                className="w-full pl-9 pr-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none"
              />
            </div>

            {selectedUsers.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {selectedUsers.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => toggleUser(u)}
                    className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    <span>{u.displayName}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}

            {searchResults.length > 0 && (
              <div className="mt-2 max-h-36 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
                {searchResults.map((u) => {
                  const chosen = selectedUsers.some((x) => x.uid === u.uid);
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => toggleUser(u)}
                      className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={u.avatarUrl} name={u.displayName} size="sm" online={u.online} />
                        <span className="text-sm truncate">{u.displayName}</span>
                      </div>
                      {chosen && <Check className="w-4 h-4 text-blue-500 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {submitting ? 'Creating…' : `Create ${type === 'GROUP' ? 'Group' : 'Channel'}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function DiscoverChannelsModal({
  profile,
  joinedIds,
  onClose,
  onJoined,
  onToast,
}: {
  profile: FullUserProfile;
  joinedIds: Set<string>;
  onClose: () => void;
  onJoined: (convId: string) => void;
  onToast: (kind: 'info' | 'success' | 'error' | 'reminder', msg: string) => void;
}) {
  useEscapeClose(onClose);
  const [search, setSearch] = useState('');
  const [channels, setChannels] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      try {
        const res = await discoverUnjoinedChannels(search, joinedIds);
        if (active) setChannels(res);
      } catch (err) {
        onToast('error', formatUserError(err, 'Could not load channels.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    const t = setTimeout(() => void run(), 200);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [search, joinedIds, onToast]);

  const handleJoin = async (ch: ConversationSummary) => {
    try {
      await joinChannel(ch, profile);
      onToast('success', `Joined ${ch.name}`);
      onJoined(ch.id);
      onClose();
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to join channel.'));
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold">Discover Channels</h3>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search public broadcast channels..."
            className="w-full pl-9 pr-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none"
          />
        </div>

        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {loading ? (
            <div className="py-8 text-center text-sm text-slate-500">Loading channels…</div>
          ) : channels.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No unjoined channels match your search.
            </div>
          ) : (
            channels.map((ch) => (
              <div key={ch.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{ch.name}</div>
                  <div className="text-xs text-slate-500 truncate">
                    {ch.memberCount} subscribers{ch.description ? ` · ${ch.description}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleJoin(ch)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white shrink-0"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Join
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function MakeTaskModal({
  conversationId,
  message,
  participants,
  profile,
  onClose,
  onToast,
}: {
  conversationId: string;
  message: ChatMessage;
  participants: ParticipantRecord[];
  profile: FullUserProfile;
  onClose: () => void;
  onToast: (kind: 'info' | 'success' | 'error' | 'reminder', msg: string) => void;
}) {
  useEscapeClose(onClose);
  const defaultTitle = (message.transcript?.text || message.content || 'Follow up on message').slice(0, 200);
  const defaultDue = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 16);

  const [title, setTitle] = useState(defaultTitle);
  const [dueAt, setDueAt] = useState(defaultDue);
  const [assigneeId, setAssigneeId] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      onToast('error', 'Please enter a task title (1 to 200 characters).');
      return;
    }
    if (cleanTitle.length > 200) {
      onToast('error', `Your task title is too long (${cleanTitle.length}/200 characters).`);
      return;
    }
    if (!dueAt) {
      onToast('error', 'Please choose a due date and time for this task.');
      return;
    }
    const parsedDate = new Date(dueAt);
    if (Number.isNaN(parsedDate.getTime())) {
      onToast('error', 'The due date and time is invalid. Please pick a valid date and time.');
      return;
    }
    if (parsedDate.getTime() < Date.now() - 60_000) {
      onToast('error', 'The due date and time must be in the future.');
      return;
    }
    setSaving(true);
    try {
      await createTaskFromMessage({
        conversationId,
        messageId: message.id,
        creator: profile,
        title,
        dueAt: parsedDate,
        assigneeId: assigneeId || null,
      });
      onToast('success', 'Task created.');
      onClose();
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to create task.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold">Convert Message to Task</h3>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Task Title (max 200 chars)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Due Date &amp; Time
            </label>
            <input
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Assignee (optional)
            </label>
            <select
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            >
              <option value="">Unassigned (notify all members)</option>
              {participants.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.user?.displayName || p.userId}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {saving ? 'Saving…' : 'Create Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ReportModal({
  conversationId,
  initialMessage,
  messages,
  profile,
  onClose,
  onToast,
}: {
  conversationId: string;
  initialMessage: ChatMessage;
  messages: ChatMessage[];
  profile: FullUserProfile;
  onClose: () => void;
  onToast: (kind: 'info' | 'success' | 'error' | 'reminder', msg: string) => void;
}) {
  useEscapeClose(onClose);
  const candidateMessages = messages
    .filter((m) => m.senderId === initialMessage.senderId && m.status === 'SENT' && m.kind !== 'SYSTEM')
    .slice(-20);

  const [reason, setReason] = useState<ReportReason>('SCAM');
  const [details, setDetails] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([initialMessage.id]);
  const [submitting, setSubmitting] = useState(false);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 20) {
        onToast('info', 'You can attach at most 20 messages per report.');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanDetails = details.trim();
    if (!cleanDetails) {
      onToast('error', 'Please explain what happened (5 to 500 characters) before submitting your report.');
      return;
    }
    if (cleanDetails.length < 5) {
      onToast('error', 'Please write at least 5 characters describing the issue.');
      return;
    }
    if (cleanDetails.length > 500) {
      onToast('error', `Your report details are too long (${cleanDetails.length}/500 characters).`);
      return;
    }
    if (selectedIds.length === 0) {
      onToast('error', 'Please select at least 1 message above to attach as evidence.');
      return;
    }
    setSubmitting(true);
    try {
      const attached = candidateMessages.filter((m) => selectedIds.includes(m.id));
      await submitUserReport({
        reporter: profile,
        reportedUserId: initialMessage.senderId,
        reportedUserName: initialMessage.senderName,
        conversationId,
        reason,
        details,
        selectedMessages: attached,
      });
      onToast('success', 'Report submitted. Only selected message snapshots were shared with admins.');
      onClose();
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to submit report.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
            <AlertTriangle className="w-5 h-5" />
            <h3 className="font-display text-lg font-bold">Report {initialMessage.senderName}</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Privacy notice: Administrators cannot read this conversation. They will only see a snapshot of the 1–20 messages you attach below.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Reason</label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as ReportReason)}
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            >
              <option value="SCAM">SCAM (Financial / OTP / BISP fraud)</option>
              <option value="HARASSMENT">HARASSMENT</option>
              <option value="SPAM">SPAM</option>
              <option value="IMPERSONATION">IMPERSONATION</option>
              <option value="OTHER">OTHER</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Details (max 500 chars)
            </label>
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="Explain what happened..."
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Attach Evidence Messages ({selectedIds.length} / 20 selected)
            </label>
            <div className="max-h-48 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
              {candidateMessages.map((m) => {
                const checked = selectedIds.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className="flex items-start gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleId(m.id)}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {m.deleted ? 'Deleted message' : m.content || m.transcript?.text || `[${m.kind}]`}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {formatTimeShort(m.sentAt || m.createdAt)}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60"
            >
              {submitting ? 'Submitting…' : 'Submit Report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
