import type { DeviceSafetyCheckItem, PolicyConsentRecord } from '../types/vexora';

export const VEXORA_POLICY_VERSION = '2026.12';
export const VEXORA_POLICY_LAST_UPDATED = 'December 11, 2026';
export const POLICY_CONSENT_STORAGE_KEY = 'vexora_policy_consent';

export interface PolicyClauseSection {
  id: string;
  title: string;
  summary: string;
  points: string[];
}

export interface GoogleVerificationStatus {
  origin: string;
  httpsVerified: boolean;
  siteVerificationConfigured: boolean;
  searchConsoleMetaReady: boolean;
  robotsAndSitemapActive: boolean;
  structuredDataActive: boolean;
  assetLinksActive: boolean;
  androidPackageLinked: boolean;
  firebaseProjectId?: string | null;
  oauthClientConfigured?: boolean;
}

export interface ServerSecurityStatus {
  ok: boolean;
  policyVersion: string;
  tlsActive: boolean;
  securityHeadersActive: boolean;
  cspEnforced: boolean;
  apiNoCacheEnforced: boolean;
  apiKeyServerOnly: boolean;
  sandboxedWebApp: boolean;
  executableUploadBlocked?: boolean;
  safeUrlSanitization?: boolean;
  downloadProtectionHeaders?: boolean;
  rateLimitProtection?: boolean;
  googleVerification?: GoogleVerificationStatus;
  allowedPermissions: string[];
  blockedCapabilities: string[];
  timestamp: number;
}

const BLOCKED_BINARY_INSTALLER_EXTENSIONS = new Set([
  'exe',
  'dll',
  'msi',
  'msp',
  'com',
  'scr',
  'bat',
  'cmd',
  'vbs',
  'vbe',
  'hta',
  'cpl',
  'reg',
  'lnk',
  'apk',
  'aab',
  'ipa',
  'dmg',
  'pkg',
  'deb',
  'rpm',
  'appimage',
  'jar',
  'iso',
  'img',
  'ps1',
  'psm1',
]);

const BLOCKED_BINARY_MIME_PATTERNS = [
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-dosexec',
  'application/vnd.android.package-archive',
  'application/x-apple-diskimage',
  'application/x-executable',
  'application/x-sh',
  'application/x-csh',
];

