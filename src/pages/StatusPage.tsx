import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import {
  FullUserProfile,
  StatusFeedGroup,
  StatusViewRecord,
} from '../types/chat.ts';
import {
  deleteStatusItem,
  fetchStatusFeed,
  fetchStatusViewers,
  postImageStatus,
  postTextStatus,
  recordStatusView,
} from '../services/chatService.ts';
import { compressImageToWebP, uploadMediaFile } from '../utils/media.ts';
import { formatUserError, validateImageFileInput } from '../utils/errors.ts';
import { Avatar } from '../components/Avatar.tsx';

const BG_PALETTE = ['#1e3a8a', '#0f766e', '#7c2d12', '#4c1d95', '#be123c', '#1e293b'];

export function StatusPage({
  profile,
  dataSaverMode,
  onToast,
}: {
  profile: FullUserProfile;
  dataSaverMode: boolean;
  onToast: (kind: 'info' | 'success' | 'error' | 'reminder', msg: string) => void;
}) {
  const navigate = useNavigate();
  const [feed, setFeed] = useState<StatusFeedGroup[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Text Status modal
  const [showTextModal, setShowTextModal] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [bgColor, setBgColor] = useState(BG_PALETTE[0]);
  const [posting, setPosting] = useState(false);

  // Create Photo Status modal
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoPreviewError, setPhotoPreviewError] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoCaption, setPhotoCaption] = useState('');
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Full-screen Viewer state
  const [viewerGroupIdx, setViewerGroupIdx] = useState<number | null>(null);
  const [viewerItemIdx, setViewerItemIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [viewersList, setViewersList] = useState<StatusViewRecord[] | null>(null);

  const reloadFeed = useCallback(async () => {
    setLoading(true);
    try {
      const groups = await fetchStatusFeed(profile);
      setFeed(groups);
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to load statuses.'));
    } finally {
      setLoading(false);
    }
  }, [profile, onToast]);

  useEffect(() => {
    void reloadFeed();
    // 10-minute background cleanup & refresh job (FR-16)
    const timer = setInterval(() => void reloadFeed(), 10 * 60_000);
    return () => clearInterval(timer);
  }, [reloadFeed]);

  const activeGroup = viewerGroupIdx !== null ? feed[viewerGroupIdx] : null;
  const activeItem = activeGroup ? activeGroup.items[viewerItemIdx] : null;

  // Record view whenever viewer shows an item
  useEffect(() => {
    if (!activeGroup || !activeItem) return;
    if (!activeGroup.isMine) {
      void recordStatusView(activeGroup.user.uid, activeItem.id, profile);
    }
  }, [activeGroup, activeItem, profile]);

  const goNext = useCallback(() => {
    if (viewerGroupIdx === null) return;
    const grp = feed[viewerGroupIdx];
    if (!grp) return;
    if (viewerItemIdx + 1 < grp.items.length) {
      setViewerItemIdx((i) => i + 1);
      setProgress(0);
      setViewersList(null);
    } else if (viewerGroupIdx + 1 < feed.length) {
      setViewerGroupIdx((g) => (g !== null ? g + 1 : null));
      setViewerItemIdx(0);
      setProgress(0);
      setViewersList(null);
    } else {
      setViewerGroupIdx(null);
      setViewersList(null);
      void reloadFeed();
    }
  }, [viewerGroupIdx, viewerItemIdx, feed, reloadFeed]);

  const goPrev = useCallback(() => {
    if (viewerGroupIdx === null) return;
    if (viewerItemIdx > 0) {
      setViewerItemIdx((i) => i - 1);
      setProgress(0);
      setViewersList(null);
    } else if (viewerGroupIdx > 0) {
      const prevGrp = feed[viewerGroupIdx - 1];
      setViewerGroupIdx(viewerGroupIdx - 1);
      setViewerItemIdx(Math.max(0, prevGrp.items.length - 1));
      setProgress(0);
      setViewersList(null);
    }
  }, [viewerGroupIdx, viewerItemIdx, feed]);

  // 5-second auto-advance timer + keyboard arrows / Escape
  useEffect(() => {
    if (viewerGroupIdx === null || viewersList !== null) return;
    setProgress(0);
    const start = Date.now();
    const duration = 5000;
    const timer = setInterval(() => {
      const pct = Math.min(100, ((Date.now() - start) / duration) * 100);
      setProgress(pct);
      if (pct >= 100) {
        clearInterval(timer);
        goNext();
      }
    }, 50);
    return () => clearInterval(timer);
  }, [viewerGroupIdx, viewerItemIdx, viewersList, goNext]);

  useEffect(() => {
    if (viewerGroupIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setViewerGroupIdx(null);
        setViewersList(null);
      } else if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerGroupIdx, goNext, goPrev]);

  const handlePostText = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = statusText.trim();
    if (!cleanText) {
      onToast('error', 'Please write something before posting your status (1 to 300 characters).');
      return;
    }
    if (cleanText.length > 300) {
      onToast('error', `Your status text is too long (${cleanText.length}/300 characters).`);
      return;
    }
    setPosting(true);
    try {
      await postTextStatus(profile.uid, cleanText, bgColor);
      setShowTextModal(false);
      setStatusText('');
      onToast('success', 'Text status posted (expires in 24 hours).');
      await reloadFeed();
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to post status. Please try again.'));
    } finally {
      setPosting(false);
    }
  };

  const handlePickPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const fileErr = validateImageFileInput(file);
    if (fileErr) {
      onToast('error', fileErr);
      return;
    }
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoFile(file);
    setPhotoPreviewError(false);
    setPhotoPreview(URL.createObjectURL(file));
  };

  const closePhotoModal = () => {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhotoPreview(null);
    setPhotoPreviewError(false);
    setPhotoFile(null);
    setPhotoCaption('');
  };

  const handlePostPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoFile) {
      onToast('error', 'Please choose a photo first.');
      return;
    }
    if (photoCaption.trim().length > 300) {
      onToast('error', `Your caption is too long (${photoCaption.trim().length}/300 characters).`);
      return;
    }
    setPosting(true);
    try {
      const { blob, fileName } = await compressImageToWebP(photoFile, dataSaverMode);
      const uploaded = await uploadMediaFile(blob, fileName, profile.uid, 'status', 'IMAGE');
      await postImageStatus(profile.uid, uploaded.url, photoCaption);
      closePhotoModal();
      onToast('success', 'Photo status posted.');
      await reloadFeed();
    } catch (err) {
      onToast('error', formatUserError(err, 'Could not upload your photo status. Try a JPG, PNG, or WebP photo.'));
    } finally {
      setPosting(false);
    }
  };

  const handleDeleteCurrentStatus = async () => {
    if (!activeGroup || !activeItem || !activeGroup.isMine) return;
    try {
      await deleteStatusItem(profile.uid, activeItem.id, activeItem.imageUrl);
      setViewerGroupIdx(null);
      onToast('info', 'Status deleted.');
      await reloadFeed();
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to delete status.'));
    }
  };

  const handleLoadViewers = async () => {
    if (!activeGroup || !activeItem || !activeGroup.isMine) return;
    try {
      const list = await fetchStatusViewers(profile.uid, activeItem.id);
      setViewersList(list);
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to load viewers.'));
    }
  };

  const myGroup = feed.find((g) => g.isMine);
  const othersGroups = feed.filter((g) => !g.isMine);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Back to chats"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="font-display text-lg font-bold">Status Updates</h1>
            <p className="text-xs text-slate-500">Visible to private chat contacts for 24 hours</p>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto p-6 space-y-6">
        {/* My Status Row */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => {
              if (myGroup) {
                const idx = feed.findIndex((g) => g.isMine);
                setViewerGroupIdx(idx);
                setViewerItemIdx(0);
              } else {
                setShowTextModal(true);
              }
            }}
            className="flex items-center gap-3.5 text-left"
          >
            <div className={`p-0.5 rounded-full ${myGroup ? 'ring-2 ring-blue-500' : ''}`}>
              <Avatar src={profile.avatarUrl} name={profile.displayName} size="lg" />
            </div>
            <div>
              <div className="font-display font-semibold text-base">My status</div>
              <div className="text-xs text-slate-500">
                {myGroup
                  ? `${myGroup.items.length} active update${myGroup.items.length === 1 ? '' : 's'} · Tap to view`
                  : 'Tap Text or Photo to share an update'}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTextModal(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Pencil className="w-3.5 h-3.5" />
              Text
            </button>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handlePickPhoto}
            />
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Camera className="w-3.5 h-3.5" />
              Photo
            </button>
          </div>
        </section>

        {/* Recent Updates List */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <h2 className="font-display text-sm font-semibold text-slate-500">Recent updates</h2>

          {loading ? (
            <div className="py-8 text-center text-sm text-slate-500">Loading status feed…</div>
          ) : othersGroups.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No recent status updates from your private contacts.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {othersGroups.map((grp) => {
                const idx = feed.findIndex((g) => g.user.uid === grp.user.uid);
                const latest = grp.items[grp.items.length - 1];
                return (
                  <button
                    key={grp.user.uid}
                    type="button"
                    onClick={() => {
                      setViewerGroupIdx(idx);
                      setViewerItemIdx(0);
                    }}
                    className="w-full py-3 flex items-center justify-between gap-3 text-left hover:opacity-85"
                  >
                    <div className="flex items-center gap-3.5">
                      <div
                        className={`p-0.5 rounded-full ${
                          grp.hasUnseen ? 'ring-2 ring-blue-500' : 'ring-2 ring-slate-300 dark:ring-slate-700'
                        }`}
                      >
                        <Avatar src={grp.user.avatarUrl} name={grp.user.displayName} size="md" />
                      </div>
                      <div>
                        <div className="font-semibold text-sm">{grp.user.displayName}</div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {grp.items.length} item{grp.items.length === 1 ? '' : 's'} ·{' '}
                          {latest.createdAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Text Status Modal */}
      {showTextModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Post Text Status</h3>
              <button type="button" onClick={() => setShowTextModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handlePostText(e)} className="space-y-4">
              <div
                className="rounded-2xl p-6 min-h-[160px] flex items-center justify-center"
                style={{ backgroundColor: bgColor }}
              >
                <textarea
                  value={statusText}
                  onChange={(e) => setStatusText(e.target.value)}
                  maxLength={300}
                  rows={4}
                  placeholder="Share an update (max 300 chars)..."
                  className="w-full bg-transparent text-white placeholder-white/60 text-center text-lg font-medium focus:outline-none resize-none"
                />
              </div>
              <div className="flex items-center justify-between">
                <div className="flex gap-2">
                  {BG_PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setBgColor(c)}
                      className={`w-6 h-6 rounded-full ${bgColor === c ? 'ring-2 ring-offset-2 ring-blue-500' : ''}`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <span className="text-xs font-mono text-slate-400 tabular-nums">{statusText.length}/300</span>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowTextModal(false)}
                  className="px-4 py-2 rounded-xl text-sm border border-slate-200 dark:border-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={posting}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {posting ? 'Posting…' : 'Post Status'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Photo Status Modal */}
      {photoPreview && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Post Photo Status</h3>
              <button
                type="button"
                disabled={posting}
                onClick={closePhotoModal}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={(e) => void handlePostPhoto(e)} className="space-y-4">
              <div className="w-full min-h-[160px] max-h-72 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center overflow-hidden">
                {photoPreviewError ? (
                  <p className="text-xs text-slate-400 text-center px-4">
                    Preview unavailable for {photoFile?.name || 'this image'}, click Post Photo to upload.
                  </p>
                ) : (
                  <img
                    src={photoPreview}
                    alt="Preview"
                    onError={() => setPhotoPreviewError(true)}
                    className="w-full max-h-72 object-contain"
                  />
                )}
              </div>
              <input
                type="text"
                value={photoCaption}
                onChange={(e) => setPhotoCaption(e.target.value)}
                maxLength={300}
                placeholder="Optional caption..."
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={posting}
                  onClick={closePhotoModal}
                  className="px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={posting}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {posting ? 'Uploading…' : 'Post Photo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full-Screen Status Viewer */}
      {activeGroup && activeItem && (
        <div className="fixed inset-0 z-50 bg-black text-white flex flex-col">
          {/* Segmented Progress Bars */}
          <div className="px-4 pt-3 flex gap-1.5">
            {activeGroup.items.map((it, idx) => (
              <div key={it.id} className="flex-1 h-1 bg-white/25 rounded-full overflow-hidden">
                <div
                  className="h-full bg-white transition-none"
                  style={{
                    width: idx < viewerItemIdx ? '100%' : idx === viewerItemIdx ? `${progress}%` : '0%',
                  }}
                />
              </div>
            ))}
          </div>

          {/* Viewer Header */}
          <div className="px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Avatar src={activeGroup.user.avatarUrl} name={activeGroup.user.displayName} size="md" />
              <div>
                <div className="text-sm font-semibold">{activeGroup.user.displayName}</div>
                <div className="text-xs text-white/70 font-mono">
                  {activeItem.createdAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {activeGroup.isMine && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleLoadViewers()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-medium"
                  >
                    <Eye className="w-4 h-4" />
                    <span className="font-mono tabular-nums">{activeItem.viewCount}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCurrentStatus()}
                    className="p-2 rounded-lg bg-white/15 hover:bg-red-600/80"
                    aria-label="Delete status"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setViewerGroupIdx(null);
                  setViewersList(null);
                }}
                className="p-2 rounded-lg bg-white/15 hover:bg-white/25"
                aria-label="Close viewer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Content */}
          <div
            className="flex-1 relative flex items-center justify-center p-6 select-none"
            style={activeItem.type === 'TEXT' ? { backgroundColor: activeItem.backgroundColor } : undefined}
          >
            {activeItem.type === 'TEXT' ? (
              <p className="max-w-xl text-center text-2xl sm:text-3xl font-display font-semibold leading-snug">
                {activeItem.text}
              </p>
            ) : (
              <div className="max-h-full flex flex-col items-center gap-4">
                <img
                  src={activeItem.imageUrl}
                  alt={activeItem.caption || 'Status'}
                  referrerPolicy="no-referrer"
                  className="max-h-[72vh] rounded-xl object-contain"
                />
                {activeItem.caption && (
                  <p className="text-sm text-white/95 bg-black/50 px-4 py-2 rounded-xl">{activeItem.caption}</p>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={goPrev}
              className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/40 hover:bg-black/70"
              aria-label="Previous status"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={goNext}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/40 hover:bg-black/70"
              aria-label="Next status"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </div>

          {/* Owner Viewers Drawer */}
          {viewersList !== null && (
            <div className="bg-slate-900 border-t border-slate-800 p-4 max-h-60 overflow-y-auto space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                <span>Viewed by ({viewersList.length})</span>
                <button type="button" onClick={() => setViewersList(null)} className="text-slate-400 hover:text-white">
                  Close
                </button>
              </div>
              {viewersList.length === 0 ? (
                <p className="text-xs text-slate-500">No viewers yet.</p>
              ) : (
                viewersList.map((v) => (
                  <div key={v.viewerId} className="flex items-center justify-between text-xs py-1">
                    <div className="flex items-center gap-2">
                      <Avatar src={v.viewerAvatar} name={v.viewerName} size="sm" />
                      <span>{v.viewerName}</span>
                    </div>
                    <span className="text-slate-400 font-mono">
                      {v.viewedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
