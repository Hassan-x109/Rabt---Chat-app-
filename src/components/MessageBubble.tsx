import React, { useState } from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  MoreHorizontal,
  ShieldAlert,
  Mic,
  AlertCircle,
  RefreshCw,
  Image as ImageIcon,
} from 'lucide-react';
import {
  ChatMessage,
  ConversationType,
  DeliveryReceiptState,
} from '../types/chat.ts';
import { formatTimeShort } from '../utils/media.ts';

function formatDuration(sec?: number): string {
  if (!sec || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function MessageBubble({
  message,
  isMine,
  conversationType,
  receiptState,
  dataSaverMode,
  onMakeTask,
  onDelete,
  onReport,
  onRetryTranscript,
  onCopy,
}: {
  message: ChatMessage;
  isMine: boolean;
  conversationType: ConversationType;
  receiptState: DeliveryReceiptState;
  dataSaverMode: boolean;
  onMakeTask: (msg: ChatMessage) => void;
  onDelete: (msg: ChatMessage) => void;
  onReport: (msg: ChatMessage) => void;
  onRetryTranscript: (msg: ChatMessage) => void;
  onCopy: (text: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scamDismissed, setScamDismissed] = useState(false);
  const [imageLoadedInSaver, setImageLoadedInSaver] = useState(!dataSaverMode);

  if (message.kind === 'SYSTEM') {
    return (
      <div className="flex justify-center my-2">
        <span className="text-xs text-slate-500 dark:text-slate-400 px-3 py-1 bg-slate-200/60 dark:bg-slate-800/70 rounded-lg">
          {message.content}
        </span>
      </div>
    );
  }

  const showScamBanner = !isMine && !message.deleted && message.scamScore >= 50 && !scamDismissed;

  return (
    <div className={`flex flex-col min-w-0 ${isMine ? 'items-end' : 'items-start'} group relative`}>
      <div
        className={`max-w-[85%] sm:max-w-[68%] min-w-0 rounded-2xl px-3.5 py-2.5 relative border transition-colors ${
          message.urgent && !message.deleted
            ? 'border-orange-500 ring-1 ring-orange-500/40'
            : isMine
            ? 'border-transparent text-white'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
        }`}
        style={
          isMine
            ? { backgroundColor: 'var(--accent)' }
            : undefined
        }
      >
        {/* Sender Name in Groups & Channels */}
        {!isMine && conversationType !== 'PRIVATE' && (
          <div className="text-[11px] font-semibold opacity-75 mb-1">
            {message.senderName}
          </div>
        )}

        {/* Urgent Label */}
        {message.urgent && !message.deleted && (
          <div
            className={`text-[11px] font-semibold mb-1 inline-flex items-center gap-1 ${
              isMine ? 'text-orange-100' : 'text-orange-600 dark:text-orange-400'
            }`}
          >
            <span>❗ Urgent</span>
          </div>
        )}

        {message.deleted ? (
          <p className="text-sm italic opacity-75">This message was deleted</p>
        ) : (
          <div className="space-y-2">
            {/* Image Attachment */}
            {message.kind === 'IMAGE' && message.attachment?.url && (
              <div>
                {imageLoadedInSaver ? (
                  <a href={message.attachment.url} target="_blank" rel="noreferrer">
                    <img
                      src={message.attachment.url}
                      alt={message.attachment.originalName || 'Shared photo'}
                      referrerPolicy="no-referrer"
                      className="max-h-72 rounded-xl object-cover border border-black/10"
                    />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setImageLoadedInSaver(true)}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl bg-black/15 hover:bg-black/25 text-xs font-medium"
                  >
                    <ImageIcon className="w-4 h-4" />
                    <span>
                      Tap to load photo ({Math.max(1, Math.round(message.attachment.sizeBytes / 1024))} KB)
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Audio / Voice Note Attachment */}
            {message.kind === 'AUDIO' && message.attachment?.url && (
              <div className="space-y-2 w-full min-w-[200px] max-w-xs">
                <div className="flex items-center gap-2 text-xs font-medium min-w-0">
                  <Mic className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {message.attachment.voiceNote
                      ? `Voice note · ${formatDuration(message.attachment.durationSec)}`
                      : message.attachment.originalName}
                  </span>
                </div>
                <audio controls preload="metadata" src={message.attachment.url} className="w-full h-8" />

                {message.transcript && (
                  <div
                    className={`p-2 rounded-lg text-xs border min-w-0 overflow-hidden ${
                      isMine
                        ? 'bg-black/20 border-white/25 text-white/95'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {message.transcript.status === 'PENDING' && (
                      <span className="inline-flex items-center gap-1.5 opacity-85">
                        <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                        <span>Transcribing…</span>
                      </span>
                    )}
                    {message.transcript.status === 'DONE' && (
                      <div className="min-w-0">
                        <div className="text-[10px] opacity-75 mb-0.5">
                          Transcript ({message.transcript.language || 'auto'})
                        </div>
                        <p dir="auto" className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                          {message.transcript.text}
                        </p>
                      </div>
                    )}
                    {message.transcript.status === 'FAILED' && (
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span
                          className={`inline-flex items-center gap-1.5 min-w-0 ${
                            isMine ? 'text-amber-100' : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">Transcript unavailable</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => onRetryTranscript(message)}
                          className={`px-2 py-0.5 rounded font-semibold shrink-0 transition-colors ${
                            isMine
                              ? 'bg-white/20 hover:bg-white/30 text-white'
                              : 'bg-red-100 dark:bg-red-900/40 hover:bg-red-200 dark:hover:bg-red-900/60 text-red-700 dark:text-red-300'
                          }`}
                        >
                          Retry
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Text or Caption */}
            {message.content && (
              <p dir="auto" className="text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed">
                {message.content}
              </p>
            )}
          </div>
        )}

        {/* Scam Warning Banner (recipients only, score >= 50) */}
        {showScamBanner && (
          <div className="mt-2.5 p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs space-y-1.5">
            <div className="flex items-center justify-between font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" />
                Possible scam ({message.scamScore}/100)
              </span>
            </div>
            <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
              {message.scamReasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onReport(message)}
                className="px-2.5 py-1 rounded-md bg-red-600 text-white font-semibold hover:bg-red-700"
              >
                Report
              </button>
              <button
                type="button"
                onClick={() => setScamDismissed(true)}
                className="px-2.5 py-1 rounded-md border border-red-300 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/40"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Timestamp, Delivery Ticks & Action Menu */}
        <div
          className={`mt-1 flex items-center justify-end gap-1.5 text-[11px] font-mono tabular-nums ${
            isMine ? 'text-white/80' : 'text-slate-400'
          }`}
        >
          <span>{formatTimeShort(message.sentAt || message.scheduledFor || message.createdAt)}</span>
          {isMine && !message.deleted && (
            <span title={receiptState}>
              {receiptState === 'SCHEDULED' && <Clock className="w-3.5 h-3.5" />}
              {receiptState === 'SENT' && <Check className="w-3.5 h-3.5" />}
              {receiptState === 'DELIVERED' && <CheckCheck className="w-3.5 h-3.5" />}
              {receiptState === 'READ' && <CheckCheck className="w-3.5 h-3.5 text-sky-300" />}
            </span>
          )}
          {!message.deleted && (
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="opacity-70 hover:opacity-100 p-0.5 rounded"
              aria-label="Message actions"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Context Menu */}
        {menuOpen && !message.deleted && (
          <div
            onMouseLeave={() => setMenuOpen(false)}
            className={`absolute z-30 top-full mt-1 w-36 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg py-1 text-xs ${
              isMine ? 'right-0' : 'left-0'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onMakeTask(message);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Make task
            </button>
            {(message.content || message.transcript?.text) && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onCopy(message.content || message.transcript?.text || '');
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Copy
              </button>
            )}
            {isMine && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onDelete(message);
                }}
                className="w-full text-left px-3 py-1.5 text-red-600 dark:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Delete
              </button>
            )}
            {!isMine && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onReport(message);
                }}
                className="w-full text-left px-3 py-1.5 text-red-600 dark:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Report
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
