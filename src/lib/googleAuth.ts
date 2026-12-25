import {
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import {auth} from './firebase.ts';

/**
 * Signs in with Google using popup first (required inside iframes / AI Studio preview)
 * and automatically falls back to redirect flow when popups are blocked (common on
 * mobile browsers and standalone Vercel deployments).
 */
export async function signInWithGoogleSmart(): Promise<User | null> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({prompt: 'select_account'});

  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

export async function consumeGoogleRedirectResult(): Promise<User | null> {
  try {
    const result = await getRedirectResult(auth);
    return result?.user || null;
  } catch {
    return null;
  }
}

export function formatGoogleAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return '';
  }
  if (code === 'auth/unauthorized-domain') {
    const host =
      typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Admin Google Sign-In is not authorized for "${host}" yet. Add "${host}" under Authorized domains at console.firebase.google.com/project/bold-willow-z0z9n/authentication/settings.`;
  }
  if (code === 'auth/network-request-failed') {
    return 'You appear to be offline. You can still continue as Guest and your photos will save on this device.';
  }
  if (code === 'auth/configuration-not-found') {
    return 'Google Sign-In is not enabled in Firebase Authentication for this project.';
  }
  return 'Could not complete sign-in right now. Please try again.';
}
