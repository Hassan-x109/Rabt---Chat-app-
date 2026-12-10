import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShieldAlert,
  Moon,
  Mic,
  WifiOff,
  CheckCheck,
  Eye,
  EyeOff,
  ArrowRight,
  Lock,
  Mail,
  User as UserIcon,
  Sun,
  AlertCircle,
  CheckCircle2,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  formatUserError,
  validateDisplayNameInput,
  validateEmailInput,
  validatePasswordInput,
} from '../utils/errors.ts';

type AuthMode = 'LOGIN' | 'REGISTER';

interface LiveScenario {
  id: string;
  label: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}

const SCENARIOS: LiveScenario[] = [
  {
    id: 'shield',
    label: 'Scam & OTP Shield',
    title: 'Real-time threat scoring & OTP leak guard',
    subtitle: 'Detects fake BISP/JazzCash/CNIC lures and stops accidental OTP leaks before send.',
    icon: ShieldAlert,
  },
  {
    id: 'quiet',
    label: 'Quiet Hours PKT',
    title: 'Respect late-night rest windows automatically',
    subtitle: 'Holds non-urgent private messages until the recipient’s morning end time.',
    icon: Moon,
  },
  {
    id: 'voice',
    label: 'Voice Transcripts',
    title: 'Instant playback with Urdu & English transcripts',
    subtitle: 'Low-bitrate voice notes stream immediately while AI transcribes in the background.',
    icon: Mic,
  },
  {
    id: 'outbox',
    label: 'Offline Outbox',
    title: 'Never lose a message during load-shedding',
    subtitle: 'Persists outgoing messages locally and syncs idempotently on reconnect.',
    icon: WifiOff,
  },
];

