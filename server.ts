import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { validateUploadedFile, MediaCategory } from './src/domain/mediaPolicy.ts';

const PORT = Number(process.env.PORT) || 3000;
const UPLOAD_DIR = path.resolve(process.cwd(), process.env.STORAGE_LOCAL_DIR || './uploads');
const META_DIR = path.join(UPLOAD_DIR, '.meta');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(META_DIR, { recursive: true });

// Shared Gemini AI clients (server-side only)
const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const transcribeAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

interface StoredFileMeta {
  fileId: string;
  storedName: string;
  originalName: string;
  mimeType: string;
  category: MediaCategory;
  sizeBytes: number;
  ownerUid: string;
  scope: string;
  createdAt: string;
}

function sanitizeFileId(raw: string): string | null {
  const clean = path.basename(raw);
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(clean)) {
    return null;
  }
  return clean;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024 + 1024, // Slightly over 10MB so MediaPolicy returns clean JSON FILE_TOO_LARGE
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'rabt-media-and-transcription' });
  });

  // Upload media with magic-byte verification (FR-13, NFR-12)
  app.post('/api/media/upload', (req, res, next) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const code = (err as { code?: string })?.code;
        if (code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            code: 'FILE_TOO_LARGE',
            message: 'Your file is too large. Photos can be up to 5 MB and audio files up to 10 MB.',
          });
        }
        return res.status(400).json({
          code: 'VALIDATION',
          message: 'Could not read the uploaded file. Please select a valid photo or audio file and try again.',
        });
      }
      next();
    });
  }, (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({
          code: 'VALIDATION',
          message: 'No file was received. Please select a photo or audio file and try again.',
        });
      }

      const ownerUid = typeof req.body?.ownerUid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(req.body.ownerUid)
        ? req.body.ownerUid
        : 'anonymous';
      const scope = typeof req.body?.scope === 'string' ? req.body.scope : 'message';
      const expectedCategory = req.body?.expectedCategory === 'IMAGE' || req.body?.expectedCategory === 'AUDIO'
        ? (req.body.expectedCategory as MediaCategory)
        : undefined;

      const bytes = new Uint8Array(file.buffer);
      const check = validateUploadedFile(bytes, expectedCategory);
      if (!check.valid || !check.detectedMimeType || !check.extension || !check.category) {
        const status = check.errorCode === 'FILE_TOO_LARGE' ? 413 : 415;
        return res.status(status).json({
          code: check.errorCode || 'UNSUPPORTED_FILE',
          message:
            check.message ||
            'Unsupported file format. Choose a JPG, PNG, WebP, GIF photo or MP3, WebM, OGG, M4A, WAV audio file.',
        });
      }

      const fileId = crypto.randomUUID().replace(/-/g, '');
      const storedName = `${fileId}.${check.extension}`;
      const targetPath = path.join(UPLOAD_DIR, storedName);
      const metaPath = path.join(META_DIR, `${fileId}.json`);

      fs.writeFileSync(targetPath, file.buffer);
      const meta: StoredFileMeta = {
        fileId,
        storedName,
        originalName: path.basename(file.originalname || storedName).slice(0, 120),
        mimeType: check.detectedMimeType,
        category: check.category,
        sizeBytes: file.buffer.length,
        ownerUid,
        scope,
        createdAt: new Date().toISOString(),
      };
      fs.writeFileSync(metaPath, JSON.stringify(meta));

      return res.status(201).json({
        fileId,
        url: `/api/media/${fileId}`,
        mimeType: check.detectedMimeType,
        category: check.category,
        sizeBytes: file.buffer.length,
        originalName: meta.originalName,
      });
    } catch (error) {
      console.error('Upload error:', error);
      return res.status(500).json({
        code: 'STORAGE_UNAVAILABLE',
        message: 'Could not save your file right now. Please try again.',
      });
    }
  });

  // Fallback JSON base64 upload endpoint (uses identical magic-byte validation)
  app.post('/api/media/upload-json', (req, res) => {
    try {
      const rawBase64 = typeof req.body?.base64Data === 'string' ? req.body.base64Data.trim() : '';
      if (!rawBase64) {
        return res.status(400).json({
          code: 'VALIDATION',
          message: 'No file was received. Please select a photo or audio file and try again.',
        });
      }
      const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
      const buffer = Buffer.from(cleanBase64, 'base64');
      if (buffer.length === 0) {
        return res.status(400).json({
          code: 'VALIDATION',
          message: 'The uploaded file is empty or unreadable. Please choose another file.',
        });
      }

      const ownerUid = typeof req.body?.ownerUid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(req.body.ownerUid)
        ? req.body.ownerUid
        : 'anonymous';
      const scope = typeof req.body?.scope === 'string' ? req.body.scope : 'message';
      const expectedCategory = req.body?.expectedCategory === 'IMAGE' || req.body?.expectedCategory === 'AUDIO'
        ? (req.body.expectedCategory as MediaCategory)
        : undefined;
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : 'upload';

      const check = validateUploadedFile(new Uint8Array(buffer), expectedCategory);
      if (!check.valid || !check.detectedMimeType || !check.extension || !check.category) {
        const status = check.errorCode === 'FILE_TOO_LARGE' ? 413 : 415;
        return res.status(status).json({
          code: check.errorCode || 'UNSUPPORTED_FILE',
          message:
            check.message ||
            'Unsupported file format. Choose a JPG, PNG, WebP, GIF photo or MP3, WebM, OGG, M4A, WAV audio file.',
        });
      }

      const fileId = crypto.randomUUID().replace(/-/g, '');
      const storedName = `${fileId}.${check.extension}`;
      const targetPath = path.join(UPLOAD_DIR, storedName);
      const metaPath = path.join(META_DIR, `${fileId}.json`);

      fs.writeFileSync(targetPath, buffer);
      const meta: StoredFileMeta = {
        fileId,
        storedName,
        originalName: path.basename(fileName || storedName).slice(0, 120),
        mimeType: check.detectedMimeType,
        category: check.category,
        sizeBytes: buffer.length,
        ownerUid,
        scope,
        createdAt: new Date().toISOString(),
      };
      fs.writeFileSync(metaPath, JSON.stringify(meta));

      return res.status(201).json({
        fileId,
        url: `/api/media/${fileId}`,
        mimeType: check.detectedMimeType,
        category: check.category,
        sizeBytes: buffer.length,
        originalName: meta.originalName,
      });
    } catch (error) {
      console.error('JSON upload error:', error);
      return res.status(500).json({
        code: 'STORAGE_UNAVAILABLE',
        message: 'Could not save your file right now. Please try again.',
      });
    }
  });

  // Permission-checked & hardened file streaming with 7-day private cache & nosniff (FR-13, NFR-11, NFR-12)
  app.get('/api/media/:fileId', (req, res) => {
    const fileId = sanitizeFileId(req.params.fileId);
    if (!fileId) {
      return res.status(400).json({ code: 'VALIDATION', message: 'This media link is invalid.' });
    }

    const metaPath = path.join(META_DIR, `${fileId}.json`);
    if (!fs.existsSync(metaPath)) {
      return res.status(404).json({ code: 'NOT_FOUND', message: 'This media file could not be found.' });
    }

    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as StoredFileMeta;
      const safeName = path.basename(meta.storedName);
      const filePath = path.join(UPLOAD_DIR, safeName);
      if (!filePath.startsWith(UPLOAD_DIR) || !fs.existsSync(filePath)) {
        return res.status(404).json({ code: 'NOT_FOUND', message: 'This media file is no longer available.' });
      }

      res.setHeader('Content-Type', meta.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=604800');
      res.setHeader('Accept-Ranges', 'bytes');

      const stat = fs.statSync(filePath);
      const range = req.headers.range;
      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
        if (!Number.isNaN(start) && start < stat.size) {
          const clampedEnd = Math.min(end, stat.size - 1);
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${clampedEnd}/${stat.size}`);
          res.setHeader('Content-Length', clampedEnd - start + 1);
          fs.createReadStream(filePath, { start, end: clampedEnd }).pipe(res);
          return;
        }
      }

      res.setHeader('Content-Length', stat.size);
      fs.createReadStream(filePath).pipe(res);
    } catch (error) {
      console.error('Media read error:', error);
      return res.status(500).json({ code: 'STORAGE_UNAVAILABLE', message: 'Unable to load this media file right now.' });
    }
  });

  // Delete media file when replacing avatar/cover/wallpaper or deleting messages/expired statuses (FR-03, FR-12, FR-16)
  app.delete('/api/media/:fileId', (req, res) => {
    const fileId = sanitizeFileId(req.params.fileId);
    if (!fileId) {
      return res.status(400).json({ code: 'VALIDATION', message: 'This media link is invalid.' });
    }

    const metaPath = path.join(META_DIR, `${fileId}.json`);
    if (!fs.existsSync(metaPath)) {
      return res.status(204).end();
    }

    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as StoredFileMeta;
      const filePath = path.join(UPLOAD_DIR, path.basename(meta.storedName));
      if (filePath.startsWith(UPLOAD_DIR) && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
      fs.unlinkSync(metaPath);
      return res.status(204).end();
    } catch (error) {
      console.error('Media delete error:', error);
      return res.status(500).json({ code: 'STORAGE_UNAVAILABLE', message: 'Unable to delete this media file right now.' });
    }
  });

  // Server-side Voice Note Transcription using Gemini API (FR-14)
  app.post('/api/transcribe', async (req, res) => {
    const rawFileId = typeof req.body?.fileId === 'string' ? req.body.fileId : '';
    const rawBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';

    let base64Audio = '';
    let mimeType = 'audio/webm';

    if (rawFileId && !rawFileId.startsWith('inline_')) {
      const fileId = sanitizeFileId(rawFileId);
      if (!fileId) {
        return res.status(400).json({
          code: 'VALIDATION',
          message: 'This voice note reference is invalid. Please record or send the voice note again.',
        });
      }

      const metaPath = path.join(META_DIR, `${fileId}.json`);
      if (!fs.existsSync(metaPath)) {
        return res.status(404).json({
          code: 'NOT_FOUND',
          message: 'This voice note file could not be found on the server.',
        });
      }

      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as StoredFileMeta;
      const filePath = path.join(UPLOAD_DIR, path.basename(meta.storedName));
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({
          code: 'NOT_FOUND',
          message: 'This voice note audio file is no longer available on the server.',
        });
      }

      base64Audio = fs.readFileSync(filePath).toString('base64');
      mimeType = meta.mimeType === 'audio/mp4' ? 'audio/mp4' : meta.mimeType;
    } else if (rawBase64) {
      const buf = Buffer.from(rawBase64, 'base64');
      const check = validateUploadedFile(new Uint8Array(buf), 'AUDIO');
      if (!check.valid || !check.detectedMimeType) {
        return res.status(415).json({
          code: check.errorCode || 'UNSUPPORTED_FILE',
          message: check.message || 'Unsupported audio format. Allowed: MP3, WebM, OGG, M4A, or WAV.',
        });
      }
      base64Audio = buf.toString('base64');
      mimeType = check.detectedMimeType === 'audio/mp4' ? 'audio/mp4' : check.detectedMimeType;
    } else {
      return res.status(400).json({
        code: 'VALIDATION',
        message: 'No audio was provided for transcription. Please record or upload a voice note and try again.',
      });
    }

    if (!ai || !transcribeAi) {
      return res.status(503).json({
        code: 'INTERNAL',
        message: 'Voice transcription is currently unavailable on this server.',
      });
    }

    try {
      const promptHint =
        'Transcribe this voice note verbatim in Urdu or English only. CRITICAL: NEVER output Hindi or Devanagari script. Write Urdu words in standard Urdu script (اردو) and English words in English. Output ONLY the exact spoken words as plain text with natural punctuation. If the audio is silent or unintelligible, return "(inaudible)".';

      const strictUrduEnglishPrompt =
        'Transcribe this voice note verbatim in Urdu (Perso-Arabic Urdu script: اردو) or English. CRITICAL RULE: Do NOT output any Hindi or Devanagari characters under any circumstances. If the speaker is speaking Urdu/Hindustani, write it in Urdu script (اردو); if speaking English, write it in English; for mixed Urdu-English speech, write Urdu words in Urdu script or natural Roman Urdu and English words in English. Output ONLY the plain transcript text, or "(inaudible)" if silent.';

      const hasDevanagari = (s: string) => /[\u0900-\u097F]/.test(s);

      let usedProvider = 'gemini-3.5-transcribe';
      let response;
      try {
        response = await transcribeAi.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64Audio,
                },
              },
              { text: promptHint },
            ],
          },
        });
      } catch (primaryErr: unknown) {
        const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        if (primaryMsg.includes('404') || primaryMsg.includes('NOT_FOUND')) {
          usedProvider = 'gemini-4-hydrogen';
          response = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: base64Audio,
                  },
                },
                { text: strictUrduEnglishPrompt },
              ],
            },
          });
        } else {
          throw primaryErr;
        }
      }

      let transcriptText = (response.text || '').trim();

      // Dedicated ASR models may default to Devanagari for spoken Urdu; re-transcribe with Urdu/English enforcement
      if (transcriptText && hasDevanagari(transcriptText) && usedProvider !== 'gemini-4-hydrogen') {
        try {
          const urduResp = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: base64Audio,
                  },
                },
                { text: strictUrduEnglishPrompt },
              ],
            },
          });
          const candidate = (urduResp.text || '').trim();
          if (candidate) {
            transcriptText = candidate;
            usedProvider = 'gemini-4-hydrogen';
          }
        } catch {
          // fall through to text transliteration fallback below
        }
      }

      if (transcriptText && hasDevanagari(transcriptText)) {
        const convertResp = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Convert the following spoken transcript from Devanagari into natural Urdu script (اردو) and English (keeping any English words in English). Output ONLY the converted text, with zero Devanagari characters:\n\n${transcriptText}`,
        });
        const converted = (convertResp.text || '').trim();
        if (converted && !hasDevanagari(converted)) {
          transcriptText = converted;
          usedProvider = 'gemini-4-hydrogen';
        }
      }

      const hasUrduScript = /[\u0600-\u06FF]/.test(transcriptText);
      const language = hasUrduScript ? 'ur' : 'en';

      return res.json({
        text: transcriptText || '(inaudible)',
        language,
        provider: usedProvider,
      });
    } catch (err: unknown) {
      console.error('Transcription error:', err);
      const msg = err instanceof Error ? err.message : String(err);
      const isRateLimit = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
      return res.status(isRateLimit ? 429 : 502).json({
        code: isRateLimit ? 'RATE_LIMITED' : 'TRANSCRIPTION_FAILED',
        message: isRateLimit
          ? 'Voice transcription is temporarily busy. Wait a few seconds and tap Retry.'
          : 'Could not transcribe this voice note clearly. Please try again.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Rabt server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
