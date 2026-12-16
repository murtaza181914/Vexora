import { extractEmailHeader, formatGmailRawMessage } from './googleEcosystem';

export class GoogleWorkspaceApiError extends Error {
  status: number;
  serviceDisabled?: boolean;
  insufficientScope?: boolean;

  constructor(
    message: string,
    status: number,
    opts?: { serviceDisabled?: boolean; insufficientScope?: boolean }
  ) {
    super(message);
    this.status = status;
    this.serviceDisabled = opts?.serviceDisabled;
    this.insufficientScope = opts?.insufficientScope;
  }
}

async function googleFetch<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    let message = `Google API request failed (${res.status})`;
    let serviceDisabled = false;
    let insufficientScope = res.status === 401 || res.status === 403;

    try {
      const errBody = (await res.json()) as {
        error?: {
          message?: string;
          status?: string;
          errors?: Array<{ reason?: string; message?: string }>;
        };
      };
      if (errBody.error?.message) {
        message = errBody.error.message;
      }
      const reasons = (errBody.error?.errors || []).map((e) => e.reason || '').join(' ');
      if (
        reasons.includes('accessNotConfigured') ||
        message.toLowerCase().includes('has not been used in project') ||
        message.toLowerCase().includes('it is disabled')
      ) {
        serviceDisabled = true;
        insufficientScope = false;
      }
    } catch {
      // keep fallback message
    }

    throw new GoogleWorkspaceApiError(message, res.status, {
      serviceDisabled,
      insufficientScope,
    });
  }

  if (res.status === 204) return {} as T;
  return (await res.json()) as T;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
}

export async function listGmailMessages(
  accessToken: string,
  query = '',
  maxResults = 10
): Promise<GmailMessageSummary[]> {
  const url = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
  url.searchParams.set('maxResults', String(maxResults));
  if (query.trim()) url.searchParams.set('q', query.trim());

  const listData = await googleFetch<{ messages?: Array<{ id: string; threadId: string }> }>(
    url.toString(),
    accessToken
  );
  const refs = listData.messages || [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.slice(0, 10).map(async (ref) => {
      const msg = await googleFetch<{
        id: string;
        threadId: string;
        snippet?: string;
        payload?: { headers?: Array<{ name?: string; value?: string }> };
      }>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
          ref.id
        )}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
        accessToken
      );
      return {
        id: msg.id,
        threadId: msg.threadId,
        from: extractEmailHeader(msg.payload?.headers, 'From') || 'Unknown sender',
        subject: extractEmailHeader(msg.payload?.headers, 'Subject') || '(No subject)',
        date: extractEmailHeader(msg.payload?.headers, 'Date'),
        snippet: msg.snippet || '',
      };
    })
  );
  return details;
}

