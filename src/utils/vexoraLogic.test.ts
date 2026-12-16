import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSystemInstruction,
  canUseModel,
  DEFAULT_SETTINGS,
  deriveConversationTitle,
  detectChatGroundingIntent,
  detectRealTimeChatIntent,
  extractClockCityFromPrompt,
  extractFxConversionQuery,
  extractGroundingSources,
  extractWeatherCityFromPrompt,
  filterConversations,
  formatConversationMarkdown,
  parseReadableGeminiError,
  resolveAllowedModel,
} from './vexoraLogic';
import {
  computeGoogleServiceStatus,
  extractEmailHeader,
  formatGmailRawMessage,
  GOOGLE_SERVICES_CATALOG,
  hasAllScopes,
  parseGoogleCommandPayload,
  requiresMutationConfirmation,
} from './googleEcosystem';
import {
  formatFirebaseAuthError,
  getUserStorageKeys,
  isFirestoreUnavailableError,
  readStorageJson,
  writeStorageJson,
} from './syncStorage';
import {
  DEVICE_PROTECTION_GUARANTEES,
  evaluateClientSafetyChecks,
  isSafeExternalUrl,
  PRIVACY_POLICY_SECTIONS,
  TERMS_OF_USE_SECTIONS,
  validateSafeUploadFile,
} from './securityPolicy';
import type { Conversation } from '../types/vexora';

test('guest access is strictly restricted to VEXORA Core', () => {
  assert.equal(canUseModel('core', false), true);
  assert.equal(canUseModel('swift', false), false);
  assert.equal(canUseModel('titan', false), false);

  assert.equal(resolveAllowedModel('core', false), 'core');
  assert.equal(resolveAllowedModel('swift', false), 'core');
  assert.equal(resolveAllowedModel('titan', false), 'core');
  assert.equal(resolveAllowedModel('unknown', false), 'core');
});

test('signed-in users can access Core, Swift, and Titan', () => {
  assert.equal(canUseModel('core', true), true);
  assert.equal(canUseModel('swift', true), true);
  assert.equal(canUseModel('titan', true), true);

  assert.equal(resolveAllowedModel('core', true), 'core');
  assert.equal(resolveAllowedModel('swift', true), 'swift');
  assert.equal(resolveAllowedModel('titan', true), 'titan');
});

test('buildSystemInstruction injects memory only when enabled and includes quick answer mode', () => {
  const withMemory = buildSystemInstruction({
    modelId: 'titan',
    language: 'Spanish',
    quickAnswerMode: true,
    webSearchEnabled: true,
    memoryEnabled: true,
    memories: [{ id: '1', content: 'Prefer TypeScript examples', createdAt: 1 }],
  });
  assert.match(withMemory, /Prefer TypeScript examples/);
  assert.match(withMemory, /QUICK ANSWER MODE IS ACTIVE/);
  assert.match(withMemory, /Respond in Spanish/);
  assert.match(withMemory, /ANSWER QUALITY STANDARDS/);
  assert.match(withMemory, /ADVANCED REAL-TIME INTELLIGENCE STANDARDS/);
  assert.match(withMemory, /India Release:/);
  assert.match(withMemory, /IST, UTC\+5:30/);
  assert.equal(DEFAULT_SETTINGS.ecoMode, false);

  const withoutMemory = buildSystemInstruction({
    modelId: 'core',
    language: 'English',
    quickAnswerMode: false,
    webSearchEnabled: false,
    memoryEnabled: false,
    memories: [{ id: '1', content: 'Secret preference', createdAt: 1 }],
  });
  assert.doesNotMatch(withoutMemory, /Secret preference/);
  assert.match(withoutMemory, /FACTUAL TRANSPARENCY STANDARD/);
});

test('extractGroundingSources deduplicates web URIs and supplies fallback titles', () => {
  const sources = extractGroundingSources({
    groundingChunks: [
      { web: { uri: 'https://example.com/a', title: 'Article A' } },
      { web: { uri: 'https://example.com/a', title: 'Duplicate A' } },
      { web: { uri: 'https://example.com/b' } },
      {},
    ],
  });
  assert.deepEqual(sources, [
    { uri: 'https://example.com/a', title: 'Article A', kind: 'web' },
    { uri: 'https://example.com/b', title: 'https://example.com/b', kind: 'web' },
  ]);
});

