import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type {
  AppSettings,
  ChatMessage,
  Conversation,
  GroundingSource,
  MemoryItem,
  VexoraModelId,
} from './types/vexora';
import { DEFAULT_SETTINGS, deriveConversationTitle } from './utils/vexoraLogic';
import { isFirestoreUnavailableError } from './utils/syncStorage';

const app = initializeApp(firebaseConfig);
const databaseId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const db = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: Array<{
      providerId?: string | null;
      displayName?: string | null;
      email?: string | null;
      photoUrl?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreUnavailableError(error)) {
    throw error instanceof Error ? error : new Error(String(error));
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function probeFirestoreAvailability(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isFirestoreUnavailableError(error)) {
      return false;
    }
    return true;
  }
}

export function sanitizeDocId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'number') return ts;
  return Date.now();
}

export async function signInWithGooglePopup(): Promise<FirebaseUser> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserProfile(
  fbUser: FirebaseUser,
  fallbackSettings: AppSettings
): Promise<Partial<AppSettings> | null> {
  const uid = sanitizeDocId(fbUser.uid);
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        theme: data.theme === 'light' ? 'light' : 'dark',
        rgbEffects:
          data.rgbEffects === 'subtle' || data.rgbEffects === 'off' ? data.rgbEffects : 'full',
        preferredModel:
          data.preferredModel === 'swift' || data.preferredModel === 'titan'
            ? data.preferredModel
            : 'core',
        voiceName: typeof data.voiceName === 'string' ? data.voiceName : DEFAULT_SETTINGS.voiceName,
        speechSpeed:
          typeof data.speechSpeed === 'number' ? data.speechSpeed : DEFAULT_SETTINGS.speechSpeed,
        autoSpeak: Boolean(data.autoSpeak),
        language: typeof data.language === 'string' ? data.language : DEFAULT_SETTINGS.language,
        memoryEnabled: data.memoryEnabled !== false,
        ecoMode: data.ecoMode !== false,
        quickAnswerDefault: Boolean(data.quickAnswerDefault),
      };
    }

    const displayName = (fbUser.displayName || fbUser.email?.split('@')[0] || 'VEXORA User')
      .trim()
      .slice(0, 120);
    const email = (fbUser.email || 'user@vexora.ai').trim().slice(0, 200);

    await setDoc(ref, {
      uid,
      displayName,
      email,
      theme: fallbackSettings.theme,
      rgbEffects: fallbackSettings.rgbEffects,
      preferredModel: fallbackSettings.preferredModel,
      voiceName: fallbackSettings.voiceName.slice(0, 100),
      speechSpeed: Math.min(2, Math.max(0.5, fallbackSettings.speechSpeed)),
      autoSpeak: Boolean(fallbackSettings.autoSpeak),
      language: fallbackSettings.language.slice(0, 60),
      memoryEnabled: Boolean(fallbackSettings.memoryEnabled),
      ecoMode: Boolean(fallbackSettings.ecoMode),
      quickAnswerDefault: Boolean(fallbackSettings.quickAnswerDefault),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserSettingsToFirestore(
  fbUser: FirebaseUser,
  settings: AppSettings
): Promise<void> {
  const uid = sanitizeDocId(fbUser.uid);
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  try {
    const displayName = (fbUser.displayName || fbUser.email?.split('@')[0] || 'VEXORA User')
      .trim()
      .slice(0, 120);
    const email = (fbUser.email || 'user@vexora.ai').trim().slice(0, 200);

    await setDoc(
      ref,
      {
        uid,
        displayName,
        email,
        theme: settings.theme,
        rgbEffects: settings.rgbEffects,
        preferredModel: settings.preferredModel,
        voiceName: settings.voiceName.slice(0, 100),
        speechSpeed: Math.min(2, Math.max(0.5, settings.speechSpeed)),
        autoSpeak: Boolean(settings.autoSpeak),
        language: settings.language.slice(0, 60),
        memoryEnabled: Boolean(settings.memoryEnabled),
        ecoMode: Boolean(settings.ecoMode),
        quickAnswerDefault: Boolean(settings.quickAnswerDefault),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadUserConversations(uidRaw: string): Promise<Conversation[]> {
  const uid = sanitizeDocId(uidRaw);
  const path = `users/${uid}/conversations`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations'),
      where('ownerId', '==', uid),
      limit(40)
    );
    const snap = await getDocs(q);
    const items: Conversation[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: typeof data.title === 'string' ? data.title : 'Conversation',
        modelId:
          data.modelId === 'swift' || data.modelId === 'titan' ? data.modelId : 'core',
        messages: [],
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
        messagesLoaded: false,
      };
    });
    return items.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadConversationMessages(
  uidRaw: string,
  convIdRaw: string
): Promise<ChatMessage[]> {
  const uid = sanitizeDocId(uidRaw);
  const convId = sanitizeDocId(convIdRaw);
  const path = `users/${uid}/conversations/${convId}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversations', convId, 'messages'),
      where('ownerId', '==', uid),
      where('conversationId', '==', convId),
      limit(100)
    );
    const snap = await getDocs(q);
    const msgs: ChatMessage[] = snap.docs.map((d) => {
      const data = d.data();
      const sourceTitles = Array.isArray(data.sourceTitles) ? data.sourceTitles : [];
      const sourceUris = Array.isArray(data.sourceUris) ? data.sourceUris : [];
      const sources: GroundingSource[] = sourceUris
        .map((uri: unknown, idx: number) =>
          typeof uri === 'string'
            ? {
                uri,
                title: typeof sourceTitles[idx] === 'string' ? sourceTitles[idx] : uri,
              }
            : null
        )
        .filter((s: GroundingSource | null): s is GroundingSource => Boolean(s));

      return {
        id: d.id,
        role: data.role === 'assistant' ? 'assistant' : 'user',
        content: typeof data.content === 'string' ? data.content : '',
        createdAt: toMillis(data.createdAt),
        modelId:
          data.modelId === 'swift' || data.modelId === 'titan' || data.modelId === 'core'
            ? (data.modelId as VexoraModelId)
            : undefined,
        usedWebSearch: Boolean(data.usedWebSearch),
        quickAnswerMode: Boolean(data.quickAnswerMode),
        isError: Boolean(data.isError),
        sources: sources.length > 0 ? sources : undefined,
      };
    });
    return msgs.sort((a, b) => a.createdAt - b.createdAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function syncConversationTurnToFirestore(params: {
  uid: string;
  conversationId: string;
  title: string;
  modelId: VexoraModelId;
  messageCount: number;
  lastMessagePreview: string;
  messagesToWrite: ChatMessage[];
  replacedMessageIds?: string[];
}): Promise<void> {
  const uid = sanitizeDocId(params.uid);
  const convId = sanitizeDocId(params.conversationId);
  const convPath = `users/${uid}/conversations/${convId}`;
  const convRef = doc(db, 'users', uid, 'conversations', convId);

  try {
    const existingConv = await getDoc(convRef);
    const safeTitle = (params.title || deriveConversationTitle(params.lastMessagePreview)).slice(
      0,
      120
    );
    const safePreview = params.lastMessagePreview.replace(/\s+/g, ' ').trim().slice(0, 300);

    if (!existingConv.exists()) {
      await setDoc(convRef, {
        ownerId: uid,
        title: safeTitle || 'New Conversation',
        modelId: params.modelId,
        messageCount: Math.min(500, Math.max(0, params.messageCount)),
        lastMessagePreview: safePreview,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(convRef, {
        title: safeTitle || 'New Conversation',
        modelId: params.modelId,
        messageCount: Math.min(500, Math.max(0, params.messageCount)),
        lastMessagePreview: safePreview,
        updatedAt: serverTimestamp(),
      });
    }

    const batch = writeBatch(db);
    if (params.replacedMessageIds && params.replacedMessageIds.length > 0) {
      for (const oldId of params.replacedMessageIds) {
        const msgId = sanitizeDocId(oldId);
        batch.delete(doc(db, 'users', uid, 'conversations', convId, 'messages', msgId));
      }
    }

    for (const msg of params.messagesToWrite) {
      const msgId = sanitizeDocId(msg.id);
      const msgRef = doc(db, 'users', uid, 'conversations', convId, 'messages', msgId);
      const attachmentNames = (msg.attachments || [])
        .map((a) => a.name.slice(0, 120))
        .slice(0, 5);
      const sourceTitles = (msg.sources || []).map((s) => s.title.slice(0, 200)).slice(0, 10);
      const sourceUris = (msg.sources || []).map((s) => s.uri.slice(0, 500)).slice(0, 10);

      const payload: Record<string, unknown> = {
        ownerId: uid,
        conversationId: convId,
        role: msg.role,
        content: msg.content.slice(0, 100000),
        createdAt: serverTimestamp(),
      };
      if (msg.modelId) payload.modelId = msg.modelId;
      if (typeof msg.usedWebSearch === 'boolean') payload.usedWebSearch = msg.usedWebSearch;
      if (typeof msg.quickAnswerMode === 'boolean') payload.quickAnswerMode = msg.quickAnswerMode;
      if (typeof msg.isError === 'boolean') payload.isError = msg.isError;
      if (attachmentNames.length > 0) payload.attachmentNames = attachmentNames;
      if (sourceTitles.length > 0) payload.sourceTitles = sourceTitles;
      if (sourceUris.length > 0) payload.sourceUris = sourceUris;

      batch.set(msgRef, payload);
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, convPath);
  }
}

export async function deleteConversationFromFirestore(
  uidRaw: string,
  convIdRaw: string
): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const convId = sanitizeDocId(convIdRaw);
  const convPath = `users/${uid}/conversations/${convId}`;
  try {
    const msgsQuery = query(
      collection(db, 'users', uid, 'conversations', convId, 'messages'),
      where('ownerId', '==', uid),
      where('conversationId', '==', convId),
      limit(200)
    );
    const msgsSnap = await getDocs(msgsQuery);
    const batch = writeBatch(db);
    msgsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', uid, 'conversations', convId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, convPath);
  }
}

export async function clearAllUserConversationsFromFirestore(uidRaw: string): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const path = `users/${uid}/conversations`;
  try {
    const convsSnap = await getDocs(
      query(collection(db, 'users', uid, 'conversations'), where('ownerId', '==', uid), limit(50))
    );
    for (const cDoc of convsSnap.docs) {
      await deleteConversationFromFirestore(uid, cDoc.id);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadUserMemories(uidRaw: string): Promise<MemoryItem[]> {
  const uid = sanitizeDocId(uidRaw);
  const path = `users/${uid}/memories`;
  try {
    const q = query(
      collection(db, 'users', uid, 'memories'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          content: typeof data.content === 'string' ? data.content : '',
          createdAt: toMillis(data.createdAt),
        };
      })
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addUserMemoryToFirestore(
  uidRaw: string,
  memIdRaw: string,
  content: string
): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const memId = sanitizeDocId(memIdRaw);
  const path = `users/${uid}/memories/${memId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'memories', memId), {
      ownerId: uid,
      content: content.trim().slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteUserMemoryFromFirestore(
  uidRaw: string,
  memIdRaw: string
): Promise<void> {
  const uid = sanitizeDocId(uidRaw);
  const memId = sanitizeDocId(memIdRaw);
  const path = `users/${uid}/memories/${memId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', memId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
