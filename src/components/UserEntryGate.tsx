import {AlertTriangle, ArrowRight, Loader2, LogIn, Mail, ShieldCheck, User} from 'lucide-react';
import {useState} from 'react';
import {GoogleAuthProvider, signInWithPopup} from 'firebase/auth';
import {ADMIN_EMAIL, type BoothTheme} from '../shared/types.ts';
import {auth} from '../lib/firebase.ts';
import {ThemeBackdrop, ThemeEmblem} from './ThemeBackdrop.tsx';

interface UserEntryGateProps {
  brandName: string;
  eventTitle: string;
  theme?: BoothTheme;
  onEnterAsGuest: () => void;
  onSignedIn: (
    user: {uid: string; email: string; displayName: string; emailVerified: boolean},
    isAdminMatch: boolean
  ) => void;
}

export function UserEntryGate({
  brandName,
  eventTitle,
  theme,
  onEnterAsGuest,
  onSignedIn,
}: UserEntryGateProps) {
  const [showGuestWarning, setShowGuestWarning] = useState(false);
  const [showEmailRegister, setShowEmailRegister] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [error, setError] = useState('');

  const handleGoogleSignIn = async (loginHint?: string) => {
    setError('');
    setIsSigningIn(true);
    try {
      const provider = new GoogleAuthProvider();
      const params: Record<string, string> = {prompt: 'select_account'};
      const cleanHint = (loginHint || '').trim().toLowerCase();
      if (cleanHint) {
        params.login_hint = cleanHint;
      }
      provider.setCustomParameters(params);
      const result = await signInWithPopup(auth, provider);
      const u = result.user;
      const email = u.email || '';
      const isAdminMatch =
        Boolean(u.emailVerified) &&
        email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
      onSignedIn(
        {
          uid: u.uid,
          email,
          displayName: u.displayName || email || 'Guest',
          emailVerified: Boolean(u.emailVerified),
        },
        isAdminMatch
      );
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('');
      } else if (code === 'auth/network-request-failed') {
        setError(
          'You appear to be offline. You can still continue as Guest and your photos will save on this device.'
        );
      } else {
        setError('Could not complete Google sign-in right now. Try again or continue as Guest.');
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleEmailRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = emailInput.trim().toLowerCase();
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setError('Please enter a valid Gmail address.');
      return;
    }
    void handleGoogleSignIn(cleaned);
  };

  return (
    <div className="relative flex min-h-[100dvh] w-full flex-col items-center justify-center overflow-hidden px-4 py-8 text-[var(--theme-ink)]">
      <ThemeBackdrop theme={theme} />

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)]/95 p-6 shadow-[0_22px_50px_-24px_rgba(0,0,0,0.35)] backdrop-blur-sm sm:p-8">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--theme-surface-alt)] ring-1 ring-[var(--theme-hairline)]">
            <ThemeEmblem theme={theme} className="h-6 w-6 text-[var(--theme-accent)]" />
          </div>
          <p className="font-display text-2xl font-semibold tracking-tight text-[var(--theme-ink)]">
            {brandName}
          </p>
          <p className="mt-1 text-xs font-medium uppercase tracking-widest text-[var(--theme-ink-muted)]">
            {eventTitle}
          </p>
        </div>

        {showGuestWarning ? (
          <div className="mt-6 flex flex-col gap-4">
            <div className="flex flex-col items-center rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-center">
              <AlertTriangle className="h-7 w-7 text-amber-600" />
              <h2 className="mt-2 font-display text-lg font-semibold text-[var(--theme-ink)]">
                Guest Mode Notice
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--theme-ink)]/85">
                Photos and videos taken as a <strong>Guest</strong> will be automatically removed from the database after{' '}
                <strong>7 days</strong>. Only the booth admin can recover expired or deleted guest files.
              </p>
              <p className="mt-2 text-[11px] text-[var(--theme-ink-muted)]">
                Want to keep your memories forever? Go back and sign in with your Gmail account instead.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onEnterAsGuest}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--theme-accent)] px-5 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)]"
              >
                <span>I Understand, Enter as Guest</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowGuestWarning(false)}
                className="inline-flex min-h-[42px] w-full items-center justify-center rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-4 py-2 text-xs font-semibold text-[var(--theme-ink-muted)] transition-colors hover:border-[var(--theme-ink)] hover:text-[var(--theme-ink)]"
              >
                Back to Gmail Sign-In
              </button>
            </div>
          </div>
        ) : showEmailRegister ? (
          <form onSubmit={handleEmailRegisterSubmit} className="mt-6 flex flex-col gap-3">
            <h1 className="text-center font-display text-xl font-semibold text-[var(--theme-ink)]">
              Register / Enter Gmail
            </h1>
            <p className="text-center text-xs leading-relaxed text-[var(--theme-ink-muted)]">
              Enter your Gmail address below to register and verify with Google. If it matches the admin email, you will automatically get access to Admin.
            </p>

            <div>
              <label htmlFor="register-gmail-input" className="text-xs font-semibold text-[var(--theme-ink)]">
                Gmail Address
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--theme-ink-muted)]" />
                <input
                  id="register-gmail-input"
                  type="email"
                  autoComplete="email"
                  required
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="yourname@gmail.com"
                  className="min-h-[46px] w-full rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] pl-9 pr-3 text-sm text-[var(--theme-ink)] focus:border-[var(--theme-accent)] focus:outline-none"
                />
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 text-center text-xs text-red-700"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={isSigningIn}
              className="mt-1 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--theme-accent)] px-5 text-sm font-semibold text-[var(--theme-accent-text)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-60"
            >
              {isSigningIn ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Verifying with Google...</span>
                </>
              ) : (
                <>
                  <span>Verify &amp; Continue</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setShowEmailRegister(false);
                setError('');
              }}
              className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-4 text-xs font-semibold text-[var(--theme-ink-muted)] hover:border-[var(--theme-ink)] hover:text-[var(--theme-ink)]"
            >
              Back
            </button>
          </form>
        ) : (
          <div className="mt-6 flex flex-col gap-3">
            <h1 className="text-center font-display text-xl font-semibold text-[var(--theme-ink)]">
              How would you like to enter?
            </h1>
            <p className="text-center text-xs leading-relaxed text-[var(--theme-ink-muted)]">
              Sign in or register with Gmail to keep your photo strips and videos saved permanently, or jump right in as a guest.
            </p>

            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              disabled={isSigningIn}
              className="mt-2 inline-flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-xl bg-[var(--theme-accent)] px-5 py-3 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] disabled:opacity-60"
            >
              {isSigningIn ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" />
                  <span>Continue with Gmail / Google</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setError('');
                setShowEmailRegister(true);
              }}
              disabled={isSigningIn}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-5 py-2.5 text-sm font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] disabled:opacity-60"
            >
              <Mail className="h-4 w-4 text-[var(--theme-accent)]" />
              <span>Register / Enter Email Address</span>
            </button>

            <button
              type="button"
              onClick={() => setShowGuestWarning(true)}
              disabled={isSigningIn}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-5 py-2.5 text-sm font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] disabled:opacity-60"
            >
              <User className="h-4 w-4" />
              <span>Continue as Guest</span>
            </button>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 text-center text-xs text-red-700"
              >
                {error}
              </p>
            )}

            <div className="mt-2 flex items-start gap-2 rounded-lg bg-[var(--theme-surface-alt)] px-3 py-2.5 text-[11px] leading-relaxed text-[var(--theme-ink-muted)]">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--theme-accent)]" />
              <span>
                Your photos are stored in a private folder for this device only. Other guests cannot see your photos.
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