test('detectChatGroundingIntent keeps Web Search disabled while routing URLs and Maps queries', () => {
  assert.deepEqual(detectChatGroundingIntent('Summarize https://example.com/post', false), {
    useUrlContext: true,
    useGoogleSearch: false,
    useGoogleMaps: false,
  });

  assert.deepEqual(detectChatGroundingIntent('Best coffee shops near me', true), {
    useUrlContext: false,
    useGoogleSearch: false,
    useGoogleMaps: true,
  });

  assert.deepEqual(detectChatGroundingIntent('Who won the latest finals?', true), {
    useUrlContext: false,
    useGoogleSearch: false,
    useGoogleMaps: false,
  });

  assert.deepEqual(detectChatGroundingIntent('What is the latest Bitcoin price today?', false), {
    useUrlContext: false,
    useGoogleSearch: false,
    useGoogleMaps: false,
  });

  assert.deepEqual(detectChatGroundingIntent('Explain recursion simply', false), {
    useUrlContext: false,
    useGoogleSearch: false,
    useGoogleMaps: false,
  });
});

test('detectRealTimeChatIntent routes free live public API categories, weather cities, clocks, FX, markets, and news', () => {
  assert.equal(extractWeatherCityFromPrompt('What is the weather in Tokyo right now?'), 'Tokyo');
  assert.equal(
    extractWeatherCityFromPrompt('What is the weather in Tokyo and live Bitcoin price right now?'),
    'Tokyo'
  );
  assert.equal(extractWeatherCityFromPrompt('Tokyo weather today'), 'Tokyo');
  assert.equal(extractWeatherCityFromPrompt("What's the weather like in Mumbai?"), 'Mumbai');
  assert.equal(extractWeatherCityFromPrompt('Is it raining in Paris right now?'), 'Paris');
  assert.equal(extractWeatherCityFromPrompt('Weather near my area today'), undefined);
  assert.equal(extractWeatherCityFromPrompt('What is the weather right now?'), undefined);
  assert.equal(
    extractWeatherCityFromPrompt('What is the current live weather and air quality right now?'),
    undefined
  );

  assert.equal(extractClockCityFromPrompt('What time is it in London right now?'), 'London');
  assert.equal(extractClockCityFromPrompt('Tokyo local time'), 'Tokyo');
  const londonClock = detectRealTimeChatIntent('What time is it in London right now?');
  assert.equal(londonClock.needsClock, true);
  assert.equal(londonClock.clockCity, 'London');
  assert.equal(londonClock.needsGeneralNews, false);

  assert.deepEqual(extractFxConversionQuery('Convert 500 USD to INR'), {
    amount: 500,
    from: 'USD',
    to: 'INR',
  });

  const weatherIntent = detectRealTimeChatIntent('Check weather and AQI in London today');
  assert.equal(weatherIntent.needsWeather, true);
  assert.equal(weatherIntent.weatherCity, 'London');
  assert.equal(weatherIntent.hasAnyRealTime, true);

  const financeNewsIntent = detectRealTimeChatIntent(
    'Live Bitcoin price, USD exchange rates, and top tech & space headlines'
  );
  assert.equal(financeNewsIntent.needsCrypto, true);
  assert.equal(financeNewsIntent.needsFx, true);
  assert.equal(financeNewsIntent.needsTechNews, true);
  assert.equal(financeNewsIntent.needsSpaceNews, true);
  assert.equal(financeNewsIntent.hasAnyRealTime, true);

  const stockIntent = detectRealTimeChatIntent('What is Apple stock price today?');
  assert.equal(stockIntent.needsMarket, true);
  assert.equal(stockIntent.marketQuery, 'Apple');

  const goldIntent = detectRealTimeChatIntent('What is the gold price today?');
  assert.equal(goldIntent.needsMarket, true);
  assert.equal(goldIntent.marketQuery, 'GC=F');

  const cricketNews = detectRealTimeChatIntent('Latest news about cricket today');
  assert.equal(cricketNews.needsGeneralNews, true);
  assert.match(cricketNews.newsQuery || '', /cricket/i);

  const geoSpaceIntent = detectRealTimeChatIntent(
    'Give me recent M2.5+ earthquakes and where is the ISS right now'
  );
  assert.equal(geoSpaceIntent.needsEarthquakes, true);
  assert.equal(geoSpaceIntent.needsIss, true);

  const wikiTrending = detectRealTimeChatIntent('What topics are trending on Wikipedia today?');
  assert.equal(wikiTrending.needsWiki, true);
  assert.equal(wikiTrending.wikiQuery, undefined);

  const wikiSearch = detectRealTimeChatIntent('Wikipedia on James Webb Space Telescope');
  assert.equal(wikiSearch.needsWiki, true);
  assert.equal(wikiSearch.wikiQuery, 'James Webb Space Telescope');

  const regularIntent = detectRealTimeChatIntent('Write a TypeScript binary search function');
  assert.equal(regularIntent.hasAnyRealTime, false);

  const rainTomorrow = detectRealTimeChatIntent('Will it rain in London tomorrow?');
  assert.equal(rainTomorrow.needsWeather, true);
  assert.equal(rainTomorrow.weatherCity, 'London');

  const forecast5Day = detectRealTimeChatIntent('5 day weather forecast for Paris');
  assert.equal(forecast5Day.needsWeather, true);
  assert.equal(forecast5Day.weatherCity, 'Paris');

  const goldSilver = detectRealTimeChatIntent('Gold and silver prices today');
  assert.equal(goldSilver.needsMarket, true);
  assert.deepEqual(goldSilver.marketQueries, ['GC=F', 'SI=F']);

  const compareStocks = detectRealTimeChatIntent('Compare Apple and Nvidia stock prices');
  assert.equal(compareStocks.needsMarket, true);
  assert.deepEqual(compareStocks.marketQueries, ['Apple', 'Nvidia']);

  const teslaStock = detectRealTimeChatIntent('Tesla stock');
  assert.equal(teslaStock.needsMarket, true);
  assert.deepEqual(teslaStock.marketQueries, ['Tesla']);

  const btcAmount = detectRealTimeChatIntent('How much is 2 Bitcoin in INR?');
  assert.equal(btcAmount.needsCrypto, true);
  assert.equal(btcAmount.cryptoQuery, 'bitcoin');
  assert.equal(btcAmount.cryptoAmount, 2);
  assert.equal(btcAmount.cryptoTargetCurrency, 'inr');

  const dayAndDate = detectRealTimeChatIntent('What day and date is it today?');
  assert.equal(dayAndDate.needsClock, true);
  assert.equal(dayAndDate.needsGeneralNews, false);

  const issOnly = detectRealTimeChatIntent('What is the position of ISS right now?');
  assert.equal(issOnly.needsIss, true);
  assert.equal(issOnly.needsGeneralNews, false);

  const spacexNews = detectRealTimeChatIntent('Summarize recent news about SpaceX');
  assert.equal(spacexNews.needsSpaceNews, true);
  assert.equal(spacexNews.needsGeneralNews, true);
  assert.equal(spacexNews.newsQuery, 'SpaceX');

  const worldYesterday = detectRealTimeChatIntent('What happened in the world yesterday?');
  assert.equal(worldYesterday.needsGeneralNews, true);

  const appleCeo = detectRealTimeChatIntent('Who is the CEO of Apple?');
  assert.equal(appleCeo.needsGeneralNews, true);
  assert.equal(appleCeo.needsWiki, true);
  assert.equal(appleCeo.newsRecency, '30d');

  const richest = detectRealTimeChatIntent('Who is the richest person in the world?');
  assert.equal(richest.needsGeneralNews, true);
  assert.equal(richest.needsWiki, true);

  const elonAge = detectRealTimeChatIntent('How old is Elon Musk right now?');
  assert.equal(elonAge.needsWiki, true);
  assert.equal(elonAge.wikiQuery, 'Elon Musk');
  assert.equal(elonAge.needsClock, true);

  const movieRelease = detectRealTimeChatIntent('When does Avengers Doomsday release?');
  assert.equal(movieRelease.needsMovieRelease, true);
  assert.equal(movieRelease.movieQuery, 'Avengers Doomsday');
  assert.equal(movieRelease.needsClock, true);

  const indiaOtt = detectRealTimeChatIntent('Dune Part Three OTT release date in India');
  assert.equal(indiaOtt.needsMovieRelease, true);
  assert.equal(indiaOtt.movieQuery, 'Dune Part Three');

  const netflixShow = detectRealTimeChatIntent('When is Stranger Things Season 5 coming to Netflix?');
  assert.equal(netflixShow.needsMovieRelease, true);
  assert.match(netflixShow.movieQuery || '', /Stranger Things/i);
});