export async function sendGmailMessage(
  accessToken: string,
  params: { to: string; subject: string; body: string }
): Promise<{ id: string; threadId: string }> {
  const raw = formatGmailRawMessage(params);
  return googleFetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

export async function listDriveFiles(
  accessToken: string,
  searchQuery = ''
): Promise<DriveFileItem[]> {
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('pageSize', '20');
  url.searchParams.set(
    'fields',
    'files(id,name,mimeType,modifiedTime,size,webViewLink)'
  );
  url.searchParams.set('orderBy', 'modifiedTime desc');
  const qParts = ['trashed = false'];
  if (searchQuery.trim()) {
    const escaped = searchQuery.trim().replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  url.searchParams.set('q', qParts.join(' and '));

  const data = await googleFetch<{ files?: DriveFileItem[] }>(url.toString(), accessToken);
  return data.files || [];
}

export async function uploadDriveTextFile(
  accessToken: string,
  params: { name: string; content: string; mimeType?: string }
): Promise<DriveFileItem> {
  const boundary = `vexora_${Date.now()}`;
  const metadata = {
    name: params.name,
    mimeType: params.mimeType || 'text/plain',
  };
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${params.mimeType || 'text/plain'}\r\n\r\n` +
    `${params.content}\r\n` +
    `--${boundary}--`;

  return googleFetch<DriveFileItem>(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink',
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
}

export async function downloadDriveFileContent(
  accessToken: string,
  file: DriveFileItem
): Promise<string> {
  const isGoogleDoc = file.mimeType.startsWith('application/vnd.google-apps.');
  const targetUrl = isGoogleDoc
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        file.id
      )}/export?mimeType=text/plain`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`;

  const res = await fetch(targetUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new GoogleWorkspaceApiError(`Unable to download file (${res.status})`, res.status);
  }
  return res.text();
}

export async function trashDriveFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  await googleFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
    }
  );
}

export interface CalendarEventItem {
  id: string;
  summary: string;
  start: string;
  end: string;
  location?: string;
  hangoutLink?: string;
  htmlLink?: string;
}

export async function listCalendarEvents(
  accessToken: string
): Promise<CalendarEventItem[]> {
  const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
  url.searchParams.set('timeMin', new Date().toISOString());
  url.searchParams.set('singleEvents', 'true');
  url.searchParams.set('orderBy', 'startTime');
  url.searchParams.set('maxResults', '15');

  const data = await googleFetch<{
    items?: Array<{
      id: string;
      summary?: string;
      location?: string;
      hangoutLink?: string;
      htmlLink?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }>;
  }>(url.toString(), accessToken);

  return (data.items || []).map((ev) => ({
    id: ev.id,
    summary: ev.summary || '(Untitled Event)',
    start: ev.start?.dateTime || ev.start?.date || '',
    end: ev.end?.dateTime || ev.end?.date || '',
    location: ev.location,
    hangoutLink: ev.hangoutLink,
    htmlLink: ev.htmlLink,
  }));
}

export async function createCalendarEvent(
  accessToken: string,
  params: {
    summary: string;
    startIso: string;
    endIso: string;
    description?: string;
    includeMeetLink?: boolean;
  }
): Promise<CalendarEventItem> {
  const body: Record<string, unknown> = {
    summary: params.summary,
    description: params.description || '',
    start: { dateTime: params.startIso },
    end: { dateTime: params.endIso },
  };
  if (params.includeMeetLink) {
    body.conferenceData = {
      createRequest: {
        requestId: `vexora_${Date.now()}`,
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      },
    };
  }

  const created = await googleFetch<{
    id: string;
    summary?: string;
    hangoutLink?: string;
    htmlLink?: string;
    start?: { dateTime?: string };
    end?: { dateTime?: string };
  }>(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events${
      params.includeMeetLink ? '?conferenceDataVersion=1' : ''
    }`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );

  return {
    id: created.id,
    summary: created.summary || params.summary,
    start: created.start?.dateTime || params.startIso,
    end: created.end?.dateTime || params.endIso,
    hangoutLink: created.hangoutLink,
    htmlLink: created.htmlLink,
  };
}

export async function createGoogleDoc(
  accessToken: string,
  params: { title: string; initialText?: string }
): Promise<{ documentId: string; title: string }> {
  const doc = await googleFetch<{ documentId: string; title: string }>(
    'https://docs.googleapis.com/v1/documents',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: params.title }),
    }
  );

  if (params.initialText?.trim()) {
    await googleFetch(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(doc.documentId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: [
            {
              insertText: {
                location: { index: 1 },
                text: params.initialText,
              },
            },
          ],
        }),
      }
    );
  }

  return doc;
}

export async function readGoogleDoc(
  accessToken: string,
  documentId: string
): Promise<{ title: string; text: string }> {
  const doc = await googleFetch<{
    title?: string;
    body?: {
      content?: Array<{
        paragraph?: { elements?: Array<{ textRun?: { content?: string } }> };
      }>;
    };
  }>(`https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`, accessToken);

  const chunks: string[] = [];
  for (const el of doc.body?.content || []) {
    for (const run of el.paragraph?.elements || []) {
      if (run.textRun?.content) chunks.push(run.textRun.content);
    }
  }
  return {
    title: doc.title || 'Untitled Document',
    text: chunks.join(''),
  };
}

export async function createGoogleSheet(
  accessToken: string,
  params: { title: string; headers?: string[] }
): Promise<{ spreadsheetId: string; title: string; firstSheetTitle: string; spreadsheetUrl?: string }> {
  const sheet = await googleFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title: params.title },
    }),
  });

  const firstSheetTitle = sheet.sheets?.[0]?.properties?.title || 'Sheet1';

  if (params.headers && params.headers.length > 0) {
    await appendGoogleSheetRow(accessToken, sheet.spreadsheetId, firstSheetTitle, params.headers);
  }

  return {
    spreadsheetId: sheet.spreadsheetId,
    title: sheet.properties?.title || params.title,
    firstSheetTitle,
    spreadsheetUrl: sheet.spreadsheetUrl,
  };
}

export async function readGoogleSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<{ title: string; sheetTitle: string; rows: string[][] }> {
  // Always fetch spreadsheet metadata first to discover real tab names instead of assuming "Sheet1"
  const meta = await googleFetch<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=properties.title,sheets.properties.title`,
    accessToken
  );

  const sheetTitle = meta.sheets?.[0]?.properties?.title;
  if (!sheetTitle) {
    return { title: meta.properties?.title || 'Spreadsheet', sheetTitle: '', rows: [] };
  }

  const valuesRes = await googleFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${sheetTitle}'!A1:Z50`)}`,
    accessToken
  );

  return {
    title: meta.properties?.title || 'Spreadsheet',
    sheetTitle,
    rows: valuesRes.values || [],
  };
}

export async function appendGoogleSheetRow(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  values: string[]
): Promise<void> {
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${sheetTitle}'!A1`)}:append?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [values] }),
    }
  );
}

export async function createGoogleMeetSpace(
  accessToken: string
): Promise<{ name: string; meetingUri: string; meetingCode: string }> {
  const space = await googleFetch<{
    name: string;
    meetingUri?: string;
    meetingCode?: string;
  }>('https://meet.googleapis.com/v2/spaces', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });

  return {
    name: space.name,
    meetingUri: space.meetingUri || '',
    meetingCode: space.meetingCode || '',
  };
}

