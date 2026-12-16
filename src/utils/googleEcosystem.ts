export type GoogleServiceId =
  | 'maps'
  | 'weather'
  | 'search'
  | 'news'
  | 'translate'
  | 'gmail'
  | 'drive'
  | 'calendar'
  | 'docs'
  | 'sheets'
  | 'meet'
  | 'tasks'
  | 'contacts'
  | 'youtube'
  | 'photos';

export type GoogleServiceAuthMode =
  | 'maps_key'
  | 'gemini_key'
  | 'oauth'
  | 'oauth_or_key'
  | 'oauth_restricted';

export type GoogleServiceConnectionStatus =
  | 'connected'
  | 'permission_needed'
  | 'api_key_missing'
  | 'restricted_setup';

export interface GoogleServiceDefinition {
  id: GoogleServiceId;
  name: string;
  shortDesc: string;
  category: 'Maps & Intelligence' | 'Communication' | 'Workspace Files' | 'Media & Contacts';
  authMode: GoogleServiceAuthMode;
  requiredScopes: string[];
  requiredApiLabel: string;
  capabilities: string[];
  limitationsNote?: string;
}

export const GOOGLE_WORKSPACE_CONFIGURED_SCOPES: string[] = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/contacts',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

export const GOOGLE_SERVICES_CATALOG: GoogleServiceDefinition[] = [
  {
    id: 'maps',
    name: 'Google Maps & Routes',
    shortDesc: 'Interactive map, nearby places, routes & navigation instructions.',
    category: 'Maps & Intelligence',
    authMode: 'maps_key',
    requiredScopes: [],
    requiredApiLabel: 'Maps JavaScript API · Places API (New) · Routes API · Geocoding API',
    capabilities: ['Interactive 2D Map', 'Nearby & Text Place Search', 'Turn-by-Turn Routes'],
  },
  {
    id: 'weather',
    name: 'Google Weather',
    shortDesc: 'Live current conditions and 5-day meteorological forecasts.',
    category: 'Maps & Intelligence',
    authMode: 'maps_key',
    requiredScopes: [],
    requiredApiLabel: 'Google Maps Platform Weather API',
    capabilities: ['Current Conditions', '5-Day Forecast', 'Wind, UV & Precipitation'],
    limitationsNote: 'Requires Weather API enabled on your Google Maps Platform project.',
  },
  {
    id: 'search',
    name: 'Google Search',
    shortDesc: 'Real-time live web search grounding with cited sources.',
    category: 'Maps & Intelligence',
    authMode: 'gemini_key',
    requiredScopes: [],
    requiredApiLabel: 'VEXORA AI + Google Search Grounding',
    capabilities: ['Live Web Lookup', 'Source Citations', 'Fact Verification'],
  },
  {
    id: 'news',
    name: 'Google News',
    shortDesc: 'Current headlines and topic briefings grounded in live search.',
    category: 'Maps & Intelligence',
    authMode: 'gemini_key',
    requiredScopes: [],
    requiredApiLabel: 'VEXORA AI + Google Search Grounding (No official News REST API)',
    capabilities: ['Top Headlines', 'Topic Briefings', 'Verified Publisher Links'],
    limitationsNote: 'Google does not provide an official public Google News REST API; powered via live Google Search grounding.',
  },
  {
    id: 'translate',
    name: 'Google Translate',
    shortDesc: 'High-accuracy multi-language translation with tone & nuance.',
    category: 'Maps & Intelligence',
    authMode: 'gemini_key',
    requiredScopes: [],
    requiredApiLabel: 'VEXORA Neural Translation (or Cloud Translation API key)',
    capabilities: ['100+ Languages', 'Context & Nuance', 'Voice Readout'],
  },
  {
    id: 'gmail',
    name: 'Gmail',
    shortDesc: 'Read inbox threads, search messages, and send emails with confirmation.',
    category: 'Communication',
    authMode: 'oauth',
    requiredScopes: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
    ],
    requiredApiLabel: 'Gmail API',
    capabilities: ['Read Inbox & Search', 'Inspect Threads', 'Compose & Send (Confirmed)'],
  },
  {
    id: 'calendar',
    name: 'Google Calendar',
    shortDesc: 'View upcoming schedule and create events with optional Meet links.',
    category: 'Communication',
    authMode: 'oauth',
    requiredScopes: ['https://www.googleapis.com/auth/calendar.events'],
    requiredApiLabel: 'Google Calendar API',
    capabilities: ['List Events', 'Schedule Events (Confirmed)', 'Attach Meet Link'],
  },
  {
    id: 'meet',
    name: 'Google Meet',
    shortDesc: 'Create live Google Meet spaces and share instant join links.',
    category: 'Communication',
    authMode: 'oauth',
    requiredScopes: ['https://www.googleapis.com/auth/meetings.space.created'],
    requiredApiLabel: 'Google Meet REST API v2',
    capabilities: ['Create Meet Space', 'Copy Meeting URI'],
    limitationsNote: 'Recordings and transcripts require eligible Google Workspace Business/Enterprise plans.',
  },
  {
    id: 'tasks',
    name: 'Google Tasks',
    shortDesc: 'Browse task lists, create tasks/reminders, and mark items complete.',
    category: 'Communication',
    authMode: 'oauth',
    requiredScopes: ['https://www.googleapis.com/auth/tasks'],
    requiredApiLabel: 'Google Tasks API',
    capabilities: ['View Task Lists', 'Add Reminders (Confirmed)', 'Toggle Completion'],
  },
  {
    id: 'drive',
    name: 'Google Drive',
    shortDesc: 'Search, upload, download, and manage your Drive files safely.',
    category: 'Workspace Files',
    authMode: 'oauth',
    requiredScopes: [
      'https://www.googleapis.com/auth/drive.readonly',
      'https://www.googleapis.com/auth/drive.file',
    ],
    requiredApiLabel: 'Google Drive API v3',
    capabilities: ['Search & Filter Files', 'Upload Files (Confirmed)', 'Download / Trash (Confirmed)'],
  },
  {
    id: 'docs',
    name: 'Google Docs',
    shortDesc: 'Create Google Docs, read document content, and append sections.',
    category: 'Workspace Files',
    authMode: 'oauth',
    requiredScopes: [
      'https://www.googleapis.com/auth/documents',
      'https://www.googleapis.com/auth/drive.file',
    ],
    requiredApiLabel: 'Google Docs API v1',
    capabilities: ['Create Document (Confirmed)', 'Read Content', 'Append Text (Confirmed)'],
  },
  {
    id: 'sheets',
    name: 'Google Sheets',
    shortDesc: 'Create spreadsheets, read dynamic sheet tabs, and append rows.',
    category: 'Workspace Files',
    authMode: 'oauth',
    requiredScopes: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/drive.file',
    ],
    requiredApiLabel: 'Google Sheets API v4',
    capabilities: ['Create Spreadsheet (Confirmed)', 'Read Ranges', 'Append Rows (Confirmed)'],
  },
  {
    id: 'contacts',
    name: 'Google Contacts',
    shortDesc: 'Search your Google Contacts directory and save new contacts.',
    category: 'Media & Contacts',
    authMode: 'oauth',
    requiredScopes: ['https://www.googleapis.com/auth/contacts'],
    requiredApiLabel: 'Google People API v1',
    capabilities: ['Browse & Search Contacts', 'Create Contact (Confirmed)'],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    shortDesc: 'Search public videos and view authorized YouTube account info.',
    category: 'Media & Contacts',
    authMode: 'oauth_or_key',
    requiredScopes: ['https://www.googleapis.com/auth/youtube.readonly'],
    requiredApiLabel: 'YouTube Data API v3 (OAuth or YOUTUBE_API_KEY)',
    capabilities: ['Public Video Discovery', 'Authorized Channel & Search'],
    limitationsNote: 'Direct YouTube Data API calls require YouTube Data API v3 enabled in Google Cloud Console; public video lookup falls back to Web Search when unconfigured.',
  },
  {
    id: 'photos',
    name: 'Google Photos',
    shortDesc: 'Session-based media selection via Google Photos Picker API.',
    category: 'Media & Contacts',
    authMode: 'oauth_restricted',
    requiredScopes: ['https://www.googleapis.com/auth/photospicker.mediaitems.readonly'],
    requiredApiLabel: 'Google Photos Picker API (Restricted / Verification Required)',
    capabilities: ['Create Picker Session (when enabled in GCP)'],
    limitationsNote: 'Google deprecated broad library browsing scopes (photoslibrary.readonly) in March 2025. Photos access requires enabling Google Photos Picker API in GCP and OAuth verification.',
  },
];