test('conversation filtering, title derivation, and markdown export work accurately', () => {
  assert.equal(deriveConversationTitle('   Hello   world   '), 'Hello world');
  assert.equal(
    deriveConversationTitle('A'.repeat(60)),
    `${'A'.repeat(41)}...`
  );

  const convs: Conversation[] = [
    {
      id: 'c1',
      title: 'Quantum Optics',
      modelId: 'titan',
      createdAt: 100,
      updatedAt: 200,
      messages: [
        { id: 'm1', role: 'user', content: 'Explain entangled photons', createdAt: 101 },
        { id: 'm2', role: 'assistant', content: 'Entanglement links quantum states.', createdAt: 102, modelId: 'titan' },
      ],
    },
    {
      id: 'c2',
      title: 'Pasta Recipe',
      modelId: 'core',
      createdAt: 100,
      updatedAt: 150,
      messages: [
        { id: 'm3', role: 'user', content: 'How to make carbonara?', createdAt: 103 },
      ],
    },
  ];

  assert.equal(filterConversations(convs, 'photon').length, 1);
  assert.equal(filterConversations(convs, 'carbonara')[0].id, 'c2');
  assert.equal(filterConversations(convs, '').length, 2);

  const md = formatConversationMarkdown(convs[0]);
  assert.match(md, /# Quantum Optics/);
  assert.match(md, /VEXORA Titan/);
  assert.match(md, /Entanglement links quantum states\./);
});

test('parseReadableGeminiError unwraps nested SDK JSON errors cleanly', () => {
  const nested503 = JSON.stringify({
    error: {
      code: 503,
      message: JSON.stringify({
        error: {
          code: 503,
          message: 'This model is currently experiencing high demand.',
          status: 'UNAVAILABLE',
        },
      }),
      status: 'UNAVAILABLE',
    },
  });

  const parsed503 = parseReadableGeminiError(new Error(nested503));
  assert.equal(parsed503.status, 503);
  assert.equal(parsed503.isTransient, true);
  assert.doesNotMatch(parsed503.message, /^\{/);

  const parsed403 = parseReadableGeminiError(new Error('PERMISSION_DENIED: invalid key'));
  assert.equal(parsed403.status, 403);
  assert.equal(parsed403.isTransient, false);

  const parsed429 = parseReadableGeminiError(new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"Quota exceeded"}}'));
  assert.equal(parsed429.status, 429);
  assert.equal(parsed429.isTransient, true);
});

test('Google Ecosystem status computation and incremental OAuth scope checks', () => {
  assert.equal(GOOGLE_SERVICES_CATALOG.length, 15);
  assert.equal(
    hasAllScopes(['https://www.googleapis.com/auth/gmail.readonly'], [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
    ]),
    false
  );
  assert.equal(
    hasAllScopes(
      [
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/gmail.send',
      ],
      ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.send']
    ),
    true
  );

  const gmail = GOOGLE_SERVICES_CATALOG.find((s) => s.id === 'gmail')!;
  const maps = GOOGLE_SERVICES_CATALOG.find((s) => s.id === 'maps')!;
  const photos = GOOGLE_SERVICES_CATALOG.find((s) => s.id === 'photos')!;

  assert.equal(
    computeGoogleServiceStatus(maps, {
      mapsConfigured: true,
      geminiConfigured: true,
      youtubeKeyConfigured: false,
      hasOAuthToken: false,
      grantedScopes: [],
    }).status,
    'connected'
  );

  assert.equal(
    computeGoogleServiceStatus(gmail, {
      mapsConfigured: true,
      geminiConfigured: true,
      youtubeKeyConfigured: false,
      hasOAuthToken: false,
      grantedScopes: [],
    }).status,
    'permission_needed'
  );

  assert.equal(
    computeGoogleServiceStatus(gmail, {
      mapsConfigured: true,
      geminiConfigured: true,
      youtubeKeyConfigured: false,
      hasOAuthToken: true,
      grantedScopes: [
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/gmail.send',
      ],
    }).status,
    'connected'
  );

  assert.equal(
    computeGoogleServiceStatus(photos, {
      mapsConfigured: true,
      geminiConfigured: true,
      youtubeKeyConfigured: false,
      hasOAuthToken: false,
      grantedScopes: [],
    }).status,
    'restricted_setup'
  );
});

test('Google command parser and mutation confirmation rules enforce safety', () => {
  assert.equal(requiresMutationConfirmation('gmail_send'), true);
  assert.equal(requiresMutationConfirmation('tasks_create'), true);
  assert.equal(requiresMutationConfirmation('weather_lookup'), false);
  assert.equal(requiresMutationConfirmation('gmail_list'), false);

  const parsedSend = parseGoogleCommandPayload(
    '```json\n{"service":"gmail","intent":"gmail_send","summary":"Send email to Alice","params":{"to":"alice@example.com","subject":"Sync","body":"Hello"}}\n```'
  );
  assert.ok(parsedSend);
  assert.equal(parsedSend.service, 'gmail');
  assert.equal(parsedSend.requiresConfirmation, true);
  assert.equal(parsedSend.params.to, 'alice@example.com');

  const parsedRead = parseGoogleCommandPayload(
    '{"service":"weather","intent":"weather_lookup","summary":"Check Tokyo weather","params":{"location":"Tokyo"}}'
  );
  assert.ok(parsedRead);
  assert.equal(parsedRead.requiresConfirmation, false);
  assert.equal(parsedRead.params.location, 'Tokyo');

  assert.equal(parseGoogleCommandPayload('not json'), null);
});

test('Gmail raw MIME encoder and header extractor format cleanly without newlines in headers', () => {
  const encoded = formatGmailRawMessage({
    to: 'test@example.com\r\nBcc:evil@attacker.com',
    subject: 'Launch\nUpdate',
    body: 'Ready to ship.',
  });
  assert.doesNotMatch(encoded, /[+/=]/);
  const decoded = Buffer.from(encoded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  assert.match(decoded, /^To: test@example\.comBcc:evil@attacker\.com\r\nSubject: LaunchUpdate\r\n/m);

  assert.equal(
    extractEmailHeader(
      [
        { name: 'From', value: 'Team <team@vexora.ai>' },
        { name: 'Subject', value: 'Weekly Digest' },
      ],
      'subject'
    ),
    'Weekly Digest'
  );
});

test('Firestore unavailability detection triggers fallback without false positives on syntax errors', () => {
  assert.equal(
    isFirestoreUnavailableError(new Error("404 NOT_FOUND: Database '(default)' not found.")),
    true
  );
  assert.equal(
    isFirestoreUnavailableError(new Error('Failed to get document because the client is offline.')),
    true
  );
  assert.equal(isFirestoreUnavailableError({ code: 'unavailable', message: 'Network down' }), true);
  assert.equal(isFirestoreUnavailableError(new Error('Permission denied on users/123')), false);
});

test('formatFirebaseAuthError surfaces unauthorized-domain hostname and popup issues cleanly', () => {
  const domainMsg = formatFirebaseAuthError(
    { code: 'auth/unauthorized-domain', message: 'Firebase: Error (auth/unauthorized-domain).' },
    'ais-dev-example.run.app'
  );
  assert.match(domainMsg, /ais-dev-example\.run\.app/);
  assert.match(domainMsg, /Authorized Domains/);

  const popupMsg = formatFirebaseAuthError(new Error('Firebase: Error (auth/popup-blocked).'));
  assert.match(popupMsg, /blocked/i);

  const cancelledMsg = formatFirebaseAuthError(new Error('Firebase: Error (auth/popup-closed-by-user).'));
  assert.match(cancelledMsg, /closed/i);
});

test('user-scoped storage fallback reads and writes safely per UID', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  const keys = getUserStorageKeys('uid:user@123');
  assert.equal(keys.conversations, 'vexora_user_conversations_uid_user_123');
  writeStorageJson(mockStorage, keys.memories, [{ id: 'm1', content: 'Prefer concise answers', createdAt: 1 }]);
  const loaded = readStorageJson<Array<{ id: string; content: string }>>(mockStorage, keys.memories, []);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].content, 'Prefer concise answers');
});

