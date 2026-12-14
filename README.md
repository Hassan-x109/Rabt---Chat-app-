# Rabt — Real-Time Private Chat

A full-stack real-time messaging application built with **React**, **TypeScript**, **Tailwind CSS**, **Express**, and **Firebase** (Authentication & Cloud Firestore), featuring private chats, groups, broadcast channels, voice note transcription, scam/OTP leak protection, quiet hours, message-to-task tracking, 24-hour status stories, offline outbox queuing, and a privacy-preserving admin moderation console.

---

## Features

- **Real-Time Messaging**: Instant 1-on-1 private chats, multi-member groups, and public broadcast channels with delivery/read receipts, typing indicators, unread counters, and paginated message history.
- **Scam & OTP Leak Shield**: Real-time heuristic scam detection (including Urdu/Roman Urdu & English fraud patterns and unofficial payment links) plus outgoing OTP leak warnings across both typed messages and transcribed voice notes.
- **Voice Notes & AI Transcription**: Browser voice recording with server-side Urdu/English speech-to-text transcription via the `@google/genai` SDK and full-text search across transcripts.
- **Quiet Hours & Scheduled Messages**: Respect recipients' quiet hours windows by scheduling non-urgent messages for automatic delivery or marking urgent messages to bypass quiet hours.
- **Message-to-Task Conversion**: Turn any conversation message into a trackable task with a due date, optional assignee, overdue alerts, and completion tracking.
- **24-Hour Status Stories**: Share text or photo status updates visible only to symmetric private chat contacts, complete with view tracking and automatic expiry cleanup.
- **Group Privacy Controls**: Toggle **"Allow people to add me to groups"** in Profile settings, enforced in both the UI and Firestore security rules.
- **Media & Data-Saver Mode**: Client-side WebP image compression, magic-byte file verification on upload (`JPG`, `PNG`, `WebP`, `GIF`, `MP3`, `WebM`, `OGG`, `M4A`, `WAV`), byte-range streaming, and tap-to-load images.
- **Offline Outbox Queue**: Queues outgoing messages when offline and retries automatically with action prompts when needed.
- **Customization**: Light/Dark themes, custom accent colors, preset or uploaded chat wallpapers, profile avatars, and cover photos.
- **Privacy-Preserving Moderation Console**: Role-gated admin dashboard where administrators review only user-attached report evidence snapshots and audit logs without blanket access to private conversations.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Lucide Icons, Motion
- **Backend**: Node.js, Express, Multer (in-memory upload + local disk persistence with `.meta` sidecars), `@google/genai`
- **Database & Auth**: Firebase Authentication (Google Sign-In & Email/Password) + Cloud Firestore with hardened security rules (`firestore.rules`)

---

## Prerequisites

- **Node.js** v20+ (tested on Node v22)
- **npm** (or `bun`)
- A **Firebase project** with Authentication (Google and/or Email/Password enabled) and **Cloud Firestore**
- A **Gemini API key** (required for server-side voice note transcription)

---

## Getting Started

### 1. Clone and install dependencies

```bash
git clone <your-repo-url>
cd <repo-folder>
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

```env
GEMINI_API_KEY="your_gemini_api_key"
APP_URL="http://localhost:3000"
```

Optional environment variables supported by `server.ts`:

- `PORT` — Server port (defaults to `3000`)
- `STORAGE_LOCAL_DIR` — Directory for uploaded media files (defaults to `./uploads`)

### 3. Configure Firebase

Place your Firebase web configuration in `firebase-applet-config.json` at the project root (including `firestoreDatabaseId` if using a named Firestore database) and deploy `firestore.rules` to your Firestore database.

### 4. Run the development server

```bash
npm run dev
```

The Express + Vite middleware server listens on `http://localhost:3000`.

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Express server with Vite dev middleware on port `3000` |
| `npm run build` | Builds the production frontend bundle into `dist/` |
| `npm start` | Runs the production server (`NODE_ENV=production tsx server.ts`) |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`) |
| `npx eslint firestore.rules` | Validates `firestore.rules` using `@firebase/eslint-plugin-security-rules` |
| `npx tsx src/domain/domain.test.ts` | Runs unit tests for scam detection, OTP leak detection, quiet hours, receipts, and media validation |

---

## Project Structure

```text
.
├── server.ts                  # Express server: media upload/streaming, Gemini transcription, Vite/static serving
├── firestore.rules            # Hardened Firestore security rules (ABAC + schema validation)
├── firestore.rules.test.ts    # Red-team security test specification
├── firebase-blueprint.json    # Firestore entity schema blueprint
├── security_spec.md           # Data invariants & adversarial security specification
├── src/
│   ├── App.tsx                # Application routes and toast container
│   ├── firebase.ts            # Firebase app, Auth, and Firestore initialization
│   ├── components/            # ChatWorkspace, ChatPanels, Dialogs, Avatar, ErrorBoundary
│   ├── context/               # AuthContext (session state, real-time user profile sync)
│   ├── domain/                # Pure domain logic & unit tests (scamDetector, otpLeakDetector, quietHours, receiptStatus, mediaPolicy)
│   ├── hooks/                 # Custom React hooks
│   ├── pages/                 # AuthPage, ProfilePage, StatusPage, AdminPage
│   ├── services/              # Firestore service layer (conversations, messages, statuses, tasks, reports, admin)
│   ├── types/                 # Shared TypeScript interfaces
│   └── utils/                 # Error formatting and media compression/upload helpers
└── .env.example               # Example environment configuration
```

---

## Security & Privacy Highlights

- **Split User Collections**: Public display data (`users_public`) is separated from private settings and email addresses (`users_private`), with hashed email lookup (`user_email_index`) to prevent scraping.
- **Participant Master Gate**: Conversations, messages, tasks, and typing indicators are strictly gated by subcollection membership in `conversations/{conversationId}/participants/{uid}`.
- **Server-Side Magic-Byte Verification**: Uploaded photos and voice notes are verified by file header signatures in `src/domain/mediaPolicy.ts` before saving to disk.
- **Rules Auditing**: Lint rules with `npx eslint firestore.rules` after any change to `firestore.rules`.