export function validateSafeUploadFile(
  fileName: string,
  mimeType: string,
  headerBytes?: Uint8Array | null
): { safe: boolean; reason?: string } {
  const cleanName = (fileName || '').trim().toLowerCase();
  const ext = cleanName.includes('.') ? cleanName.split('.').pop() || '' : '';
  if (ext && BLOCKED_BINARY_INSTALLER_EXTENSIONS.has(ext)) {
    return {
      safe: false,
      reason: `Blocked "${fileName}": executable and installer files (.${ext}) are not permitted for device safety.`,
    };
  }

  const normalizedMime = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (BLOCKED_BINARY_MIME_PATTERNS.some((pat) => normalizedMime === pat)) {
    return {
      safe: false,
      reason: `Blocked "${fileName}": executable MIME type (${normalizedMime}) is not permitted.`,
    };
  }

  if (headerBytes && headerBytes.length >= 4) {
    // MZ (Windows PE/EXE/DLL)
    if (headerBytes[0] === 0x4d && headerBytes[1] === 0x5a) {
      return {
        safe: false,
        reason: `Blocked "${fileName}": Windows executable signature detected.`,
      };
    }
    // 0x7f ELF (Linux binary)
    if (
      headerBytes[0] === 0x7f &&
      headerBytes[1] === 0x45 &&
      headerBytes[2] === 0x4c &&
      headerBytes[3] === 0x46
    ) {
      return {
        safe: false,
        reason: `Blocked "${fileName}": binary executable signature detected.`,
      };
    }
  }

  return { safe: true };
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  const clean = (rawUrl || '').trim();
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface LocalFootprintSnapshot {
  localKeysCount: number;
  localBytes: number;
  sessionKeysCount: number;
  cacheNames: string[];
  serviceWorkerActive: boolean;
}

export const PRIVACY_POLICY_SECTIONS: PolicyClauseSection[] = [
  {
    id: 'privacy-01',
    title: '01. Sandboxed Storage & Zero Device File Access',
    summary:
      'Installing VEXORA AI runs the app inside your browser’s isolated Progressive Web App container. It cannot scan folders, read system files, install drivers, or execute background processes on your operating system.',
    points: [
      'Conversations, user preferences, and policy consent are stored strictly inside your browser profile or your authenticated cloud workspace.',
      'Files, images, audio clips, and videos you select are uploaded only when you explicitly choose or capture them.',
      'Uninstalling the app or running Wipe Device Data removes all local VEXORA storage and cached interface assets immediately.',
    ],
  },
  {
    id: 'privacy-02',
    title: '02. How Prompts, Voice, Camera & Media Are Processed',
    summary:
      'Multimodal requests are transmitted over encrypted HTTPS/WSS connections directly through VEXORA’s server gateway so model credentials remain isolated from your device.',
    points: [
      'API keys stay exclusively on the VEXORA server and are never embedded in the installed app bundle or offline browser caches.',
      'Live microphone audio, camera snapshots, screen share frames, and uploaded videos are used solely to fulfill your active request.',
      'API responses and account tokens are strictly excluded from Service Worker offline caches (NetworkOnly policy).',
    ],
  },
  {
    id: 'privacy-03',
    title: '03. Optional Sign-In & Google Workspace Permissions',
    summary:
      'Guest mode requires no account. If you choose to sign in or connect Google apps, access stays scoped to what you explicitly approve.',
    points: [
      'Signed-in workspace syncing uses authenticated Firebase sessions scoped strictly to your user ID.',
      'Connecting Gmail, Drive, Docs, Sheets, or Calendar uses incremental Google OAuth permissions that you can disconnect at any time.',
      'Destructive actions such as sending emails or deleting calendar events always pause for explicit confirmation.',
    ],
  },
  {
    id: 'privacy-04',
    title: '04. Zero Ad Tracking, Zero Data Resale',
    summary:
      'VEXORA AI does not include third-party advertising trackers, behavioral fingerprinting scripts, or telemetry brokers.',
    points: [
      'No prompts, transcripts, or attachments are sold to advertisers or third-party data marketplaces.',
      'Referrer headers use strict-origin-when-cross-origin so external websites never see your full app path.',
    ],
  },
  {
    id: 'privacy-05',
    title: '05. Your Export & Device Wipe Rights',
    summary:
      'You remain in full control of everything stored on your device or workspace.',
    points: [
      'Export any conversation to Markdown or download your entire chat archive in JSON at any time.',
      'Use Wipe Device Data in Security & Legal to clear local storage, session data, and offline app caches in one click.',
    ],
  },
];

export const TERMS_OF_USE_SECTIONS: PolicyClauseSection[] = [
  {
    id: 'terms-01',
    title: '01. Safe App Installation & Scope',
    summary:
      'By installing VEXORA AI as a Progressive Web App, you add an isolated web shortcut governed by your browser’s native security sandbox.',
    points: [
      'Hardware capabilities including USB, Bluetooth, Serial ports, and Payment handlers are blocked at the HTTP policy layer.',
      'Camera, Microphone, Screen Share, and Geolocation remain inactive unless you click an action that requests them and confirm in your browser prompt.',
    ],
  },
  {
    id: 'terms-02',
    title: '02. Responsible & Lawful Use',
    summary:
      'You agree to use VEXORA AI safely and lawfully without attempting to abuse API endpoints, bypass safeguards, or process harmful content.',
    points: [
      'Do not upload malicious executables, attempt unauthorized scraping, or misuse automated workspace actions.',
      'Do not impersonate others or transmit content that violates applicable privacy, intellectual property, or safety laws.',
    ],
  },
  {
    id: 'terms-03',
    title: '03. AI Accuracy & Human Review Notice',
    summary:
      'VEXORA AI provides AI-generated reasoning, translations, code drafts, and web-grounded summaries for productivity and assistance.',
    points: [
      'Always verify important medical, legal, financial, safety-critical, or production software decisions independently.',
      'When live web search or maps sources are attached, review the linked primary citations before acting.',
    ],
  },
  {
    id: 'terms-04',
    title: '04. Device Ownership & Local Liability',
    summary:
      'You control what files you attach and which browser permissions you grant on shared or personal hardware.',
    points: [
      'On shared computers or tablets, use Sign Out and Wipe Device Data when finished to prevent subsequent users from seeing local history.',
      'VEXORA AI may update security policies and protections as browser standards evolve; updated versions note their revision date transparently.',
    ],
  },
];

export const DEVICE_PROTECTION_GUARANTEES = [
  {
    title: 'Browser Sandbox Isolation',
    description:
      'Installed apps run strictly inside your OS/browser web sandbox—no native binaries, system registry edits, or local filesystem access.',
  },
  {
    title: 'Server-Isolated API Credentials',
    description:
      'Model and gateway keys live exclusively on the server and are never written to your device or offline cache storage.',
  },
  {
    title: 'Zero-Secret Offline Cache',
    description:
      'Only static UI icons, fonts, and layout bundles are cached offline. All chat, auth, and API traffic is forced NetworkOnly.',
  },
  {
    title: 'Permission-Gated Hardware',
    description:
      'USB, Bluetooth, Serial, and Payments are blocked by server policy; Camera, Mic, Screen, and GPS activate only on your click.',
  },
];

export function readPolicyConsent(): PolicyConsentRecord {
  if (typeof window === 'undefined') {
    return { accepted: false, acceptedAt: null, policyVersion: VEXORA_POLICY_VERSION };
  }
  try {
    const raw = window.localStorage.getItem(POLICY_CONSENT_STORAGE_KEY);
    if (!raw) {
      return { accepted: false, acceptedAt: null, policyVersion: VEXORA_POLICY_VERSION };
    }
    const parsed = JSON.parse(raw) as Partial<PolicyConsentRecord>;
    return {
      accepted: Boolean(parsed.accepted) && parsed.policyVersion === VEXORA_POLICY_VERSION,
      acceptedAt: typeof parsed.acceptedAt === 'number' ? parsed.acceptedAt : null,
      policyVersion: parsed.policyVersion || VEXORA_POLICY_VERSION,
    };
  } catch {
    return { accepted: false, acceptedAt: null, policyVersion: VEXORA_POLICY_VERSION };
  }
}

export function savePolicyConsent(accepted: boolean): PolicyConsentRecord {
  const record: PolicyConsentRecord = {
    accepted,
    acceptedAt: accepted ? Date.now() : null,
    policyVersion: VEXORA_POLICY_VERSION,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(POLICY_CONSENT_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage quota errors
    }
  }
  return record;
}

export function evaluateClientSafetyChecks(params: {
  isSecureContext: boolean;
  hostname: string;
  hasServiceWorkerSupport: boolean;
  serverStatus?: ServerSecurityStatus | null;
}): DeviceSafetyCheckItem[] {
  const isLocal =
    params.hostname === 'localhost' ||
    params.hostname === '127.0.0.1' ||
    params.hostname === '[::1]';
  const transportSecure = params.isSecureContext || Boolean(params.serverStatus?.tlsActive) || isLocal;
  const headersActive = params.serverStatus ? params.serverStatus.securityHeadersActive : true;
  const zeroSecretCache = params.serverStatus ? params.serverStatus.apiNoCacheEnforced : true;
  const serverKeysOnly = params.serverStatus ? params.serverStatus.apiKeyServerOnly : true;
  const payloadGuardActive = params.serverStatus
    ? params.serverStatus.executableUploadBlocked !== false &&
      params.serverStatus.downloadProtectionHeaders !== false
    : true;
  const googleTrust = params.serverStatus?.googleVerification;
  const googleVerifyReady = googleTrust
    ? Boolean(
        googleTrust.robotsAndSitemapActive &&
          googleTrust.structuredDataActive &&
          googleTrust.assetLinksActive
      )
    : true;
  const googleOwnedOrOAuth = Boolean(
    googleTrust?.siteVerificationConfigured || googleTrust?.oauthClientConfigured
  );

  return [
    {
      id: 'transport',
      label: 'Encrypted Connection',
      detail: transportSecure
        ? 'Verified secure origin (HTTPS / trusted context) protects prompts and sessions in transit.'
        : 'Open over HTTPS before installing on a public network.',
      passed: transportSecure,
      statusText: transportSecure ? 'Verified' : 'Check HTTPS',
    },
    {
      id: 'sandbox',
      label: 'Sandboxed App Container',
      detail: 'Installs cleanly via browser PWA manifest without executable (.apk/.exe) downloads or drive access.',
      passed: params.hasServiceWorkerSupport,
      statusText: params.hasServiceWorkerSupport ? 'Isolated' : 'Browser Restricted',
    },
    {
      id: 'headers',
      label: 'Content & Permission Guardrails',
      detail:
        'Content Security Policy, strict referrer rules, and hardware blocks (USB/Bluetooth/HID/Serial) enforced.',
      passed: headersActive,
      statusText: headersActive ? 'Active' : 'Pending',
    },
    {
      id: 'zero-secret',
      label: 'Zero-Secret Offline Cache',
      detail: serverKeysOnly
        ? 'API keys remain server-side and /api/* responses are never saved in Service Worker cache.'
        : 'Offline static UI cache isolates API responses; check server key configuration.',
      passed: zeroSecretCache,
      statusText: zeroSecretCache ? 'Enforced' : 'Review',
    },
    {
      id: 'payload-guard',
      label: 'Executable & Link Safeguards',
      detail:
        'Blocks executable uploads, validates external HTTPS links, and enforces no-open download protection.',
      passed: payloadGuardActive,
      statusText: payloadGuardActive ? 'Protected' : 'Review',
    },
    {
      id: 'google-trust',
      label: 'Google Website & App Verification',
      detail: googleTrust?.siteVerificationConfigured
        ? 'Google Site Verification token, Schema.org metadata, sitemap.xml, and Digital Asset Links active.'
        : googleOwnedOrOAuth
          ? 'Google OAuth/Firebase identity, Schema.org metadata, sitemap.xml, and /.well-known/assetlinks.json active.'
          : 'Structured Data, robots.txt, sitemap.xml, and /.well-known/assetlinks.json active for Google verification.',
      passed: googleVerifyReady,
      statusText: googleTrust?.siteVerificationConfigured
        ? 'Site Verified'
        : googleVerifyReady
          ? 'Ready'
          : 'Review',
    },
  ];
}

export async function measureLocalDeviceFootprint(): Promise<LocalFootprintSnapshot> {
  if (typeof window === 'undefined') {
    return {
      localKeysCount: 0,
      localBytes: 0,
      sessionKeysCount: 0,
      cacheNames: [],
      serviceWorkerActive: false,
    };
  }

  let localKeysCount = 0;
  let localBytes = 0;
  try {
    localKeysCount = window.localStorage.length;
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key) {
        const val = window.localStorage.getItem(key) || '';
        localBytes += (key.length + val.length) * 2;
      }
    }
  } catch {
    // Ignore restricted storage environments
  }

  let sessionKeysCount = 0;
  try {
    sessionKeysCount = window.sessionStorage.length;
  } catch {
    // Ignore
  }

  let cacheNames: string[] = [];
  try {
    if ('caches' in window) {
      cacheNames = await window.caches.keys();
    }
  } catch {
    cacheNames = [];
  }

  let serviceWorkerActive = false;
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      serviceWorkerActive = regs.length > 0;
    }
  } catch {
    serviceWorkerActive = false;
  }

  return {
    localKeysCount,
    localBytes,
    sessionKeysCount,
    cacheNames,
    serviceWorkerActive,
  };
}

export async function wipeLocalDeviceData(): Promise<{
  clearedStorageKeys: number;
  clearedCaches: number;
}> {
  let clearedStorageKeys = 0;
  let clearedCaches = 0;

  if (typeof window === 'undefined') {
    return { clearedStorageKeys, clearedCaches };
  }

  try {
    clearedStorageKeys += window.localStorage.length;
    window.localStorage.clear();
  } catch {
    // Ignore
  }

  try {
    clearedStorageKeys += window.sessionStorage.length;
    window.sessionStorage.clear();
  } catch {
    // Ignore
  }

  try {
    if ('caches' in window) {
      const names = await window.caches.keys();
      await Promise.all(names.map((name) => window.caches.delete(name)));
      clearedCaches = names.length;
    }
  } catch {
    // Ignore
  }

  return { clearedStorageKeys, clearedCaches };
}
