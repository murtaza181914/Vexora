import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  CheckSquare,
  Cloud,
  CloudSun,
  Compass,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Languages,
  Mail,
  Map as MapIcon,
  Mic,
  MicOff,
  Newspaper,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  Video,
  Volume2,
  Youtube,
  AlertTriangle,
  Download,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { AuthUser, GroundingSource } from '../types/vexora';
import { useSpeechToText } from '../hooks/useSpeechToText';
import {
  computeGoogleServiceStatus,
  GOOGLE_SERVICES_CATALOG,
  GOOGLE_WORKSPACE_CONFIGURED_SCOPES,
  hasAllScopes,
  type GoogleServiceId,
  type ParsedGoogleCommand,
} from '../utils/googleEcosystem';
import {
  disconnectGoogleAccountCompletely,
  disconnectWorkspaceTokensOnly,
  getInMemoryGoogleAccessToken,
  requestGoogleServicePermissions,
  subscribeGoogleOAuthState,
} from '../utils/googleOAuth';
import {
  appendGoogleSheetRow,
  createCalendarEvent,
  createGoogleContact,
  createGoogleDoc,
  createGoogleMeetSpace,
  createGoogleSheet,
  createGoogleTask,
  createPhotosPickerSession,
  downloadDriveFileContent,
  listCalendarEvents,
  listDriveFiles,
  listGmailMessages,
  listGoogleTasks,
  listOrSearchContacts,
  readGoogleDoc,
  readGoogleSheet,
  sendGmailMessage,
  toggleGoogleTaskStatus,
  trashDriveFile,
  uploadDriveTextFile,
  type CalendarEventItem,
  type DriveFileItem,
  type GmailMessageSummary,
  type GoogleContactItem,
  type GoogleTaskItem,
} from '../utils/googleWorkspaceApi';
import { ConfirmActionModal, type PendingWorkspaceAction } from './ConfirmActionModal';
import { GoogleMapsWeatherPanel } from './GoogleMapsWeatherPanel';

type WorkbenchTab =
  | 'maps-weather'
  | 'search-news-translate'
  | 'gmail'
  | 'drive-docs-sheets'
  | 'calendar-meet-tasks'
  | 'contacts-youtube-photos'
  | 'cloud-guide';

interface GoogleEcosystemDashboardProps {
  user: AuthUser | null;
  language: string;
  mapsApiKey: string;
  onQuotaExceeded: () => void;
  onSpeak: (text: string, id: string) => void;
  initialPromptCommand?: string;
}

function getServiceIcon(id: GoogleServiceId): React.ReactNode {
  const cls = 'h-4 w-4';
  switch (id) {
    case 'maps':
      return <MapIcon className={cls} />;
    case 'weather':
      return <CloudSun className={cls} />;
    case 'search':
      return <Search className={cls} />;
    case 'news':
      return <Newspaper className={cls} />;
    case 'translate':
      return <Languages className={cls} />;
    case 'gmail':
      return <Mail className={cls} />;
    case 'drive':
      return <HardDrive className={cls} />;
    case 'calendar':
      return <Calendar className={cls} />;
    case 'docs':
      return <FileText className={cls} />;
    case 'sheets':
      return <FileSpreadsheet className={cls} />;
    case 'meet':
      return <Video className={cls} />;
    case 'tasks':
      return <CheckSquare className={cls} />;
    case 'contacts':
      return <Users className={cls} />;
    case 'youtube':
      return <Youtube className={cls} />;
    case 'photos':
      return <ImageIcon className={cls} />;
  }
}

function serviceToTab(service: GoogleServiceId): WorkbenchTab {
  switch (service) {
    case 'maps':
    case 'weather':
      return 'maps-weather';
    case 'search':
    case 'news':
    case 'translate':
      return 'search-news-translate';
    case 'gmail':
      return 'gmail';
    case 'drive':
    case 'docs':
    case 'sheets':
      return 'drive-docs-sheets';
    case 'calendar':
    case 'meet':
    case 'tasks':
      return 'calendar-meet-tasks';
    case 'contacts':
    case 'youtube':
    case 'photos':
      return 'contacts-youtube-photos';
  }
}