export interface ServiceEnvironmentState {
  mapsConfigured: boolean;
  geminiConfigured: boolean;
  youtubeKeyConfigured: boolean;
  hasOAuthToken: boolean;
  grantedScopes: string[];
}

export function hasAllScopes(grantedScopes: string[], requiredScopes: string[]): boolean {
  if (requiredScopes.length === 0) return true;
  const set = new Set(grantedScopes);
  return requiredScopes.every((scope) => set.has(scope));
}

export function computeGoogleServiceStatus(
  service: GoogleServiceDefinition,
  env: ServiceEnvironmentState
): {
  status: GoogleServiceConnectionStatus;
  label: string;
} {
  if (service.authMode === 'maps_key') {
    return env.mapsConfigured
      ? { status: 'connected', label: 'API Key Active' }
      : { status: 'api_key_missing', label: 'Maps Key Needed' };
  }

  if (service.authMode === 'gemini_key') {
    return env.geminiConfigured
      ? { status: 'connected', label: 'Ready' }
      : { status: 'api_key_missing', label: 'VEXORA Key Needed' };
  }

  if (service.authMode === 'oauth') {
    if (env.hasOAuthToken && hasAllScopes(env.grantedScopes, service.requiredScopes)) {
      return { status: 'connected', label: 'Connected' };
    }
    return { status: 'permission_needed', label: 'Needs Auth' };
  }

  if (service.authMode === 'oauth_or_key') {
    if (env.hasOAuthToken && hasAllScopes(env.grantedScopes, service.requiredScopes)) {
      return { status: 'connected', label: 'Connected' };
    }
    if (env.youtubeKeyConfigured) {
      return { status: 'connected', label: 'API Key Active' };
    }
    if (env.geminiConfigured) {
      return { status: 'restricted_setup', label: 'Search · OAuth' };
    }
    return { status: 'permission_needed', label: 'Setup Needed' };
  }

  // oauth_restricted (Google Photos)
  if (env.hasOAuthToken && hasAllScopes(env.grantedScopes, service.requiredScopes)) {
    return { status: 'connected', label: 'Picker Ready' };
  }
  return { status: 'restricted_setup', label: 'Picker Setup' };
}

