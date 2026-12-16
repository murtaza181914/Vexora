export type VexoraModelId = 'core' | 'swift' | 'titan';

export type AIState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'generating';

export type SidebarSection =
  | 'chat'
  | 'live-web'
  | 'translator'
  | 'gemini-lab'
  | 'google-apps'
  | 'tools'
  | 'image-gen'
  | 'code'
  | 'documents'
  | 'security'
  | 'settings'
  | 'profile';

export type SecurityLegalTab = 'security' | 'privacy' | 'terms' | 'data';

export interface PolicyConsentRecord {
  accepted: boolean;
  acceptedAt: number | null;
  policyVersion: string;
}

export interface DeviceSafetyCheckItem {
  id: string;
  label: string;
  detail: string;
  passed: boolean;
  statusText: string;
}

export interface VexoraModelSpec {
  id: VexoraModelId;
  name: string;
  tagline: string;
  description: string;
  geminiModel: string;
  thinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH' | 'MINIMAL';
  requiresAuth: boolean;
  speedLabel: string;
  accentColor: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
  kind?: 'web' | 'maps' | 'review';
}

export type MediaUploadStage = 'idle' | 'validating' | 'uploading' | 'processing' | 'ready' | 'failed';

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataBase64?: string;
  textContent?: string;
  fileUri?: string;
  previewUrl?: string;
  durationSeconds?: number;
  durationWarning?: string;
  uploadStage?: MediaUploadStage;
}

export interface VideoQuickAction {
  id: 'summary-3' | 'timestamps' | 'actions';
  label: string;
  prompt: string;
  maxOutputTokens: number;
}

export interface TokenEstimateSummary {
  inputTokens: number;
  outputCapTokens: number;
  totalEstimatedTokens: number;
  windowMessages: number;
  droppedMessages: number;
  hasVideo: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  modelId?: VexoraModelId;
  sources?: GroundingSource[];
  usedWebSearch?: boolean;
  usedLiveData?: boolean;
  quickAnswerMode?: boolean;
  attachments?: ChatAttachment[];
  isError?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  modelId: VexoraModelId;
  createdAt: number;
  updatedAt: number;
  messagesLoaded?: boolean;
}

export interface MemoryItem {
  id: string;
  content: string;
  createdAt: number;
}

export type ThemeMode = 'dark' | 'light';
export type RgbEffectLevel = 'full' | 'subtle' | 'off';

export interface AppSettings {
  theme: ThemeMode;
  rgbEffects: RgbEffectLevel;
  preferredModel: VexoraModelId;
  voiceName: string;
  speechSpeed: number;
  autoSpeak: boolean;
  language: string;
  memoryEnabled: boolean;
  quickAnswerDefault: boolean;
  ecoMode: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  createdAt: number;
}

export interface ToolDefinition {
  id: string;
  name: string;
  category: 'Writing & Research' | 'Code & Data' | 'Study & Productivity' | 'Media & Worlds';
  description: string;
  placeholder: string;
  inputLabel: string;
  supportsFile?: boolean;
  supportsVideo?: boolean;
  extraFieldLabel?: string;
  extraFieldPlaceholder?: string;
  comingSoon?: boolean;
  comingSoonReason?: string;
}

