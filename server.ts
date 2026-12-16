import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { type Content, GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  attachLiveWebSocketServer,
  registerGeminiFreeRoutes,
} from './geminiServerFeatures.ts';
import {
  fetchRealTimeChatContext,
  registerLiveWebRoutes,
} from './liveWebServerRoutes.ts';
import {
  AI_TOOLS_CATALOG,
  buildSystemInstruction,
  canUseModel,
  detectChatGroundingIntent,
  ECO_HISTORY_WINDOW,
  extractGroundingSources,
  parseReadableGeminiError,
  resolveChatExecutionPlan,
  trimConversationHistory,
  VEXORA_MODELS,
} from './src/utils/vexoraLogic.ts';
import { evaluateExactMathExpression } from './src/utils/mathEngine.ts';
import { parseGoogleCommandPayload } from './src/utils/googleEcosystem.ts';
import type {
  AppSettings,
  AuthUser,
  ChatAttachment,
  Conversation,
  GroundingSource,
  MemoryItem,
  VexoraModelId,
} from './src/types/vexora.ts';

const PORT = Number(process.env.PORT) || 3000;

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  oAuthClientId?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
    }
  } catch (err) {
    console.error('Failed to read firebase-applet-config.json:', err);
  }
  return {};
}

const FIREBASE_CONFIG = loadFirebaseConfig();
const FIREBASE_PROJECT_ID = FIREBASE_CONFIG.projectId || '';

let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCerts.expiresAt) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error(`Unable to fetch Firebase public certificates (${resp.status})`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  cachedCerts = { certs, expiresAt: now + maxAgeMs };
  return certs;
}

async function verifyFirebaseIdToken(token: string): Promise<AuthUser | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      name?: string;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== FIREBASE_PROJECT_ID ||
      payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
      !payload.sub ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 300
    ) {
      return null;
    }

    const certs = await getFirebasePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    const valid = verifier.verify(cert, Buffer.from(sigB64, 'base64url'));
    if (!valid) return null;

    return {
      id: payload.sub,
      email: payload.email || '',
      name: payload.name || payload.email?.split('@')[0] || 'VEXORA User',
      createdAt: Date.now(),
    };
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  authUser?: AuthUser;
}

function attachAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }
  const token = authHeader.slice(7).trim();
  void verifyFirebaseIdToken(token)
    .then((verified) => {
      if (verified) {
        req.authUser = verified;
      }
      next();
    })
    .catch(() => next());
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getTtsAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function mapThinkingLevel(level: string): ThinkingLevel {
  switch (level) {
    case 'MINIMAL':
      return ThinkingLevel.MINIMAL;
    case 'LOW':
      return ThinkingLevel.LOW;
    case 'MEDIUM':
      return ThinkingLevel.MEDIUM;
    case 'HIGH':
      return ThinkingLevel.HIGH;
    case 'XHIGH':
      return ThinkingLevel.XHIGH;
    default:
      return ThinkingLevel.MEDIUM;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface StreamAttemptParams {
  ai: GoogleGenAI;
  model: string;
  thinkingLevel: ThinkingLevel;
  maxOutputTokens?: number;
  contents: Content[];
  systemInstruction: string;
  useGoogleSearch: boolean;
  useUrlContext?: boolean;
  useGoogleMaps?: boolean;
  userLocation?: { latitude: number; longitude: number } | null;
}

function buildToolsConfig(params: {
  useGoogleSearch?: boolean;
  useUrlContext?: boolean;
  useGoogleMaps?: boolean;
  userLocation?: { latitude: number; longitude: number } | null;
}) {
  // googleMaps cannot be combined with googleSearch or urlContext per Gemini API rules
  if (params.useGoogleMaps) {
    return {
      tools: [{ googleMaps: {} }],
      ...(params.userLocation
        ? {
            toolConfig: {
              retrievalConfig: {
                latLng: {
                  latitude: params.userLocation.latitude,
                  longitude: params.userLocation.longitude,
                },
              },
            },
          }
        : {}),
    };
  }

  const tools: Array<Record<string, unknown>> = [];
  if (params.useGoogleSearch) tools.push({ googleSearch: {} });
  if (params.useUrlContext) tools.push({ urlContext: {} });

  return {
    ...(tools.length > 0 ? { tools } : {}),
  };
}

async function* streamGeminiWithRetry(params: StreamAttemptParams) {
  const attempts: Array<{ model: string; thinkingLevel: ThinkingLevel; delayMs: number }> = [
    { model: params.model, thinkingLevel: params.thinkingLevel, delayMs: 0 },
    { model: params.model, thinkingLevel: params.thinkingLevel, delayMs: 650 },
    { model: params.model, thinkingLevel: params.thinkingLevel, delayMs: 1400 },
  ];

  // If the primary free model is temporarily saturated (503/429),
  // fall back cleanly to gemini-3.5-flash-lite so free-key requests stay responsive.
  if (params.model === 'gemini-4-hydrogen') {
    attempts.push({
      model: 'gemini-3.5-flash-lite',
      thinkingLevel: ThinkingLevel.MINIMAL,
      delayMs: 300,
    });
  }

  const toolsCfg = buildToolsConfig({
    useGoogleSearch: params.useGoogleSearch,
    useUrlContext: params.useUrlContext,
    useGoogleMaps: params.useGoogleMaps,
    userLocation: params.userLocation,
  });

  let lastErr: unknown;

  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      const stream = await params.ai.models.generateContentStream({
        model: attempt.model,
        contents: params.contents,
        config: {
          systemInstruction: params.systemInstruction,
          ...(typeof params.maxOutputTokens === 'number'
            ? { maxOutputTokens: params.maxOutputTokens }
            : {}),
          thinkingConfig: {
            thinkingLevel: attempt.thinkingLevel,
          },
          ...(toolsCfg as Record<string, unknown>),
        },
      });

      const iterator = stream[Symbol.asyncIterator]();
      const first = await iterator.next();
      if (!first.done) {
        yield first.value;
      }
      while (true) {
        const next = await iterator.next();
        if (next.done) break;
        yield next.value;
      }
      return;
    } catch (err) {
      lastErr = err;
      const parsed = parseReadableGeminiError(err);
      if (!parsed.isTransient) {
        throw err;
      }
    }
  }

  throw lastErr;
}


function buildContentParts(
  text: string,
  attachments?: ChatAttachment[]
): Array<
  | { text: string }
  | { inlineData: { mimeType: string; data: string } }
  | { fileData: { fileUri: string; mimeType: string } }
