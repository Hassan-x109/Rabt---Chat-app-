import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { auth, db, googleProvider, testFirestoreConnection } from '../firebase.ts';
import { ensureUserProvisioned, mapPublicUser, setPresenceStatus } from '../services/chatService.ts';
import { FullUserProfile, PrivateUser, PublicUser } from '../types/chat.ts';
import { formatUserError } from '../utils/errors.ts';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: FullUserProfile | null;
  authReady: boolean;
  provisioning: boolean;
  authError: string | null;
  needsVerification: boolean;
  forceLogoutReason: string | null;
  clearForceLogout: () => void;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  checkEmailVerified: () => Promise<boolean>;
  retryProvisioning: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [publicUser, setPublicUser] = useState<PublicUser | null>(null);
  const [privateUser, setPrivateUser] = useState<PrivateUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [verifiedTick, setVerifiedTick] = useState(0);
  const [forceLogoutReason, setForceLogoutReason] = useState<string | null>(null);
  const registeringRef = useRef(false);

  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  const provisionSignedInUser = async (user: User, preferredDisplayName?: string) => {
    setProvisioning(true);
    setAuthError(null);
    try {
      await ensureUserProvisioned(
        user.uid,
        user.email || '',
        preferredDisplayName || user.displayName || user.email?.split('@')[0] || 'User',
        user.photoURL
      );
      const [pubSnap, privSnap] = await Promise.all([
        getDoc(doc(db, 'users_public', user.uid)),
        getDoc(doc(db, 'users_private', user.uid)),
      ]);
      if (pubSnap.exists()) {
        const mapped = mapPublicUser(pubSnap.data());
        if (mapped.active === false) {
          setForceLogoutReason(mapped.deactivatedReason || 'Your account was deactivated by an administrator.');
          void signOut(auth);
          return;
        }
        setPublicUser(mapped);
      }
      if (privSnap.exists()) {
        const d = privSnap.data();
        setPrivateUser({
          uid: d.uid,
          email: d.email,
          emailLower: d.emailLower,
          theme: d.theme === 'LIGHT' ? 'LIGHT' : 'DARK',
          accentColor: d.accentColor || '#2563eb',
          wallpaperPreset: d.wallpaperPreset || 'none',
          wallpaperUrl: d.wallpaperUrl || '',
          allowTranscription: d.allowTranscription !== false,
        });
      }
    } catch (e) {
      console.error('Provision user failed:', e);
      setAuthError(formatUserError(e, 'Could not set up your account profile. Please try again.'));
      throw e;
    } finally {
      setProvisioning(false);
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setPublicUser(null);
        setPrivateUser(null);
        setProvisioning(false);
        setAuthReady(true);
        return;
      }

      if (!registeringRef.current) {
        await provisionSignedInUser(user).catch(() => {});
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Real-time listeners for user's own public + private docs (handles live theme, quietHours, and FORCE_LOGOUT!)
  useEffect(() => {
    if (!firebaseUser) {
      return;
    }

    const uid = firebaseUser.uid;
    const unsubPub = onSnapshot(
      doc(db, 'users_public', uid),
      (snap) => {
        if (!snap.exists()) return;
        const mapped = mapPublicUser(snap.data());
        if (mapped.active === false) {
          setForceLogoutReason(mapped.deactivatedReason || 'Your account was deactivated by an administrator.');
          void signOut(auth);
          return;
        }
        setPublicUser(mapped);
      },
      (err) => {
        console.error('Public user listener error:', err);
        setAuthError(formatUserError(err, 'Unable to load your profile right now.'));
      }
    );

    const unsubPriv = onSnapshot(
      doc(db, 'users_private', uid),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        setPrivateUser({
          uid: d.uid,
          email: d.email,
          emailLower: d.emailLower,
          theme: d.theme === 'LIGHT' ? 'LIGHT' : 'DARK',
          accentColor: d.accentColor || '#2563eb',
          wallpaperPreset: d.wallpaperPreset || 'none',
          wallpaperUrl: d.wallpaperUrl || '',
          allowTranscription: d.allowTranscription !== false,
        });
      },
      (err) => {
        console.error('Private user listener error:', err);
        setAuthError(formatUserError(err, 'Unable to load your account settings right now.'));
      }
    );

    const handleUnload = () => {
      void setPresenceStatus(uid, false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void setPresenceStatus(uid, true);
      }
    };

    window.addEventListener('beforeunload', handleUnload);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      unsubPub();
      unsubPriv();
      window.removeEventListener('beforeunload', handleUnload);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [firebaseUser, verifiedTick]);

  const profile: FullUserProfile | null =
    publicUser && privateUser
      ? {
          ...publicUser,
          email: privateUser.email,
          theme: privateUser.theme,
          accentColor: privateUser.accentColor,
          wallpaperPreset: privateUser.wallpaperPreset,
          wallpaperUrl: privateUser.wallpaperUrl,
          allowTranscription: privateUser.allowTranscription,
        }
      : null;

  // Apply theme & accent color globally via CSS variables and .dark class
  useEffect(() => {
    const theme = profile?.theme || 'DARK';
    const accent = profile?.accentColor || '#2563eb';
    const root = document.documentElement;
    if (theme === 'DARK') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.setProperty('--accent', accent);
  }, [profile?.theme, profile?.accentColor]);

  const signInWithGoogle = async () => {
    setForceLogoutReason(null);
    setAuthError(null);
    await signInWithPopup(auth, googleProvider);
  };

  const signInWithEmail = async (email: string, password: string) => {
    setForceLogoutReason(null);
    setAuthError(null);
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    await provisionSignedInUser(cred.user);
  };

  const registerWithEmail = async (email: string, password: string, displayName: string) => {
    setForceLogoutReason(null);
    setAuthError(null);
    registeringRef.current = true;
    try {
      const cleanName = displayName.trim();
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: cleanName });
      void sendEmailVerification(cred.user).catch(() => {});
      await provisionSignedInUser(cred.user, cleanName);
    } finally {
      registeringRef.current = false;
    }
  };

  const resendVerificationEmail = async () => {
    if (auth.currentUser && !auth.currentUser.emailVerified) {
      await sendEmailVerification(auth.currentUser);
    }
  };

  const checkEmailVerified = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    const refreshed = auth.currentUser;
    setFirebaseUser(refreshed);
    if (refreshed.emailVerified) {
      setVerifiedTick((t) => t + 1);
      await provisionSignedInUser(refreshed);
      return true;
    }
    return false;
  };

  const retryProvisioning = async () => {
    if (auth.currentUser) {
      await provisionSignedInUser(auth.currentUser);
    }
  };

  const logout = async () => {
    setAuthError(null);
    if (auth.currentUser) {
      await setPresenceStatus(auth.currentUser.uid, false);
    }
    await signOut(auth);
  };

  const needsVerification = false;

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        authReady,
        provisioning,
        authError,
        needsVerification,
        forceLogoutReason,
        clearForceLogout: () => setForceLogoutReason(null),
        clearAuthError: () => setAuthError(null),
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        resendVerificationEmail,
        checkEmailVerified,
        retryProvisioning,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