export interface GoogleTaskList {
  id: string;
  title: string;
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  notes?: string;
  due?: string;
  status: 'needsAction' | 'completed';
}

export async function listGoogleTasks(
  accessToken: string
): Promise<{ lists: GoogleTaskList[]; defaultListId: string; tasks: GoogleTaskItem[] }> {
  const listsData = await googleFetch<{ items?: GoogleTaskList[] }>(
    'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
    accessToken
  );
  const lists = listsData.items || [];
  const defaultListId = lists[0]?.id || '@default';
  const tasksData = await googleFetch<{ items?: GoogleTaskItem[] }>(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      defaultListId
    )}/tasks?showCompleted=true&maxResults=25`,
    accessToken
  );

  return {
    lists,
    defaultListId,
    tasks: tasksData.items || [],
  };
}

export async function createGoogleTask(
  accessToken: string,
  listId: string,
  params: { title: string; notes?: string; dueIso?: string }
): Promise<GoogleTaskItem> {
  return googleFetch<GoogleTaskItem>(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(listId)}/tasks`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: params.title,
        notes: params.notes || undefined,
        due: params.dueIso || undefined,
      }),
    }
  );
}

export async function toggleGoogleTaskStatus(
  accessToken: string,
  listId: string,
  task: GoogleTaskItem
): Promise<GoogleTaskItem> {
  const nextStatus = task.status === 'completed' ? 'needsAction' : 'completed';
  return googleFetch<GoogleTaskItem>(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      listId
    )}/tasks/${encodeURIComponent(task.id)}`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: task.id,
        status: nextStatus,
      }),
    }
  );
}

export interface GoogleContactItem {
  resourceName: string;
  name: string;
  email: string;
  phone: string;
  organization: string;
}

export async function listOrSearchContacts(
  accessToken: string,
  query = ''
): Promise<GoogleContactItem[]> {
  if (query.trim()) {
    const data = await googleFetch<{
      results?: Array<{
        person?: {
          resourceName: string;
          names?: Array<{ displayName?: string }>;
          emailAddresses?: Array<{ value?: string }>;
          phoneNumbers?: Array<{ value?: string }>;
          organizations?: Array<{ name?: string }>;
        };
      }>;
    }>(
      `https://people.googleapis.com/v1/people:searchContacts?query=${encodeURIComponent(
        query.trim()
      )}&readMask=names,emailAddresses,phoneNumbers,organizations`,
      accessToken
    );

    return (data.results || [])
      .map((r) => r.person)
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .map((p) => ({
        resourceName: p.resourceName,
        name: p.names?.[0]?.displayName || 'Unnamed Contact',
        email: p.emailAddresses?.[0]?.value || '',
        phone: p.phoneNumbers?.[0]?.value || '',
        organization: p.organizations?.[0]?.name || '',
      }));
  }

  const data = await googleFetch<{
    connections?: Array<{
      resourceName: string;
      names?: Array<{ displayName?: string }>;
      emailAddresses?: Array<{ value?: string }>;
      phoneNumbers?: Array<{ value?: string }>;
      organizations?: Array<{ name?: string }>;
    }>;
  }>(
    'https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses,phoneNumbers,organizations&pageSize=25',
    accessToken
  );

  return (data.connections || []).map((p) => ({
    resourceName: p.resourceName,
    name: p.names?.[0]?.displayName || 'Unnamed Contact',
    email: p.emailAddresses?.[0]?.value || '',
    phone: p.phoneNumbers?.[0]?.value || '',
    organization: p.organizations?.[0]?.name || '',
  }));
}

export async function createGoogleContact(
  accessToken: string,
  params: { givenName: string; familyName?: string; email?: string; phone?: string }
): Promise<GoogleContactItem> {
  const created = await googleFetch<{
    resourceName: string;
    names?: Array<{ displayName?: string }>;
    emailAddresses?: Array<{ value?: string }>;
    phoneNumbers?: Array<{ value?: string }>;
  }>('https://people.googleapis.com/v1/people:createContact', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      names: [{ givenName: params.givenName, familyName: params.familyName || '' }],
      ...(params.email ? { emailAddresses: [{ value: params.email }] } : {}),
      ...(params.phone ? { phoneNumbers: [{ value: params.phone }] } : {}),
    }),
  });

  return {
    resourceName: created.resourceName,
    name: created.names?.[0]?.displayName || `${params.givenName} ${params.familyName || ''}`.trim(),
    email: created.emailAddresses?.[0]?.value || params.email || '',
    phone: created.phoneNumbers?.[0]?.value || params.phone || '',
    organization: '',
  };
}

export async function createPhotosPickerSession(
  accessToken: string
): Promise<{ id: string; pickerUri: string; expireTime?: string }> {
  return googleFetch('https://photospicker.googleapis.com/v1/sessions', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}