> {
  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
    | { fileData: { fileUri: string; mimeType: string } }
  > = [];
  if (Array.isArray(attachments)) {
    for (const att of attachments.slice(0, 5)) {
      if (att.fileUri && att.mimeType) {
        parts.push({
          fileData: {
            fileUri: att.fileUri,
            mimeType: att.mimeType,
          },
        });
      } else if (att.dataBase64 && att.mimeType) {
        parts.push({
          inlineData: {
            mimeType: att.mimeType,
            data: att.dataBase64,
          },
        });
      } else if (att.textContent) {
        parts.push({
          text: `[Attached file: ${att.name}]\n\`\`\`\n${att.textContent.slice(0, 80000)}\n\`\`\``,
        });
      }
    }
  }
  parts.push({ text });
  return parts;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  // Security headers for browser & installed PWA standalone windows (iframe-safe)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Download-Options', 'noopen');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Origin-Agent-Cluster', '?1');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(self), display-capture=(self), geolocation=(self), usb=(), bluetooth=(), payment=(), serial=(), hid=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=(), browsing-topics=()'
    );
    const cspDirectives = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com https://maps.googleapis.com https://www.gstatic.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob: data:",
      "connect-src 'self' ws: wss: https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://securetoken.googleapis.com https://identitytoolkit.googleapis.com https://firestore.googleapis.com https://accounts.google.com https://oauth2.googleapis.com https://fonts.googleapis.com https://fonts.gstatic.com",
      "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ];
    if (isHttps) {
      cspDirectives.push('upgrade-insecure-requests');
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    res.setHeader('Content-Security-Policy', cspDirectives.join('; '));
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  // Lightweight per-IP rate guard on mutating/AI API endpoints
  const ipWindowMap = new Map<string, { count: number; resetAt: number }>();
  app.use('/api/', (req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/health' || req.path === '/security/status') {
      next();
      return;
    }
    const now = Date.now();
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const entry = ipWindowMap.get(clientIp);
    if (!entry || entry.resetAt <= now) {
      ipWindowMap.set(clientIp, { count: 1, resetAt: now + 60_000 });
      if (ipWindowMap.size > 1000) {
        for (const [k, v] of ipWindowMap.entries()) {
          if (v.resetAt <= now) ipWindowMap.delete(k);
        }
      }
      next();
      return;
    }
    entry.count += 1;
    if (entry.count > 90) {
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      res.status(429).json({
        error: 'Too many requests from this session. Please wait a moment and try again.',
      });
      return;
    }
    next();
  });

  app.use(express.json({ limit: '20mb' }));
  app.use(attachAuth);

