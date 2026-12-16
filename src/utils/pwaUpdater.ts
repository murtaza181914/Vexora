import { registerSW } from 'virtual:pwa-register';

export type PWAUpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'updating'
  | 'up-to-date';

export interface PWAUpdateState {
  updateAvailable: boolean;
  status: PWAUpdateStatus;
  promptEpoch: number;
}

type Listener = () => void;

const AUTO_CHECK_MIN_INTERVAL_MS = 3_000;
const PERIODIC_CHECK_INTERVAL_MS = 15 * 60_000;

let state: PWAUpdateState = {
  updateAvailable: false,
  status: 'idle',
  promptEpoch: 0,
};

const listeners = new Set<Listener>();
let initialized = false;
let registrationRef: ServiceWorkerRegistration | null = null;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let lastAutoCheckAt = 0;
let statusResetTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
let reloadingForUpdate = false;
let nativeNotifiedForWaiting = false;

function emit(
  next: Omit<PWAUpdateState, 'promptEpoch'> & { bumpPrompt?: boolean }
) {
  const { bumpPrompt, ...rest } = next;
  state = {
    ...rest,
    promptEpoch: bumpPrompt ? state.promptEpoch + 1 : state.promptEpoch,
  };
  listeners.forEach((listener) => listener());
  if (state.updateAvailable && state.status === 'available') {
    maybeNotifyStandaloneUpdate();
  }
}

function maybeNotifyStandaloneUpdate() {
  if (nativeNotifiedForWaiting || typeof window === 'undefined') return;
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  if (!isStandalone) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (!registrationRef?.showNotification) return;

  nativeNotifiedForWaiting = true;
  void registrationRef
    .showNotification('VEXORA AI Update Ready', {
      body: 'A new version was published. Tap to open VEXORA AI and update.',
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: 'vexora-pwa-update',
    })
    .catch(() => {});
}

function setTransientUpToDate() {
  if (statusResetTimer) {
    globalThis.clearTimeout(statusResetTimer);
  }
  emit({ updateAvailable: false, status: 'up-to-date' });
  statusResetTimer = globalThis.setTimeout(() => {
    statusResetTimer = null;
    if (!state.updateAvailable && state.status === 'up-to-date') {
      emit({ updateAvailable: false, status: 'idle' });
    }
  }, 2600);
}

function attachRegistrationListeners(reg: ServiceWorkerRegistration) {
  registrationRef = reg;
  if (reg.waiting) {
    emit({ updateAvailable: true, status: 'available', bumpPrompt: true });
  }

  reg.addEventListener('updatefound', () => {
    const installing = reg.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (
        installing.state === 'installed' &&
        typeof navigator !== 'undefined' &&
        navigator.serviceWorker?.controller
      ) {
        emit({ updateAvailable: true, status: 'available', bumpPrompt: true });
      }
    });
  });
}

async function triggerBackgroundCheck(force = false) {
  if (state.updateAvailable && state.status === 'available') {
    if (force) {
      emit({ updateAvailable: true, status: 'available', bumpPrompt: true });
    }
    return;
  }

  const now = Date.now();
  if (!force && now - lastAutoCheckAt < AUTO_CHECK_MIN_INTERVAL_MS) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  lastAutoCheckAt = now;

  try {
    if (
      !registrationRef &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator
    ) {
      const existing = await navigator.serviceWorker.getRegistration();
      if (existing) {
        attachRegistrationListeners(existing);
      }
    }
    if (registrationRef?.waiting) {
      emit({ updateAvailable: true, status: 'available', bumpPrompt: true });
      return;
    }
    await registrationRef?.update();
  } catch {
    // Non-fatal in offline or restricted preview frames
  }
}

export function getPWAUpdateState(): PWAUpdateState {
  return state;
}

export function subscribePWAUpdateState(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function initPWAUpdater(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadingForUpdate) return;
      if (state.status === 'updating') {
        reloadingForUpdate = true;
        window.location.reload();
      }
    });
  }

  updateSWFn = registerSW({
    immediate: true,
    onNeedRefresh() {
      emit({ updateAvailable: true, status: 'available', bumpPrompt: true });
    },
    onRegisteredSW(_swUrl, reg) {
      if (!reg) return;
      attachRegistrationListeners(reg);
      lastAutoCheckAt = Date.now();
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void reg.update().catch(() => {});
      }
      window.setInterval(() => {
        void triggerBackgroundCheck(false);
      }, PERIODIC_CHECK_INTERVAL_MS);
    },
    onRegisterError() {
      // Non-fatal in preview frames or unsupported contexts
    },
  });

  const handleVisibility = () => {
    if (document.visibilityState === 'visible') {
      void triggerBackgroundCheck(true);
    }
  };

  window.addEventListener('pageshow', () => {
    void triggerBackgroundCheck(true);
  });
  window.addEventListener('focus', () => {
    void triggerBackgroundCheck(false);
  });
  window.addEventListener('online', () => {
    void triggerBackgroundCheck(true);
  });
  document.addEventListener('visibilitychange', handleVisibility);
}

export async function applyPWAUpdate(): Promise<void> {
  if (typeof window === 'undefined') return;
  emit({ updateAvailable: true, status: 'updating' });

  try {
    if (updateSWFn) {
      await updateSWFn(true);
    } else if (registrationRef?.waiting) {
      registrationRef.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
  } catch {
    // Fallback to waiting worker skipWaiting below
  }

  globalThis.setTimeout(() => {
    if (!reloadingForUpdate && registrationRef?.waiting) {
      registrationRef.waiting.postMessage({ type: 'SKIP_WAITING' });
      reloadingForUpdate = true;
      window.location.reload();
    }
  }, 1500);
}

function waitForInstalledWorker(
  worker: ServiceWorker,
  timeoutMs = 5000
): Promise<boolean> {
  return new Promise((resolve) => {
    if (worker.state === 'installed' || worker.state === 'activated') {
      resolve(true);
      return;
    }
    const timer = globalThis.setTimeout(() => {
      worker.removeEventListener('statechange', onStateChange);
      resolve(false);
    }, timeoutMs);

    const onStateChange = () => {
      if (worker.state === 'installed' || worker.state === 'activated') {
        globalThis.clearTimeout(timer);
        worker.removeEventListener('statechange', onStateChange);
        resolve(true);
      } else if (worker.state === 'redundant') {
        globalThis.clearTimeout(timer);
        worker.removeEventListener('statechange', onStateChange);
        resolve(false);
      }
    };
    worker.addEventListener('statechange', onStateChange);
  });
}

export async function checkForPWAUpdate(): Promise<'updating' | 'up-to-date'> {
  if (state.updateAvailable) {
    await applyPWAUpdate();
    return 'updating';
  }

  emit({ updateAvailable: false, status: 'checking' });

  try {
    if (
      !registrationRef &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator
    ) {
      const existing = await navigator.serviceWorker.getRegistration();
      if (existing) {
        attachRegistrationListeners(existing);
      }
    }

    if (!registrationRef) {
      setTransientUpToDate();
      return 'up-to-date';
    }

    await registrationRef.update();

    if (registrationRef.waiting || state.updateAvailable) {
      await applyPWAUpdate();
      return 'updating';
    }

    if (registrationRef.installing) {
      const installed = await waitForInstalledWorker(registrationRef.installing);
      if (installed || registrationRef.waiting || state.updateAvailable) {
        await applyPWAUpdate();
        return 'updating';
      }
    }

    setTransientUpToDate();
    return 'up-to-date';
  } catch {
    setTransientUpToDate();
    return 'up-to-date';
  }
}
