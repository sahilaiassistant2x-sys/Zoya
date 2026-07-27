export type LiveState = 'disconnected' | 'connecting' | 'idle' | 'listening' | 'speaking';

export interface VoiceOption {
  id: string;
  name: string;
  description: string;
}

export interface WebsiteAction {
  id: string;
  url: string;
  timestamp: Date;
  status: 'opened' | 'blocked' | 'navigated';
}

export interface AppNotification {
  id: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  duration?: number;
}
