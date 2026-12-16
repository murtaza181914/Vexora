import type { ChatAttachment, Conversation, MediaUploadStage } from '../types/vexora';
import { validateSafeUploadFile } from './securityPolicy';

const INLINE_LIMIT_BYTES = 3.5 * 1024 * 1024;
export const MAX_VIDEO_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const VIDEO_DURATION_WARNING_SECONDS = 120;

const EXTENSION_MIME_MAP: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  '3gp': 'video/3gpp',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
};

export function inferMimeType(file: Pick<File, 'name' | 'type'>): string {
  const rawType = (file.type || '').trim();
  if (rawType && rawType !== 'application/octet-stream') {
    return rawType;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return EXTENSION_MIME_MAP[ext] || rawType || 'application/octet-stream';
}

export function isVideoFile(file: Pick<File, 'name' | 'type'>): boolean {
  return inferMimeType(file).startsWith('video/');
}

export function revokePreviewUrl(url?: string | null): void {
  if (!url || !url.startsWith('blob:')) return;
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore cleanup failures
    }
  }
}

export function revokeAttachmentsPreviewUrls(
  attachments?: Array<Pick<ChatAttachment, 'previewUrl'>> | null
): void {
  if (!attachments) return;
  for (const att of attachments) {
    revokePreviewUrl(att.previewUrl);
  }
}

export function formatMediaDuration(seconds?: number): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export async function probeVideoMetadata(
  file: File,
  timeoutMs = 3000
): Promise<{ durationSeconds?: number; codecSupported: boolean; warning?: string }> {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return { codecSupported: true };
  }

  let probeUrl: string | undefined;
  try {
    probeUrl = URL.createObjectURL(file);
  } catch {
    return { codecSupported: false };
  }

  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const finish = (result: { durationSeconds?: number; codecSupported: boolean; warning?: string }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onerror = null;
      try {
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore DOM teardown failures
      }
      revokePreviewUrl(probeUrl);
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      finish({ codecSupported: false });
    }, timeoutMs);

    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
      const warning =
        dur && dur > VIDEO_DURATION_WARNING_SECONDS
          ? `Clip is ${formatMediaDuration(dur)} (>2 min). Use Eco quick-actions to conserve free-tier token quota.`
          : undefined;
      finish({ durationSeconds: dur, codecSupported: true, warning });
    };

    video.onerror = () => {
      finish({ codecSupported: false });
    };

    video.src = probeUrl!;
  });
}

