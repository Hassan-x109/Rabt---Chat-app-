import React, { useCallback, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { ChatWorkspace } from './components/ChatWorkspace.tsx';
import { StatusPage } from './pages/StatusPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { AdminPage } from './pages/AdminPage.tsx';
import { ToastItem } from './types/chat.ts';
import { formatUserError } from './utils/errors.ts';
import { X } from 'lucide-react';

const DATA_SAVER_KEY = 'rabt_data_saver_v1';

function AppShell() {
  const { profile, authReady, needsVerification, logout } = useAuth();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dataSaverMode, setDataSaverMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DATA_SAVER_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const pushToast = useCallback((kind: ToastItem['kind'], message: string) => {
    const id = crypto.randomUUID().slice(0, 8);
    const cleanMsg = kind === 'error' ? formatUserError(message) : message;
    setToasts((prev) => [...prev.slice(-2), { id, kind, message: cleanMsg }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const handleToggleDataSaver = (val: boolean) => {
    setDataSaverMode(val);
    try {
      localStorage.setItem(DATA_SAVER_KEY, String(val));
    } catch {
      // ignore
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300 text-sm">
        Initializing Rabt…
      </div>
    );
  }

  if (!profile || needsVerification) {
    return <AuthPage />;
  }

  return (
    <>
      <Routes>
        <Route
          path="/"
          element={
            <ChatWorkspace
              profile={profile}
              onLogout={() => void logout()}
              onToast={pushToast}
              dataSaverMode={dataSaverMode}
            />
          }
        />
        <Route
          path="/c/:conversationId"
          element={
            <ChatWorkspace
              profile={profile}
              onLogout={() => void logout()}
              onToast={pushToast}
              dataSaverMode={dataSaverMode}
            />
          }
        />
        <Route
          path="/status"
          element={
            <StatusPage
              profile={profile}
              dataSaverMode={dataSaverMode}
              onToast={pushToast}
            />
          }
        />
        <Route
          path="/profile"
          element={
            <ProfilePage
              profile={profile}
              dataSaverMode={dataSaverMode}
              onToggleDataSaver={handleToggleDataSaver}
              onToast={pushToast}
            />
          }
        />
        <Route
          path="/admin"
          element={<AdminPage profile={profile} onToast={pushToast} />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      {/* Bottom-centre Toasts (SRS Section 8) */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 w-[92vw] max-w-md pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto px-4 py-3 rounded-xl shadow-xl border text-xs font-medium flex items-start justify-between gap-3 overflow-hidden ${
                t.kind === 'error'
                  ? 'bg-red-600/95 text-white border-red-700'
                  : t.kind === 'success'
                  ? 'bg-emerald-600/95 text-white border-emerald-700'
                  : t.kind === 'reminder'
                  ? 'bg-amber-600/95 text-white border-amber-700'
                  : 'bg-slate-900/95 text-white border-slate-700'
              }`}
            >
              <span className="min-w-0 flex-1 break-words leading-snug">{t.message}</span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                className="opacity-80 hover:opacity-100 shrink-0 mt-0.5"
                aria-label="Dismiss notification"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <AppShell />
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