test('securityPolicy safety verification and Privacy/Terms clauses validate device safeguards', () => {
  assert.ok(PRIVACY_POLICY_SECTIONS.length >= 4);
  assert.ok(TERMS_OF_USE_SECTIONS.length >= 4);
  assert.equal(DEVICE_PROTECTION_GUARANTEES.length, 4);

  const verifiedChecks = evaluateClientSafetyChecks({
    isSecureContext: true,
    hostname: 'vexora.example.com',
    hasServiceWorkerSupport: true,
    serverStatus: {
      ok: true,
      policyVersion: '2026.12',
      tlsActive: true,
      securityHeadersActive: true,
      cspEnforced: true,
      apiNoCacheEnforced: true,
      apiKeyServerOnly: true,
      sandboxedWebApp: true,
      executableUploadBlocked: true,
      safeUrlSanitization: true,
      downloadProtectionHeaders: true,
      rateLimitProtection: true,
      googleVerification: {
        origin: 'https://vexora.example.com',
        httpsVerified: true,
        siteVerificationConfigured: true,
        searchConsoleMetaReady: true,
        robotsAndSitemapActive: true,
        structuredDataActive: true,
        assetLinksActive: true,
        androidPackageLinked: false,
        firebaseProjectId: 'vexora-test',
        oauthClientConfigured: true,
      },
      allowedPermissions: ['camera', 'microphone', 'display-capture', 'geolocation'],
      blockedCapabilities: ['filesystem', 'usb', 'bluetooth', 'hid', 'midi', 'serial', 'payment'],
      timestamp: Date.now(),
    },
  });
  assert.equal(verifiedChecks.length, 6);
  assert.equal(verifiedChecks.every((c) => c.passed), true);

  const insecureChecks = evaluateClientSafetyChecks({
    isSecureContext: false,
    hostname: 'example.com',
    hasServiceWorkerSupport: false,
  });
  assert.equal(insecureChecks.find((c) => c.id === 'transport')?.passed, false);
  assert.equal(insecureChecks.find((c) => c.id === 'sandbox')?.passed, false);
});

