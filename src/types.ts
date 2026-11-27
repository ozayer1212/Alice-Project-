export type ThemeId = 'romantic' | 'cyber' | 'cute' | 'professional';
export type ModuleId =
  | 'dashboard'
  | 'chat'
  | 'voice'
  | 'studio'
  | 'security'
  | 'creative'
  | 'files'
  | 'settings'
  | 'profile';

export type WorkMode = 'companion' | 'developer' | 'teacher' | 'creative' | 'security';
export type AliceLang = 'auto' | 'fa' | 'prs' | 'en';
export type TextModelId = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

export interface AliceSettings {
  theme: ThemeId;
  autoTheme: boolean;
  language: AliceLang;
  workMode: WorkMode;
  model: TextModelId;
  thinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  voiceName: 'Kore' | 'Zephyr';
  voiceSpeed: number;
  voicePitch: number;
  voiceVolume: number;
  voiceMuted: boolean;
  wakeWordEnabled: boolean;
}

export interface AuthStatus {
  claimed: boolean;
  hasEnvPasscode: boolean;
  ownerEmail: string;
  displayName: string;
  totpEnabled: boolean;
}

export interface OwnerProfile {
  email: string;
  displayName: string;
  totpEnabled: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  mode: WorkMode;
  language: AliceLang;
  created_at: string;
  updated_at: string;
}

export interface ChatAttachment {
  name: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
  previewDataUrl?: string;
}

export interface RecalledMemory {
  messageId: string;
  conversationId: string;
  snippet: string;
  score: number;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments_json?: string;
  recalled_from_json?: string;
  model_used?: string;
  created_at: string;
}

export interface StudioProject {
  id: string;
  name: string;
  language: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface StudioFile {
  id: string;
  project_id: string;
  path: string;
  content: string;
  language: string;
  updated_at: string;
}

export interface FileVersion {
  id: string;
  file_id: string;
  content: string;
  commit_message: string;
  created_at: string;
}

export interface SocModule {
  id: string;
  title: string;
  titleFa: string;
  category: string;
  description: string;
  samplePlaceholder: string;
}

export interface SecurityFinding {
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
  title: string;
  detail: string;
  remediation: string;
}

export interface SecurityScan {
  id: string;
  module_id: string;
  target_label: string;
  risk_level: 'Critical' | 'High' | 'Medium' | 'Low';
  summary: string;
  findings_json: string;
  recommendations_json: string;
  created_at: string;
}

export interface CreativeItem {
  id: string;
  prompt: string;
  style: string;
  aspect_ratio: string;
  quality: string;
  svg_markup: string | null;
  image_url: string | null;
  is_favorite: number;
  created_at: string;
}

export interface VaultFile {
  id: string;
  original_name: string;
  stored_name: string;
  mime_type: string;
  size_bytes: number;
  folder: string;
  ai_analysis: string | null;
  created_at: string;
}

export interface SessionInfo {
  id: string;
  device_label: string;
  ip_address: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  isCurrent: boolean;
}
