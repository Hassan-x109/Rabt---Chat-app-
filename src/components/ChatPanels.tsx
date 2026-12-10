import React, { useEffect, useState } from 'react';
import {
  X,
  Pin,
  Trash2,
  CheckSquare,
  Square,
  UserPlus,
  Shield,
  LogOut,
  Edit3,
  Check,
  Search,
  Moon,
} from 'lucide-react';
import {
  ConversationSummary,
  FullUserProfile,
  MessageTask,
  ParticipantRecord,
  PublicUser,
} from '../types/chat.ts';
import {
  addMembersToConversation,
  changeParticipantRole,
  deleteTask,
  leaveGroupOrChannel,
  removeMemberFromConversation,
  searchActiveUsers,
  toggleTaskCompletion,
  updateConversationDetails,
} from '../services/chatService.ts';
import { Avatar } from './Avatar.tsx';
import { evaluateQuietHours } from '../domain/quietHours.ts';
import { formatUserError } from '../utils/errors.ts';

export function TasksPanel({
  conversationId,
  tasks,
  participants,
  profile,
  onClose,
  onToast,
}: {
  conversationId: string;
  tasks: MessageTask[];
  participants: ParticipantRecord[];
  profile: FullUserProfile;
  onClose: () => void;
  onToast: (kind: 'info' | 'success' | 'error' | 'reminder', msg: string) => void;
}) {
  const sorted = [...tasks].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    return a.dueAt.getTime() - b.dueAt.getTime();
  });

  const getUserName = (uid?: string | null) => {
    if (!uid) return 'Unassigned';
    return participants.find((p) => p.userId === uid)?.user?.displayName || uid;
  };

  return (
    <aside className="w-full sm:w-80 max-sm:absolute max-sm:inset-0 max-sm:z-30 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full min-w-0 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 font-display font-semibold text-sm">
          <Pin className="w-4 h-4" />
          <span>Tasks ({tasks.filter((t) => !t.completed).length})</span>
        </div>
        <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {sorted.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No tasks yet. Use a message&apos;s ⋯ menu → Make task.
          </div>
        ) : (
          sorted.map((task) => {
            const overdue = !task.completed && task.dueAt.getTime() < Date.now();
            return (
              <div
                key={task.id}
                className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-1.5"
              >
                <div className="flex items-start gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      void toggleTaskCompletion(conversationId, task, profile).catch((e) =>
                        onToast('error', formatUserError(e, 'Failed to update task.'))
                      )
                    }
                    className="mt-0.5 text-slate-500 hover:text-blue-500 shrink-0"
                    aria-label={task.completed ? 'Reopen task' : 'Complete task'}
                  >
                    {task.completed ? (
                      <CheckSquare className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div
                      className={`text-sm font-medium break-words [overflow-wrap:anywhere] ${
                        task.completed ? 'line-through text-slate-400' : ''
                      }`}
                    >
                      {task.title}
                    </div>
                    <div className="text-[11px] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-500">
                      <span className={overdue ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>
                        {overdue ? 'Overdue · ' : 'Due · '}
                        {task.dueAt.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span>·</span>
                      <span>{getUserName(task.assigneeId)}</span>
                    </div>
                  </div>
                  {task.createdBy === profile.uid && (
                    <button
                      type="button"
                      onClick={() =>
                        void deleteTask(conversationId, task.id).catch((e) =>
                          onToast('error', formatUserError(e, 'Failed to delete task.'))
                        )
                      }
                      className="p-1 text-slate-400 hover:text-red-500 shrink-0"
                      aria-label="Delete task"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}

export function InfoPanel({
  conversation,
  participants,
  profile,
  onClose,
  onLeft,
  onToast,
}: {
  conversation: ConversationSummary;
  participants: ParticipantRecord[];
  profile: FullUserProfile;
  onClose: () => void;
  onLeft: () => void;
  onToast: (kind: 'info' | 'success' | 'error' | 'reminder', msg: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(conversation.name);
  const [description, setDescription] = useState(conversation.description || '');
  const [showAdd, setShowAdd] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUser[]>([]);

  useEffect(() => {
    setName(conversation.name);
    setDescription(conversation.description || '');
  }, [conversation.id, conversation.name, conversation.description]);

  useEffect(() => {
    if (!showAdd) return;
    const t = setTimeout(async () => {
      if (searchQ.trim().length < 2) {
        setSearchResults([]);
        return;
      }
      const res = await searchActiveUsers(searchQ, profile.uid);
      const existingIds = new Set(participants.map((p) => p.userId));
      setSearchResults(res.filter((u) => !existingIds.has(u.uid)));
    }, 250);
    return () => clearTimeout(t);
  }, [searchQ, showAdd, participants, profile.uid]);

  const canManage = conversation.myRole === 'OWNER' || conversation.myRole === 'ADMIN';
  const isOwner = conversation.myRole === 'OWNER';

  const handleSaveMeta = async () => {
    const cleanName = name.trim();
    const cleanDesc = description.trim();
    if (!cleanName) {
      onToast('error', 'Please enter a name (2 to 80 characters).');
      return;
    }
    if (cleanName.length < 2) {
      onToast('error', 'The name is too short. Use at least 2 characters.');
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
    try {
      await updateConversationDetails(conversation.id, cleanName, cleanDesc, participants);
      setEditing(false);
      onToast('success', 'Details updated.');
    } catch (err) {
      onToast('error', formatUserError(err, 'Could not update conversation details.'));
    }
  };

  const handleAddMember = async (u: PublicUser) => {
    try {
      await addMembersToConversation(conversation, profile, [u]);
      setSearchResults((prev) => prev.filter((x) => x.uid !== u.uid));
      onToast('success', `Added ${u.displayName}`);
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to add member.'));
    }
  };

  const handleLeave = async () => {
    try {
      await leaveGroupOrChannel(conversation.id, profile, participants);
      onToast('info', `Left ${conversation.name}`);
      onLeft();
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to leave.'));
    }
  };

  const otherUser = conversation.otherUser;
  const quietStatus = otherUser
    ? evaluateQuietHours({
        enabled: otherUser.quietHoursEnabled,
        start: otherUser.quietStart || '23:00',
        end: otherUser.quietEnd || '07:00',
        timeZone: otherUser.timeZone || 'Asia/Karachi',
      })
    : null;

  return (
    <aside className="w-full sm:w-80 max-sm:absolute max-sm:inset-0 max-sm:z-30 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full min-w-0 overflow-y-auto overflow-x-hidden">
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
        <span className="font-display font-semibold text-sm">
          {conversation.type === 'PRIVATE' ? 'Contact Info' : conversation.type === 'GROUP' ? 'Group Info' : 'Channel Info'}
        </span>
        <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
          <X className="w-4 h-4" />
        </button>
      </div>

      {conversation.type === 'PRIVATE' && otherUser ? (
        <div className="space-y-4">
          <div className="h-28 bg-slate-200 dark:bg-slate-800 relative">
            {otherUser.coverUrl && (
              <img
                src={otherUser.coverUrl}
                alt="Cover"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute -bottom-8 left-4">
              <Avatar src={otherUser.avatarUrl} name={otherUser.displayName} size="xl" online={otherUser.online} />
            </div>
          </div>
          <div className="pt-8 px-4 pb-4 space-y-3">
            <div>
              <h3 className="font-display text-lg font-bold">{otherUser.displayName}</h3>
              <p className="text-xs text-slate-500">
                {otherUser.online
                  ? 'Online now'
                  : otherUser.lastSeenAt
                  ? `Last seen ${otherUser.lastSeenAt.toLocaleString()}`
                  : 'Offline'}
              </p>
            </div>
            {otherUser.bio && (
              <p className="text-sm text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                {otherUser.bio}
              </p>
            )}
            {quietStatus?.isQuiet && (
              <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 text-xs text-indigo-700 dark:text-indigo-300 flex items-center gap-2">
                <Moon className="w-4 h-4 shrink-0" />
                <span>Quiet hours active until {quietStatus.quietUntilFormatted} ({otherUser.timeZone})</span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="p-4 space-y-5">
          {editing ? (
            <div className="space-y-3">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                className="w-full px-3 py-1.5 rounded-lg text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              />
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={300}
                rows={2}
                className="w-full px-3 py-1.5 rounded-lg text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveMeta()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Check className="w-3.5 h-3.5" />
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-3 py-1.5 rounded-lg text-xs border border-slate-200 dark:border-slate-800"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-display text-base font-bold">{conversation.name}</h3>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label="Edit details"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                )}
              </div>
              {conversation.description && (
                <p className="text-xs text-slate-500 dark:text-slate-400">{conversation.description}</p>
              )}
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {participants.length} members · Your role: {conversation.myRole}
              </div>
            </div>
          )}

          {canManage && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowAdd((s) => !s)}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <UserPlus className="w-4 h-4" />
                Add People
              </button>
              {showAdd && (
                <div className="space-y-2 pt-1">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder="Search users..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {searchResults.map((u) => (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => void handleAddMember(u)}
                        className="w-full flex items-center justify-between px-2.5 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <span className="truncate">{u.displayName}</span>
                        <span className="text-blue-500 font-semibold">Add</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-500">Members</div>
            <div className="space-y-2">
              {participants.map((p) => {
                const nameLabel = p.user?.displayName || p.userId;
                const canRemove =
                  p.userId !== profile.uid &&
                  (isOwner || (canManage && p.role === 'MEMBER'));
                return (
                  <div key={p.userId} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar src={p.user?.avatarUrl} name={nameLabel} size="sm" online={p.user?.online} />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{nameLabel}</div>
                        <div className="text-[11px] text-slate-400">{p.role}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {isOwner && p.userId !== profile.uid && (
                        <button
                          type="button"
                          onClick={() =>
                            void changeParticipantRole(
                              conversation.id,
                              p.userId,
                              p.role === 'ADMIN' ? 'MEMBER' : 'ADMIN'
                            ).catch((e) => onToast('error', formatUserError(e, 'Role update failed.')))
                          }
                          title={p.role === 'ADMIN' ? 'Demote to Member' : 'Make Admin'}
                          className="p-1 text-slate-400 hover:text-blue-500"
                        >
                          <Shield className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canRemove && (
                        <button
                          type="button"
                          onClick={() =>
                            void removeMemberFromConversation(conversation.id, profile, p).catch((e) =>
                              onToast('error', formatUserError(e, 'Remove failed.'))
                            )
                          }
                          title="Remove member"
                          className="p-1 text-slate-400 hover:text-red-500"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleLeave()}
            className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/30"
          >
            <LogOut className="w-4 h-4" />
            Leave {conversation.type === 'GROUP' ? 'Group' : 'Channel'}
          </button>
        </div>
      )}
    </aside>
  );
}