test('validateSafeUploadFile blocks executables/installers and isSafeExternalUrl rejects unsafe schemes', () => {
  assert.equal(validateSafeUploadFile('installer.exe', 'application/octet-stream').safe, false);
  assert.equal(validateSafeUploadFile('app.apk', 'application/vnd.android.package-archive').safe, false);
  assert.equal(validateSafeUploadFile('run.bat', 'text/plain').safe, false);
  assert.equal(
    validateSafeUploadFile('disguised.png', 'image/png', new Uint8Array([0x4d, 0x5a, 0x90, 0x00])).safe,
    false
  );
  assert.equal(
    validateSafeUploadFile('linux-bin.dat', 'application/octet-stream', new Uint8Array([0x7f, 0x45, 0x4c, 0x46])).safe,
    false
  );

  assert.equal(validateSafeUploadFile('clip.mp4', 'video/mp4', new Uint8Array([0x00, 0x00, 0x00, 0x18])).safe, true);
  assert.equal(validateSafeUploadFile('diagram.png', 'image/png').safe, true);
  assert.equal(validateSafeUploadFile('notes.pdf', 'application/pdf').safe, true);
  assert.equal(validateSafeUploadFile('app.ts', 'text/typescript').safe, true);

  assert.equal(isSafeExternalUrl('https://example.com/docs'), true);
  assert.equal(isSafeExternalUrl('http://localhost:3000/test'), true);
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeExternalUrl('vbscript:msgbox(1)'), false);
});

