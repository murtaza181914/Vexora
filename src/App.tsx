import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import type {
  AIState,
  AppSettings,
  AuthUser,
  ChatAttachment,
  ChatMessage,
  Conversation,
  GroundingSource,
  MediaUploadStage,
  MemoryItem,
  PolicyConsentRecord,
  SecurityLegalTab,
  SidebarSection,
  VexoraModelId,
  VideoQuickAction,
} from './types/vexora';
import {
  DEFAULT_SETTINGS,
  deriveConversationTitle,
  detectChatGroundingIntent,
  detectRealTimeChatIntent,
  ECO_HISTORY_WINDOW,
  estimateChatTokens,
  formatConversationMarkdown,
  resolveAllowedModel,
  trimConversationHistory,
} from './utils/vexoraLogic';
import {
  processFilesToAttachments,
  revokeAttachmentsPreviewUrls,
  revokePreviewUrl,
  sanitizeConversationsForStorage,
} from './utils/mediaAttachments';
import {
  computeNextSpacingCooldown,
  computeRateLimitBackoff,
  getCooldownRemainingSeconds,
} from './utils/quotaGuard';
import { loadFirebaseModule, subscribeToFirebaseAuth } from './utils/firebaseBridge';
import {
  getUserStorageKeys,
  isFirestoreUnavailableError,
  readStorageJson,
  writeStorageJson,
  type WorkspaceStorageMode,
} from './utils/syncStorage';
import { useOnlineStatus, usePWAInstall, usePWAUpdate } from './hooks/usePWAInstall';
import { useTTS } from './hooks/useTTS';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { HomeHero } from './components/HomeHero';
import { ChatComposer } from './components/ChatComposer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmActionModal, type PendingWorkspaceAction } from './components/ConfirmActionModal';
import {
  readPolicyConsent,
  savePolicyConsent,
  wipeLocalDeviceData,
} from './utils/securityPolicy';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await importer();
    } catch {
      await new Promise((r) => setTimeout(r, 350));
      return importer();
    }
  });
}

const AuthGateModal = lazyWithRetry(() =>
  import('./components/AuthGateModal').then((m) => ({ default: m.AuthGateModal }))
);
const MessageList = lazyWithRetry(() =>
  import('./components/MessageList').then((m) => ({ default: m.MessageList }))
);