export async function processFileToAttachment(
  file: File,
  onStage?: (stage: MediaUploadStage) => void
): Promise<ChatAttachment> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const mimeType = inferMimeType(file);
  const video = mimeType.startsWith('video/');

  onStage?.('validating');

  const headerSlice =
    typeof file.slice === 'function'
      ? new Uint8Array(await file.slice(0, 8).arrayBuffer().catch(() => new ArrayBuffer(0)))
      : null;
  const uploadCheck = validateSafeUploadFile(file.name, mimeType, headerSlice);
  if (!uploadCheck.safe) {
    onStage?.('failed');
    throw new Error(uploadCheck.reason || `Blocked unsafe file "${file.name}".`);
  }

  if (
    mimeType.startsWith('text/') ||
    /\.(md|csv|json|ts|tsx|js|jsx|py|log|html|css|sql|xml|yaml|yml)$/i.test(file.name)
  ) {
    const textContent = await file.text();
    onStage?.('ready');
    return {
      id,
      name: file.name,
      mimeType: mimeType === 'application/octet-stream' ? 'text/plain' : mimeType,
      size: file.size,
      textContent,
      uploadStage: 'ready',
    };
  }

  if (file.size === 0) {
    onStage?.('failed');
    throw new Error(`"${file.name}" appears to be empty (0 bytes).`);
  }

  if (video && file.size > MAX_VIDEO_UPLOAD_BYTES) {
    onStage?.('failed');
    throw new Error(
      `"${file.name}" exceeds the 25 MB free-tier video limit. Trim or compress the clip and try again.`
    );
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    onStage?.('failed');
    throw new Error(`"${file.name}" exceeds the 25 MB upload limit.`);
  }

  let durationSeconds: number | undefined;
  let durationWarning: string | undefined;
  let canPreviewVideo = false;

  if (video) {
    const probe = await probeVideoMetadata(file);
    durationSeconds = probe.durationSeconds;
    durationWarning = probe.warning;
    canPreviewVideo = probe.codecSupported;
  }

  const isPreviewable = mimeType.startsWith('image/') || (video && canPreviewVideo);
  let previewUrl: string | undefined;
  if (isPreviewable && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      previewUrl = URL.createObjectURL(file);
    } catch {
      previewUrl = undefined;
    }
  }

  // Videos and larger media files (> 3.5 MB) upload via the server Gemini Files API proxy
  if (file.size > INLINE_LIMIT_BYTES || video) {
    const controller = new AbortController();
    const timeoutId = globalThis.setTimeout(() => controller.abort(), 120_000);
    let processingHintTimer: number | undefined;
    onStage?.('uploading');
    if (video && typeof window !== 'undefined') {
      processingHintTimer = window.setTimeout(() => {
        onStage?.('processing');
      }, 1600);
    }

    try {
      const res = await fetch('/api/media/upload', {
        method: 'POST',
        headers: {
          'Content-Type': mimeType,
          'x-file-name': encodeURIComponent(file.name),
          'x-mime-type': mimeType,
        },
        body: file,
        signal: controller.signal,
      });

      const rawText = await res.text();
      let data: { fileUri?: string; mimeType?: string; error?: string } = {};
      try {
        data = JSON.parse(rawText) as { fileUri?: string; mimeType?: string; error?: string };
      } catch {
        data = {};
      }

      if (!res.ok || !data.fileUri) {
        revokePreviewUrl(previewUrl);
        onStage?.('failed');
        throw new Error(
          data.error || `Failed to upload "${file.name}" (${res.status || 'network error'}).`
        );
      }

      onStage?.('ready');
      return {
        id,
        name: file.name,
        mimeType: data.mimeType || mimeType,
        size: file.size,
        fileUri: data.fileUri,
        previewUrl,
        durationSeconds,
        durationWarning,
        uploadStage: 'ready',
      };
    } catch (err) {
      revokePreviewUrl(previewUrl);
      onStage?.('failed');
      if ((err as Error).name === 'AbortError') {
        throw new Error(
          `Uploading "${file.name}" timed out. Try a shorter clip under 25 MB or check your connection.`
        );
      }
      throw err;
    } finally {
      globalThis.clearTimeout(timeoutId);
      if (processingHintTimer !== undefined) {
        window.clearTimeout(processingHintTimer);
      }
    }
  }

  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`Unable to read "${file.name}".`));
      reader.readAsDataURL(file);
    });

    onStage?.('ready');
    return {
      id,
      name: file.name,
      mimeType,
      size: file.size,
      dataBase64: dataUrl.split(',')[1] || '',
      previewUrl,
      uploadStage: 'ready',
    };
  } catch (err) {
    revokePreviewUrl(previewUrl);
    onStage?.('failed');
    throw err;
  }
}

export async function processFilesToAttachments(
  files: FileList | File[],
  maxCount = 5,
  onStage?: (stage: MediaUploadStage) => void
): Promise<{ attachments: ChatAttachment[]; errors: string[] }> {
  const list = Array.from(files).slice(0, maxCount);
  const attachments: ChatAttachment[] = [];
  const errors: string[] = [];

  for (const file of list) {
    try {
      const att = await processFileToAttachment(file, onStage);
      attachments.push(att);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : `Failed to process ${file.name}`);
    }
  }

  return { attachments, errors };
}

/**
 * Strip ephemeral blob: preview URLs and oversized inline base64 payloads before saving
 * conversations to localStorage so expired blob URLs never render black frames on reload
 * and browser storage quota is never exceeded.
 */
export function sanitizeConversationsForStorage(conversations: Conversation[]): Conversation[] {
  return conversations.map((conv) => ({
    ...conv,
    messages: conv.messages.map((msg) => {
      if (!msg.attachments || msg.attachments.length === 0) return msg;
      return {
        ...msg,
        attachments: msg.attachments.map((att) => ({
          id: att.id,
          name: att.name,
          mimeType: att.mimeType,
          size: att.size,
          fileUri: att.fileUri,
          durationSeconds: att.durationSeconds,
          // Keep small inline base64 only when no fileUri exists and size is modest
          dataBase64:
            !att.fileUri && att.dataBase64 && att.dataBase64.length <= 350_000
              ? att.dataBase64
              : undefined,
          textContent: att.textContent ? att.textContent.slice(0, 50_000) : undefined,
        })),
      };
    }),
  }));
}