export const GoogleEcosystemDashboard: React.FC<GoogleEcosystemDashboardProps> = ({
  user,
  language,
  mapsApiKey,
  onQuotaExceeded,
  onSpeak,
}) => {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('maps-weather');
  const [oauthState, setOauthState] = useState<{ hasToken: boolean; grantedScopes: string[] }>({
    hasToken: false,
    grantedScopes: [],
  });
  const [healthFlags, setHealthFlags] = useState({
    geminiConfigured: true,
    mapsConfigured: Boolean(mapsApiKey),
    youtubeKeyConfigured: false,
  });

  const [authBusy, setAuthBusy] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<{
    type: 'info' | 'error' | 'success';
    text: string;
  } | null>(null);

  const [pendingAction, setPendingAction] = useState<PendingWorkspaceAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Command Bar state
  const [commandInput, setCommandInput] = useState('');
  const [commandBusy, setCommandBusy] = useState(false);
  const [commandFeedback, setCommandFeedback] = useState<string | null>(null);

  // Initial parameters routed into Maps & Weather panel
  const [mapsPreset, setMapsPreset] = useState<{
    placeQuery?: string;
    weatherLocation?: string;
    routeOrigin?: string;
    routeDestination?: string;
  }>({});

  // Search, News, Translate state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResult, setSearchResult] = useState<{ text: string; sources: GroundingSource[] } | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);

  const [newsTopic, setNewsTopic] = useState('Technology, AI & Global Economy');
  const [newsResult, setNewsResult] = useState<{ markdown: string; sources: GroundingSource[] } | null>(null);
  const [newsLoading, setNewsLoading] = useState(false);

  const [translateText, setTranslateText] = useState('');
  const [translateTarget, setTranslateTarget] = useState('Spanish');
  const [translateResult, setTranslateResult] = useState('');
  const [translateLoading, setTranslateLoading] = useState(false);

  // Gmail state
  const [gmailQuery, setGmailQuery] = useState('');
  const [gmailMessages, setGmailMessages] = useState<GmailMessageSummary[]>([]);
  const [gmailLoading, setGmailLoading] = useState(false);
  const [gmailTo, setGmailTo] = useState('');
  const [gmailSubject, setGmailSubject] = useState('');
  const [gmailBody, setGmailBody] = useState('');
  const [emailDraftPrompt, setEmailDraftPrompt] = useState('');

  // Drive, Docs, Sheets state
  const [driveQuery, setDriveQuery] = useState('');
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [drivePreview, setDrivePreview] = useState<{ name: string; content: string } | null>(null);
  const [uploadName, setUploadName] = useState('vexora-notes.txt');
  const [uploadContent, setUploadContent] = useState('');

  const [docTitle, setDocTitle] = useState('');
  const [docInitialText, setDocInitialText] = useState('');
  const [docDraftPrompt, setDocDraftPrompt] = useState('');
  const [docIdInput, setDocIdInput] = useState('');
  const [docReadResult, setDocReadResult] = useState<{ title: string; text: string } | null>(null);

  const [sheetTitle, setSheetTitle] = useState('');
  const [sheetHeaders, setSheetHeaders] = useState('Date,Task,Owner,Status');
  const [sheetDraftPrompt, setSheetDraftPrompt] = useState('');
  const [sheetCsvPreview, setSheetCsvPreview] = useState('');
  const [sheetIdInput, setSheetIdInput] = useState('');
  const [sheetData, setSheetData] = useState<{
    title: string;
    sheetTitle: string;
    rows: string[][];
  } | null>(null);
  const [sheetAppendRow, setSheetAppendRow] = useState('');

  // Calendar, Meet, Tasks state
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [eventSummary, setEventSummary] = useState('');
  const [calendarDraftPrompt, setCalendarDraftPrompt] = useState('');
  const [calendarAgendaDraft, setCalendarAgendaDraft] = useState('');
  const [eventStart, setEventStart] = useState(() => {
    const d = new Date(Date.now() + 3600 * 1000);
    d.setMinutes(0, 0, 0);
    return d.toISOString().slice(0, 16);
  });
  const [eventIncludeMeet, setEventIncludeMeet] = useState(true);

  const [meetSpace, setMeetSpace] = useState<{
    meetingUri: string;
    meetingCode: string;
  } | null>(null);

  const [tasksListId, setTasksListId] = useState('@default');
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [taskDraftPrompt, setTaskDraftPrompt] = useState('');
  const [draftedTasks, setDraftedTasks] = useState<Array<{ title: string; notes: string; done?: boolean }>>([]);
  const [draftBusyType, setDraftBusyType] = useState<'email' | 'doc' | 'sheet' | 'calendar' | 'task' | null>(null);

  // Contacts, YouTube, Photos state
  const [contactQuery, setContactQuery] = useState('');
  const [contacts, setContacts] = useState<GoogleContactItem[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [newContactFirst, setNewContactFirst] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');

  const [ytQuery, setYtQuery] = useState('VEXORA AI robotics & science breakthroughs');
  const [ytLoading, setYtLoading] = useState(false);
  const [ytResults, setYtResults] = useState<{
    mode?: string;
    items: Array<{
      id: string;
      title: string;
      channelTitle: string;
      url: string;
      thumbnail?: string;
    }>;
    channelInfo?: { title: string; subscriberCount?: string; viewCount?: string } | null;
    markdown?: string;
    sources?: GroundingSource[];
  } | null>(null);

  const [photosSession, setPhotosSession] = useState<{
    id: string;
    pickerUri: string;
    error?: string;
  } | null>(null);

  const stt = useSpeechToText(language);

  useEffect(() => {
    const unsub = subscribeGoogleOAuthState(setOauthState);
    void fetch('/api/health')
      .then((r) => r.json())
      .then((d: { geminiConfigured?: boolean; mapsConfigured?: boolean; youtubeKeyConfigured?: boolean }) => {
        setHealthFlags({
          geminiConfigured: Boolean(d.geminiConfigured),
          mapsConfigured: Boolean(d.mapsConfigured || mapsApiKey),
          youtubeKeyConfigured: Boolean(d.youtubeKeyConfigured),
        });
      })
      .catch(() => {});
    return unsub;
  }, [mapsApiKey]);

  const envState = useMemo(
    () => ({
      mapsConfigured: healthFlags.mapsConfigured || Boolean(mapsApiKey),
      geminiConfigured: healthFlags.geminiConfigured,
      youtubeKeyConfigured: healthFlags.youtubeKeyConfigured,
      hasOAuthToken: oauthState.hasToken,
      grantedScopes: oauthState.grantedScopes,
    }),
    [healthFlags, mapsApiKey, oauthState]
  );

  const handleConnectScopes = useCallback(
    async (scopes: string[], label: string): Promise<string | null> => {
      setAuthBusy(true);
      setGlobalNotice(null);
      try {
        const res = await requestGoogleServicePermissions(scopes);
        setGlobalNotice({
          type: 'success',
          text: `Authorized ${label}. Access token is cached securely in memory for this session.`,
        });
        return res.accessToken;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Authorization cancelled or failed.';
        setGlobalNotice({ type: 'error', text: msg });
        return null;
      } finally {
        setAuthBusy(false);
      }
    },
    []
  );

  const ensureServiceToken = useCallback(
    async (requiredScopes: string[], serviceLabel: string): Promise<string | null> => {
      const existing = getInMemoryGoogleAccessToken();
      if (existing && hasAllScopes(oauthState.grantedScopes, requiredScopes)) {
        return existing;
      }
      return handleConnectScopes(requiredScopes, serviceLabel);
    },
    [handleConnectScopes, oauthState.grantedScopes]
  );

  const executeConfirmedAction = async () => {
    if (!pendingAction) return;
    setConfirmBusy(true);
    try {
      await pendingAction.execute();
      setPendingAction(null);
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Action failed.',
      });
    } finally {
      setConfirmBusy(false);
    }
  };

  // Search / News / Translate handlers
  const runGoogleSearch = async (queryOverride?: string) => {
    const q = (queryOverride ?? searchQuery).trim();
    if (!q) return;
    setSearchLoading(true);
    setSearchResult(null);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: 'core',
          liveData: true,
          quickAnswer: true,
          language,
          messages: [{ role: 'user', content: q }],
        }),
      });
      if (!res.ok || !res.body) throw new Error('Search request failed.');
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let ev = 'chunk';
      let txt = '';
      let srcs: GroundingSource[] = [];
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (line.startsWith('event:')) ev = line.slice(6).trim();
          else if (line.startsWith('data:')) {
            const p = JSON.parse(line.slice(5).trim()) as {
              text?: string;
              sources?: GroundingSource[];
              error?: string;
            };
            if (ev === 'chunk' && p.text) txt += p.text;
            if (ev === 'sources' && p.sources) srcs = p.sources;
            if (ev === 'error' && p.error) throw new Error(p.error);
          }
        }
      }
      setSearchResult({ text: txt, sources: srcs });
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Google Search failed.',
      });
    } finally {
      setSearchLoading(false);
    }
  };

  const runGoogleNews = async (topicOverride?: string) => {
    const topic = (topicOverride ?? newsTopic).trim();
    if (!topic) return;
    setNewsLoading(true);
    try {
      const res = await fetch('/api/google/news', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, language }),
      });
      const data = (await res.json()) as {
        markdown?: string;
        sources?: GroundingSource[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'News fetch failed.');
      setNewsResult({ markdown: data.markdown || '', sources: data.sources || [] });
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to fetch news.',
      });
    } finally {
      setNewsLoading(false);
    }
  };

  const runGoogleTranslate = async (textOverride?: string, targetOverride?: string) => {
    const text = (textOverride ?? translateText).trim();
    const target = (targetOverride ?? translateTarget).trim() || 'Spanish';
    if (!text) return;
    setTranslateLoading(true);
    try {
      const res = await fetch('/api/google/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, targetLanguage: target }),
      });
      const data = (await res.json()) as { translation?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Translation failed.');
      setTranslateResult(data.translation || '');
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Translation failed.',
      });
    } finally {
      setTranslateLoading(false);
    }
  };

  const downloadLocalFile = (filename: string, content: string, mimeType = 'text/plain;charset=utf-8') => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setGlobalNotice({ type: 'success', text: `Copied ${label} to clipboard.` });
    } catch {
      setGlobalNotice({ type: 'error', text: `Could not access clipboard for ${label}.` });
    }
  };

  const runFreeWorkspaceDraft = async (
    type: 'email' | 'doc' | 'sheet' | 'calendar' | 'task',
    prompt: string
  ) => {
    if (!prompt.trim()) {
      setGlobalNotice({ type: 'error', text: 'Enter a short prompt to draft with VEXORA AI.' });
      return;
    }
    setDraftBusyType(type);
    setGlobalNotice(null);
    try {
      const res = await fetch('/api/google/workspace-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, prompt: prompt.trim(), language }),
      });
      const data = (await res.json()) as {
        draft?: Record<string, unknown>;
        error?: string;
      };
      if (!res.ok || !data.draft) throw new Error(data.error || 'AI drafting failed.');
      const d = data.draft;

      if (type === 'email') {
        setGmailSubject(String(d.subject || 'Follow-Up'));
        setGmailBody(String(d.body || d.rawText || ''));
        setGlobalNotice({ type: 'success', text: 'Email drafted with free GEMINI_API_KEY.' });
      } else if (type === 'doc') {
        setDocTitle(String(d.title || 'VEXORA Draft Document'));
        setDocInitialText(String(d.content || d.rawText || ''));
        setGlobalNotice({ type: 'success', text: 'Document drafted with free GEMINI_API_KEY.' });
      } else if (type === 'sheet') {
        setSheetTitle(String(d.title || 'VEXORA Sheet'));
        if (typeof d.headers === 'string' && d.headers.trim()) {
          setSheetHeaders(d.headers);
        }
        setSheetCsvPreview(String(d.csv || d.rawText || ''));
        setGlobalNotice({ type: 'success', text: 'Spreadsheet table generated with free GEMINI_API_KEY.' });
      } else if (type === 'calendar') {
        setEventSummary(String(d.summary || 'Team Sync'));
        setCalendarAgendaDraft(String(d.agenda || d.rawText || ''));
        setGlobalNotice({ type: 'success', text: 'Meeting agenda drafted with free GEMINI_API_KEY.' });
      } else if (type === 'task') {
        const list = Array.isArray(d.tasks)
          ? (d.tasks as Array<{ title?: string; notes?: string }>).map((t) => ({
              title: String(t.title || 'Task'),
              notes: String(t.notes || ''),
              done: false,
            }))
          : [{ title: String(d.rawText || prompt.trim()), notes: '', done: false }];
        setDraftedTasks(list);
        setGlobalNotice({ type: 'success', text: `Generated ${list.length} actionable tasks with free GEMINI_API_KEY.` });
      }
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate AI draft.',
      });
    } finally {
      setDraftBusyType(null);
    }
  };

  // Gmail handlers
  const handleLoadGmail = async (queryOverride?: string) => {
    const token = await ensureServiceToken(
      ['https://www.googleapis.com/auth/gmail.readonly'],
      'Gmail'
    );
    if (!token) return;
    setGmailLoading(true);
    try {
      const msgs = await listGmailMessages(token, queryOverride ?? gmailQuery);
      setGmailMessages(msgs);
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load Gmail inbox.',
      });
    } finally {
      setGmailLoading(false);
    }
  };

  const queueSendGmail = (to: string, subject: string, body: string) => {
    if (!to.trim() || !subject.trim() || !body.trim()) {
      setGlobalNotice({ type: 'error', text: 'Recipient, subject, and message body are required.' });
      return;
    }
    setPendingAction({
      id: `gmail-send-${Date.now()}`,
      serviceName: 'Gmail',
      actionTitle: 'Send Email via Gmail?',
      description: 'VEXORA AI is about to send this email from your connected Google account.',
      details: [
        { label: 'To', value: to },
        { label: 'Subject', value: subject },
        { label: 'Message', value: body },
      ],
      execute: async () => {
        const token = await ensureServiceToken(
          ['https://www.googleapis.com/auth/gmail.send'],
          'Gmail Send'
        );
        if (!token) return;
        await sendGmailMessage(token, { to, subject, body });
        setGmailTo('');
        setGmailSubject('');
        setGmailBody('');
        setGlobalNotice({ type: 'success', text: `Email sent to ${to}.` });
      },
    });
  };

  // Drive handlers
  const handleLoadDrive = async (queryOverride?: string) => {
    const token = await ensureServiceToken(
      ['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/drive.file'],
      'Google Drive'
    );
    if (!token) return;
    setDriveLoading(true);
    try {
      const files = await listDriveFiles(token, queryOverride ?? driveQuery);
      setDriveFiles(files);
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to list Google Drive files.',
      });
    } finally {
      setDriveLoading(false);
    }
  };

  const queueUploadDrive = () => {
    if (!uploadName.trim() || !uploadContent.trim()) {
      setGlobalNotice({ type: 'error', text: 'File name and content are required to upload.' });
      return;
    }
    setPendingAction({
      id: `drive-upload-${Date.now()}`,
      serviceName: 'Google Drive',
      actionTitle: `Upload "${uploadName.trim()}" to Google Drive?`,
      description: 'Creates a new file in your Google Drive.',
      details: [
        { label: 'File Name', value: uploadName.trim() },
        { label: 'Preview', value: uploadContent.slice(0, 200) },
      ],
      execute: async () => {
        const token = await ensureServiceToken(
          ['https://www.googleapis.com/auth/drive.file'],
          'Google Drive Upload'
        );
        if (!token) return;
        const created = await uploadDriveTextFile(token, {
          name: uploadName.trim(),
          content: uploadContent,
        });
        setDriveFiles((prev) => [created, ...prev]);
        setUploadContent('');
        setGlobalNotice({ type: 'success', text: `Uploaded "${created.name}" to Google Drive.` });
      },
    });
  };

  const queueTrashDriveFile = (file: DriveFileItem) => {
    setPendingAction({
      id: `drive-trash-${file.id}`,
      serviceName: 'Google Drive',
      actionTitle: `Move "${file.name}" to Trash?`,
      description: 'This file will be moved to your Google Drive trash.',
      isDestructive: true,
      details: [
        { label: 'File Name', value: file.name },
        { label: 'File ID', value: file.id },
      ],
      execute: async () => {
        const token = await ensureServiceToken(
          ['https://www.googleapis.com/auth/drive.file'],
          'Google Drive Manage'
        );
        if (!token) return;
        await trashDriveFile(token, file.id);
        setDriveFiles((prev) => prev.filter((f) => f.id !== file.id));
        setGlobalNotice({ type: 'success', text: `Moved "${file.name}" to trash.` });
      },
    });
  };

  // Docs & Sheets handlers
  const queueCreateDoc = (title: string, initialText: string) => {
    if (!title.trim()) {
      setGlobalNotice({ type: 'error', text: 'Document title is required.' });
      return;
    }
    setPendingAction({
      id: `doc-create-${Date.now()}`,
      serviceName: 'Google Docs',
      actionTitle: `Create Google Doc "${title.trim()}"?`,
      description: 'Creates a new Google Docs document in your Google account.',
      details: [
        { label: 'Title', value: title.trim() },
        ...(initialText.trim() ? [{ label: 'Initial Content', value: initialText.slice(0, 240) }] : []),
      ],
      execute: async () => {
        const token = await ensureServiceToken(
          ['https://www.googleapis.com/auth/documents', 'https://www.googleapis.com/auth/drive.file'],
          'Google Docs'
        );
        if (!token) return;
        const created = await createGoogleDoc(token, {
          title: title.trim(),
          initialText: initialText.trim(),
        });
        setDocIdInput(created.documentId);
        setDocTitle('');
        setDocInitialText('');
        setGlobalNotice({
          type: 'success',
          text: `Created Google Doc "${created.title}" (ID: ${created.documentId}).`,
        });
      },
    });
  };

  const handleReadDoc = async () => {
    if (!docIdInput.trim()) return;
    const token = await ensureServiceToken(
      ['https://www.googleapis.com/auth/documents'],
      'Google Docs'
    );
    if (!token) return;
    try {
      const res = await readGoogleDoc(token, docIdInput.trim());
      setDocReadResult(res);
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to read Google Doc.',
      });
    }
  };

  const queueCreateSheet = (title: string, headersCsv: string) => {
    if (!title.trim()) {
      setGlobalNotice({ type: 'error', text: 'Spreadsheet title is required.' });
      return;
    }
    const headers = headersCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setPendingAction({
      id: `sheet-create-${Date.now()}`,
      serviceName: 'Google Sheets',
      actionTitle: `Create Spreadsheet "${title.trim()}"?`,
      description: 'Creates a new Google Sheets workbook in your Google account.',
      details: [
        { label: 'Title', value: title.trim() },
        ...(headers.length > 0 ? [{ label: 'Header Row', value: headers.join(' | ') }] : []),
      ],
      execute: async () => {
        const token = await ensureServiceToken(
          ['https://www.googleapis.com/auth/spreadsheets', 'https://www.googleapis.com/auth/drive.file'],
          'Google Sheets'
        );
        if (!token) return;
        const created = await createGoogleSheet(token, { title: title.trim(), headers });
        setSheetIdInput(created.spreadsheetId);
        setSheetTitle('');
        setGlobalNotice({
          type: 'success',
          text: `Created Google Sheet "${created.title}" (ID: ${created.spreadsheetId}).`,
        });
      },
    });
  };

  const handleReadSheet = async () => {
    if (!sheetIdInput.trim()) return;
    const token = await ensureServiceToken(
      ['https://www.googleapis.com/auth/spreadsheets'],
      'Google Sheets'
    );
    if (!token) return;
    try {
      const data = await readGoogleSheet(token, sheetIdInput.trim());
      setSheetData(data);
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to read spreadsheet.',
      });
    }
  };

  const queueAppendSheetRow = () => {
    if (!sheetIdInput.trim() || !sheetData?.sheetTitle || !sheetAppendRow.trim()) return;
    const cells = sheetAppendRow.split(',').map((c) => c.trim());
    setPendingAction({
      id: `sheet-append-${Date.now()}`,
      serviceName: 'Google Sheets',
      actionTitle: `Append Row to "${sheetData.title}"?`,
      description: `Appends a new row to tab "${sheetData.sheetTitle}".`,
      details: [{ label: 'Values', value: cells.join(' | ') }],
      execute: async () => {
        const token = await ensureServiceToken(
          ['https://www.googleapis.com/auth/spreadsheets'],
          'Google Sheets'
        );
        if (!token) return;
        await appendGoogleSheetRow(token, sheetIdInput.trim(), sheetData.sheetTitle, cells);
        const refreshed = await readGoogleSheet(token, sheetIdInput.trim());
        setSheetData(refreshed);
        setSheetAppendRow('');
        setGlobalNotice({ type: 'success', text: 'Row appended to Google Sheet.' });
      },
    });
  };

  // Calendar, Meet, Tasks handlers
  const handleLoadCalendar = async () => {
    const token = await ensureServiceToken(
      ['https://www.googleapis.com/auth/calendar.events'],
      'Google Calendar'
    );
    if (!token) return;
    setCalendarLoading(true);
    try {
      const events = await listCalendarEvents(token);
      setCalendarEvents(events);
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load Calendar events.',
      });
    } finally {
      setCalendarLoading(false);
    }
  };

  const queueCreateCalendarEvent = (
    summary: string,
    startLocalOrIso: string,
    includeMeet: boolean
  ) => {
    if (!summary.trim()) {
      setGlobalNotice({ type: 'error', text: 'Event title is required.' });
      return;
    }
    const startDate = startLocalOrIso ? new Date(startLocalOrIso) : new Date(Date.now() + 3600000);
    const validStart = Number.isNaN(startDate.getTime())
      ? new Date(Date.now() + 3600000)
      : startDate;
    const endDate = new Date(validStart.getTime() + 60 * 60 * 1000);

    setPendingAction({
      id: `cal-create-${Date.now()}`,
      serviceName: 'Google Calendar',
      actionTitle: `Create Calendar Event "${summary.trim()}"?`,
      description: 'Adds a new 1-hour event to your primary Google Calendar.',
      details: [
        { label: 'Title', value: summary.trim() },
        { label: 'Start', value: validStart.toLocaleString() },
        { label: 'Google Meet Link', value: includeMeet ? 'Yes, auto-generate' : 'No' },
      ],
      execute: async () => {
        const token = await ensureServiceToken(
          ['https://www.googleapis.com/auth/calendar.events'],
          'Google Calendar'
        );
        if (!token) return;
        const created = await createCalendarEvent(token, {
          summary: summary.trim(),
          startIso: validStart.toISOString(),
          endIso: endDate.toISOString(),
          includeMeetLink: includeMeet,
        });
        setCalendarEvents((prev) => [created, ...prev]);
        setEventSummary('');
        setGlobalNotice({
          type: 'success',
          text: created.hangoutLink
            ? `Scheduled "${created.summary}" with Meet link: ${created.hangoutLink}`
            : `Scheduled "${created.summary}" on Google Calendar.`,
        });
      },
    });
  };

  const queueCreateMeetSpace = () => {
    setPendingAction({
      id: `meet-create-${Date.now()}`,
      serviceName: 'Google Meet',
      actionTitle: 'Create a New Google Meet Space?',
      description: 'Generates a live Google Meet conference link via the Google Meet REST API.',
      details: [{ label: 'Action', value: 'POST https://meet.googleapis.com/v2/spaces' }],
      execute: async () => {
        const token = await ensureServiceToken(
          ['https://www.googleapis.com/auth/meetings.space.created'],
          'Google Meet'
        );
        if (!token) return;
        const created = await createGoogleMeetSpace(token);
        setMeetSpace({ meetingUri: created.meetingUri, meetingCode: created.meetingCode });
        setGlobalNotice({
          type: 'success',
          text: `Google Meet link ready: ${created.meetingUri}`,
        });
      },
    });
  };

  const handleLoadTasks = async () => {
    const token = await ensureServiceToken(['https://www.googleapis.com/auth/tasks'], 'Google Tasks');
    if (!token) return;
    setTasksLoading(true);
    try {
      const data = await listGoogleTasks(token);
      setTasksListId(data.defaultListId);
      setTasks(data.tasks);
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load Google Tasks.',
      });
    } finally {
      setTasksLoading(false);
    }
  };

  const queueCreateTask = (title: string, notes = '') => {
    if (!title.trim()) {
      setGlobalNotice({ type: 'error', text: 'Task title is required.' });
      return;
    }
    setPendingAction({
      id: `task-create-${Date.now()}`,
      serviceName: 'Google Tasks',
      actionTitle: `Add Task "${title.trim()}"?`,
      description: 'Creates a task in your default Google Tasks list.',
      details: [
        { label: 'Task', value: title.trim() },
        ...(notes ? [{ label: 'Notes', value: notes }] : []),
      ],
      execute: async () => {
        const token = await ensureServiceToken(
          ['https://www.googleapis.com/auth/tasks'],
          'Google Tasks'
        );
        if (!token) return;
        const created = await createGoogleTask(token, tasksListId, {
          title: title.trim(),
          notes,
        });
        setTasks((prev) => [created, ...prev]);
        setNewTaskTitle('');
        setGlobalNotice({ type: 'success', text: `Added task "${created.title}".` });
      },
    });
  };

  const queueToggleTask = (task: GoogleTaskItem) => {
    const nextAction = task.status === 'completed' ? 'Reopen' : 'Mark Completed';
    setPendingAction({
      id: `task-toggle-${task.id}`,
      serviceName: 'Google Tasks',
      actionTitle: `${nextAction}: "${task.title}"?`,
      description: 'Updates this task status in Google Tasks.',
      details: [{ label: 'Task', value: task.title }],
      execute: async () => {
        const token = await ensureServiceToken(
          ['https://www.googleapis.com/auth/tasks'],
          'Google Tasks'
        );
        if (!token) return;
        const updated = await toggleGoogleTaskStatus(token, tasksListId, task);
        setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      },
    });
  };

  // Contacts, YouTube, Photos handlers
  const handleLoadContacts = async (queryOverride?: string) => {
    const token = await ensureServiceToken(
      ['https://www.googleapis.com/auth/contacts'],
      'Google Contacts'
    );
    if (!token) return;
    setContactsLoading(true);
    try {
      const list = await listOrSearchContacts(token, queryOverride ?? contactQuery);
      setContacts(list);
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to fetch contacts.',
      });
    } finally {
      setContactsLoading(false);
    }
  };

  const queueCreateContact = () => {
    if (!newContactFirst.trim()) {
      setGlobalNotice({ type: 'error', text: 'Contact name is required.' });
      return;
    }
    setPendingAction({
      id: `contact-create-${Date.now()}`,
      serviceName: 'Google Contacts',
      actionTitle: `Save Contact "${newContactFirst.trim()}"?`,
      description: 'Creates a new contact in Google Contacts via the People API.',
      details: [
        { label: 'Name', value: newContactFirst.trim() },
        ...(newContactEmail ? [{ label: 'Email', value: newContactEmail.trim() }] : []),
      ],
      execute: async () => {
        const token = await ensureServiceToken(
          ['https://www.googleapis.com/auth/contacts'],
          'Google Contacts'
        );
        if (!token) return;
        const created = await createGoogleContact(token, {
          givenName: newContactFirst.trim(),
          email: newContactEmail.trim(),
        });
        setContacts((prev) => [created, ...prev]);
        setNewContactFirst('');
        setNewContactEmail('');
        setGlobalNotice({ type: 'success', text: `Saved contact "${created.name}".` });
      },
    });
  };

  const runYouTubeSearch = async (queryOverride?: string, includeMyChannel = false) => {
    const q = (queryOverride ?? ytQuery).trim();
    setYtLoading(true);
    try {
      const hasYtScope = hasAllScopes(oauthState.grantedScopes, [
        'https://www.googleapis.com/auth/youtube.readonly',
      ]);
      const token = hasYtScope ? getInMemoryGoogleAccessToken() : null;
      const res = await fetch('/api/google/youtube', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'x-google-access-token': token } : {}),
        },
        body: JSON.stringify({ query: q, includeMyChannel }),
      });
      const data = (await res.json()) as {
        mode?: string;
        items?: Array<{
          id: string;
          title: string;
          channelTitle: string;
          url: string;
          thumbnail?: string;
        }>;
        channelInfo?: { title: string; subscriberCount?: string; viewCount?: string } | null;
        markdown?: string;
        sources?: GroundingSource[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'YouTube query failed.');
      setYtResults({
        mode: data.mode,
        items: data.items || [],
        channelInfo: data.channelInfo,
        markdown: data.markdown,
        sources: data.sources,
      });
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'YouTube request failed.',
      });
    } finally {
      setYtLoading(false);
    }
  };

  const handleStartPhotosPicker = async () => {
    const token = await ensureServiceToken(
      ['https://www.googleapis.com/auth/photospicker.mediaitems.readonly'],
      'Google Photos Picker'
    );
    if (!token) return;
    try {
      const session = await createPhotosPickerSession(token);
      setPhotosSession({ id: session.id, pickerUri: session.pickerUri });
    } catch (err) {
      setPhotosSession({
        id: '',
        pickerUri: '',
        error:
          err instanceof Error
            ? err.message
            : 'Google Photos Picker API is not enabled or verified on this Cloud project.',
      });
    }
  };

  // Unified Text & Voice Command Router Handler
  const handleRunAiCommand = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = commandInput.trim();
    if (!text) return;
    setCommandBusy(true);
    setCommandFeedback(null);
    setGlobalNotice(null);

    try {
      const res = await fetch('/api/google/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: text }),
      });
      const data = (await res.json()) as { parsed?: ParsedGoogleCommand; error?: string };
      if (!res.ok || !data.parsed) throw new Error(data.error || 'Command parsing failed.');

      const cmd = data.parsed;
      setCommandFeedback(`Routed to ${cmd.service.toUpperCase()}: ${cmd.summary}`);
      setActiveTab(serviceToTab(cmd.service));

      switch (cmd.intent) {
        case 'weather_lookup':
          setMapsPreset({ weatherLocation: cmd.params.location || 'San Francisco' });
          break;
        case 'maps_places':
          setMapsPreset({ placeQuery: cmd.params.query || text });
          break;
        case 'maps_route':
          setMapsPreset({
            routeOrigin: cmd.params.origin || 'San Francisco',
            routeDestination: cmd.params.destination || 'Oakland',
          });
          break;
        case 'search_web':
          setSearchQuery(cmd.params.query || text);
          await runGoogleSearch(cmd.params.query || text);
          break;
        case 'news_brief':
          setNewsTopic(cmd.params.topic || text);
          await runGoogleNews(cmd.params.topic || text);
          break;
        case 'translate_text':
          setTranslateText(cmd.params.text || text);
          setTranslateTarget(cmd.params.targetLanguage || 'Spanish');
          await runGoogleTranslate(cmd.params.text || text, cmd.params.targetLanguage || 'Spanish');
          break;
        case 'gmail_list':
          setGmailQuery(cmd.params.query || '');
          await handleLoadGmail(cmd.params.query || '');
          break;
        case 'gmail_send':
          setGmailTo(cmd.params.to || '');
          setGmailSubject(cmd.params.subject || '');
          setGmailBody(cmd.params.body || '');
          if (cmd.params.to && cmd.params.subject && cmd.params.body) {
            queueSendGmail(cmd.params.to, cmd.params.subject, cmd.params.body);
          }
          break;
        case 'drive_list':
          setDriveQuery(cmd.params.query || '');
          await handleLoadDrive(cmd.params.query || '');
          break;
        case 'calendar_list':
          await handleLoadCalendar();
          break;
        case 'calendar_create':
          setEventSummary(cmd.params.summary || 'Meeting');
          queueCreateCalendarEvent(
            cmd.params.summary || 'Meeting',
            cmd.params.startIso || '',
            cmd.params.includeMeetLink !== 'false'
          );
          break;
        case 'docs_create':
          setDocTitle(cmd.params.title || 'VEXORA Document');
          setDocInitialText(cmd.params.initialText || '');
          queueCreateDoc(cmd.params.title || 'VEXORA Document', cmd.params.initialText || '');
          break;
        case 'sheets_create':
          setSheetTitle(cmd.params.title || 'VEXORA Tracker');
          setSheetHeaders(cmd.params.headers || 'Item,Status,Notes');
          queueCreateSheet(cmd.params.title || 'VEXORA Tracker', cmd.params.headers || 'Item,Status,Notes');
          break;
        case 'meet_create':
          queueCreateMeetSpace();
          break;
        case 'tasks_list':
          await handleLoadTasks();
          break;
        case 'tasks_create':
          setNewTaskTitle(cmd.params.title || text);
          queueCreateTask(cmd.params.title || text, cmd.params.notes || '');
          break;
        case 'contacts_search':
          setContactQuery(cmd.params.query || '');
          await handleLoadContacts(cmd.params.query || '');
          break;
        case 'youtube_search':
          setYtQuery(cmd.params.query || text);
          await runYouTubeSearch(cmd.params.query || text);
          break;
        default:
          break;
      }
    } catch (err) {
      setGlobalNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process Google command.',
      });
    } finally {
      setCommandBusy(false);
    }
  };

  const tabs: Array<{ id: WorkbenchTab; label: string }> = [
    { id: 'maps-weather', label: 'Maps, Places & Weather' },
    { id: 'search-news-translate', label: 'Search, News & Translate' },
    { id: 'gmail', label: 'Gmail' },
    { id: 'drive-docs-sheets', label: 'Drive, Docs & Sheets' },
    { id: 'calendar-meet-tasks', label: 'Calendar, Meet & Tasks' },
    { id: 'contacts-youtube-photos', label: 'Contacts, YouTube & Photos' },
    { id: 'cloud-guide', label: 'Cloud Setup & Restrictions' },
  ];

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">
      {/* Top 3D RGB Header & Google Account Control Bar */}
      <section className="relative overflow-hidden rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-[#0B142B] via-[#090F21] to-[#130C2A] p-5 sm:p-6 text-white shadow-2xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 right-0 h-56 w-56 rounded-full bg-cyan-500/20 blur-3xl"
        />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Unified Google Ecosystem Command Center</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Google Ecosystem &amp; Workspace Hub
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              Control Google Maps, Weather, Search, News, Translate, Gmail, Drive, Docs, Sheets, Calendar, Meet, Tasks, Contacts, YouTube, and Photos with incremental permissions and in-memory token security.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {oauthState.hasToken ? (
              <>
                <span className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300">
                  OAuth Active ({oauthState.grantedScopes.length} scopes · {user?.email || 'Google'})
                </span>
                <button
                  type="button"
                  onClick={() => void disconnectWorkspaceTokensOnly()}
                  className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                >
                  Disconnect Permissions
                </button>
                <button
                  type="button"
                  onClick={() => void disconnectGoogleAccountCompletely()}
                  className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={() =>
                  void handleConnectScopes(
                    GOOGLE_WORKSPACE_CONFIGURED_SCOPES,
                    'Google Workspace'
                  )
                }
                className="inline-flex items-center gap-2.5 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 shadow-lg hover:bg-slate-100 disabled:opacity-60"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{authBusy ? 'Authorizing...' : 'Sign in with Google'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Voice & Text AI Command Bar */}
        <form
          onSubmit={(e) => void handleRunAiCommand(e)}
          className="relative z-10 mt-5 flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1 flex items-center rounded-xl border border-white/15 bg-white/10 backdrop-blur-md">
            <Compass className="ml-3.5 h-4 w-4 text-cyan-300 shrink-0" />
            <input
              type="text"
              value={
                stt.isListening && stt.interimTranscript
                  ? `${commandInput}${commandInput ? ' ' : ''}${stt.interimTranscript}`
                  : commandInput
              }
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder='Try a voice or text command: "Check weather in Tokyo", "Schedule meeting tomorrow at 3 PM", "Check my Gmail"...'
              aria-label="Google ecosystem voice or text command"
              className="w-full bg-transparent px-3 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-300/75 focus:outline-none"
            />
            {stt.isSupported && (
              <button
                type="button"
                onClick={() => {
                  if (stt.isListening) {
                    stt.stopListening();
                  } else {
                    stt.startListening((spoken) =>
                      setCommandInput((prev) => (prev ? `${prev} ${spoken}` : spoken))
                    );
                  }
                }}
                aria-label={stt.isListening ? 'Stop voice command' : 'Speak Google command'}
                className={`mr-2 rounded-lg p-1.5 transition-colors ${
                  stt.isListening
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'text-cyan-300 hover:bg-white/10'
                }`}
              >
                {stt.isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={commandBusy || !commandInput.trim()}
            className="rounded-xl bg-gradient-to-r from-cyan-400 via-blue-500 to-violet-500 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-lg hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
          >
            {commandBusy ? 'Routing...' : 'Run Command'}
          </button>
        </form>

        {commandFeedback && (
          <p className="relative z-10 mt-2.5 text-xs font-medium text-cyan-300">
            {commandFeedback}
          </p>
        )}
      </section>

      {globalNotice && (
        <div
          role={globalNotice.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            globalNotice.type === 'error'
              ? 'border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-300'
              : globalNotice.type === 'success'
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
          }`}
        >
          <span>{globalNotice.text}</span>
          <button
            type="button"
            onClick={() => setGlobalNotice(null)}
            className="text-xs underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 15-Service Live Connection Matrix */}
      <section aria-label="Google Services Status" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            All 15 Google Services · Real-Time Status
          </h2>
          <span className="text-xs text-slate-500">
            Click a service to open · Permissions requested only when needed
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3">
          {GOOGLE_SERVICES_CATALOG.map((svc) => {
            const st = computeGoogleServiceStatus(svc, envState);
            const badgeColor =
              st.status === 'connected'
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                : st.status === 'permission_needed'
                  ? 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/30'
                  : st.status === 'restricted_setup'
                    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    : 'bg-rose-500/10 text-rose-600 dark:text-rose-300 border-rose-500/30';

            return (
              <div
                key={svc.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-3.5 transition-colors hover:border-cyan-500/40"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-display text-xs font-bold text-slate-900 dark:text-white truncate">
                      <span className="text-cyan-500">{getServiceIcon(svc.id)}</span>
                      <span className="truncate">{svc.name}</span>
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 line-clamp-2">
                    {svc.shortDesc}
                  </p>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                  <span
                    className={`inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-semibold ${badgeColor}`}
                  >
                    {st.label}
                  </span>

                  <div className="flex items-center gap-1">
                    {svc.requiredScopes.length > 0 && st.status !== 'connected' && (
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={() => void handleConnectScopes(svc.requiredScopes, svc.name)}
                        className="rounded-md bg-cyan-500 px-2 py-0.5 text-[10px] font-semibold text-slate-950 hover:bg-cyan-400"
                      >
                        Connect
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab(serviceToTab(svc.id))}
                      className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50"
                    >
                      Open
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Workbench Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Google Service Workbenches"
        className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-3"
      >
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-md'
                  : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] text-slate-600 dark:text-slate-300 hover:border-cyan-500/40'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Maps, Places, Routes & Weather */}
      {activeTab === 'maps-weather' && (
        <GoogleMapsWeatherPanel
          mapsApiKey={mapsApiKey}
          initialPlaceQuery={mapsPreset.placeQuery}
          initialWeatherLocation={mapsPreset.weatherLocation}
          initialRouteOrigin={mapsPreset.routeOrigin}
          initialRouteDestination={mapsPreset.routeDestination}
          onQuotaExceeded={onQuotaExceeded}
        />
      )}

      {/* Tab 2: Search, News & Translate */}
      {activeTab === 'search-news-translate' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Google Search */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Globe className="h-4 w-4 text-cyan-500" />
              <span>Google Search Grounding</span>
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runGoogleSearch();
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search live web facts..."
                aria-label="Google Search query"
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={searchLoading}
                className="rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950"
              >
                {searchLoading ? '...' : 'Search'}
              </button>
            </form>
            {searchResult && (
              <div className="space-y-2 text-xs">
                <div className="prose prose-sm dark:prose-invert max-w-none text-xs">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{searchResult.text}</ReactMarkdown>
                </div>
                {searchResult.sources.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
                    {searchResult.sources.slice(0, 4).map((s) => (
                      <a
                        key={s.uri}
                        href={s.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-[11px] text-cyan-600 dark:text-cyan-400 hover:underline truncate"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span className="truncate">{s.title}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Google News */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Newspaper className="h-4 w-4 text-blue-500" />
              <span>Google News Briefing</span>
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runGoogleNews();
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newsTopic}
                onChange={(e) => setNewsTopic(e.target.value)}
                placeholder="Topic (e.g., AI, Space, Finance)"
                aria-label="News topic"
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={newsLoading}
                className="rounded-xl bg-blue-500 px-3.5 py-2 text-xs font-semibold text-white"
              >
                {newsLoading ? '...' : 'Brief'}
              </button>
            </form>
            {newsResult && (
              <div className="space-y-2 text-xs max-h-80 overflow-y-auto pr-1">
                <div className="prose prose-sm dark:prose-invert max-w-none text-xs">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{newsResult.markdown}</ReactMarkdown>
                </div>
                {newsResult.sources.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
                    {newsResult.sources.slice(0, 5).map((s) => (
                      <a
                        key={s.uri}
                        href={s.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-[11px] text-cyan-600 dark:text-cyan-400 hover:underline truncate"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span className="truncate">{s.title}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Google Translate */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Languages className="h-4 w-4 text-violet-500" />
              <span>Google Translate</span>
            </h3>
            <textarea
              rows={3}
              value={translateText}
              onChange={(e) => setTranslateText(e.target.value)}
              placeholder="Enter text to translate..."
              aria-label="Text to translate"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <div className="flex gap-2">
              <select
                value={translateTarget}
                onChange={(e) => setTranslateTarget(e.target.value)}
                aria-label="Target language"
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
              >
                {['Spanish', 'French', 'German', 'Japanese', 'Arabic', 'Hindi', 'Korean', 'Chinese', 'Portuguese'].map(
                  (l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  )
                )}
              </select>
              <button
                type="button"
                disabled={translateLoading}
                onClick={() => void runGoogleTranslate()}
                className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white"
              >
                {translateLoading ? '...' : 'Translate'}
              </button>
            </div>
            {translateResult && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-2 text-xs">
                <div className="prose prose-sm dark:prose-invert max-w-none text-xs">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{translateResult}</ReactMarkdown>
                </div>
                <button
                  type="button"
                  onClick={() => onSpeak(translateResult, `translate-${Date.now()}`)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-600 dark:text-cyan-400"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Read Aloud</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Gmail */}
      {activeTab === 'gmail' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Mail className="h-4 w-4 text-cyan-500" />
                <span>Gmail Inbox</span>
              </h3>
              <button
                type="button"
                onClick={() => void handleLoadGmail()}
                disabled={gmailLoading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${gmailLoading ? 'animate-spin' : ''}`} />
                <span>Load Inbox</span>
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={gmailQuery}
                onChange={(e) => setGmailQuery(e.target.value)}
                placeholder="Filter query (e.g., is:unread, from:google.com)"
                aria-label="Gmail search query"
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => void handleLoadGmail()}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Search
              </button>
            </div>

            {gmailMessages.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click <strong>Load Inbox</strong> to authorize read permission and inspect recent Gmail threads.
              </p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {gmailMessages.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 text-xs space-y-1"
                  >
                    <p className="font-semibold text-slate-900 dark:text-white truncate">
                      {m.subject}
                    </p>
                    <p className="text-[11px] text-cyan-600 dark:text-cyan-400 truncate">
                      {m.from}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                      {m.snippet}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Send className="h-4 w-4 text-violet-500" />
              <span>Compose &amp; Draft Email (Free AI Key + OAuth Send)</span>
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={emailDraftPrompt}
                onChange={(e) => setEmailDraftPrompt(e.target.value)}
                placeholder="Ask VEXORA AI to draft an email..."
                aria-label="Free AI email draft prompt"
                className="flex-1 rounded-xl border border-cyan-500/35 bg-cyan-500/5 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={draftBusyType === 'email' || !emailDraftPrompt.trim()}
                onClick={() => void runFreeWorkspaceDraft('email', emailDraftPrompt)}
                className="inline-flex items-center gap-1 rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{draftBusyType === 'email' ? 'Drafting...' : 'Draft with AI'}</span>
              </button>
            </div>
            <input
              type="email"
              value={gmailTo}
              onChange={(e) => setGmailTo(e.target.value)}
              placeholder="Recipient email"
              aria-label="Email recipient"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={gmailSubject}
              onChange={(e) => setGmailSubject(e.target.value)}
              placeholder="Subject"
              aria-label="Email subject"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <textarea
              rows={5}
              value={gmailBody}
              onChange={(e) => setGmailBody(e.target.value)}
              placeholder="Write your email body..."
              aria-label="Email message body"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => queueSendGmail(gmailTo, gmailSubject, gmailBody)}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 px-4 py-2 text-xs font-semibold text-white"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Review &amp; Send Email</span>
              </button>
              {(gmailSubject || gmailBody) && (
                <button
                  type="button"
                  onClick={() =>
                    void copyToClipboard(`Subject: ${gmailSubject}\n\n${gmailBody}`, 'email draft')
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50"
                >
                  <span>Copy Draft</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Drive, Docs & Sheets */}
      {activeTab === 'drive-docs-sheets' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Google Drive */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <HardDrive className="h-4 w-4 text-cyan-500" />
                  <span>Google Drive Explorer</span>
                </h3>
                <button
                  type="button"
                  onClick={() => void handleLoadDrive()}
                  disabled={driveLoading}
                  className="rounded-xl bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950"
                >
                  {driveLoading ? 'Loading...' : 'List Files'}
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={driveQuery}
                  onChange={(e) => setDriveQuery(e.target.value)}
                  placeholder="Search Drive files by name..."
                  aria-label="Google Drive search"
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleLoadDrive()}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Search
                </button>
              </div>

              {driveFiles.length > 0 && (
                <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                  {driveFiles.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {f.name}
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">{f.mimeType}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const tok = getInMemoryGoogleAccessToken();
                            if (!tok) return;
                            void downloadDriveFileContent(tok, f)
                              .then((txt) => setDrivePreview({ name: f.name, content: txt.slice(0, 6000) }))
                              .catch((err) =>
                                setGlobalNotice({
                                  type: 'error',
                                  text: err instanceof Error ? err.message : 'Download failed',
                                })
                              );
                          }}
                          title="Download / Preview"
                          aria-label={`Download ${f.name}`}
                          className="rounded p-1 text-slate-400 hover:text-cyan-500"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => queueTrashDriveFile(f)}
                          title="Move to trash"
                          aria-label={`Trash ${f.name}`}
                          className="rounded p-1 text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {drivePreview && (
                <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 text-xs space-y-1">
                  <p className="font-semibold text-cyan-600 dark:text-cyan-300">
                    Downloaded: {drivePreview.name}
                  </p>
                  <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap text-[11px] text-slate-700 dark:text-slate-300">
                    {drivePreview.content}
                  </pre>
                </div>
              )}

              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Upload New File to Drive
                </p>
                <input
                  type="text"
                  value={uploadName}
                  onChange={(e) => setUploadName(e.target.value)}
                  placeholder="File name (e.g., notes.txt)"
                  aria-label="Drive upload filename"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                />
                <textarea
                  rows={2}
                  value={uploadContent}
                  onChange={(e) => setUploadContent(e.target.value)}
                  placeholder="File text content..."
                  aria-label="Drive upload content"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={queueUploadDrive}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Upload to Drive</span>
                </button>
              </div>
            </div>

            {/* Docs & Sheets */}
            <div className="space-y-5">
              {/* Google Docs */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileText className="h-4 w-4 text-blue-500" />
                  <span>Google Docs (Free AI Draft + OAuth Sync)</span>
                </h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={docDraftPrompt}
                    onChange={(e) => setDocDraftPrompt(e.target.value)}
                    placeholder="Ask VEXORA AI to write a full doc outline (free key)..."
                    aria-label="Free AI doc draft prompt"
                    className="flex-1 rounded-xl border border-cyan-500/35 bg-cyan-500/5 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={draftBusyType === 'doc' || !docDraftPrompt.trim()}
                    onClick={() => void runFreeWorkspaceDraft('doc', docDraftPrompt)}
                    className="inline-flex items-center gap-1 rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{draftBusyType === 'doc' ? 'Writing...' : 'Draft Doc'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="New Doc Title"
                    aria-label="New Google Doc title"
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => queueCreateDoc(docTitle, docInitialText)}
                    className="rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Create Google Doc
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={docInitialText}
                  onChange={(e) => setDocInitialText(e.target.value)}
                  placeholder="Document text content..."
                  aria-label="Google Doc initial text"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                />
                {docInitialText && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadLocalFile(
                          `${(docTitle || 'vexora-doc').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
                          `# ${docTitle || 'VEXORA Document'}\n\n${docInitialText}`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <Download className="h-3 w-3" />
                      <span>Download .md</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyToClipboard(docInitialText, 'document draft')}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                    >
                      Copy Text
                    </button>
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={docIdInput}
                    onChange={(e) => setDocIdInput(e.target.value)}
                    placeholder="Existing Google Doc ID to read"
                    aria-label="Google Doc ID"
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void handleReadDoc()}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Read Doc
                  </button>
                </div>
                {docReadResult && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 text-xs">
                    <p className="font-semibold text-slate-900 dark:text-white">{docReadResult.title}</p>
                    <p className="mt-1 whitespace-pre-wrap text-slate-600 dark:text-slate-300 max-h-28 overflow-y-auto">
                      {docReadResult.text || '(Empty document)'}
                    </p>
                  </div>
                )}
              </div>

              {/* Google Sheets */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-500" />
                  <span>Google Sheets (Free AI Table + OAuth Sync)</span>
                </h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={sheetDraftPrompt}
                    onChange={(e) => setSheetDraftPrompt(e.target.value)}
                    placeholder="Ask VEXORA AI to build a CSV/Sheet table (free key)..."
                    aria-label="Free AI spreadsheet draft prompt"
                    className="flex-1 rounded-xl border border-emerald-500/35 bg-emerald-500/5 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={draftBusyType === 'sheet' || !sheetDraftPrompt.trim()}
                    onClick={() => void runFreeWorkspaceDraft('sheet', sheetDraftPrompt)}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{draftBusyType === 'sheet' ? 'Building...' : 'Generate CSV'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={sheetTitle}
                    onChange={(e) => setSheetTitle(e.target.value)}
                    placeholder="New Spreadsheet Title"
                    aria-label="New Google Sheet title"
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => queueCreateSheet(sheetTitle, sheetHeaders)}
                    className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Create Spreadsheet
                  </button>
                </div>
                <input
                  type="text"
                  value={sheetHeaders}
                  onChange={(e) => setSheetHeaders(e.target.value)}
                  placeholder="Comma-separated columns (e.g., Date,Task,Owner)"
                  aria-label="Spreadsheet columns"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                />
                {sheetCsvPreview && (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                        Generated CSV Preview
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          downloadLocalFile(
                            `${(sheetTitle || 'vexora-sheet').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`,
                            sheetCsvPreview,
                            'text/csv;charset=utf-8'
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        <Download className="h-3 w-3" />
                        <span>Download .csv</span>
                      </button>
                    </div>
                    <pre className="max-h-28 overflow-auto font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-pre">
                      {sheetCsvPreview}
                    </pre>
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={sheetIdInput}
                    onChange={(e) => setSheetIdInput(e.target.value)}
                    placeholder="Spreadsheet ID to inspect"
                    aria-label="Spreadsheet ID"
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void handleReadSheet()}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Read Sheet
                  </button>
                </div>
                {sheetData && (
                  <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 text-xs">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {sheetData.title} · Tab: {sheetData.sheetTitle}
                    </p>
                    <div className="max-h-28 overflow-auto font-mono text-[11px] space-y-1">
                      {sheetData.rows.slice(0, 8).map((r, i) => (
                        <div key={i} className="truncate">
                          {r.join(' | ')}
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        value={sheetAppendRow}
                        onChange={(e) => setSheetAppendRow(e.target.value)}
                        placeholder="Append comma-separated values..."
                        aria-label="Row values to append"
                        className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={queueAppendSheetRow}
                        className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                      >
                        Append
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: Calendar, Meet & Tasks */}
      {activeTab === 'calendar-meet-tasks' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Calendar */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="h-4 w-4 text-cyan-500" />
                <span>Google Calendar</span>
              </h3>
              <button
                type="button"
                onClick={() => void handleLoadCalendar()}
                disabled={calendarLoading}
                className="rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
              >
                {calendarLoading ? '...' : 'Sync Events'}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={calendarDraftPrompt}
                onChange={(e) => setCalendarDraftPrompt(e.target.value)}
                placeholder="Draft meeting agenda with AI..."
                aria-label="Free AI meeting agenda prompt"
                className="flex-1 rounded-xl border border-cyan-500/35 bg-cyan-500/5 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={draftBusyType === 'calendar' || !calendarDraftPrompt.trim()}
                onClick={() => void runFreeWorkspaceDraft('calendar', calendarDraftPrompt)}
                className="rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50 whitespace-nowrap"
              >
                {draftBusyType === 'calendar' ? '...' : 'Draft Agenda'}
              </button>
            </div>
            <input
              type="text"
              value={eventSummary}
              onChange={(e) => setEventSummary(e.target.value)}
              placeholder="New event title"
              aria-label="Calendar event title"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
            />
            <input
              type="datetime-local"
              value={eventStart}
              onChange={(e) => setEventStart(e.target.value)}
              aria-label="Event start time"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
            />
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={eventIncludeMeet}
                onChange={(e) => setEventIncludeMeet(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>Include Google Meet video link</span>
            </label>
            <button
              type="button"
              onClick={() => queueCreateCalendarEvent(eventSummary, eventStart, eventIncludeMeet)}
              className="w-full rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-3 py-2 text-xs font-semibold text-white"
            >
              Schedule Event
            </button>

            {calendarAgendaDraft && (
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                    AI Drafted Agenda
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyToClipboard(calendarAgendaDraft, 'meeting agenda')}
                    className="text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 underline"
                  >
                    Copy
                  </button>
                </div>
                <div className="prose prose-sm dark:prose-invert max-w-none text-[11px]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{calendarAgendaDraft}</ReactMarkdown>
                </div>
              </div>
            )}

            <div className="space-y-2 max-h-56 overflow-y-auto pt-2">
              {calendarEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-2.5 text-xs"
                >
                  <p className="font-semibold text-slate-900 dark:text-white">{ev.summary}</p>
                  <p className="text-[11px] text-slate-500">
                    {ev.start ? new Date(ev.start).toLocaleString() : ''}
                  </p>
                  {ev.hangoutLink && (
                    <a
                      href={ev.hangoutLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
                    >
                      <Video className="h-3 w-3" />
                      <span>Join Google Meet</span>
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Google Meet */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Video className="h-4 w-4 text-emerald-500" />
              <span>Google Meet Instant Space</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Create a dedicated Google Meet room link instantly using the Meet REST API v2.
            </p>
            <button
              type="button"
              onClick={queueCreateMeetSpace}
              className="w-full rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950"
            >
              Create Google Meet Link
            </button>

            {meetSpace && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-2 text-xs">
                <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                  Meeting Space Ready
                </p>
                <p className="font-mono text-slate-900 dark:text-white break-all">
                  {meetSpace.meetingUri}
                </p>
                <p className="text-[11px] text-slate-500">Code: {meetSpace.meetingCode}</p>
                <a
                  href={meetSpace.meetingUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <span>Open Meeting</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 text-[11px] text-slate-500 dark:text-slate-400">
              <strong>Tier Note:</strong> Creating meeting spaces works on standard Google accounts, whereas automated Meet recordings and transcripts require eligible Google Workspace Business/Enterprise licenses.
            </div>
          </div>

          {/* Google Tasks */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <CheckSquare className="h-4 w-4 text-violet-500" />
                <span>Google Tasks</span>
              </h3>
              <button
                type="button"
                onClick={() => void handleLoadTasks()}
                disabled={tasksLoading}
                className="rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                {tasksLoading ? '...' : 'Load Tasks'}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={taskDraftPrompt}
                onChange={(e) => setTaskDraftPrompt(e.target.value)}
                placeholder="Ask AI to break down a goal into tasks..."
                aria-label="Free AI task breakdown prompt"
                className="flex-1 rounded-xl border border-violet-500/35 bg-violet-500/5 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={draftBusyType === 'task' || !taskDraftPrompt.trim()}
                onClick={() => void runFreeWorkspaceDraft('task', taskDraftPrompt)}
                className="rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap"
              >
                {draftBusyType === 'task' ? '...' : 'Plan Tasks'}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="New task or reminder..."
                aria-label="New Google Task title"
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                aria-label="Add Google Task"
                onClick={() => queueCreateTask(newTaskTitle)}
                className="rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            {draftedTasks.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-violet-500/30 bg-violet-500/5 p-3">
                <p className="text-[11px] font-semibold text-violet-600 dark:text-violet-300">
                  AI Action Checklist (Free Key)
                </p>
                {draftedTasks.map((dt, idx) => (
                  <div
                    key={`${dt.title}-${idx}`}
                    className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 p-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setDraftedTasks((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, done: !item.done } : item))
                        )
                      }
                      className="text-left flex-1"
                    >
                      <p className={dt.done ? 'line-through text-slate-400' : 'font-medium text-slate-900 dark:text-white'}>
                        {dt.title}
                      </p>
                      {dt.notes && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{dt.notes}</p>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => queueCreateTask(dt.title, dt.notes)}
                      className="shrink-0 rounded-md bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-700 dark:text-cyan-300"
                    >
                      + Sync
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 max-h-64 overflow-y-auto pt-1">
              {tasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => queueToggleTask(t)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-2.5 text-left text-xs hover:border-cyan-500/40"
                >
                  <span
                    className={
                      t.status === 'completed'
                        ? 'line-through text-slate-400'
                        : 'text-slate-900 dark:text-white font-medium'
                    }
                  >
                    {t.title}
                  </span>
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 ${
                      t.status === 'completed' ? 'text-emerald-500' : 'text-slate-400'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 6: Contacts, YouTube & Photos */}
      {activeTab === 'contacts-youtube-photos' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Contacts */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="h-4 w-4 text-cyan-500" />
                <span>Google Contacts</span>
              </h3>
              <button
                type="button"
                onClick={() => void handleLoadContacts()}
                disabled={contactsLoading}
                className="rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
              >
                {contactsLoading ? '...' : 'Load'}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={contactQuery}
                onChange={(e) => setContactQuery(e.target.value)}
                placeholder="Find contact by name/email..."
                aria-label="Search contacts"
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => void handleLoadContacts()}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
              >
                Find
              </button>
            </div>

            <div className="space-y-2 max-h-48 overflow-y-auto">
              {contacts.map((c) => (
                <div
                  key={c.resourceName}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-2.5 text-xs"
                >
                  <p className="font-semibold text-slate-900 dark:text-white">{c.name}</p>
                  {c.email && <p className="text-[11px] text-cyan-600 dark:text-cyan-400">{c.email}</p>}
                  {c.phone && <p className="text-[11px] text-slate-500">{c.phone}</p>}
                </div>
              ))}
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
              <input
                type="text"
                value={newContactFirst}
                onChange={(e) => setNewContactFirst(e.target.value)}
                placeholder="New contact name"
                aria-label="New contact name"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <input
                type="email"
                value={newContactEmail}
                onChange={(e) => setNewContactEmail(e.target.value)}
                placeholder="Email address"
                aria-label="New contact email"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={queueCreateContact}
                className="w-full rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
              >
                Create Contact
              </button>
            </div>
          </div>

          {/* YouTube */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Youtube className="h-4 w-4 text-rose-500" />
                <span>YouTube</span>
              </h3>
              <button
                type="button"
                onClick={() =>
                  void handleConnectScopes(
                    ['https://www.googleapis.com/auth/youtube.readonly'],
                    'YouTube'
                  )
                }
                className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-300"
              >
                Connect OAuth
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runYouTubeSearch(undefined, true);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={ytQuery}
                onChange={(e) => setYtQuery(e.target.value)}
                placeholder="Search YouTube videos..."
                aria-label="YouTube search query"
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={ytLoading}
                className="rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                {ytLoading ? '...' : 'Search'}
              </button>
            </form>

            {ytResults?.channelInfo && (
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 text-xs">
                <p className="font-semibold text-slate-900 dark:text-white">
                  Channel: {ytResults.channelInfo.title}
                </p>
                <p className="text-[11px] text-slate-500">
                  Subscribers: {ytResults.channelInfo.subscriberCount || 'Hidden'} · Views:{' '}
                  {ytResults.channelInfo.viewCount || '0'}
                </p>
              </div>
            )}

            {ytResults && ytResults.items.length > 0 && (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {ytResults.items.map((v) => (
                  <a
                    key={v.id}
                    href={v.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-2 text-xs hover:border-rose-500/40"
                  >
                    {v.thumbnail && (
                      <img
                        src={v.thumbnail}
                        alt={v.title}
                        className="h-12 w-20 rounded-lg object-cover shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white line-clamp-2">
                        {v.title}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">{v.channelTitle}</p>
                    </div>
                  </a>
                ))}
              </div>
            )}

            {ytResults?.mode === 'web_search_fallback' && ytResults.markdown && (
              <div className="space-y-2 text-xs max-h-64 overflow-y-auto rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-300">
                  Public Web Search Discovery (Connect YouTube OAuth or set YOUTUBE_API_KEY for direct API results):
                </p>
                <div className="prose prose-sm dark:prose-invert max-w-none text-xs">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{ytResults.markdown}</ReactMarkdown>
                </div>
              </div>
            )}
          </div>

          {/* Google Photos */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-amber-500" />
              <span>Google Photos (Picker API)</span>
            </h3>
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs space-y-1.5 text-amber-800 dark:text-amber-200">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Restricted Service Notice</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                Google deprecated broad library browsing scopes (<code className="font-mono">photoslibrary.readonly</code>) in March 2025. Accessing user photos requires enabling the <strong>Google Photos Picker API</strong> (<code className="font-mono">photospicker.mediaitems.readonly</code>) in Google Cloud Console and completing Google OAuth verification.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleStartPhotosPicker()}
              className="w-full rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20"
            >
              Launch Photos Picker Session
            </button>

            {photosSession?.pickerUri && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs space-y-2">
                <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                  Picker Session Created
                </p>
                <a
                  href={photosSession.pickerUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-cyan-600 dark:text-cyan-400 underline"
                >
                  <span>Open Google Photos Picker</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}

            {photosSession?.error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-[11px] text-rose-600 dark:text-rose-300">
                {photosSession.error}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 7: Cloud Setup, Scopes & Restricted Features */}
      {activeTab === 'cloud-guide' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3 text-xs">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Cloud className="h-4 w-4 text-cyan-500" />
              <span>Required Google Cloud APIs &amp; OAuth Consent Setup</span>
            </h3>
            <ul className="space-y-2 text-slate-600 dark:text-slate-300">
              <li>
                <strong>1. Maps &amp; Environment APIs:</strong> Enable Maps JavaScript API, Places API (New), Routes API, Geocoding API, and Weather API in your Google Cloud Console, and restrict <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> by HTTP referrer and enabled APIs.
              </li>
              <li>
                <strong>2. Workspace APIs:</strong> Enable Gmail API, Google Drive API, Google Calendar API, Google Docs API, Google Sheets API, Google Meet REST API, Google Tasks API, and People API on project <code className="font-mono">stunning-blend-58spf</code>.
              </li>
              <li>
                <strong>3. OAuth 2.0 Consent Screen:</strong> Configure OAuth consent screen with app name <strong>VEXORA AI</strong>, least-privilege incremental scopes, and add test users while in Testing mode (or complete Google verification for public production use).
              </li>
              <li>
                <strong>4. Zero-Leak Security Architecture:</strong> OAuth access tokens are stored strictly <strong>in browser memory</strong> (never <code className="font-mono">localStorage</code> or <code className="font-mono">sessionStorage</code>), passwords are never requested or stored, server keys stay in environment variables, and every Workspace mutation triggers an explicit confirmation dialog.
              </li>
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-3 text-xs">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-amber-500" />
              <span>Restricted or Unavailable Google Capabilities</span>
            </h3>
            <ul className="space-y-2 text-slate-600 dark:text-slate-300">
              <li>
                <strong>• Google Photos:</strong> Broad library-browsing scopes (<code className="font-mono">photoslibrary.readonly</code>) were deprecated by Google in March 2025. Only the session-based <strong>Google Photos Picker API</strong> is supported once enabled &amp; verified in Google Cloud.
              </li>
              <li>
                <strong>• Google News:</strong> Google does not offer an official public Google News REST API; VEXORA provides real-time headlines via <strong>VEXORA Google Search grounding</strong> with publisher links.
              </li>
              <li>
                <strong>• YouTube Data API v3:</strong> Public discovery uses Search grounding unless <code className="font-mono">YOUTUBE_API_KEY</code> is set or the user authorizes <code className="font-mono">youtube.readonly</code> with YouTube Data API v3 enabled in Cloud Console.
              </li>
              <li>
                <strong>• Google Meet Artifacts:</strong> Instant Meet space creation works on personal and Workspace accounts; recordings, attendance logs, and transcripts require paid Google Workspace Business/Enterprise tiers.
              </li>
              <li>
                <strong>• Google Weather API:</strong> If Weather API is not yet enabled on a demo Maps key, VEXORA discloses the status and seamlessly offers live Search weather grounding.
              </li>
            </ul>
          </div>
        </div>
      )}

      <ConfirmActionModal
        action={pendingAction}
        busy={confirmBusy}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => void executeConfirmedAction()}
      />
    </div>
  );
};