test('mediaAttachments infers missing video MIME types and sanitizes blob/large payloads for storage', async () => {
  const { inferMimeType, isVideoFile, sanitizeConversationsForStorage } = await import(
    './mediaAttachments'
  );

  assert.equal(inferMimeType({ name: 'clip.mov', type: '' }), 'video/quicktime');
  assert.equal(inferMimeType({ name: 'demo.mkv', type: 'application/octet-stream' }), 'video/x-matroska');
  assert.equal(isVideoFile({ name: 'sample.mp4', type: '' }), true);
  assert.equal(isVideoFile({ name: 'photo.png', type: 'image/png' }), false);

  const sanitized = sanitizeConversationsForStorage([
    {
      id: 'c1',
      title: 'Video test',
      modelId: 'core',
      createdAt: 1,
      updatedAt: 2,
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'Analyze clip',
          createdAt: 1,
          attachments: [
            {
              id: 'a1',
              name: 'clip.mp4',
              mimeType: 'video/mp4',
              size: 5_000_000,
              fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/abc',
              previewUrl: 'blob:https://example.com/dead-uuid',
              dataBase64: 'x'.repeat(400_000),
            },
          ],
        },
      ],
    },
  ]);

  const savedAtt = sanitized[0].messages[0].attachments?.[0];
  assert.ok(savedAtt);
  assert.equal(savedAtt.fileUri, 'https://generativelanguage.googleapis.com/v1beta/files/abc');
  assert.equal(savedAtt.previewUrl, undefined);
  assert.equal(savedAtt.dataBase64, undefined);
});