const AIToolsDashboard = lazyWithRetry(() =>
  import('./components/AIToolsDashboard').then((m) => ({ default: m.AIToolsDashboard }))
);
const ComingSoonStudio = lazyWithRetry(() =>
  import('./components/ComingSoonStudio').then((m) => ({ default: m.ComingSoonStudio }))
);
const CodeAssistantView = lazyWithRetry(() =>
  import('./components/CodeAssistantView').then((m) => ({ default: m.CodeAssistantView }))
);
const DocumentAnalysisView = lazyWithRetry(() =>
  import('./components/DocumentAnalysisView').then((m) => ({ default: m.DocumentAnalysisView }))
);
const LiveVoiceOverlay = lazyWithRetry(() =>
  import('./components/LiveVoiceOverlay').then((m) => ({ default: m.LiveVoiceOverlay }))
);
const SettingsView = lazyWithRetry(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const PWAInstallModal = lazyWithRetry(() =>
  import('./components/PWAInstallModal').then((m) => ({ default: m.PWAInstallModal }))
);
const GoogleEcosystemDashboard = lazyWithRetry(() =>
  import('./components/GoogleEcosystemDashboard').then((m) => ({
    default: m.GoogleEcosystemDashboard,
  }))
);
const TranslatorCaptionsStudio = lazyWithRetry(() =>
  import('./components/TranslatorCaptionsStudio').then((m) => ({
    default: m.TranslatorCaptionsStudio,
  }))
);
const GeminiFreeStudio = lazyWithRetry(() =>
  import('./components/GeminiFreeStudio').then((m) => ({ default: m.GeminiFreeStudio }))
);
const CameraCaptureModal = lazyWithRetry(() =>
  import('./components/CameraCaptureModal').then((m) => ({ default: m.CameraCaptureModal }))
);
const SecurityLegalCenter = lazyWithRetry(() =>
  import('./components/SecurityLegalCenter').then((m) => ({ default: m.SecurityLegalCenter }))
);
const LiveWebHub = lazyWithRetry(() =>
  import('./components/LiveWebHub').then((m) => ({ default: m.LiveWebHub }))
);

const StudioLoader: React.FC = () => (
  <div className="max-w-4xl mx-auto p-6 space-y-4 animate-pulse">
    <div className="h-8 w-56 rounded-xl bg-slate-200 dark:bg-slate-800/80" />
    <div className="h-32 w-full rounded-2xl bg-slate-200/70 dark:bg-slate-800/50" />
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/50" />
      <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/50" />
    </div>
  </div>
);

const STORAGE_KEYS = {
  guestAccepted: 'vexora_guest_entered',
  guestConversations: 'vexora_guest_conversations',
  guestMemories: 'vexora_guest_memories',
  settings: 'vexora_settings',
  lastUser: 'vexora_last_user',
};

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const initialCachedUser = useMemo(
    () => readJsonStorage<AuthUser | null>(STORAGE_KEYS.lastUser, null),
    []
  );
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(initialCachedUser);
  const [authChecked, setAuthChecked] = useState(false);
  const [storageMode, setStorageMode] = useState<WorkspaceStorageMode>('checking');
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...readJsonStorage<Partial<AppSettings>>(STORAGE_KEYS.settings, {}),
  }));

  const [conversations, setConversations] = useState<Conversation[]>(() => {
    if (initialCachedUser) {
      return readStorageJson<Conversation[]>(
        localStorage,
        getUserStorageKeys(initialCachedUser.id).conversations,
        []
      );
    }
    return readJsonStorage<Conversation[]>(STORAGE_KEYS.guestConversations, []);
  });
  const [memories, setMemories] = useState<MemoryItem[]>(() => {
    if (initialCachedUser) {
      return readStorageJson<MemoryItem[]>(
        localStorage,
        getUserStorageKeys(initialCachedUser.id).memories,
        []
      );
    }
    return readJsonStorage<MemoryItem[]>(STORAGE_KEYS.guestMemories, []);
  });

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<SidebarSection>('chat');
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [selectedModel, setSelectedModel] = useState<VexoraModelId>(() =>
    resolveAllowedModel(settings.preferredModel, Boolean(initialCachedUser))
  );
  const [quickAnswer, setQuickAnswer] = useState(settings.quickAnswerDefault);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isDictating, setIsDictating] = useState(false);

  const [voiceOverlayOpen, setVoiceOverlayOpen] = useState(false);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadStage, setUploadStage] = useState<MediaUploadStage>('idle');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [rateLimitBanner, setRateLimitBanner] = useState<string | null>(null);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [securityTab, setSecurityTab] = useState<SecurityLegalTab>('security');
  const [policyConsent, setPolicyConsent] = useState<PolicyConsentRecord>(() => readPolicyConsent());
  const [pendingWipeAction, setPendingWipeAction] = useState<PendingWorkspaceAction | null>(null);
  const [wipeBusy, setWipeBusy] = useState(false);
  const [wipeNotice, setWipeNotice] = useState<string | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const syncTimeoutRef = useRef<number | null>(null);
  const hydratedUidRef = useRef<string | null>(null);
  const lastSavedSettingsJsonRef = useRef<string>('');
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const cachedLocationRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const lastFailedFilesRef = useRef<File[]>([]);
  const inFlightRef = useRef(false);
  const rateLimitCountRef = useRef(0);
  const previewCleanupStateRef = useRef<{
    attachments: ChatAttachment[];
    conversations: Conversation[];
  }>({ attachments: [], conversations: [] });
  previewCleanupStateRef.current = { attachments, conversations };

  useEffect(() => {
    return () => {
      revokeAttachmentsPreviewUrls(previewCleanupStateRef.current.attachments);
      previewCleanupStateRef.current.conversations.forEach((c) =>
        c.messages.forEach((m) => revokeAttachmentsPreviewUrls(m.attachments))
      );
    };
  }, []);

  const isOnline = useOnlineStatus();
  const { canNativeInstall, isInstalled, isIOS, install } = usePWAInstall();
  const { updateAvailable, updateStatus, updatePromptEpoch, checkForUpdate, applyUpdate } =
    usePWAUpdate();
  const [updateNoticeDismissed, setUpdateNoticeDismissed] = useState(false);
  const tts = useTTS(settings.voiceName, settings.speechSpeed);

  useEffect(() => {
    if (updateAvailable) {
      setUpdateNoticeDismissed(false);
    }
  }, [updateAvailable, updatePromptEpoch]);

  // Live 1s countdown while RPM guard or 429 cooldown is active
  useEffect(() => {
    const initial = getCooldownRemainingSeconds(cooldownUntil);
    setCooldownSeconds(initial);
    if (initial <= 0) return;

    const id = window.setInterval(() => {
      const rem = getCooldownRemainingSeconds(cooldownUntil);
      setCooldownSeconds(rem);
      if (rem <= 0) {
        window.clearInterval(id);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);

  // Sync HTML .dark class with settings.theme
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
  }, [settings]);

  // Listen for Google Maps Platform Demo Key quota exhaustion events (Case A requirement)
  useEffect(() => {
    const handleQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  // Enforce model gate when auth status changes
  useEffect(() => {
    setSelectedModel((prev) => resolveAllowedModel(prev, Boolean(user)));
    setSettings((prev) => {
      const resolved = resolveAllowedModel(prev.preferredModel, Boolean(user));
      return resolved === prev.preferredModel ? prev : { ...prev, preferredModel: resolved };
    });
  }, [user]);

  // Defer Firebase Auth & Cloud Firestore hydration until after first paint so startup is instant
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    let timerId: number | null = null;

    const initFirebaseSync = () => {
      void subscribeToFirebaseAuth(async (fbUser, fb) => {
        if (!active) return;

        if (!fbUser) {
          const hadSignedInState = hydratedUidRef.current !== null || initialCachedUser !== null;
          hydratedUidRef.current = null;
          localStorage.removeItem(STORAGE_KEYS.lastUser);
          setFirebaseUser(null);
          setAuthToken(null);
          setUser(null);
          setStorageMode('local-fallback');
          if (hadSignedInState) {
            setConversations(readJsonStorage<Conversation[]>(STORAGE_KEYS.guestConversations, []));
            setMemories(readJsonStorage<MemoryItem[]>(STORAGE_KEYS.guestMemories, []));
          }
          setAuthChecked(true);
          return;
        }

        setFirebaseUser(fbUser);
        const token = await fbUser.getIdToken().catch(() => null);
        if (!active) return;
        setAuthToken(token);

        const authedUser: AuthUser = {
          id: fbUser.uid,
          email: fbUser.email || '',
          name: fbUser.displayName || fbUser.email?.split('@')[0] || 'VEXORA User',
          createdAt: Date.now(),
        };
        setUser(authedUser);
        writeStorageJson(localStorage, STORAGE_KEYS.lastUser, authedUser);
        setAuthModalOpen(false);
        localStorage.removeItem(STORAGE_KEYS.guestAccepted);

        if (hydratedUidRef.current !== fbUser.uid) {
          hydratedUidRef.current = fbUser.uid;
          const userKeys = getUserStorageKeys(fbUser.uid);

          const hydrateFromLocalFallback = () => {
            const localUserSettings = readStorageJson<Partial<AppSettings>>(
              localStorage,
              userKeys.settings,
              {}
            );
            const mergedLocal = { ...settingsRef.current, ...localUserSettings };
            lastSavedSettingsJsonRef.current = JSON.stringify(mergedLocal);
            setSettings(mergedLocal);
            setSelectedModel(resolveAllowedModel(mergedLocal.preferredModel, true));
            setQuickAnswer(mergedLocal.quickAnswerDefault);
            setConversations(
              readStorageJson<Conversation[]>(localStorage, userKeys.conversations, [])
            );
            setMemories(readStorageJson<MemoryItem[]>(localStorage, userKeys.memories, []));
            setActiveConversationId(null);
            setStorageMode('local-fallback');
          };

          try {
            const firestoreAvailable = await fb.probeFirestoreAvailability();
            if (!active) return;
            if (!firestoreAvailable) {
              hydrateFromLocalFallback();
              setAuthChecked(true);
              return;
            }

            const remoteSettings = await fb.ensureUserProfile(fbUser, settingsRef.current);
            if (!active) return;
            if (remoteSettings) {
              const merged = { ...settingsRef.current, ...remoteSettings };
              lastSavedSettingsJsonRef.current = JSON.stringify(merged);
              setSettings(merged);
              setSelectedModel(resolveAllowedModel(merged.preferredModel, true));
              setQuickAnswer(merged.quickAnswerDefault);
            } else {
              lastSavedSettingsJsonRef.current = JSON.stringify(settingsRef.current);
            }

            const [remoteConvs, remoteMemories] = await Promise.all([
              fb.loadUserConversations(fbUser.uid),
              fb.loadUserMemories(fbUser.uid),
            ]);
            if (!active) return;
            setConversations(remoteConvs);
            setMemories(remoteMemories);
            setActiveConversationId(null);
            setStorageMode('cloud');
          } catch {
            if (active) {
              hydrateFromLocalFallback();
            }
          }
        }
        if (active) setAuthChecked(true);
      })
        .then((unsub) => {
          if (!active) {
            unsub();
          } else {
            unsubscribe = unsub;
          }
        })
        .catch(() => {
          if (active) setAuthChecked(true);
        });
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    if (typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(initFirebaseSync, { timeout: 600 });
    } else {
      timerId = window.setTimeout(initFirebaseSync, 60);
    }

    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
      unsubscribe?.();
    };
  }, [initialCachedUser]);

  // Persist workspace data: Cloud Firestore when provisioned, or user-scoped localStorage fallback
  useEffect(() => {
    const safeConversations = sanitizeConversationsForStorage(conversations);
    if (!authChecked) {
      if (!initialCachedUser) {
        writeStorageJson(localStorage, STORAGE_KEYS.guestConversations, safeConversations);
        writeStorageJson(localStorage, STORAGE_KEYS.guestMemories, memories);
      }
      return;
    }
    if (!firebaseUser) {
      writeStorageJson(localStorage, STORAGE_KEYS.guestConversations, safeConversations);
      writeStorageJson(localStorage, STORAGE_KEYS.guestMemories, memories);
      return;
    }

    if (hydratedUidRef.current !== firebaseUser.uid) return;
    const userKeys = getUserStorageKeys(firebaseUser.uid);

    if (storageMode === 'local-fallback') {
      writeStorageJson(localStorage, userKeys.conversations, safeConversations);
      writeStorageJson(localStorage, userKeys.memories, memories);
      writeStorageJson(localStorage, userKeys.settings, settings);
      return;
    }

    if (storageMode !== 'cloud') return;
    const serialized = JSON.stringify(settings);
    if (serialized === lastSavedSettingsJsonRef.current) return;

    if (syncTimeoutRef.current) window.clearTimeout(syncTimeoutRef.current);
    syncTimeoutRef.current = window.setTimeout(() => {
      lastSavedSettingsJsonRef.current = serialized;
      void loadFirebaseModule()
        .then((fb) => fb.saveUserSettingsToFirestore(firebaseUser, settings))
        .catch((err) => {
          if (isFirestoreUnavailableError(err)) {
            setStorageMode('local-fallback');
            writeStorageJson(localStorage, userKeys.settings, settings);
          }
        });
    }, 1200);

    return () => {
      if (syncTimeoutRef.current) window.clearTimeout(syncTimeoutRef.current);
    };
  }, [authChecked, conversations, firebaseUser, initialCachedUser, memories, settings, storageMode]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId]
  );

  // Auto-scroll chat container smoothly on new messages/streaming
  useEffect(() => {
    const el = chatScrollRef.current;
    if (el && activeConversation) {
      el.scrollTop = el.scrollHeight;
    }
  }, [activeConversation?.messages, isGenerating]);

  const aiState: AIState = isGenerating
    ? 'thinking'
    : tts.status === 'playing' || tts.status === 'loading'
      ? 'speaking'
      : isDictating
        ? 'listening'
        : activeSection === 'image-gen'
          ? 'generating'
          : 'idle';

  const handleAuthSuccess = () => {
    localStorage.removeItem(STORAGE_KEYS.guestAccepted);
    setAuthModalOpen(false);
  };

  const handleContinueAsGuest = () => {
    localStorage.setItem(STORAGE_KEYS.guestAccepted, '1');
    setAuthModalOpen(false);
    setSelectedModel('core');
  };

  const handleSignOut = () => {
    localStorage.removeItem(STORAGE_KEYS.guestAccepted);
    localStorage.removeItem(STORAGE_KEYS.lastUser);
    setUser(null);
    setActiveConversationId(null);
    setSelectedModel('core');
    void loadFirebaseModule().then((fb) => fb.signOutFirebase());
  };

  const handleClearAttachments = useCallback(() => {
    setAttachments((prev) => {
      revokeAttachmentsPreviewUrls(prev);
      return [];
    });
    lastFailedFilesRef.current = [];
    setMediaError(null);
    setUploadStage('idle');
  }, []);

  const handleRemoveAttachment = useCallback((id: string) => {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target) revokePreviewUrl(target.previewUrl);
      return prev.filter((a) => a.id !== id);
    });
  }, []);

  const handleAddAttachments = async (files: FileList | File[]) => {
    const picked = Array.from(files);
    if (picked.length === 0) return;
    lastFailedFilesRef.current = picked;
    setUploadingMedia(true);
    setUploadStage('validating');
    setMediaError(null);
    try {
      const { attachments: next, errors } = await processFilesToAttachments(
        picked,
        5,
        (stage) => setUploadStage(stage)
      );
      if (next.length > 0) {
        setAttachments((prev) => [...prev, ...next]);
      }
      if (errors.length > 0) {
        setMediaError(errors.join(' '));
        setUploadStage(next.length > 0 ? 'ready' : 'failed');
      } else {
        lastFailedFilesRef.current = [];
        setUploadStage('ready');
      }
    } catch (err) {
      setUploadStage('failed');
      setMediaError(err instanceof Error ? err.message : 'Unable to attach the selected file.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const streamAssistantReply = useCallback(
    async (
      convId: string,
      convTitle: string,
      historyMessages: ChatMessage[],
      assistantMsgId: string,
      modelToUse: VexoraModelId,
      useQuickAnswer: boolean,
      messagesToPersistOnFinish: ChatMessage[],
      replacedMessageIds?: string[],
      maxOutputTokensOverride?: number
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      inFlightRef.current = true;
      setIsGenerating(true);
      setCooldownUntil(computeNextSpacingCooldown());
      setRateLimitBanner(null);

      let accumulated = '';
      let sources: GroundingSource[] = [];
      let usedLiveData = false;
      let endedWithError = false;

      const payloadHistory = settings.ecoMode
        ? trimConversationHistory(historyMessages, ECO_HISTORY_WINDOW).messages
        : historyMessages;

      const latestPrompt =
        [...payloadHistory].reverse().find((m) => m.role === 'user')?.content || '';
      const autoIntent = detectChatGroundingIntent(latestPrompt, false);
      const rtIntent = detectRealTimeChatIntent(latestPrompt, false);
      let userLocation = cachedLocationRef.current;
      if (
        (autoIntent.useGoogleMaps || (rtIntent.needsWeather && !rtIntent.weatherCity)) &&
        !userLocation &&
        navigator.geolocation
      ) {
        userLocation = await new Promise<{ latitude: number; longitude: number } | null>(
          (resolve) => {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                const coords = {
                  latitude: pos.coords.latitude,
                  longitude: pos.coords.longitude,
                };
                cachedLocationRef.current = coords;
                resolve(coords);
              },
              () => resolve(null),
              { timeout: 3500 }
            );
          }
        );
      }

      try {
        const freshToken = firebaseUser ? await firebaseUser.getIdToken() : authToken;
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(freshToken ? { Authorization: `Bearer ${freshToken}` } : {}),
          },
          body: JSON.stringify({
            modelId: modelToUse,
            messages: payloadHistory.map((m) => ({
              role: m.role,
              content: m.content,
              attachments: m.attachments,
            })),
            liveData: true,
            quickAnswer: useQuickAnswer,
            ecoMode: settings.ecoMode,
            ...(typeof maxOutputTokensOverride === 'number'
              ? { maxOutputTokens: maxOutputTokensOverride }
              : {}),
            language: settings.language,
            memoryEnabled: settings.memoryEnabled,
            memories,
            userLocation,
            clientTimeZone: (() => {
              try {
                return Intl.DateTimeFormat().resolvedOptions().timeZone;
              } catch {
                return undefined;
              }
            })(),
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          if (res.status === 429) {
            const snap = computeRateLimitBackoff(rateLimitCountRef.current);
            rateLimitCountRef.current = snap.consecutiveRateLimits;
            setCooldownUntil(snap.cooldownUntil);
            setRateLimitBanner(snap.reason);
          }
          throw new Error(errJson.error || `Request failed (${res.status})`);
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error('Streaming response unavailable.');
        const decoder = new TextDecoder();
        let buffer = '';
        let currentEvent = 'chunk';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (line.startsWith('event:')) {
              currentEvent = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              const payload = JSON.parse(line.slice(5).trim()) as {
                text?: string;
                sources?: GroundingSource[];
                usedLiveData?: boolean;
                error?: string;
                status?: number;
              };
              if (currentEvent === 'meta' && payload.usedLiveData) {
                usedLiveData = true;
                setConversations((prev) =>
                  prev.map((c) =>
                    c.id === convId
                      ? {
                          ...c,
                          messages: c.messages.map((m) =>
                            m.id === assistantMsgId ? { ...m, usedLiveData: true } : m
                          ),
                        }
                      : c
                  )
                );
              } else if (currentEvent === 'chunk' && payload.text) {
                accumulated += payload.text;
                setConversations((prev) =>
                  prev.map((c) =>
                    c.id === convId
                      ? {
                          ...c,
                          updatedAt: Date.now(),
                          messages: c.messages.map((m) =>
                            m.id === assistantMsgId ? { ...m, content: accumulated } : m
                          ),
                        }
                      : c
                  )
                );
              } else if (currentEvent === 'sources' && payload.sources) {
                sources = payload.sources;
                setConversations((prev) =>
                  prev.map((c) =>
                    c.id === convId
                      ? {
                          ...c,
                          messages: c.messages.map((m) =>
                            m.id === assistantMsgId ? { ...m, sources } : m
                          ),
                        }
                      : c
                  )
                );
              } else if (currentEvent === 'error' && payload.error) {
                if (payload.status === 429 || /rate limit|RESOURCE_EXHAUSTED/i.test(payload.error)) {
                  const snap = computeRateLimitBackoff(rateLimitCountRef.current);
                  rateLimitCountRef.current = snap.consecutiveRateLimits;
                  setCooldownUntil(snap.cooldownUntil);
                  setRateLimitBanner(snap.reason);
                }
                throw new Error(payload.error);
              }
            }
          }
        }

        rateLimitCountRef.current = 0;

        if (settings.autoSpeak && accumulated.trim()) {
          void tts.speak(accumulated, assistantMsgId);
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        endedWithError = !accumulated;
        const msg = err instanceof Error ? err.message : 'Unable to complete response.';
        accumulated = accumulated || msg;
        setConversations((prev) =>
          prev.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? { ...m, content: accumulated, isError: endedWithError }
                      : m
                  ),
                }
              : c
          )
        );
      } finally {
        inFlightRef.current = false;
        setIsGenerating(false);
        if (firebaseUser && storageMode === 'cloud' && accumulated) {
          const finalAssistantMsg: ChatMessage = {
            id: assistantMsgId,
            role: 'assistant',
            content: accumulated,
            createdAt: Date.now(),
            modelId: modelToUse,
            quickAnswerMode: useQuickAnswer,
            isError: endedWithError,
            usedLiveData: usedLiveData || undefined,
            sources: sources.length > 0 ? sources : undefined,
          };
          const toWrite = [...messagesToPersistOnFinish, finalAssistantMsg];
          void loadFirebaseModule()
            .then((fb) =>
              fb.syncConversationTurnToFirestore({
                uid: firebaseUser.uid,
                conversationId: convId,
                title: convTitle,
                modelId: modelToUse,
                messageCount: historyMessages.length + 1,
                lastMessagePreview: accumulated,
                messagesToWrite: toWrite,
                replacedMessageIds,
              })
            )
            .catch((fsErr) => {
              if (isFirestoreUnavailableError(fsErr)) {
                setStorageMode('local-fallback');
              }
            });
        }
      }
    },
    [
      authToken,
      firebaseUser,
      memories,
      settings.autoSpeak,
      settings.ecoMode,
      settings.language,
      settings.memoryEnabled,
      storageMode,
      tts,
    ]
  );

  const handleSendMessage = useCallback(
    (
      overrideText?: string,
      overrideQuickAnswer?: boolean,
      overrideAttachments?: ChatAttachment[],
      maxOutputTokensOverride?: number
    ) => {
      const remCooldown = getCooldownRemainingSeconds(cooldownUntil);
      if (inFlightRef.current || remCooldown > 0) {
        if (remCooldown > 0) {
          setRateLimitBanner(`RPM guard active — please wait ${remCooldown}s before sending.`);
        }
        return;
      }

      const text = (overrideText ?? input).trim();
      const attached =
        overrideAttachments ?? (overrideText ? [] : attachments);
      if (!text && attached.length === 0) return;

      const modelToUse = resolveAllowedModel(selectedModel, Boolean(user));
      const useQuick = overrideQuickAnswer ?? quickAnswer;

      const userMsg: ChatMessage = {
        id: `msg_u_${Date.now()}`,
        role: 'user',
        content: text || 'Analyze attached files.',
        createdAt: Date.now(),
        attachments: attached.length > 0 ? attached : undefined,
      };
      const assistantMsgId = `msg_a_${Date.now() + 1}`;
      const assistantPlaceholder: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        content: '',
        createdAt: Date.now() + 1,
        modelId: modelToUse,
        quickAnswerMode: useQuick,
      };

      let targetConvId = activeConversationId;
      let convTitle = deriveConversationTitle(userMsg.content);
      let updatedHistory: ChatMessage[] = [];

      if (!targetConvId || activeSection !== 'chat') {
        targetConvId = `conv_${Date.now()}`;
        updatedHistory = [userMsg];
        const newConv: Conversation = {
          id: targetConvId,
          title: convTitle,
          messages: [userMsg, assistantPlaceholder],
          modelId: modelToUse,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messagesLoaded: true,
        };
        setConversations((prev) => [newConv, ...prev]);
        setActiveConversationId(targetConvId);
        setActiveSection('chat');
      } else {
        const existing = conversations.find((c) => c.id === targetConvId);
        const prevMsgs = existing ? existing.messages : [];
        convTitle =
          existing && existing.messages.length > 0
            ? existing.title
            : deriveConversationTitle(userMsg.content);
        updatedHistory = [...prevMsgs, userMsg];
        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  title: convTitle,
                  modelId: modelToUse,
                  updatedAt: Date.now(),
                  messagesLoaded: true,
                  messages: [...c.messages, userMsg, assistantPlaceholder],
                }
              : c
          )
        );
      }

      if (!overrideText || overrideAttachments) {
        setInput('');
        setAttachments([]);
        setUploadStage('idle');
      }

      void streamAssistantReply(
        targetConvId,
        convTitle,
        updatedHistory,
        assistantMsgId,
        modelToUse,
        useQuick,
        [userMsg],
        undefined,
        maxOutputTokensOverride
      );
    },
    [
      activeConversationId,
      activeSection,
      attachments,
      conversations,
      cooldownUntil,
      input,
      quickAnswer,
      selectedModel,
      streamAssistantReply,
      user,
    ]
  );

  const handleRunVideoQuickAction = useCallback(
    (action: VideoQuickAction) => {
      if (attachments.length === 0 || uploadingMedia) return;
      handleSendMessage(action.prompt, true, attachments, action.maxOutputTokens);
    },
    [attachments, handleSendMessage, uploadingMedia]
  );

  const tokenEstimate = useMemo(
    () =>
      estimateChatTokens({
        history: activeConversation?.messages || [],
        draftInput: input,
        draftAttachments: attachments,
        modelId: selectedModel,
        ecoMode: settings.ecoMode,
        quickAnswer,
      }),
    [
      activeConversation?.messages,
      attachments,
      input,
      quickAnswer,
      selectedModel,
      settings.ecoMode,
    ]
  );

  const handleRegenerate = (assistantMsgId: string) => {
    const remCooldown = getCooldownRemainingSeconds(cooldownUntil);
    if (!activeConversation || isGenerating || inFlightRef.current || remCooldown > 0) return;
    const idx = activeConversation.messages.findIndex((m) => m.id === assistantMsgId);
    if (idx <= 0) return;

    const historyBefore = activeConversation.messages.slice(0, idx);
    const removedIds = activeConversation.messages.slice(idx).map((m) => m.id);
    const modelToUse = resolveAllowedModel(selectedModel, Boolean(user));
    const newAssistantId = `msg_a_${Date.now()}`;
    const placeholder: ChatMessage = {
      id: newAssistantId,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      modelId: modelToUse,
      quickAnswerMode: quickAnswer,
    };

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? { ...c, messages: [...historyBefore, placeholder], updatedAt: Date.now() }
          : c
      )
    );

    void streamAssistantReply(
      activeConversation.id,
      activeConversation.title,
      historyBefore,
      newAssistantId,
      modelToUse,
      quickAnswer,
      [],
      removedIds
    );
  };

  const handleEditMessage = (userMsgId: string, newContent: string) => {
    const remCooldown = getCooldownRemainingSeconds(cooldownUntil);
    if (!activeConversation || isGenerating || inFlightRef.current || remCooldown > 0) return;
    const idx = activeConversation.messages.findIndex((m) => m.id === userMsgId);
    if (idx < 0) return;

    const editedUserMsg: ChatMessage = {
      ...activeConversation.messages[idx],
      content: newContent,
      createdAt: Date.now(),
    };
    const historyUpToEdit = [...activeConversation.messages.slice(0, idx), editedUserMsg];
    const removedIds = activeConversation.messages.slice(idx + 1).map((m) => m.id);
    const modelToUse = resolveAllowedModel(selectedModel, Boolean(user));
    const assistantMsgId = `msg_a_${Date.now() + 1}`;
    const placeholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      createdAt: Date.now() + 1,
      modelId: modelToUse,
      quickAnswerMode: quickAnswer,
    };

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? { ...c, messages: [...historyUpToEdit, placeholder], updatedAt: Date.now() }
          : c
      )
    );

    void streamAssistantReply(
      activeConversation.id,
      activeConversation.title,
      historyUpToEdit,
      assistantMsgId,
      modelToUse,
      quickAnswer,
      [editedUserMsg],
      removedIds
    );
  };

  const handleExportConversation = (id: string) => {
    const conv = conversations.find((c) => c.id === id);
    if (!conv) return;
    const md = formatConversationMarkdown(conv);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${conv.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'vexora-chat'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAllChats = () => {
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), conversations }, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vexora-history-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleChangeConsent = (accepted: boolean) => {
    setPolicyConsent(savePolicyConsent(accepted));
  };

  const handleOpenSecurityCenter = (tab: SecurityLegalTab) => {
    setSecurityTab(tab);
    setActiveSection('security');
  };

  const handleInstallClick = () => {
    setInstallModalOpen(true);
  };

  const handleTriggerNativeInstall = async () => {
    if (!policyConsent.accepted) return;
    const outcome = await install();
    if (outcome === 'accepted') {
      setInstallModalOpen(false);
    }
  };

  const handleRequestWipeDevice = () => {
    setPendingWipeAction({
      id: `wipe_${Date.now()}`,
      serviceName: 'VEXORA Device Security',
      actionTitle: 'Wipe All Local Device Data',
      description:
        'This permanently removes all locally saved conversations, memories, preferences, policy consent records, and offline static caches from this browser.',
      details: [
        { label: 'Local Conversations', value: `${conversations.length} conversation(s)` },
        { label: 'Saved Memories', value: `${memories.length} preference(s)` },
        {
          label: 'Scope',
          value: 'Browser localStorage, sessionStorage, and Service Worker Cache Storage',
        },
      ],
      isDestructive: true,
      execute: async () => {
        const res = await wipeLocalDeviceData();
        conversations.forEach((c) =>
          c.messages.forEach((m) => revokeAttachmentsPreviewUrls(m.attachments))
        );
        revokeAttachmentsPreviewUrls(attachments);
        setConversations([]);
        setActiveConversationId(null);
        setMemories([]);
        setAttachments([]);
        setInput('');
        setSettings(DEFAULT_SETTINGS);
        setPolicyConsent(savePolicyConsent(false));
        setWipeNotice(
          `Device data wiped (${res.clearedStorageKeys} storage key(s) and ${res.clearedCaches} cache bucket(s) cleared).`
        );
      },
    });
  };

  const handleSelectConversation = async (id: string) => {
    setActiveConversationId(id);
    setActiveSection('chat');
    if (!firebaseUser || storageMode !== 'cloud') return;
    const target = conversations.find((c) => c.id === id);
    if (target && target.messagesLoaded === false) {
      try {
        const fb = await loadFirebaseModule();
        const msgs = await fb.loadConversationMessages(firebaseUser.uid, id);
        setConversations((prev) =>
          prev.map((c) => (c.id === id ? { ...c, messages: msgs, messagesLoaded: true } : c))
        );
      } catch (err) {
        if (isFirestoreUnavailableError(err)) {
          setStorageMode('local-fallback');
        }
      }
    }
  };

  // Open Chat workspace immediately on load without blocking gates

  return (
    <div className="relative flex h-screen w-full overflow-hidden bg-[#F8FAFC] dark:bg-[#040711] text-slate-900 dark:text-slate-100">
      {/* Ambient Futuristic RGB Background Mesh */}
      {settings.rgbEffects !== 'off' && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
          <div
            className={`absolute -top-40 left-1/4 h-[420px] w-[420px] rounded-full bg-cyan-500/10 blur-[120px] ${
              settings.rgbEffects === 'subtle' ? 'opacity-40' : 'opacity-80'
            }`}
          />
          <div
            className={`absolute -bottom-40 right-1/5 h-[420px] w-[420px] rounded-full bg-violet-600/12 blur-[120px] ${
              settings.rgbEffects === 'subtle' ? 'opacity-40' : 'opacity-80'
            }`}
          />
        </div>
      )}

      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeSection={activeSection}
        onSelectSection={(sec) => setActiveSection(sec)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={(id) => void handleSelectConversation(id)}
        onNewChat={() => {
          setActiveConversationId(null);
          setActiveSection('chat');
          setInput('');
          handleClearAttachments();
        }}
        onDeleteConversation={(id) => {
          setConversations((prev) => {
            const target = prev.find((c) => c.id === id);
            if (target) {
              target.messages.forEach((m) => revokeAttachmentsPreviewUrls(m.attachments));
            }
            return prev.filter((c) => c.id !== id);
          });
          if (activeConversationId === id) setActiveConversationId(null);
          if (firebaseUser && storageMode === 'cloud') {
            void loadFirebaseModule()
              .then((fb) => fb.deleteConversationFromFirestore(firebaseUser.uid, id))
              .catch((err) => {
                if (isFirestoreUnavailableError(err)) {
                  setStorageMode('local-fallback');
                }
              });
          }
        }}
        onExportConversation={handleExportConversation}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={handleSignOut}
      />

      <div className="relative z-10 flex flex-1 flex-col min-w-0 h-full">
        {mapsQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        <Header
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          activeSection={activeSection}
          theme={settings.theme}
          onToggleTheme={() =>
            setSettings((prev) => ({
              ...prev,
              theme: prev.theme === 'dark' ? 'light' : 'dark',
            }))
          }
          isInstalled={isInstalled}
          onOpenInstall={handleInstallClick}
          updateAvailable={updateAvailable}
          updateStatus={updateStatus}
          onCheckOrApplyUpdate={() => {
            if (updateAvailable) {
              void applyUpdate();
            } else {
              void checkForUpdate();
            }
          }}
          onOpenVoiceMode={() => setVoiceOverlayOpen(true)}
          user={user}
          onOpenAuth={() => setAuthModalOpen(true)}
        />

        <main className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <ErrorBoundary
            inline
            onReset={() => {
              setActiveSection('chat');
              setActiveConversationId(null);
              setMediaError(null);
            }}
          >
          {activeSection === 'chat' && (
            <ErrorBoundary
              inline
              onClearAttachments={handleClearAttachments}
              onReset={() => {
                setActiveConversationId(null);
                setMediaError(null);
              }}
            >
              <div
                ref={chatScrollRef}
                className="flex-1 overflow-y-auto px-4 pt-4 pb-6"
              >
                {activeConversation ? (
                  <Suspense fallback={<StudioLoader />}>
                    <MessageList
                      messages={activeConversation.messages}
                      isGenerating={isGenerating}
                      onRegenerate={handleRegenerate}
                      onEditMessage={handleEditMessage}
                      ttsStatus={tts.status}
                      ttsActiveId={tts.activeId}
                      onSpeak={(text, id) => void tts.speak(text, id)}
                      onPauseTTS={tts.pause}
                      onResumeTTS={tts.resume}
                      onStopTTS={tts.stop}
                    />
                  </Suspense>
                ) : (
                  <HomeHero
                    aiState={aiState}
                    rgbEffects={settings.rgbEffects}
                    onQuickPrompt={(prompt, isQuick) => handleSendMessage(prompt, isQuick)}
                    onNavigate={(sec) => setActiveSection(sec)}
                    onStartVoice={() => setVoiceOverlayOpen(true)}
                    onOpenCamera={() => setCameraModalOpen(true)}
                  />
                )}
              </div>

              <div className="border-t border-slate-200/70 dark:border-slate-800/70 bg-white/75 dark:bg-[#050915]/80 px-4 py-3 backdrop-blur-md">
                {mediaError && (
                  <div className="max-w-3xl mx-auto mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 flex-1">{mediaError}</span>
                    <div className="flex items-center gap-3 shrink-0">
                      {lastFailedFilesRef.current.length > 0 && !uploadingMedia && (
                        <button
                          type="button"
                          onClick={() => void handleAddAttachments(lastFailedFilesRef.current)}
                          className="font-semibold underline hover:opacity-80"
                        >
                          Retry
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleClearAttachments}
                        className="underline hover:opacity-80"
                      >
                        Clear attachment
                      </button>
                    </div>
                  </div>
                )}
                <ChatComposer
                  input={input}
                  onChangeInput={setInput}
                  onSend={() => handleSendMessage()}
                  onStopGenerating={() => {
                    abortControllerRef.current?.abort();
                    inFlightRef.current = false;
                    setIsGenerating(false);
                  }}
                  isGenerating={isGenerating}
                  selectedModel={selectedModel}
                  onSelectModel={(m) => {
                    setSelectedModel(m);
                    setSettings((prev) => ({ ...prev, preferredModel: m }));
                  }}
                  isAuthenticated={Boolean(user)}
                  onRequestSignIn={() => setAuthModalOpen(true)}
                  quickAnswer={quickAnswer}
                  onToggleQuickAnswer={() => setQuickAnswer((v) => !v)}
                  ecoMode={settings.ecoMode}
                  onToggleEcoMode={() =>
                    setSettings((prev) => ({ ...prev, ecoMode: !prev.ecoMode }))
                  }
                  tokenEstimate={tokenEstimate}
                  cooldownSeconds={cooldownSeconds}
                  rateLimitBanner={rateLimitBanner}
                  onDismissRateLimitBanner={() => setRateLimitBanner(null)}
                  attachments={attachments}
                  onAddAttachments={(files) => void handleAddAttachments(files)}
                  onRemoveAttachment={handleRemoveAttachment}
                  onOpenCamera={() => setCameraModalOpen(true)}
                  onRunVideoQuickAction={handleRunVideoQuickAction}
                  uploadingMedia={uploadingMedia}
                  uploadStage={uploadStage}
                  language={settings.language}
                  onListeningChange={setIsDictating}
                />
                <p className="mt-2 text-center text-[11px] text-slate-400">
                  {user
                    ? `Signed in as ${user.name} · VEXORA Core, Swift & Titan enabled`
                    : 'Guest mode · Using VEXORA Core · Sign in to unlock VEXORA Swift & Titan'}
                </p>
              </div>
            </ErrorBoundary>
          )}

          {activeSection === 'live-web' && (
            <div className="flex-1 overflow-y-auto">
              <Suspense fallback={<StudioLoader />}>
                <LiveWebHub
                  onAskVexora={(prompt) => {
                    setActiveSection('chat');
                    void handleSendMessage(prompt, false);
                  }}
                  onSpeak={(text, id) => void tts.speak(text, id)}
                />
              </Suspense>
            </div>
          )}

          {activeSection === 'translator' && (
            <div className="flex-1 overflow-y-auto">
              <Suspense fallback={<StudioLoader />}>
                <TranslatorCaptionsStudio />
              </Suspense>
            </div>
          )}

          {activeSection === 'gemini-lab' && (
            <div className="flex-1 overflow-y-auto">
              <Suspense fallback={<StudioLoader />}>
                <GeminiFreeStudio />
              </Suspense>
            </div>
          )}

          {activeSection === 'google-apps' && (
            <div className="flex-1 overflow-y-auto">
              <Suspense fallback={<StudioLoader />}>
                <GoogleEcosystemDashboard
                  user={user}
                  language={settings.language}
                  mapsApiKey={import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''}
                  onQuotaExceeded={() => setMapsQuotaExceeded(true)}
                  onSpeak={(text, id) => void tts.speak(text, id)}
                />
              </Suspense>
            </div>
          )}

          {activeSection === 'tools' && (
            <div className="flex-1 overflow-y-auto">
              <Suspense fallback={<StudioLoader />}>
                <AIToolsDashboard
                  selectedModel={selectedModel}
                  language={settings.language}
                  authToken={authToken}
                  onSpeak={(text, id) => void tts.speak(text, id)}
                />
              </Suspense>
            </div>
          )}

          {activeSection === 'image-gen' && (
            <div className="flex-1 overflow-y-auto">
              <Suspense fallback={<StudioLoader />}>
                <ComingSoonStudio
                  selectedModel={selectedModel}
                  onDraftPromptInChat={(prompt) => handleSendMessage(prompt, false)}
                />
              </Suspense>
            </div>
          )}

          {activeSection === 'code' && (
            <div className="flex-1 overflow-y-auto">
              <Suspense fallback={<StudioLoader />}>
                <CodeAssistantView
                  selectedModel={selectedModel}
                  language={settings.language}
                  authToken={authToken}
                  onSpeak={(text, id) => void tts.speak(text, id)}
                />
              </Suspense>
            </div>
          )}

          {activeSection === 'documents' && (
            <div className="flex-1 overflow-y-auto">
              <Suspense fallback={<StudioLoader />}>
                <DocumentAnalysisView
                  selectedModel={selectedModel}
                  language={settings.language}
                  authToken={authToken}
                  onSpeak={(text, id) => void tts.speak(text, id)}
                />
              </Suspense>
            </div>
          )}

          {activeSection === 'security' && (
            <div className="flex-1 overflow-y-auto">
              <Suspense fallback={<StudioLoader />}>
                <SecurityLegalCenter
                  activeTab={securityTab}
                  onChangeTab={setSecurityTab}
                  consent={policyConsent}
                  onChangeConsent={handleChangeConsent}
                  conversationsCount={conversations.length}
                  memoriesCount={memories.length}
                  isInstalled={isInstalled}
                  onOpenInstallModal={handleInstallClick}
                  onExportAllChats={handleExportAllChats}
                  onRequestWipeDevice={handleRequestWipeDevice}
                />
              </Suspense>
            </div>
          )}

          {(activeSection === 'settings' || activeSection === 'profile') && (
            <div className="flex-1 overflow-y-auto">
              <Suspense fallback={<StudioLoader />}>
                <SettingsView
                  section={activeSection}
                  settings={settings}
                  onUpdateSettings={(patch) =>
                    setSettings((prev) => ({ ...prev, ...patch }))
                  }
                  memories={memories}
                  onAddMemory={(content) => {
                    const id = `mem_${Date.now()}`;
                    setMemories((prev) => [
                      ...prev,
                      { id, content, createdAt: Date.now() },
                    ]);
                    if (firebaseUser && storageMode === 'cloud') {
                      void loadFirebaseModule()
                        .then((fb) => fb.addUserMemoryToFirestore(firebaseUser.uid, id, content))
                        .catch((err) => {
                          if (isFirestoreUnavailableError(err)) {
                            setStorageMode('local-fallback');
                          }
                        });
                    }
                  }}
                  onDeleteMemory={(id) => {
                    setMemories((prev) => prev.filter((m) => m.id !== id));
                    if (firebaseUser && storageMode === 'cloud') {
                      void loadFirebaseModule()
                        .then((fb) => fb.deleteUserMemoryFromFirestore(firebaseUser.uid, id))
                        .catch((err) => {
                          if (isFirestoreUnavailableError(err)) {
                            setStorageMode('local-fallback');
                          }
                        });
                    }
                  }}
                  onClearHistory={() => {
                    conversations.forEach((c) =>
                      c.messages.forEach((m) => revokeAttachmentsPreviewUrls(m.attachments))
                    );
                    setConversations([]);
                    setActiveConversationId(null);
                    if (firebaseUser && storageMode === 'cloud') {
                      void loadFirebaseModule()
                        .then((fb) => fb.clearAllUserConversationsFromFirestore(firebaseUser.uid))
                        .catch((err) => {
                          if (isFirestoreUnavailableError(err)) {
                            setStorageMode('local-fallback');
                          }
                        });
                    }
                  }}
                  onExportAllChats={handleExportAllChats}
                  browserVoices={tts.browserVoices}
                  onTestVoice={() =>
                    void tts.speak(
                      "Hello! I'm VEXORA AI. Intelligence without limits.",
                      'settings-voice-test'
                    )
                  }
                  user={user}
                  storageMode={storageMode}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onSignOut={handleSignOut}
                  policyConsent={policyConsent}
                  onOpenSecurityCenter={handleOpenSecurityCenter}
                  onRequestWipeDevice={handleRequestWipeDevice}
                />
              </Suspense>
            </div>
          )}
          </ErrorBoundary>
        </main>
      </div>

      {/* Wipe Device Completion Notice */}
      {wipeNotice && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-white dark:bg-[#0B1224] px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 shadow-lg"
        >
          <span>{wipeNotice}</span>
          <button
            type="button"
            onClick={() => setWipeNotice(null)}
            className="underline text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Republished App Update Pop-Up Prompt */}
      {updateAvailable && !updateNoticeDismissed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-live="polite"
          aria-label="New VEXORA AI update available"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-emerald-500/45 bg-white dark:bg-[#0B1224] p-6 shadow-2xl shadow-emerald-500/20 space-y-4">
            <div className="flex items-start gap-3.5">
              <img
                src="/pwa-192x192.png"
                alt="VEXORA AI"
                className="h-12 w-12 shrink-0 rounded-xl border border-cyan-500/35 object-cover"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  {isInstalled ? 'Installed App Update Available' : 'New Version Published'}
                </p>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Update VEXORA AI?
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  A newly published version of VEXORA AI is ready. Update now to load the latest improvements and fixes.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={updateStatus === 'updating'}
                onClick={() => setUpdateNoticeDismissed(true)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
              >
                Later
              </button>
              <button
                type="button"
                disabled={updateStatus === 'updating'}
                onClick={() => void applyUpdate()}
                className="rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-emerald-500/25 hover:opacity-95 disabled:opacity-60 transition-opacity"
              >
                {updateStatus === 'updating' ? 'Updating...' : 'Update Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Offline Banner */}
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-50 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-300 shadow-lg backdrop-blur-md"
        >
          Offline Mode — Static UI cached; live AI requires a connection
        </div>
      )}

      {/* Camera Snapshot Modal (Loaded on demand) */}
      {cameraModalOpen && (
        <Suspense fallback={null}>
          <CameraCaptureModal
            open={cameraModalOpen}
            onClose={() => setCameraModalOpen(false)}
            onAttach={(att) => {
              setAttachments((prev) => [...prev, att]);
              setActiveSection('chat');
            }}
            onOpenLiveVision={() => {
              setCameraModalOpen(false);
              setVoiceOverlayOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* Live Voice Full-Screen Overlay (Loaded on demand) */}
      {voiceOverlayOpen && (
        <Suspense fallback={null}>
          <LiveVoiceOverlay
            open={voiceOverlayOpen}
            onClose={() => setVoiceOverlayOpen(false)}
            selectedModel={selectedModel}
            language={settings.language}
            rgbEffects={settings.rgbEffects}
            authToken={authToken}
            ttsStatus={tts.status}
            onSpeak={tts.speak}
            onStopTTS={tts.stop}
          />
        </Suspense>
      )}

      {/* Sign In Modal (when triggered by user) */}
      {authModalOpen && (
        <Suspense fallback={null}>
          <AuthGateModal
            mode="modal"
            rgbEffects={settings.rgbEffects}
            onSuccess={handleAuthSuccess}
            onContinueAsGuest={() => setAuthModalOpen(false)}
            onClose={() => setAuthModalOpen(false)}
          />
        </Suspense>
      )}

      {/* PWA Cross-Device Install Modal (Loaded on demand) */}
      {installModalOpen && (
        <Suspense fallback={null}>
          <PWAInstallModal
            open={installModalOpen}
            onClose={() => setInstallModalOpen(false)}
            isIOS={isIOS}
            isInstalled={isInstalled}
            canNativeInstall={canNativeInstall}
            onTriggerNativeInstall={handleTriggerNativeInstall}
            updateAvailable={updateAvailable}
            updateStatus={updateStatus}
            onCheckOrApplyUpdate={() => {
              if (updateAvailable) {
                void applyUpdate();
              } else {
                void checkForUpdate();
              }
            }}
            consent={policyConsent}
            onChangeConsent={handleChangeConsent}
            onOpenSecurityCenter={handleOpenSecurityCenter}
          />
        </Suspense>
      )}

      {/* Device Data Wipe Confirmation Modal */}
      <ConfirmActionModal
        action={pendingWipeAction}
        busy={wipeBusy}
        onCancel={() => {
          if (!wipeBusy) setPendingWipeAction(null);
        }}
        onConfirm={() => {
          if (!pendingWipeAction || wipeBusy) return;
          setWipeBusy(true);
          void pendingWipeAction
            .execute()
            .finally(() => {
              setWipeBusy(false);
              setPendingWipeAction(null);
            });
        }}
      />
    </div>
  );
}