function getMapsApiKey(): string {
  return (process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
}

  // Instant container health probe
  app.get('/healthz', (_req: Request, res: Response) => {
    res.status(200).json({ ok: true });
  });

  // Health & API Status
  app.get('/api/health', (_req: Request, res: Response) => {
    const hasKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
    const hasMapsKey = Boolean(getMapsApiKey());
    const hasYoutubeKey = Boolean(process.env.YOUTUBE_API_KEY && process.env.YOUTUBE_API_KEY.trim().length > 0);
    res.json({
      ok: true,
      freeApiTier: true,
      geminiConfigured: hasKey,
      firebaseConfigured: Boolean(FIREBASE_PROJECT_ID),
      firebaseProjectId: FIREBASE_PROJECT_ID,
      mapsConfigured: hasMapsKey,
      youtubeKeyConfigured: hasYoutubeKey,
      models: {
        core: VEXORA_MODELS.core.geminiModel,
        swift: VEXORA_MODELS.swift.geminiModel,
        titan: VEXORA_MODELS.titan.geminiModel,
      },
      ttsModel: 'gemini-3.8-flash-lite-tts',
      timestamp: Date.now(),
    });
  });

function resolvePublicOrigin(req: Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto =
    typeof protoHeader === 'string' && protoHeader.trim()
      ? protoHeader.split(',')[0].trim()
      : req.protocol || 'http';
  const host = req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function getGoogleVerificationToken(): string {
  const raw = (process.env.GOOGLE_SITE_VERIFICATION || '').trim();
  if (!raw) return '';
  const fileMatch = /^google([A-Za-z0-9_-]{8,64})\.html$/i.exec(raw);
  return fileMatch ? fileMatch[1] : raw.replace(/[^A-Za-z0-9_-]/g, '');
}

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function injectVerificationAndSeoHtml(html: string, req: Request): string {
  const origin = resolvePublicOrigin(req);
  const safeOrigin = escapeHtmlAttr(origin);
  const token = getGoogleVerificationToken();
  const metaParts = [`<link rel="canonical" href="${safeOrigin}/" />`];
  if (token) {
    metaParts.push(`<meta name="google-site-verification" content="${escapeHtmlAttr(token)}" />`);
  }

  return html
    .replace('<!-- %GOOGLE_SITE_VERIFICATION_META% -->', metaParts.join('\n    '))
    .replace('<meta property="og:url" content="/" />', `<meta property="og:url" content="${safeOrigin}/" />`)
    .replace(
      '<meta property="og:image" content="/pwa-512x512.png" />',
      `<meta property="og:image" content="${safeOrigin}/pwa-512x512.png" />`
    )
    .replace(
      '<meta name="twitter:image" content="/pwa-512x512.png" />',
      `<meta name="twitter:image" content="${safeOrigin}/pwa-512x512.png" />`
    )
    .replaceAll('"url": "/"', `"url": "${safeOrigin}/"`);
}

  // Google Search Console, Crawler & App Verification Routes
  app.get('/robots.txt', (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        `Sitemap: ${origin}/sitemap.xml`,
        '',
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const today = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        '  <url>',
        `    <loc>${escapeHtmlAttr(origin)}/</loc>`,
        `    <lastmod>${today}</lastmod>`,
        '    <changefreq>weekly</changefreq>',
        '    <priority>1.0</priority>',
        '  </url>',
        '</urlset>',
        '',
      ].join('\n')
    );
  });

  app.get('/.well-known/assetlinks.json', (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const androidPkg = (process.env.ANDROID_APP_PACKAGE || '').trim();
    const rawFingerprints = (process.env.ANDROID_SHA256_FINGERPRINTS || '').trim();
    const fingerprints = rawFingerprints
      ? rawFingerprints
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      : [];

    const statements: Array<Record<string, unknown>> = [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'web',
          site: origin,
        },
      },
    ];

    if (androidPkg && fingerprints.length > 0) {
      statements.unshift({
        relation: [
          'delegate_permission/common.handle_all_urls',
          'delegate_permission/common.get_login_creds',
        ],
        target: {
          namespace: 'android_app',
          package_name: androidPkg,
          sha256_cert_fingerprints: fingerprints,
        },
      });
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(statements);
  });

  app.get(/^\/google([A-Za-z0-9_-]{8,64})\.html$/, (req: Request, res: Response) => {
    const requestedToken = String(req.params[0] || '');
    const configuredToken = getGoogleVerificationToken();
    if (!configuredToken || requestedToken !== configuredToken) {
      res.status(404).type('text/plain').send('Verification file not configured for this token.');
      return;
    }
    res
      .status(200)
      .type('text/plain; charset=utf-8')
      .send(`google-site-verification: google${configuredToken}.html`);
  });

  // Security & Device Protection Verification Status (Zero secrets exposed)
  app.get('/api/security/status', (req: Request, res: Response) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const origin = resolvePublicOrigin(req);
    const googleToken = getGoogleVerificationToken();
    const androidPkg = (process.env.ANDROID_APP_PACKAGE || '').trim();
    const androidFingerprints = (process.env.ANDROID_SHA256_FINGERPRINTS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    res.json({
      ok: true,
      policyVersion: '2026.12',
      tlsActive: isHttps,
      securityHeadersActive: true,
      cspEnforced: true,
      apiNoCacheEnforced: true,
      apiKeyServerOnly: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
      sandboxedWebApp: true,
      executableUploadBlocked: true,
      safeUrlSanitization: true,
      downloadProtectionHeaders: true,
      rateLimitProtection: true,
      googleVerification: {
        origin,
        httpsVerified: isHttps,
        siteVerificationConfigured: Boolean(googleToken),
        searchConsoleMetaReady: true,
        robotsAndSitemapActive: true,
        structuredDataActive: true,
        assetLinksActive: true,
        androidPackageLinked: Boolean(androidPkg && androidFingerprints.length > 0),
        firebaseProjectId: FIREBASE_PROJECT_ID || null,
        oauthClientConfigured: Boolean(FIREBASE_CONFIG.oAuthClientId),
      },
      allowedPermissions: ['camera', 'microphone', 'display-capture', 'geolocation'],
      blockedCapabilities: [
        'filesystem',
        'usb',
        'bluetooth',
        'serial',
        'hid',
        'midi',
        'payment',
        'browsing-topics',
      ],
      timestamp: Date.now(),
    });
  });

  // Streaming Chat Endpoint (SSE) with Real-Time Public API Feeds, URL & Maps Grounding
  app.post('/api/chat', async (req: AuthedRequest, res: Response) => {
    const isAuthenticated = Boolean(req.authUser);
    const {
      modelId: requestedModel = 'core',
      messages = [],
      liveData = true,
      quickAnswer = false,
      ecoMode = true,
      maxOutputTokens,
      language = 'English',
      memoryEnabled = true,
      memories = [],
      userLocation = null,
      clientTimeZone,
    } = req.body as {
      modelId?: VexoraModelId;
      messages?: Array<{
        role: 'user' | 'assistant';
        content: string;
        attachments?: ChatAttachment[];
      }>;
      liveData?: boolean;
      quickAnswer?: boolean;
      ecoMode?: boolean;
      maxOutputTokens?: number;
      language?: string;
      memoryEnabled?: boolean;
      memories?: MemoryItem[];
      userLocation?: { latitude: number; longitude: number } | null;
      clientTimeZone?: string;
    };

    if (!canUseModel(requestedModel, isAuthenticated)) {
      res.status(403).json({
        error: `${VEXORA_MODELS[requestedModel]?.name || 'This model'} requires a signed-in account. Guest users have access to VEXORA Core.`,
      });
      return;
    }

    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'At least one message is required.' });
      return;
    }

    const effectiveMessages = ecoMode
      ? trimConversationHistory(messages, ECO_HISTORY_WINDOW).messages
      : messages;

    const latestUserText =
      [...effectiveMessages].reverse().find((m) => m.role === 'user')?.content || '';
    const autoGrounding = detectChatGroundingIntent(latestUserText, false);

    let liveContext: {
      contextText: string;
      sources: GroundingSource[];
      categories: string[];
    } = { contextText: '', sources: [], categories: [] };

    if (liveData) {
      try {
        liveContext = await fetchRealTimeChatContext(latestUserText, {
          userLocation,
          clientTimeZone: typeof clientTimeZone === 'string' ? clientTimeZone : undefined,
          forceLive: false,
        });
      } catch (err) {
        console.warn('Real-time chat context fetch skipped:', err);
      }
    }

    const executionPlan = resolveChatExecutionPlan({
      modelId: requestedModel,
      ecoMode: Boolean(ecoMode),
      quickAnswer: Boolean(quickAnswer),
      maxOutputTokensOverride: maxOutputTokens,
    });
    const exactMath = evaluateExactMathExpression(latestUserText);
    const hasLiveContext = Boolean(liveContext.contextText);
    const baseSystemInstruction = buildSystemInstruction({
      modelId: requestedModel,
      language,
      quickAnswerMode: Boolean(quickAnswer),
      webSearchEnabled: hasLiveContext || autoGrounding.useUrlContext,
      memoryEnabled: Boolean(memoryEnabled),
      memories: Array.isArray(memories) ? memories : [],
      ecoMode: Boolean(ecoMode),
    });

    const systemParts = [baseSystemInstruction];
    if (liveContext.contextText) {
      systemParts.push(liveContext.contextText);
    }
    if (exactMath) {
      systemParts.push(
        `EXACT VERIFIED ARITHMETIC REFERENCE: ${exactMath.formattedExpression} = ${exactMath.result}. Always state this exact evaluated numeric/decimal answer and never output "$", LaTeX commands, or "^" caret notation.`
      );
    }
    const systemInstruction = systemParts.join('\n\n');

    const contents: Content[] = effectiveMessages.map((msg) => ({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: buildContentParts(msg.content || ' ', msg.attachments),
    }));

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const ai = getAiClient();
      const collectedSources: GroundingSource[] = [];
      const seenUris = new Set<string>();

      for (const liveSrc of liveContext.sources) {
        if (liveSrc.uri && !seenUris.has(liveSrc.uri)) {
          seenUris.add(liveSrc.uri);
          collectedSources.push(liveSrc);
        }
      }

      const addSources = (meta: unknown) => {
        if (!meta) return;
        for (const src of extractGroundingSources(meta)) {
          if (!seenUris.has(src.uri)) {
            seenUris.add(src.uri);
            collectedSources.push(src);
          }
        }
      };

      if (hasLiveContext) {
        sendEvent('meta', {
          usedLiveData: true,
          categories: liveContext.categories,
        });
      }

      const stream = streamGeminiWithRetry({
        ai,
        model: executionPlan.geminiModel,
        thinkingLevel: mapThinkingLevel(executionPlan.thinkingLevel),
        maxOutputTokens: executionPlan.maxOutputTokens,
        contents,
        systemInstruction,
        useGoogleSearch: false,
        useUrlContext: autoGrounding.useUrlContext,
        useGoogleMaps: autoGrounding.useGoogleMaps,
        userLocation,
      });

      for await (const chunk of stream) {
        const text = chunk.text;
        if (text) {
          sendEvent('chunk', { text });
        }
        addSources(chunk.candidates?.[0]?.groundingMetadata);
      }

      if (collectedSources.length > 0) {
        sendEvent('sources', { sources: collectedSources });
      }
      sendEvent('done', { ok: true });
      res.end();
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      sendEvent('error', { error: formatted.message, status: formatted.status });
      res.end();
    }
  });

  // Specialized AI Tools Endpoint (SSE Streaming)
  app.post('/api/tools/run', async (req: AuthedRequest, res: Response) => {
    const isAuthenticated = Boolean(req.authUser);
    const {
      toolId,
      prompt,
      extraInput = '',
      modelId: requestedModel = 'core',
      liveData = true,
      language = 'English',
      attachments = [],
      clientTimeZone,
    } = req.body as {
      toolId?: string;
      prompt?: string;
      extraInput?: string;
      modelId?: VexoraModelId;
      liveData?: boolean;
      language?: string;
      attachments?: ChatAttachment[];
      clientTimeZone?: string;
    };

    const tool = AI_TOOLS_CATALOG.find((t) => t.id === toolId);
    if (!tool) {
      res.status(404).json({ error: 'Unknown AI tool requested.' });
      return;
    }
    if (tool.comingSoon) {
      res.status(501).json({
        error: tool.comingSoonReason || `${tool.name} is coming soon.`,
      });
      return;
    }
    if (!canUseModel(requestedModel, isAuthenticated)) {
      res.status(403).json({
        error: `${VEXORA_MODELS[requestedModel]?.name || 'This model'} requires sign-in. Guests can use VEXORA Core.`,
      });
      return;
    }
    if (!prompt?.trim() && (!Array.isArray(attachments) || attachments.length === 0)) {
      res.status(400).json({ error: 'Please provide input text or attach a file.' });
      return;
    }

    const modelSpec = VEXORA_MODELS[requestedModel];
    const toolDirectives: Record<string, string> = {
      'math-solver': 'You are the VEXORA Math Solver. Provide clear step-by-step derivations, verify every step, and highlight the final answer clearly.',
      'code-generator': 'You are the VEXORA Code Generator. Write clean, idiomatic, production-grade code with brief architectural notes and edge-case handling.',
      'study-assistant': 'You are the VEXORA Study Assistant. Teach intuitively using structured breakdowns, real-world analogies, key takeaways, and 2 quick self-check questions.',
      'translator': 'You are the VEXORA Translator. Deliver an accurate, natural translation preserving nuance and tone, plus brief cultural/terminology notes if helpful.',
      'document-analyzer': 'You are the VEXORA Document Analyzer. Extract an executive overview, key points, entities/metrics, risks/gaps, and recommended next actions.',
      'pdf-reader': 'You are the VEXORA PDF Reader. Carefully inspect the attached PDF or document content, answer the user question accurately, and cite sections.',
      'text-summarizer': 'You are the VEXORA Text Summarizer. Produce a crisp, high-signal summary matching the requested format without losing critical facts.',
      'creative-writer': 'You are the VEXORA Creative Writer. Craft vivid, engaging, original prose with strong voice, pacing, and imagery.',
      'research-assistant': 'You are the VEXORA Research Assistant. Synthesize accurate, well-organized research findings, clearly distinguishing attached real-time telemetry from general knowledge.',
      'brainstorming': 'You are the VEXORA Brainstorming Partner. Generate diverse, practical, and non-obvious ideas grouped by strategic angle.',
      'presentation-creator': 'You are the VEXORA Presentation Creator. Output a clean slide-by-slide deck outline with Slide Title, Key Bullets, Visual Concept, and Speaker Notes.',
      'email-writer': 'You are the VEXORA Email Writer. Provide a clear Subject line and polished email body tailored to the requested tone and context.',
      'quiz-generator': 'You are the VEXORA Quiz Generator. Create well-crafted questions (multiple choice & short answer) followed by a clearly separated Answer Key with brief explanations.',
      'data-analyzer': 'You are the VEXORA Data Analyzer. Inspect the dataset or metrics, identify key patterns, outliers, summary statistics, and actionable insights in Markdown tables.',
      'video-analyzer': 'You are the VEXORA Video & Media Analyzer. Watch and listen carefully to the attached video. Provide a concise executive overview, a timestamped scene/event breakdown (MM:SS), key spoken quotes or audio cues, and actionable takeaways.',
    };

    const exactToolMath = evaluateExactMathExpression(prompt || '');
    const autoToolGrounding = detectChatGroundingIntent(prompt || '', false);

    let toolLiveContext: {
      contextText: string;
      sources: GroundingSource[];
      categories: string[];
    } = { contextText: '', sources: [], categories: [] };

    if (liveData) {
      try {
        toolLiveContext = await fetchRealTimeChatContext(prompt || '', {
          clientTimeZone: typeof clientTimeZone === 'string' ? clientTimeZone : undefined,
          forceLive: false,
        });
      } catch (err) {
        console.warn('Real-time tool context skipped:', err);
      }
    }

    const systemInstruction = [
      toolDirectives[tool.id] || `You are ${tool.name} inside VEXORA AI.`,
      `Current UTC date: ${new Date().toISOString().slice(0, 10)}. Output language: ${language}.`,
      'Lead directly with a high-signal, accurate, complete response—skip filler preambles. When writing code, deliver complete runnable implementations covering edge cases. Verify facts and state uncertainty honestly if something cannot be verified.',
      'Compute every arithmetic, power, and decimal value accurately without floating-point errors. Never output "$", "$$", "\\(...\\)", LaTeX commands (such as "\\frac", "\\times", "\\sqrt", "\\%"), or raw "^" caret notation in answers—use exact evaluated values and clean Unicode symbols (², ³, ×, ÷, √, 1/2). Only use "$" for real currency prices.',
      ...(toolLiveContext.contextText ? [toolLiveContext.contextText] : []),
      ...(exactToolMath
        ? [
            `EXACT VERIFIED ARITHMETIC REFERENCE: ${exactToolMath.formattedExpression} = ${exactToolMath.result}. State this exact value clearly without $, LaTeX, or ^ symbols.`,
          ]
        : []),
      'Format cleanly in Markdown.',
    ].join('\n\n');

    const fullPrompt = extraInput.trim()
      ? `${tool.extraFieldLabel || 'Parameter'}: ${extraInput.trim()}\n\n${prompt?.trim() || 'Analyze the attached file.'}`
      : prompt?.trim() || 'Analyze the attached file.';

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const ai = getAiClient();
      const stream = streamGeminiWithRetry({
        ai,
        model: modelSpec.geminiModel,
        thinkingLevel: mapThinkingLevel(modelSpec.thinkingLevel),
        contents: [{ role: 'user', parts: buildContentParts(fullPrompt, attachments) }],
        systemInstruction,
        useGoogleSearch: false,
        useUrlContext: autoToolGrounding.useUrlContext,
      });

      const sources: GroundingSource[] = [];
      const seen = new Set<string>();
      for (const liveSrc of toolLiveContext.sources) {
        if (liveSrc.uri && !seen.has(liveSrc.uri)) {
          seen.add(liveSrc.uri);
          sources.push(liveSrc);
        }
      }
      for await (const chunk of stream) {
        if (chunk.text) {
          sendEvent('chunk', { text: chunk.text });
        }
        const meta = chunk.candidates?.[0]?.groundingMetadata;
        if (meta) {
          for (const src of extractGroundingSources(meta)) {
            if (!seen.has(src.uri)) {
              seen.add(src.uri);
              sources.push(src);
            }
          }
        }
      }
      if (sources.length > 0) {
        sendEvent('sources', { sources });
      }
      sendEvent('done', { ok: true });
      res.end();
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      sendEvent('error', { error: formatted.message, status: formatted.status });
      res.end();
    }
  });

  // Neural TTS Endpoint (gemini-3.8-flash-lite-tts)
  app.post('/api/tts', async (req: Request, res: Response) => {
    const { text, voiceName = 'Kore' } = req.body as {
      text?: string;
      voiceName?: string;
    };
    const cleanText = String(text || '')
      .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
      .replace(/[#*_`>]/g, '')
      .trim()
      .slice(0, 1800);

    if (!cleanText) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }

    const allowedVoices = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'];
    const safeVoice = allowedVoices.includes(voiceName) ? voiceName : 'Kore';

    try {
      const ttsAi = getTtsAiClient();
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style: 'Clear, natural, intelligent digital assistant',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'TTS model returned no audio data.' });
        return;
      }
      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Google Maps Platform: Geocoding REST Proxy (avoids browser CORS & protects key on server requests)
  app.get('/api/google/geocode', async (req: Request, res: Response) => {
    const mapsKey = getMapsApiKey();
    if (!mapsKey) {
      res.status(503).json({ error: 'Google Maps API key is not configured.' });
      return;
    }
    const address = String(req.query.address || '').trim();
    if (!address) {
      res.status(400).json({ error: 'Address query is required.' });
      return;
    }

    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('address', address);
      url.searchParams.set('key', mapsKey);
      const resp = await fetch(url.toString());
      const data = (await resp.json()) as {
        status?: string;
        error_message?: string;
        results?: Array<{
          formatted_address?: string;
          geometry?: { location?: { lat?: number; lng?: number } };
        }>;
      };

      if (data.status === 'OVER_QUERY_LIMIT' || resp.status === 429) {
        res.status(429).json({
          error: data.error_message || 'Google Maps Platform quota reached.',
          quotaExceeded: true,
        });
        return;
      }

      if (data.status !== 'OK' || !data.results?.[0]?.geometry?.location) {
        res.status(404).json({
          error: data.error_message || `No matching coordinates found for "${address}".`,
        });
        return;
      }

      const first = data.results[0];
      res.json({
        lat: first.geometry!.location!.lat,
        lng: first.geometry!.location!.lng,
        formattedAddress: first.formatted_address || address,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Geocoding lookup failed.',
      });
    }
  });

  // Google Maps Platform: Places API (New) Server Proxy (+ free Gemini Search fallback)
  app.post('/api/google/places', async (req: Request, res: Response) => {
    const mapsKey = getMapsApiKey();
    const { query: textQuery, lat, lng, openNow = false } = req.body as {
      query?: string;
      lat?: number;
      lng?: number;
      openNow?: boolean;
    };

    if (!textQuery?.trim()) {
      res.status(400).json({ error: 'Place search query is required.' });
      return;
    }

    let mapsQuotaHit = false;
    let mapsStatusMessage = '';

    if (mapsKey) {
      try {
        const body: Record<string, unknown> = {
          textQuery: textQuery.trim(),
          pageSize: 8,
          ...(openNow ? { openNow: true } : {}),
        };
        if (typeof lat === 'number' && typeof lng === 'number') {
          body.locationBias = {
            circle: {
              center: { latitude: lat, longitude: lng },
              radius: 15000,
            },
          };
        }

        const resp = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsKey,
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
            'X-Goog-FieldMask':
              'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.googleMapsUri,places.primaryTypeDisplayName',
          },
          body: JSON.stringify(body),
        });

        const data = (await resp.json()) as {
          places?: Array<{
            id?: string;
            displayName?: { text?: string };
            formattedAddress?: string;
            location?: { latitude?: number; longitude?: number };
            rating?: number;
            userRatingCount?: number;
            googleMapsUri?: string;
            primaryTypeDisplayName?: { text?: string };
          }>;
          error?: { status?: string; message?: string };
        };

        if (resp.ok) {
          res.json({
            source: 'google_places_api',
            places: (data.places || []).map((p) => ({
              id: p.id || Math.random().toString(36).slice(2),
              name: p.displayName?.text || 'Unnamed Place',
              address: p.formattedAddress || '',
              lat: p.location?.latitude ?? 0,
              lng: p.location?.longitude ?? 0,
              rating: p.rating,
              userRatingCount: p.userRatingCount,
              googleMapsUri: p.googleMapsUri,
              category: p.primaryTypeDisplayName?.text || '',
            })),
          });
          return;
        }

        mapsQuotaHit = resp.status === 429 || data.error?.status === 'RESOURCE_EXHAUSTED';
        mapsStatusMessage =
          data.error?.message || `Places API returned ${resp.status}`;
      } catch (err) {
        mapsStatusMessage = err instanceof Error ? err.message : 'Places API unreachable';
      }
    } else {
      mapsStatusMessage = 'Google Maps API key not configured.';
    }

    // Transparent free GEMINI_API_KEY + Google Search grounding fallback
    try {
      const ai = getAiClient();
      const coordHint =
        typeof lat === 'number' && typeof lng === 'number'
          ? ` near coordinates (${lat.toFixed(3)}, ${lng.toFixed(3)})`
          : '';
      const searchResp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Find top recommended real places matching "${textQuery.trim()}"${coordHint}. Provide names, neighborhoods/addresses, ratings or highlights, and concise bullet points.`,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
      res.status(mapsQuotaHit ? 429 : 200).json({
        source: 'gemini_search_fallback',
        places: [],
        quotaExceeded: mapsQuotaHit,
        fallbackNotice: mapsStatusMessage,
        fallbackMarkdown: searchResp.text || '',
        sources: extractGroundingSources(searchResp.candidates?.[0]?.groundingMetadata),
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(mapsQuotaHit ? 429 : formatted.status).json({
        error: mapsStatusMessage || formatted.message,
        quotaExceeded: mapsQuotaHit,
      });
    }
  });

  // Google Maps Platform: Routes API computeRoutes Server Proxy (+ free Gemini Search fallback)
  app.post('/api/google/routes', async (req: Request, res: Response) => {
    const mapsKey = getMapsApiKey();
    const { origin, destination, travelMode = 'DRIVE' } = req.body as {
      origin?: string;
      destination?: string;
      travelMode?: 'DRIVE' | 'WALK' | 'BICYCLE' | 'TRANSIT';
    };

    if (!origin?.trim() || !destination?.trim()) {
      res.status(400).json({ error: 'Origin and destination are required.' });
      return;
    }

    const allowedModes = ['DRIVE', 'WALK', 'BICYCLE', 'TRANSIT'];
    const safeMode = allowedModes.includes(travelMode) ? travelMode : 'DRIVE';
    let mapsQuotaHit = false;
    let mapsStatusMessage = '';

    if (mapsKey) {
      try {
        const resp = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsKey,
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
            'X-Goog-FieldMask':
              'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.steps.navigationInstruction,routes.legs.steps.distanceMeters',
          },
          body: JSON.stringify({
            origin: { address: origin.trim() },
            destination: { address: destination.trim() },
            travelMode: safeMode,
            ...(safeMode === 'DRIVE' ? { routingPreference: 'TRAFFIC_AWARE' } : {}),
            units: 'METRIC',
          }),
        });

        const data = (await resp.json()) as {
          routes?: Array<{
            distanceMeters?: number;
            duration?: string;
            polyline?: { encodedPolyline?: string };
            legs?: Array<{
              steps?: Array<{
                distanceMeters?: number;
                navigationInstruction?: { maneuver?: string; instructions?: string };
              }>;
            }>;
          }>;
          error?: { status?: string; message?: string };
        };

        if (resp.ok && data.routes?.[0]) {
          const route = data.routes[0];
          res.json({
            source: 'google_routes_api',
            distanceMeters: route.distanceMeters ?? 0,
            duration: route.duration || '0s',
            encodedPolyline: route.polyline?.encodedPolyline || '',
            steps: (route.legs?.[0]?.steps || []).map((s) => ({
              instruction: s.navigationInstruction?.instructions || '',
              maneuver: s.navigationInstruction?.maneuver || '',
              distanceMeters: s.distanceMeters ?? 0,
            })),
          });
          return;
        }

        mapsQuotaHit = resp.status === 429 || data.error?.status === 'RESOURCE_EXHAUSTED';
        mapsStatusMessage =
          data.error?.message ||
          (!resp.ok ? `Routes API error (${resp.status})` : 'No direct route found.');
      } catch (err) {
        mapsStatusMessage = err instanceof Error ? err.message : 'Routes API unreachable';
      }
    } else {
      mapsStatusMessage = 'Google Maps API key not configured.';
    }

    // Transparent free GEMINI_API_KEY route guidance fallback
    try {
      const ai = getAiClient();
      const routeResp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Provide clear ${safeMode.toLowerCase()} route directions, estimated distance, travel time, and key waypoints from "${origin.trim()}" to "${destination.trim()}". Format cleanly in Markdown.`,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
      res.status(mapsQuotaHit ? 429 : 200).json({
        source: 'gemini_search_fallback',
        quotaExceeded: mapsQuotaHit,
        fallbackNotice: mapsStatusMessage,
        fallbackMarkdown: routeResp.text || '',
        sources: extractGroundingSources(routeResp.candidates?.[0]?.groundingMetadata),
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(mapsQuotaHit ? 429 : formatted.status).json({
        error: mapsStatusMessage || formatted.message,
        quotaExceeded: mapsQuotaHit,
      });
    }
  });

  // Google Maps Platform: Weather API Proxy (+ optional live search fallback if Weather API disabled on project)
  app.get('/api/google/weather', async (req: Request, res: Response) => {
    const mapsKey = getMapsApiKey();
    const locationQuery = String(req.query.location || '').trim();
    const unitsSystem = req.query.unitsSystem === 'IMPERIAL' ? 'IMPERIAL' : 'METRIC';
    let lat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
    let lng = req.query.lng !== undefined ? Number(req.query.lng) : NaN;
    let resolvedName = locationQuery || `${lat.toFixed(2)}, ${lng.toFixed(2)}`;

    if (mapsKey && (!Number.isFinite(lat) || !Number.isFinite(lng)) && locationQuery) {
      try {
        const geoUrl = new URL('https://maps.googleapis.com/maps/api/geocode/json');
        geoUrl.searchParams.set('address', locationQuery);
        geoUrl.searchParams.set('key', mapsKey);
        const geoResp = await fetch(geoUrl.toString());
        const geoData = (await geoResp.json()) as {
          status?: string;
          results?: Array<{
            formatted_address?: string;
            geometry?: { location?: { lat?: number; lng?: number } };
          }>;
        };
        if (geoData.results?.[0]?.geometry?.location) {
          lat = geoData.results[0].geometry.location.lat ?? NaN;
          lng = geoData.results[0].geometry.location.lng ?? NaN;
          resolvedName = geoData.results[0].formatted_address || locationQuery;
        }
      } catch {
        // handled below
      }
    }

    if (mapsKey && Number.isFinite(lat) && Number.isFinite(lng)) {
      try {
        const currentUrl = new URL('https://weather.googleapis.com/v1/currentConditions:lookup');
        currentUrl.searchParams.set('key', mapsKey);
        currentUrl.searchParams.set('location.latitude', String(lat));
        currentUrl.searchParams.set('location.longitude', String(lng));
        currentUrl.searchParams.set('unitsSystem', unitsSystem);

        const dailyUrl = new URL('https://weather.googleapis.com/v1/forecast/days:lookup');
        dailyUrl.searchParams.set('key', mapsKey);
        dailyUrl.searchParams.set('location.latitude', String(lat));
        dailyUrl.searchParams.set('location.longitude', String(lng));
        dailyUrl.searchParams.set('days', '5');
        dailyUrl.searchParams.set('unitsSystem', unitsSystem);

        const headers = { 'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio' };
        const [curResp, dayResp] = await Promise.all([
          fetch(currentUrl.toString(), { headers }),
          fetch(dailyUrl.toString(), { headers }),
        ]);

        if (curResp.status === 429 || dayResp.status === 429) {
          res.status(429).json({ error: 'Google Weather API quota reached.', quotaExceeded: true });
          return;
        }

        if (curResp.ok) {
          const current = (await curResp.json()) as Record<string, unknown>;
          const forecast = dayResp.ok ? ((await dayResp.json()) as Record<string, unknown>) : null;
          res.json({
            source: 'google_weather_api',
            locationName: resolvedName,
            lat,
            lng,
            current,
            forecastDays: Array.isArray(forecast?.forecastDays) ? forecast.forecastDays : [],
          });
          return;
        }

        const errData = (await curResp.json().catch(() => ({}))) as {
          error?: { message?: string; status?: string };
        };
        if (curResp.status === 403 || curResp.status === 404) {
          // If Google Weather API is not yet enabled on the Cloud project/demo key,
          // attempt transparent live Google Search weather grounding so users still get real current data,
          // while clearly reporting the Weather API enablement status.
          const ai = getAiClient();
          const searchResp = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `What is the current live weather and 3-day outlook in ${resolvedName}? Keep it concise with temperature, humidity, wind, and conditions.`,
            config: {
              tools: [{ googleSearch: {} }],
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            },
          });
          const sources = extractGroundingSources(
            searchResp.candidates?.[0]?.groundingMetadata
          );
          res.json({
            source: 'google_search_weather_fallback',
            weatherApiStatus:
              errData.error?.message ||
              'Google Maps Platform Weather API is not enabled on this API key/project.',
            locationName: resolvedName,
            lat,
            lng,
            summaryMarkdown: searchResp.text || '',
            sources,
          });
          return;
        }

        res.status(curResp.status).json({
          error: errData.error?.message || `Weather API error (${curResp.status})`,
        });
        return;
      } catch (err) {
        const formatted = parseReadableGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
        return;
      }
    }

    if (!locationQuery) {
      res.status(400).json({ error: 'Provide a city/location or coordinates for weather.' });
      return;
    }

    try {
      const ai = getAiClient();
      const searchResp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `What is the current live weather and short forecast in ${locationQuery}? Provide temperature, conditions, humidity, and wind clearly.`,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
      res.json({
        source: 'google_search_weather_fallback',
        weatherApiStatus: mapsKey
          ? 'Could not geocode location coordinates for direct Weather API lookup.'
          : 'VITE_GOOGLE_MAPS_API_KEY not configured.',
        locationName: locationQuery,
        summaryMarkdown: searchResp.text || '',
        sources: extractGroundingSources(searchResp.candidates?.[0]?.groundingMetadata),
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Google News Briefing via Gemini Live Google Search Grounding
  app.post('/api/google/news', async (req: Request, res: Response) => {
    const { topic = 'top world technology and business headlines', language = 'English' } =
      req.body as { topic?: string; language?: string };

    try {
      const ai = getAiClient();
      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Find the latest verified current news headlines about "${topic}". Summarize the top 5 stories clearly with dates/outlets in ${language}.`,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      res.json({
        markdown: resp.text || 'No live news results returned.',
        sources: extractGroundingSources(resp.candidates?.[0]?.groundingMetadata),
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Google Translate via Gemini Neural Engine
  app.post('/api/google/translate', async (req: Request, res: Response) => {
    const {
      text = '',
      targetLanguage = 'Spanish',
      sourceLanguage = 'Auto-detect',
    } = req.body as {
      text?: string;
      targetLanguage?: string;
      sourceLanguage?: string;
    };

    if (!text.trim()) {
      res.status(400).json({ error: 'Text to translate is required.' });
      return;
    }

    try {
      const ai = getAiClient();
      const resp = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: `Translate the following text from ${sourceLanguage} into ${targetLanguage}. Provide the direct translation first, followed by a brief pronunciation or nuance note only if helpful.\n\nText:\n${text.trim()}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
      res.json({
        translation: resp.text || '',
        targetLanguage,
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // YouTube Search & Authorized Channel Inspector
  app.post('/api/google/youtube', async (req: Request, res: Response) => {
    const { query: q = '', includeMyChannel = false } = req.body as {
      query?: string;
      includeMyChannel?: boolean;
    };
    const oauthToken = String(req.headers['x-google-access-token'] || '').trim();
    const ytKey = (process.env.YOUTUBE_API_KEY || '').trim();

    if (oauthToken || ytKey) {
      try {
        const items: Array<{
          id: string;
          title: string;
          channelTitle: string;
          publishedAt: string;
          thumbnail?: string;
          url: string;
        }> = [];
        let channelInfo: { title: string; subscriberCount?: string; viewCount?: string } | null =
          null;

        if (q.trim()) {
          const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
          searchUrl.searchParams.set('part', 'snippet');
          searchUrl.searchParams.set('type', 'video');
          searchUrl.searchParams.set('maxResults', '8');
          searchUrl.searchParams.set('q', q.trim());
          if (!oauthToken && ytKey) searchUrl.searchParams.set('key', ytKey);

          const ytResp = await fetch(searchUrl.toString(), {
            headers: oauthToken ? { Authorization: `Bearer ${oauthToken}` } : undefined,
          });

          if (!ytResp.ok) {
            const errJson = (await ytResp.json().catch(() => ({}))) as {
              error?: { message?: string };
            };
            res.status(ytResp.status).json({
              error:
                errJson.error?.message ||
                `YouTube Data API returned ${ytResp.status}. Ensure YouTube Data API v3 is enabled in Google Cloud Console.`,
              setupRequired: true,
            });
            return;
          }

          const ytData = (await ytResp.json()) as {
            items?: Array<{
              id?: { videoId?: string };
              snippet?: {
                title?: string;
                channelTitle?: string;
                publishedAt?: string;
                thumbnails?: { medium?: { url?: string } };
              };
            }>;
          };

          for (const it of ytData.items || []) {
            const vid = it.id?.videoId;
            if (!vid) continue;
            items.push({
              id: vid,
              title: it.snippet?.title || 'YouTube Video',
              channelTitle: it.snippet?.channelTitle || '',
              publishedAt: it.snippet?.publishedAt || '',
              thumbnail: it.snippet?.thumbnails?.medium?.url,
              url: `https://www.youtube.com/watch?v=${vid}`,
            });
          }
        }

        if (includeMyChannel && oauthToken) {
          const chResp = await fetch(
            'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
            { headers: { Authorization: `Bearer ${oauthToken}` } }
          );
          if (chResp.ok) {
            const chData = (await chResp.json()) as {
              items?: Array<{
                snippet?: { title?: string };
                statistics?: { subscriberCount?: string; viewCount?: string };
              }>;
            };
            const first = chData.items?.[0];
            if (first) {
              channelInfo = {
                title: first.snippet?.title || 'My YouTube Channel',
                subscriberCount: first.statistics?.subscriberCount,
                viewCount: first.statistics?.viewCount,
              };
            }
          }
        }

        res.json({ mode: oauthToken ? 'youtube_oauth' : 'youtube_api_key', items, channelInfo });
        return;
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'YouTube lookup failed.',
        });
        return;
      }
    }

    // Honest Web Search discovery fallback for public YouTube videos when neither OAuth nor YOUTUBE_API_KEY is connected
    if (!q.trim()) {
      res.status(400).json({
        error: 'Provide a search query or connect YouTube permission.',
        setupRequired: true,
      });
      return;
    }

    try {
      const ai = getAiClient();
      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Find relevant public YouTube videos about "${q.trim()}" (site:youtube.com). Summarize the best matches clearly.`,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
      res.json({
        mode: 'web_search_fallback',
        items: [],
        markdown: resp.text || '',
        sources: extractGroundingSources(resp.candidates?.[0]?.groundingMetadata),
      });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Unified AI Command Router for Text & Voice Google Commands
  app.post('/api/google/command', async (req: Request, res: Response) => {
    const { command = '' } = req.body as { command?: string };
    if (!command.trim()) {
      res.status(400).json({ error: 'Command text is required.' });
      return;
    }

    const prompt = [
      'You are the VEXORA Google Ecosystem Command Router.',
      'Convert the user request into a single JSON object (NO markdown fences) matching this schema:',
      '{',
      '  "service": "maps" | "weather" | "search" | "news" | "translate" | "gmail" | "drive" | "calendar" | "docs" | "sheets" | "meet" | "tasks" | "contacts" | "youtube" | "photos",',
      '  "intent": "weather_lookup" | "maps_places" | "maps_route" | "search_web" | "news_brief" | "translate_text" | "gmail_list" | "gmail_send" | "drive_list" | "calendar_list" | "calendar_create" | "docs_create" | "sheets_create" | "meet_create" | "tasks_list" | "tasks_create" | "contacts_search" | "youtube_search" | "photos_status" | "unknown",',
      '  "summary": "Plain-English one-sentence description of the action",',
      '  "params": {',
      '    // weather_lookup: { "location": "..." }',
      '    // maps_places: { "query": "..." }',
      '    // maps_route: { "origin": "...", "destination": "...", "travelMode": "DRIVE"|"WALK"|"TRANSIT"|"BICYCLE" }',
      '    // search_web: { "query": "..." }',
      '    // news_brief: { "topic": "..." }',
      '    // translate_text: { "text": "...", "targetLanguage": "..." }',
      '    // gmail_list: { "query": "..." }',
      '    // gmail_send: { "to": "...", "subject": "...", "body": "..." }',
      '    // drive_list: { "query": "..." }',
      '    // calendar_list: {}',
      '    // calendar_create: { "summary": "...", "startIso": "ISO8601 or empty", "durationMinutes": "60", "includeMeetLink": "true"|"false" }',
      '    // docs_create: { "title": "...", "initialText": "..." }',
      '    // sheets_create: { "title": "...", "headers": "Comma,Separated,Headers" }',
      '    // meet_create: {}',
      '    // tasks_list: {}',
      '    // tasks_create: { "title": "...", "notes": "..." }',
      '    // contacts_search: { "query": "..." }',
      '    // youtube_search: { "query": "..." }',
      '    // photos_status: {}',
      '  }',
      '}',
      `Current local ISO time reference: ${new Date().toISOString()}`,
      `User command: ${command.trim()}`,
    ].join('\n');

    try {
      const ai = getAiClient();
      const resp = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
      const parsed = parseGoogleCommandPayload(resp.text || '');
      if (!parsed) {
        res.json({
          parsed: {
            service: 'search',
            intent: 'search_web',
            summary: `Search Google for "${command.trim()}"`,
            requiresConfirmation: false,
            params: { query: command.trim() },
          },
        });
        return;
      }
      res.json({ parsed });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Free Gemini API Key Workspace Drafting (Email, Docs, Sheets/CSV, Calendar, Tasks)
  app.post('/api/google/workspace-draft', async (req: Request, res: Response) => {
    const {
      type = 'email',
      prompt = '',
      language = 'English',
    } = req.body as {
      type?: 'email' | 'doc' | 'sheet' | 'calendar' | 'task';
      prompt?: string;
      language?: string;
    };

    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) {
      res.status(400).json({ error: 'Please enter a brief description of what to draft.' });
      return;
    }

    const instructions: Record<string, string> = {
      email:
        'Return ONLY a raw JSON object with keys {"subject": string, "body": string}. Draft a clear, professional email.',
      doc:
        'Return ONLY a raw JSON object with keys {"title": string, "content": string}. Write a clean structured Markdown document.',
      sheet:
        'Return ONLY a raw JSON object with keys {"title": string, "headers": string, "csv": string}. "headers" is comma-separated column names, and "csv" includes the header row plus 5 realistic structured rows in valid CSV format.',
      calendar:
        'Return ONLY a raw JSON object with keys {"summary": string, "agenda": string, "durationMinutes": number}. Write a crisp meeting title and Markdown agenda.',
      task:
        'Return ONLY a raw JSON object with keys {"tasks": Array<{"title": string, "notes": string}>}. Generate 4-6 clear actionable tasks.',
    };

    try {
      const ai = getAiClient();
      const resp = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: `${instructions[type] || instructions.email}\nOutput language: ${language}.\nNo markdown code fences around the JSON.\n\nUser request:\n${cleanPrompt}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });
      const raw = (resp.text || '').trim();
      const jsonStart = raw.indexOf('{');
      const jsonEnd = raw.lastIndexOf('}');
      if (jsonStart !== -1 && jsonEnd > jsonStart) {
        try {
          const parsed = JSON.parse(raw.slice(jsonStart, jsonEnd + 1)) as Record<string, unknown>;
          res.json({ type, draft: parsed });
          return;
        } catch {
          // fall through to structured text fallback
        }
      }
      res.json({ type, draft: { rawText: raw } });
    } catch (err) {
      const formatted = parseReadableGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Free-Tier New Gemini API Capabilities Routes
  registerGeminiFreeRoutes(app);

  // Real-Time Free Public Web APIs (Open-Meteo, CoinGecko, Frankfurter, HN, Spaceflight, USGS, ISS, Wikipedia)
  registerLiveWebRoutes(app);

  const httpServer = http.createServer(app);
  attachLiveWebSocketServer(httpServer);

  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const isCloudRunRuntime = Boolean(process.env.K_SERVICE || process.env.K_REVISION);
  const isProductionMode =
    process.env.NODE_ENV === 'production' ||
    (isCloudRunRuntime && fs.existsSync(distIndexPath));

  // Mount Vite in dev or static dist in production
  if (!isProductionMode) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(async (req: Request, res: Response, next: NextFunction) => {
      if (
        req.method === 'GET' &&
        !req.path.startsWith('/api/') &&
        !req.path.startsWith('/ws/') &&
        (req.path === '/' || req.path === '/index.html')
      ) {
        try {
          const rawHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
          const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
          const finalHtml = injectVerificationAndSeoHtml(transformed, req);
          res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(finalHtml);
          return;
        } catch (err) {
          vite.ssrFixStacktrace(err as Error);
          next(err);
          return;
        }
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const cachedDistHtml = fs.existsSync(distIndexPath)
      ? fs.readFileSync(distIndexPath, 'utf8')
      : '';
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1y',
        immutable: true,
        setHeaders(staticRes, filePath) {
          if (
            filePath.endsWith(`${path.sep}sw.js`) ||
            filePath.endsWith(`${path.sep}registerSW.js`) ||
            filePath.endsWith(`${path.sep}manifest.webmanifest`) ||
            filePath.endsWith(`${path.sep}index.html`)
          ) {
            staticRes.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (
        (req.method !== 'GET' && req.method !== 'HEAD') ||
        req.path.startsWith('/api/') ||
        req.path.startsWith('/ws/')
      ) {
        next();
        return;
      }
      if (!cachedDistHtml) {
        res.status(503).type('text/plain').send('Application bundle is not built yet.');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res
        .status(200)
        .type('text/html; charset=utf-8')
        .send(injectVerificationAndSeoHtml(cachedDistHtml, req));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`VEXORA AI server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VEXORA AI server:', err);
  process.exit(1);
});