test('Eco / Low-TPM mode routing, 8-message sliding window, and live token estimation', async () => {
  const {
    DEFAULT_SETTINGS,
    ECO_HISTORY_WINDOW,
    estimateChatTokens,
    resolveChatExecutionPlan,
    trimConversationHistory,
    VIDEO_QUICK_ACTIONS,
  } = await import('./vexoraLogic');

  assert.equal(DEFAULT_SETTINGS.ecoMode, false);
  assert.equal(ECO_HISTORY_WINDOW, 8);
  assert.equal(VIDEO_QUICK_ACTIONS.length, 3);

  const coreEco = resolveChatExecutionPlan({
    modelId: 'core',
    ecoMode: true,
    quickAnswer: false,
  });
  assert.equal(coreEco.geminiModel, 'gemini-3.5-flash-lite');
  assert.equal(coreEco.thinkingLevel, 'MINIMAL');
  assert.equal(coreEco.maxOutputTokens, 1024);

  const swiftQuickEco = resolveChatExecutionPlan({
    modelId: 'swift',
    ecoMode: true,
    quickAnswer: true,
  });
  assert.equal(swiftQuickEco.geminiModel, 'gemini-3.5-flash-lite');
  assert.equal(swiftQuickEco.maxOutputTokens, 640);

  const titanEco = resolveChatExecutionPlan({
    modelId: 'titan',
    ecoMode: true,
    quickAnswer: false,
  });
  assert.equal(titanEco.geminiModel, 'gemini-4-hydrogen');
  assert.equal(titanEco.thinkingLevel, 'LOW');
  assert.equal(titanEco.maxOutputTokens, 1536);

  const coreStandard = resolveChatExecutionPlan({
    modelId: 'core',
    ecoMode: false,
    quickAnswer: false,
  });
  assert.equal(coreStandard.geminiModel, 'gemini-4-hydrogen');
  assert.equal(coreStandard.thinkingLevel, 'MEDIUM');
  assert.equal(coreStandard.maxOutputTokens, undefined);

  const longHistory = Array.from({ length: 12 }, (_, idx) => ({
    role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
    content: `Turn ${idx + 1}`,
    attachments:
      idx === 4 || idx === 11
        ? [
            {
              id: `att_${idx}`,
              name: `clip_${idx}.mp4`,
              mimeType: 'video/mp4',
              size: 4_000_000,
              durationSeconds: 30,
            },
          ]
        : undefined,
  }));

  const trimmed = trimConversationHistory(longHistory, 8);
  assert.equal(trimmed.droppedCount, 4);
  assert.equal(trimmed.messages.length, 8);
  assert.equal(trimmed.messages[0].attachments, undefined);
  assert.match(trimmed.messages[0].content, /Earlier attachment: clip_4\.mp4/);
  assert.equal(trimmed.messages[7].attachments?.[0].name, 'clip_11.mp4');

  const estimate = estimateChatTokens({
    history: longHistory,
    draftInput: 'Summarize the attached video clip.',
    draftAttachments: [
      {
        id: 'draft_v',
        name: 'demo.mp4',
        mimeType: 'video/mp4',
        size: 10_000_000,
        durationSeconds: 40,
      },
    ],
    modelId: 'core',
    ecoMode: true,
    quickAnswer: false,
    maxOutputTokensOverride: VIDEO_QUICK_ACTIONS[0].maxOutputTokens,
  });
  assert.equal(estimate.windowMessages, 8);
  assert.equal(estimate.droppedMessages, 4);
  assert.equal(estimate.outputCapTokens, 320);
  assert.equal(estimate.hasVideo, true);
  assert.ok(estimate.inputTokens > 10_000);
});

