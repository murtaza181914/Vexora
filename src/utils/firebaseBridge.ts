import type { User as FirebaseUser } from 'firebase/auth';

type FirebaseModule = typeof import('../firebase');

let firebasePromise: Promise<FirebaseModule> | null = null;

export function loadFirebaseModule(): Promise<FirebaseModule> {
  if (!firebasePromise) {
    firebasePromise = import('../firebase');
  }
  return firebasePromise;
}

export async function subscribeToFirebaseAuth(
  handler: (fbUser: FirebaseUser | null, fb: FirebaseModule) => void | Promise<void>
): Promise<() => void> {
  const [{ onIdTokenChanged }, fb] = await Promise.all([
    import('firebase/auth'),
    loadFirebaseModule(),
  ]);
  return onIdTokenChanged(fb.auth, (fbUser) => {
    void handler(fbUser, fb);
  });
}