export type GoogleCommandIntent =
  | 'weather_lookup'
  | 'maps_places'
  | 'maps_route'
  | 'search_web'
  | 'news_brief'
  | 'translate_text'
  | 'gmail_list'
  | 'gmail_send'
  | 'drive_list'
  | 'calendar_list'
  | 'calendar_create'
  | 'docs_create'
  | 'sheets_create'
  | 'meet_create'
  | 'tasks_list'
  | 'tasks_create'
  | 'contacts_search'
  | 'youtube_search'
  | 'photos_status'
  | 'unknown';

export interface ParsedGoogleCommand {
  service: GoogleServiceId;
  intent: GoogleCommandIntent;
  summary: string;
  requiresConfirmation: boolean;
  params: Record<string, string>;
}

const MUTATING_INTENTS = new Set<GoogleCommandIntent>([
  'gmail_send',
  'calendar_create',
  'docs_create',
  'sheets_create',
  'meet_create',
  'tasks_create',
]);

export function requiresMutationConfirmation(intent: GoogleCommandIntent): boolean {
  return MUTATING_INTENTS.has(intent);
}

export function parseGoogleCommandPayload(rawText: string): ParsedGoogleCommand | null {
  const trimmed = rawText.trim();
  const jsonStart = trimmed.indexOf('{');
  const jsonEnd = trimmed.lastIndexOf('}');
  if (jsonStart === -1 || jsonEnd <= jsonStart) return null;

  try {
    const parsed = JSON.parse(trimmed.slice(jsonStart, jsonEnd + 1)) as Partial<ParsedGoogleCommand>;
    if (!parsed.service || !parsed.intent) return null;
    const params: Record<string, string> = {};
    if (parsed.params && typeof parsed.params === 'object') {
      for (const [k, v] of Object.entries(parsed.params)) {
        if (v !== undefined && v !== null) {
          params[k] = String(v);
        }
      }
    }
    return {
      service: parsed.service,
      intent: parsed.intent,
      summary: typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : `Run ${parsed.intent} on ${parsed.service}`,
      requiresConfirmation: requiresMutationConfirmation(parsed.intent),
      params,
    };
  } catch {
    return null;
  }
}

export function formatGmailRawMessage(params: {
  to: string;
  subject: string;
  body: string;
}): string {
  const cleanTo = params.to.replace(/[\r\n]/g, '').trim();
  const cleanSubject = params.subject.replace(/[\r\n]/g, '').trim();
  const rawMime = [
    `To: ${cleanTo}`,
    `Subject: ${cleanSubject}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'MIME-Version: 1.0',
    '',
    params.body,
  ].join('\r\n');

  const bytes = new TextEncoder().encode(rawMime);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function extractEmailHeader(
  headers: Array<{ name?: string; value?: string }> | undefined,
  headerName: string
): string {
  if (!Array.isArray(headers)) return '';
  const target = headerName.toLowerCase();
  const match = headers.find((h) => h.name?.toLowerCase() === target);
  return match?.value || '';
}