test('quotaGuard spacing cooldown and exponential 429 backoff bounds', async () => {
  const {
    BASE_RATE_LIMIT_BACKOFF_MS,
    computeNextSpacingCooldown,
    computeRateLimitBackoff,
    getCooldownRemainingSeconds,
    MAX_RATE_LIMIT_BACKOFF_MS,
    MIN_CHAT_INTERVAL_MS,
  } = await import('./quotaGuard');
  const { MAX_VIDEO_UPLOAD_BYTES, VIDEO_DURATION_WARNING_SECONDS } = await import(
    './mediaAttachments'
  );

  assert.equal(MAX_VIDEO_UPLOAD_BYTES, 25 * 1024 * 1024);
  assert.equal(VIDEO_DURATION_WARNING_SECONDS, 120);

  const now = 1_700_000_000_000;
  const nextSpacing = computeNextSpacingCooldown(now);
  assert.equal(nextSpacing, now + MIN_CHAT_INTERVAL_MS);
  assert.equal(getCooldownRemainingSeconds(nextSpacing, now), 3);
  assert.equal(getCooldownRemainingSeconds(now - 10, now), 0);

  const first429 = computeRateLimitBackoff(0, now);
  assert.equal(first429.consecutiveRateLimits, 1);
  assert.equal(first429.cooldownUntil, now + BASE_RATE_LIMIT_BACKOFF_MS);

  const second429 = computeRateLimitBackoff(first429.consecutiveRateLimits, now);
  assert.equal(second429.consecutiveRateLimits, 2);
  assert.equal(second429.cooldownUntil, now + BASE_RATE_LIMIT_BACKOFF_MS * 2);

  const capped429 = computeRateLimitBackoff(10, now);
  assert.equal(capped429.cooldownUntil, now + MAX_RATE_LIMIT_BACKOFF_MS);
});

test('mathEngine evaluates exact decimals & powers and strips raw caret notation from prose', async () => {
  const { evaluateExactMathExpression, formatReadableMathMarkdown } = await import('./mathEngine');

  assert.equal(evaluateExactMathExpression('2^2')?.result, '4');
  assert.equal(evaluateExactMathExpression('what is 2^2?')?.result, '4');
  assert.equal(evaluateExactMathExpression('0.1 + 0.2')?.result, '0.3');
  assert.equal(evaluateExactMathExpression('1.5^2')?.result, '2.25');
  assert.equal(evaluateExactMathExpression('2^-2')?.result, '0.25');
  assert.equal(evaluateExactMathExpression('12.34 * 56.78')?.result, '700.6652');
  assert.equal(evaluateExactMathExpression('15% of 80')?.result, '12');
  assert.equal(evaluateExactMathExpression('sqrt(2.25)')?.result, '1.5');
  assert.equal(evaluateExactMathExpression('tell me a joke'), null);

  const formatted = formatReadableMathMarkdown(
    'The answer to $2^2$ is $4$, $0.25$, $ 2^2 = 4 $, and $10^-3 = 0.001$, while $x^{2n} \\times y^3$ and $\\frac{1}{2} + \\sqrt{16} = 4.5$. Angle: $90^\\circ$. Subscripts: $x_{1} + x_2$, $\\boxed{4}$, $100\\%$.\n$$\\begin{aligned} a &= \\frac{\\sqrt{4}}{2} \\\\ b &= 2^(1/2) \\end{aligned}$$\nPrice is $10 to $20 (or $10-$20), and answer is $4$.\n```ts\nconst x = a ^ b;\nconst y = "$4$";\n```\nLink: https://example.com/?a=1^2&$x=1$'
  );
  assert.doesNotMatch(formatted.split('```')[0], /\^/);
  assert.doesNotMatch(formatted.split('```')[0], /\\/);
  assert.match(formatted, /The answer to 2² is 4, 0\.25, 2² = 4, and 10⁻³ = 0\.001/);
  assert.match(formatted, /x²ⁿ × y³ and 1\/2 \+ √16 = 4\.5/);
  assert.match(formatted, /Angle: 90°/);
  assert.match(formatted, /Subscripts: x₁ \+ x₂, 4, 100%/);
  assert.match(formatted, /a = √4\/2/);
  assert.match(formatted, /b = 2¹⁄²/);
  assert.match(formatted, /Price is \$10 to \$20 \(or \$10-\$20\), and answer is 4\./);
  assert.match(formatted, /const x = a \^ b;/);
  assert.match(formatted, /const y = "\$4\$";/);
  assert.match(formatted, /https:\/\/example\.com\/\?a=1\^2&\$x=1\$/);

  const { formatPlainReadableText } = await import('./mathEngine');
  const plain = formatPlainReadableText('### Result\n**Exact answer:** $2^2 = 4$ and `2^2`');
  assert.equal(plain, 'Result\nExact answer: 2² = 4 and 2^2');
});


