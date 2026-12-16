import {
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, signOutFirebase } from '../firebase';
import { formatFirebaseAuthError } from './syncStorage';

// Strictly in-memory OAuth access token and granted scopes cache.
// Never written to localStorage, sessionStorage, or cookies.
let cachedAccessToken: string | null = null;
let cachedGrantedScopes = new Set<string>();

type TokenListener = (state: {
  hasToken: boolean;
  grantedScopes: string[];
}) => void;

const listeners = new Set<TokenListener>();

function notifyListeners(): void {
  const snapshot = {
    hasToken: Boolean(cachedAccessToken),
    grantedScopes: Array.from(cachedGrantedScopes),
  };
  listeners.forEach((fn) => fn(snapshot));
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    cachedAccessToken = null;
    cachedGrantedScopes = new Set();
    notifyListeners();
  }
});

export function subscribeGoogleOAuthState(listener: TokenListener): () => void {
  listeners.add(listener);
  listener({
    hasToken: Boolean(cachedAccessToken),
    grantedScopes: Array.from(cachedGrantedScopes),
  });
  return () => {
    listeners.delete(listener);
  };
}

export function getInMemoryGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function getGrantedGoogleScopes(): string[] {
  return Array.from(cachedGrantedScopes);
}

async function fetchGrantedScopesFromTokenInfo(accessToken: string): Promise<string[]> {
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { scope?: string };
    if (!data.scope) return [];
    return data.scope.split(/\s+/).filter(Boolean);
  } catch {
    return [];
  }
}

export async function requestGoogleServicePermissions(
  scopesToRequest: string[],
  options?: { forceAccountSelect?: boolean }
): Promise<{ user: FirebaseUser; accessToken: string; grantedScopes: string[] }> {
  const provider = new GoogleAuthProvider();
  const uniqueScopes = Array.from(
    new Set([
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
      ...scopesToRequest,
    ])
  );

  for (const scope of uniqueScopes) {
    provider.addScope(scope);
  }

  provider.setCustomParameters({
    include_granted_scopes: 'true',
    prompt: options?.forceAccountSelect ? 'select_account consent' : 'consent',
  });

  const currentUser = auth.currentUser;
  let result;
  try {
    result = currentUser
      ? await reauthenticateWithPopup(currentUser, provider)
      : await signInWithPopup(auth, provider);
  } catch (err) {
    const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
    throw new Error(formatFirebaseAuthError(err, hostname));
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Google did not return an OAuth access token. Please allow pop-ups and grant consent.');
  }

  cachedAccessToken = credential.accessToken;
  const verifiedScopes = await fetchGrantedScopesFromTokenInfo(credential.accessToken);
  if (verifiedScopes.length > 0) {
    verifiedScopes.forEach((s) => cachedGrantedScopes.add(s));
  } else {
    uniqueScopes.forEach((s) => cachedGrantedScopes.add(s));
  }

  notifyListeners();
  return {
    user: result.user,
    accessToken: cachedAccessToken,
    grantedScopes: Array.from(cachedGrantedScopes),
  };
}

export async function disconnectWorkspaceTokensOnly(): Promise<void> {
  const token = cachedAccessToken;
  cachedAccessToken = null;
  cachedGrantedScopes = new Set();
  notifyListeners();

  if (token) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: 'POST',
      });
    } catch {
      // Best-effort revocation; in-memory token is already cleared.
    }
  }
}

export async function disconnectGoogleAccountCompletely(): Promise<void> {
  await disconnectWorkspaceTokensOnly();
  await signOutFirebase();
}