export function AuthPage() {
  const {
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    needsVerification,
    resendVerificationEmail,
    checkEmailVerified,
    retryProvisioning,
    provisioning,
    authError,
    clearAuthError,
    logout,
    firebaseUser,
    forceLogoutReason,
    clearForceLogout,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('LOGIN');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [showConsoleLink, setShowConsoleLink] = useState(false);
  const [activeScenarioIdx, setActiveScenarioIdx] = useState(0);
  const [isDarkPreview, setIsDarkPreview] = useState(true);
  const [otpTestConfirmed, setOtpTestConfirmed] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkPreview) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDarkPreview]);

  // Cycle live interactive feature showcase every 5.5 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      setActiveScenarioIdx((prev) => (prev + 1) % SCENARIOS.length);
      setOtpTestConfirmed(false);
    }, 5500);
    return () => clearInterval(timer);
  }, []);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setShowConsoleLink(false);
    clearForceLogout();
    clearAuthError();
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setShowConsoleLink(true);
      }
      setErrorMsg(formatUserError(err, 'Google sign-in could not be completed. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const submitAuth = async () => {
    if (submitting) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setShowConsoleLink(false);
    clearForceLogout();
    clearAuthError();

    if (mode === 'REGISTER') {
      const nameErr = validateDisplayNameInput(displayName);
      if (nameErr) {
        setErrorMsg(nameErr);
        return;
      }
    }

    const emailErr = validateEmailInput(email);
    if (emailErr) {
      setErrorMsg(emailErr);
      return;
    }

    const passErr = validatePasswordInput(password);
    if (passErr) {
      setErrorMsg(passErr);
      return;
    }

    const cleanEmail = email.trim();
    setSubmitting(true);
    try {
      if (mode === 'LOGIN') {
        setInfoMsg('Signing in…');
        await signInWithEmail(cleanEmail, password);
      } else {
        setInfoMsg('Creating account and setting up your profile…');
        await registerWithEmail(cleanEmail, password, displayName);
      }
    } catch (err: unknown) {
      setInfoMsg(null);
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain' || code === 'auth/operation-not-allowed') {
        setShowConsoleLink(true);
      }
      setErrorMsg(formatUserError(err, 'Could not sign you in. Please check your email and password.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitAuth();
  };

  const handleCheckVerified = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      const ok = await checkEmailVerified();
      if (!ok) {
        setErrorMsg('Your email is not verified yet. Open the verification link in your inbox, then click Continue again.');
      }
    } catch (err: unknown) {
      setErrorMsg(formatUserError(err, 'Could not verify your email status right now.'));
    } finally {
      setSubmitting(false);
    }
  };

  const activeScenario = SCENARIOS[activeScenarioIdx];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-200 flex flex-col">
      {/* Subtle architectural background motion grid */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div
          className="absolute inset-0 opacity-30 dark:opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(148,163,184,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.14) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <motion.div
          animate={{ x: [0, 40, 0], y: [0, -25, 0] }}
          transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -top-36 -left-24 w-[480px] h-[480px] rounded-full blur-3xl opacity-20 dark:opacity-15"
          style={{ backgroundColor: 'var(--accent)' }}
        />
        <motion.div
          animate={{ x: [0, -35, 0], y: [0, 30, 0] }}
          transition={{ duration: 20, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -bottom-40 -right-24 w-[520px] h-[520px] rounded-full blur-3xl opacity-15 dark:opacity-15 bg-sky-500"
        />
      </div>

      {/* Clean Top Bar */}
      <header className="relative z-10 flex items-center justify-between px-6 lg:px-12 py-5 border-b border-slate-200/80 dark:border-slate-800/80 backdrop-blur-sm">
        <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap shrink-0">
          Rabt
        </span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setIsDarkPreview((d) => !d)}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            aria-label="Toggle color theme"
          >
            {isDarkPreview ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {isDarkPreview ? 'Light' : 'Dark'}
          </button>
        </div>
      </header>

      {/* Main Split Stage */}
      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-6 lg:px-12 py-10 lg:py-14 grid lg:grid-cols-[1.15fr_0.85fr] gap-10 lg:gap-14 items-center">
        {/* Left: Live Interactive Theme Showcase */}
        <section className="space-y-8">
          <div className="space-y-4 max-w-2xl">
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight leading-[1.12] text-balance">
              Private messaging engineered for real-world trust.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              Built for teams, classrooms, and everyday conversations—combining real-time Firebase sync with Scam &amp; OTP Shield, Quiet Hours, Urdu/English voice transcripts, message-to-task tracking, and an offline outbox.
            </p>
          </div>

          {/* Interactive Scenario Selector */}
          <div className="flex flex-wrap gap-1.5 p-1.5 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
            {SCENARIOS.map((sc, idx) => {
              const Icon = sc.icon;
              const isActive = idx === activeScenarioIdx;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setActiveScenarioIdx(idx)}
                  className={`relative inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="authScenarioTab"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200/80 dark:border-slate-700"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5" />
                    {sc.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Live Animated Stage Card */}
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 rounded-2xl p-6 shadow-sm overflow-hidden">
            <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  {activeScenario.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {activeScenario.subtitle}
                </p>
              </div>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                0{activeScenarioIdx + 1} / 0{SCENARIOS.length}
              </span>
            </div>

            <div className="pt-5 min-h-[220px] flex flex-col justify-center">
              <AnimatePresence mode="wait">
                {activeScenario.id === 'shield' && (
                  <motion.div
                    key="shield"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.24 }}
                    className="space-y-4"
                  >
                    <div className="p-3.5 rounded-xl bg-red-50/90 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 space-y-2">
                      <div className="flex items-center justify-between text-xs font-medium text-red-700 dark:text-red-300">
                        <span className="inline-flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4" />
                          Possible scam detected
                        </span>
                        <span className="font-mono tabular-nums">Score 100 / 100</span>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-200">
                        &ldquo;Mubarak ho! Aap BISP qurandazi mein 25000 Rs jeet gaye hain. Apna CNIC number bhejein&rdquo;
                      </p>
                      <p className="text-xs text-red-700/90 dark:text-red-300/90">
                        PrizeScamRule · MoneyRequestRule · CnicRequestRule
                      </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/50 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs space-y-0.5">
                        <div className="font-semibold text-amber-800 dark:text-amber-300">
                          Outgoing OTP guard: &ldquo;482913&rdquo;
                        </div>
                        <div className="text-amber-700/90 dark:text-amber-400/90">
                          {otpTestConfirmed ? 'Confirmed by sender for delivery' : 'Blocked before leaving your device'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setOtpTestConfirmed(false)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                        >
                          Don&apos;t send
                        </button>
                        <button
                          type="button"
                          onClick={() => setOtpTestConfirmed(true)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-white"
                          style={{ backgroundColor: 'var(--accent)' }}
                        >
                          Send anyway
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}

                {activeScenario.id === 'quiet' && (
                  <motion.div
                    key="quiet"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.24 }}
                    className="space-y-4"
                  >
                    <div className="flex items-center justify-between p-4 rounded-xl bg-slate-100/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-3">
                        <motion.div
                          animate={{ rotate: [0, 12, -8, 0] }}
                          transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
                          className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center"
                        >
                          <Moon className="w-5 h-5" />
                        </motion.div>
                        <div>
                          <div className="text-sm font-semibold">Ayesha Khan · Quiet Hours Active</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            23:00 – 07:00 Asia/Karachi
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-mono text-indigo-600 dark:text-indigo-400 tabular-nums">
                        Until 07:00
                      </span>
                    </div>

                    <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <Clock className="w-4 h-4 text-slate-400" />
                        <span>&ldquo;Lab slides uploaded for tomorrow&rdquo;</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                          Deliver at 07:00
                        </span>
                        <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-orange-500/15 text-orange-600 dark:text-orange-400">
                          Send now (urgent)
                        </span>
                      </div>
                    </div>
                  </motion.div>
                )}

                {activeScenario.id === 'voice' && (
                  <motion.div
                    key="voice"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.24 }}
                    className="space-y-4"
                  >
                    <div className="p-4 rounded-xl text-white space-y-3" style={{ backgroundColor: 'var(--accent)' }}>
                      <div className="flex items-center justify-between text-xs opacity-90">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Mic className="w-3.5 h-3.5" />
                          Voice note · 0:14
                        </span>
                        <span className="font-mono tabular-nums">Opus 24 kbps</span>
                      </div>
                      <div className="flex items-center gap-1 h-8">
                        {Array.from({ length: 24 }).map((_, i) => (
                          <span
                            key={i}
                            className="flex-1 bg-white/85 rounded-sm animate-voice-bar"
                            style={{
                              height: `${35 + ((i * 23) % 65)}%`,
                              animationDelay: `${(i % 6) * 140}ms`,
                            }}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Transcript · Roman Urdu &amp; English
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-200">
                        &ldquo;Kal Friday 5 baje se pehle SRS project submit karna hai.&rdquo;
                      </p>
                    </div>
                  </motion.div>
                )}

                {activeScenario.id === 'outbox' && (
                  <motion.div
                    key="outbox"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.24 }}
                    className="space-y-3"
                  >
                    {[
                      { text: 'Assignment draft attached', state: 'READ', color: 'text-sky-500' },
                      { text: 'Meeting moved to Room 204', state: 'DELIVERED', color: 'text-slate-400' },
                      { text: 'Waiting for connection… (queued locally)', state: 'QUEUED', color: 'text-amber-500' },
                    ].map((row, idx) => (
                      <motion.div
                        key={row.text}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.12 }}
                        className={`p-3 rounded-xl border flex items-center justify-between text-sm ${
                          row.state === 'QUEUED'
                            ? 'border-dashed border-amber-400/70 bg-amber-50/50 dark:bg-amber-950/20'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40'
                        }`}
                      >
                        <span className="truncate pr-3">{row.text}</span>
                        <span className={`inline-flex items-center gap-1 text-xs font-mono shrink-0 ${row.color}`}>
                          {row.state === 'QUEUED' ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              Retry 2s
                            </>
                          ) : (
                            <>
                              <CheckCheck className="w-4 h-4" />
                              {row.state}
                            </>
                          )}
                        </span>
                      </motion.div>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Grounded Feature Summary */}
          <div className="grid grid-cols-3 gap-6 pt-2 text-xs text-slate-600 dark:text-slate-400">
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-200">Private, Groups &amp; Channels</div>
              <div className="mt-0.5">Role-governed rooms &amp; live typing</div>
            </div>
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-200">24-Hour Status Stories</div>
              <div className="mt-0.5">Visible only to private contacts</div>
            </div>
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-200">Privacy-First Moderation</div>
              <div className="mt-0.5">Admins inspect report snapshots only</div>
            </div>
          </div>
        </section>

        {/* Right: Morphing Login / Register Card */}
        <section className="w-full max-w-md mx-auto lg:ml-auto">
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-2xl p-7 shadow-sm space-y-6">
            {forceLogoutReason && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Account Deactivated</div>
                  <div>{forceLogoutReason}</div>
                </div>
              </div>
            )}

            {firebaseUser && !needsVerification ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-bold">
                    {provisioning ? 'Setting up your account…' : authError ? 'Account setup issue' : 'Loading workspace…'}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    Signed in as <span className="font-medium text-slate-900 dark:text-slate-200">{firebaseUser.email || firebaseUser.displayName}</span>
                  </p>
                </div>
                {authError && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="break-words">{formatUserError(authError)}</span>
                  </div>
                )}
                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    disabled={provisioning}
                    onClick={() => void retryProvisioning()}
                    className="w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {provisioning ? 'Syncing profile…' : 'Retry setup'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 pt-1"
                  >
                    Sign out and use another account
                  </button>
                </div>
              </div>
            ) : needsVerification ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-bold">Verify your email</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    We sent a verification link to <span className="font-medium text-slate-900 dark:text-slate-200">{firebaseUser?.email}</span>. Click the link, then continue below.
                  </p>
                </div>
                {errorMsg && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}
                {infoMsg && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{infoMsg}</span>
                  </div>
                )}
                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleCheckVerified()}
                    className="w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {submitting ? 'Checking…' : "I've verified — Continue"}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() =>
                      void resendVerificationEmail()
                        .then(() => {
                          setErrorMsg(null);
                          setInfoMsg('Verification email resent. Check your inbox or spam folder.');
                        })
                        .catch((err: unknown) => {
                          setErrorMsg(formatUserError(err, 'Could not resend verification email. Please try again.'));
                        })
                    }
                    className="w-full py-2.5 px-4 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    Resend verification email
                  </button>
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 pt-1"
                  >
                    Use a different account
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Segmented Mode Toggle */}
                <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  {(['LOGIN', 'REGISTER'] as AuthMode[]).map((tab) => {
                    const active = mode === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => {
                          setMode(tab);
                          setErrorMsg(null);
                          setInfoMsg(null);
                        }}
                        className={`relative py-2 text-sm font-semibold rounded-lg transition-colors ${
                          active ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="authModePill"
                            transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                            className="pointer-events-none absolute inset-0 bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200/70 dark:border-slate-700"
                          />
                        )}
                        <span className="relative z-10">
                          {tab === 'LOGIN' ? 'Sign In' : 'Create Account'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Primary Instant Google Sign-In */}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full flex items-center justify-center gap-3 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 text-sm font-semibold transition-colors disabled:opacity-60"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                    />
                  </svg>
                  Continue with Google
                </button>

                <div className="relative flex items-center">
                  <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
                  <span className="px-3 text-xs text-slate-400">or with email</span>
                  <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
                </div>

                {/* Animated Email Form */}
                <form noValidate onSubmit={handleSubmit} className="space-y-4">
                  <AnimatePresence initial={false}>
                    {mode === 'REGISTER' && (
                      <motion.div
                        key="displayNameField"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                          Display Name (2–60 chars)
                        </label>
                        <div className="relative">
                          <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            placeholder="Haris Ijaz"
                            maxLength={60}
                            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                          />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@bahria.edu.pk"
                        autoComplete="email"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      Password (8–72 chars)
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        autoComplete={mode === 'LOGIN' ? 'current-password' : 'new-password'}
                        className="w-full pl-10 pr-10 py-2.5 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {(errorMsg || authError) && (
                    <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 space-y-1.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="break-words">{errorMsg || formatUserError(authError)}</span>
                      </div>
                      {showConsoleLink && (
                        <a
                          href="https://console.firebase.google.com/project/yielding-nation-2drm3/authentication/providers"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-block underline font-semibold pl-6"
                        >
                          Open Firebase Auth Sign-in Providers →
                        </a>
                      )}
                    </div>
                  )}

                  {infoMsg && (
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{infoMsg}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitAuth()}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold text-white transition-all hover:opacity-95 active:scale-[0.99] disabled:opacity-60 cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    <span>
                      {submitting
                        ? 'Please wait…'
                        : mode === 'LOGIN'
                        ? 'Sign In to Workspace'
                        : 'Create Account'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              </>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
