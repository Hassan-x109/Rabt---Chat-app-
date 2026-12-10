import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { ArrowLeft, Camera, Trash2, Sun, Moon, Check, RefreshCw } from 'lucide-react';
import { auth } from '../firebase.ts';
import { FullUserProfile, WallpaperPreset } from '../types/chat.ts';
import { updateProfileSettings } from '../services/chatService.ts';
import { compressImageToWebP, deleteMediaByUrl, uploadMediaFile } from '../utils/media.ts';
import {
  formatUserError,
  validateDisplayNameInput,
  validateImageFileInput,
  validatePasswordInput,
} from '../utils/errors.ts';
import { Avatar } from '../components/Avatar.tsx';

const ACCENT_PRESETS = ['#2563eb', '#0d9488', '#7c3aed', '#db2777', '#ea580c', '#16a34a'];
const WALLPAPERS: Array<{ id: WallpaperPreset; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'forest', label: 'Forest' },
  { id: 'night', label: 'Night' },
  { id: 'paper', label: 'Paper' },
];
const TIME_ZONES = [
  'Asia/Karachi',
  'Asia/Dubai',
  'Asia/Riyadh',
  'Europe/London',
  'America/New_York',
  'UTC',
];

export function ProfilePage({
  profile,
  dataSaverMode,
  onToggleDataSaver,
  onToast,
}: {
  profile: FullUserProfile;
  dataSaverMode: boolean;
  onToggleDataSaver: (val: boolean) => void;
  onToast: (kind: 'info' | 'success' | 'error' | 'reminder', msg: string) => void;
}) {
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio || '');
  const [quietEnabled, setQuietEnabled] = useState(profile.quietHoursEnabled);
  const [quietStart, setQuietStart] = useState(profile.quietStart || '23:00');
  const [quietEnd, setQuietEnd] = useState(profile.quietEnd || '07:00');
  const [timeZone, setTimeZone] = useState(profile.timeZone || 'Asia/Karachi');
  const [allowTranscription, setAllowTranscription] = useState(profile.allowTranscription);
  const [accentColor, setAccentColor] = useState(profile.accentColor || '#2563eb');
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState<'avatar' | 'cover' | 'wallpaper' | null>(null);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const nameErr = validateDisplayNameInput(displayName);
    if (nameErr) {
      onToast('error', nameErr);
      return;
    }
    if (bio.trim().length > 200) {
      onToast('error', `Your bio is too long (${bio.trim().length}/200 characters).`);
      return;
    }
    if (quietEnabled) {
      if (!/^\d{2}:\d{2}$/.test(quietStart) || !/^\d{2}:\d{2}$/.test(quietEnd)) {
        onToast('error', 'Please enter valid start and end times for Quiet Hours.');
        return;
      }
      if (quietStart === quietEnd) {
        onToast('error', 'Quiet hours start and end times cannot be the same. Choose a different end time.');
        return;
      }
    }
    setSaving(true);
    try {
      await updateProfileSettings(profile.uid, {
        displayName,
        bio,
        quietHoursEnabled: quietEnabled,
        quietStart,
        quietEnd,
        timeZone,
        allowTranscription,
        accentColor,
      });
      onToast('success', 'Profile and settings saved.');
    } catch (err) {
      onToast('error', formatUserError(err, 'Could not save your profile changes. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const handleUploadImage = async (
    file: File,
    kind: 'avatar' | 'cover' | 'wallpaper'
  ) => {
    const fileErr = validateImageFileInput(file);
    if (fileErr) {
      onToast('error', fileErr);
      return;
    }
    setUploadingMedia(kind);
    try {
      const { blob, fileName } = await compressImageToWebP(file, dataSaverMode);
      const uploaded = await uploadMediaFile(blob, fileName, profile.uid, kind, 'IMAGE');
      const oldUrl =
        kind === 'avatar' ? profile.avatarUrl : kind === 'cover' ? profile.coverUrl : profile.wallpaperUrl;

      if (kind === 'avatar') {
        await updateProfileSettings(profile.uid, { avatarUrl: uploaded.url });
      } else if (kind === 'cover') {
        await updateProfileSettings(profile.uid, { coverUrl: uploaded.url });
      } else {
        await updateProfileSettings(profile.uid, { wallpaperPreset: 'custom', wallpaperUrl: uploaded.url });
      }

      if (oldUrl && oldUrl !== uploaded.url) await deleteMediaByUrl(oldUrl);
      onToast('success', `${kind === 'avatar' ? 'Profile photo' : kind[0].toUpperCase() + kind.slice(1)} updated.`);
    } catch (err) {
      onToast('error', formatUserError(err, 'Could not upload this image. Try a JPG, PNG, or WebP photo.'));
    } finally {
      setUploadingMedia(null);
    }
  };

  const handleRemoveImage = async (kind: 'avatar' | 'cover' | 'wallpaper') => {
    const oldUrl =
      kind === 'avatar' ? profile.avatarUrl : kind === 'cover' ? profile.coverUrl : profile.wallpaperUrl;
    try {
      if (kind === 'avatar') await updateProfileSettings(profile.uid, { avatarUrl: '' });
      if (kind === 'cover') await updateProfileSettings(profile.uid, { coverUrl: '' });
      if (kind === 'wallpaper') await updateProfileSettings(profile.uid, { wallpaperPreset: 'none', wallpaperUrl: '' });
      if (oldUrl) await deleteMediaByUrl(oldUrl);
      onToast('info', `${kind === 'avatar' ? 'Profile photo' : kind[0].toUpperCase() + kind.slice(1)} removed.`);
    } catch (err) {
      onToast('error', formatUserError(err, 'Could not remove image.'));
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user || !user.email) return;
    const usesPassword = user.providerData.some((p) => p.providerId === 'password');
    if (!usesPassword) {
      onToast('info', 'Password change applies only to Email/Password accounts (you signed in with Google).');
      return;
    }
    if (!currentPassword) {
      onToast('error', 'Please enter your current password.');
      return;
    }
    const newPassErr = validatePasswordInput(newPassword, 'New password');
    if (newPassErr) {
      onToast('error', newPassErr);
      return;
    }
    if (newPassword === currentPassword) {
      onToast('error', 'Your new password must be different from your current password.');
      return;
    }
    setChangingPass(true);
    try {
      const cred = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, cred);
      await updatePassword(user, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      onToast('success', 'Password changed.');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        onToast('error', 'Your current password is incorrect. Re-enter it and try again.');
      } else {
        onToast('error', formatUserError(err, 'Could not update your password. Please try again.'));
      }
    } finally {
      setChangingPass(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Back to chats"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="font-display text-lg font-bold">Profile &amp; Customization</h1>
      </header>

      <main className="max-w-3xl mx-auto p-6 space-y-6">
        {/* Cover & Avatar */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="h-36 bg-slate-200 dark:bg-slate-800 relative">
            {profile.coverUrl && (
              <img
                src={profile.coverUrl}
                alt="Cover"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute top-3 right-3 flex gap-2">
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleUploadImage(f, 'cover');
                }}
              />
              <button
                type="button"
                disabled={uploadingMedia !== null}
                onClick={() => coverInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/60 text-white text-xs font-medium hover:bg-black/80 disabled:opacity-60"
              >
                {uploadingMedia === 'cover' ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5" />
                )}
                {uploadingMedia === 'cover' ? 'Uploading…' : 'Change Cover'}
              </button>
              {profile.coverUrl && (
                <button
                  type="button"
                  disabled={uploadingMedia !== null}
                  onClick={() => void handleRemoveImage('cover')}
                  className="p-1.5 rounded-lg bg-black/60 text-white hover:bg-red-600 disabled:opacity-60"
                  aria-label="Remove cover"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="px-6 pb-6 -mt-10 flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-end gap-4 min-w-0">
              <Avatar src={profile.avatarUrl} name={profile.displayName} size="xl" />
              <div className="pb-1 min-w-0">
                <div className="font-display text-lg font-bold truncate">{profile.displayName}</div>
                <div className="text-xs text-slate-500 break-words">
                  {profile.email} · Role: {profile.role}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleUploadImage(f, 'avatar');
                }}
              />
              <button
                type="button"
                disabled={uploadingMedia !== null}
                onClick={() => avatarInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
              >
                {uploadingMedia === 'avatar' && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                {uploadingMedia === 'avatar' ? 'Uploading…' : 'Change Avatar'}
              </button>
              {profile.avatarUrl && (
                <button
                  type="button"
                  disabled={uploadingMedia !== null}
                  onClick={() => void handleRemoveImage('avatar')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-red-600 border border-red-200 dark:border-red-900 disabled:opacity-60"
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Identity, Quiet Hours, Transcription & Accent */}
        <form
          onSubmit={(e) => void handleSaveProfile(e)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5"
        >
          <h2 className="font-display text-base font-bold">Profile &amp; Preferences</h2>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Display Name (2–60 chars)
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={60}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Time Zone
              </label>
              <select
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              >
                {TIME_ZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Bio (max 200 chars)
            </label>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={200}
              rows={2}
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>

          {/* Quiet Hours */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold">Quiet Hours</div>
                <div className="text-xs text-slate-500">
                  Ask senders in private chats to schedule non-urgent messages during this window
                </div>
              </div>
              <input
                type="checkbox"
                checked={quietEnabled}
                onChange={(e) => setQuietEnabled(e.target.checked)}
                className="w-4 h-4"
              />
            </div>
            {quietEnabled && (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">From</label>
                  <input
                    type="time"
                    value={quietStart}
                    onChange={(e) => setQuietStart(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">To</label>
                  <input
                    type="time"
                    value={quietEnd}
                    onChange={(e) => setQuietEnd(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Voice Note Transcription & Data-Saver */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <div className="text-sm font-semibold">Transcribe my voice notes</div>
                <div className="text-xs text-slate-500">
                  Automatically generate searchable text transcripts for voice notes you send
                </div>
              </div>
              <input
                type="checkbox"
                checked={allowTranscription}
                onChange={(e) => setAllowTranscription(e.target.checked)}
                className="w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <div className="text-sm font-semibold">Data-saver mode (this device)</div>
                <div className="text-xs text-slate-500">
                  Tap-to-load received photos and compress outgoing photos to 960px WebP
                </div>
              </div>
              <input
                type="checkbox"
                checked={dataSaverMode}
                onChange={(e) => onToggleDataSaver(e.target.checked)}
                className="w-4 h-4"
              />
            </label>
          </div>

          {/* Theme & Accent */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold">Theme</div>
                <div className="text-xs text-slate-500">Switch between Light and Dark mode</div>
              </div>
              <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() =>
                    void updateProfileSettings(profile.uid, { theme: 'LIGHT' }).catch((err) =>
                      onToast('error', formatUserError(err, 'Could not switch theme.'))
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    profile.theme === 'LIGHT' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  Light
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void updateProfileSettings(profile.uid, { theme: 'DARK' }).catch((err) =>
                      onToast('error', formatUserError(err, 'Could not switch theme.'))
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    profile.theme === 'DARK' ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  Dark
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="text-sm font-semibold">Accent Color</div>
              <div className="flex items-center gap-2">
                {ACCENT_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAccentColor(hex)}
                    className={`w-6 h-6 rounded-full ${accentColor === hex ? 'ring-2 ring-offset-2 ring-slate-400' : ''}`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="w-8 h-8 rounded cursor-pointer bg-transparent"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {saving ? 'Saving…' : 'Save Preferences'}
            </button>
          </div>
        </form>

        {/* Chat Wallpaper Grid */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold">Chat Wallpaper</h2>
              <p className="text-xs text-slate-500">Choose a preset texture or upload your own background</p>
            </div>
            <input
              ref={wallpaperInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void handleUploadImage(f, 'wallpaper');
              }}
            />
            <button
              type="button"
              disabled={uploadingMedia !== null}
              onClick={() => wallpaperInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 shrink-0"
            >
              {uploadingMedia === 'wallpaper' && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              {uploadingMedia === 'wallpaper' ? 'Uploading…' : 'Your photo'}
            </button>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-7 gap-2.5">
            {WALLPAPERS.map((wp) => {
              const selected = profile.wallpaperPreset === wp.id;
              return (
                <button
                  key={wp.id}
                  type="button"
                  onClick={() =>
                    void updateProfileSettings(profile.uid, { wallpaperPreset: wp.id }).catch((err) =>
                      onToast('error', formatUserError(err, 'Could not update wallpaper.'))
                    )
                  }
                  className={`h-20 rounded-xl border p-2 flex flex-col justify-between text-left transition-all wallpaper-${wp.id} ${
                    selected
                      ? 'border-blue-500 ring-2 ring-blue-500/30'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <span className="self-end">
                    {selected && <Check className="w-3.5 h-3.5 text-blue-500" />}
                  </span>
                  <span className="text-[11px] font-medium">{wp.label}</span>
                </button>
              );
            })}
            {profile.wallpaperUrl && (
              <button
                type="button"
                onClick={() =>
                  void updateProfileSettings(profile.uid, { wallpaperPreset: 'custom' }).catch((err) =>
                    onToast('error', formatUserError(err, 'Could not update wallpaper.'))
                  )
                }
                className={`h-20 rounded-xl border p-2 flex flex-col justify-between text-left bg-cover bg-center ${
                  profile.wallpaperPreset === 'custom'
                    ? 'border-blue-500 ring-2 ring-blue-500/30'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
                style={{ backgroundImage: `url(${profile.wallpaperUrl})` }}
              >
                <span />
                <span className="text-[11px] font-medium bg-black/60 text-white px-1.5 py-0.5 rounded w-fit">
                  Custom
                </span>
              </button>
            )}
          </div>
        </section>

        {/* Change Password */}
        <form
          onSubmit={(e) => void handleChangePassword(e)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
        >
          <h2 className="font-display text-base font-bold">Change Password</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (8–72 chars)"
              className="px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={changingPass}
              className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {changingPass ? 'Updating…' : 'Update Password'}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
