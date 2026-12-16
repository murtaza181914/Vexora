export type WorkspaceStorageMode = 'checking' | 'cloud' | 'local-fallback';

function extractErrorText(error: unknown): string {
  if (error instanceof Error) {
    return `${String((error as { code?: unknown }).code || '')} ${error.name} ${error.message}`.trim();
  }
  if (error && typeof error === 'object') {
    const obj = error as { code?: unknown; message?: unknown; status?: unknown };
    const parts = [obj.code, obj.status, obj.message]
      .filter((v): v is string | number => typeof v === 'string' || typeof v === 'number')
      .map(String);
    if (parts.length > 0) return parts.join(' ');
  }
  return String(error || '');
}

export function isFirestoreUnavailableError(error: unknown): boolean {
  const lower = extractErrorText(error).toLowerCase();

  return (
    lower.includes("database '(default)' not found") ||
    lower.includes('database (default) does not exist') ||
    lower.includes('not-found') ||
    lower.includes('not_found') ||
    lower.includes('the client is offline') ||
    lower.includes('failed-precondition') ||
    lower.includes('failed_precondition') ||
    lower.includes('service unavailable') ||
    lower.includes('unavailable') ||
    lower.includes('network-request-failed')
  );
}

export function formatFirebaseAuthError(error: unknown, hostname = ''): string {
  const raw = extractErrorText(error);
  const lower = raw.toLowerCase();

  if (lower.includes('popup-closed-by-user') || lower.includes('cancelled-popup-request')) {
    return 'Google sign-in popup was closed before completing. Please try again or continue as Guest.';
  }

  if (lower.includes('popup-blocked')) {
    return 'Browser blocked the Google sign-in popup. Allow pop-ups for this site and try again.';
  }

  if (lower.includes('unauthorized-domain')) {
    return hostname
      ? `Domain "${hostname}" is not yet in Firebase Authorized Domains. Add it in Firebase Console > Authentication > Settings > Authorized domains, or continue as Guest using VEXORA AI.`
      : 'This domain is not authorized for Firebase OAuth popups yet. Add this host to Firebase Authorized Domains or continue as Guest.';
  }

  if (lower.includes('operation-not-allowed')) {
    return 'Google Sign-In provider is not enabled in Firebase Authentication yet. Enable Google provider in Firebase Console or continue as Guest.';
  }

  if (lower.includes('account-exists-with-different-credential')) {
    return 'An account already exists with this email using a different sign-in method.';
  }

  if (lower.includes('network-request-failed')) {
    return 'Network error while connecting to Google sign-in. Check your connection and retry.';
  }

  const cleaned = raw.replace(/^Firebase:\s*/i, '').trim();
  return cleaned || 'Unable to sign in with Google. Please try again or continue as Guest.';
}

export function getUserStorageKeys(uid: string): {
  conversations: string;
  memories: string;
  settings: string;
} {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '_') || 'default';
  return {
    conversations: `vexora_user_conversations_${safeUid}`,
    memories: `vexora_user_memories_${safeUid}`,
    settings: `vexora_user_settings_${safeUid}`,
  };
}

export function readStorageJson<T>(
  storage: Pick<Storage, 'getItem'> | undefined,
  key: string,
  fallback: T
): T {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeStorageJson(
  storage: Pick<Storage, 'setItem'> | undefined,
  key: string,
  value: unknown
): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues safely
  }
}
