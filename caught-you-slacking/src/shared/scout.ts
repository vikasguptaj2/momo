import type { ScoutMood } from './types.js';
import type { WorkRequest } from './work.js';

export interface ScoutReply {
  message: string;
  mood: ScoutMood;
  suggestions?: string[];
  page?: 'missions' | 'focus' | 'p1' | 'profile' | 'reports' | 'workspaces' | 'automation';
  work?: WorkRequest;
  memory?: string;
  draft?: string;
}

export type VoiceRequest =
  | { action: 'listen'; pcm: Uint8Array }
  | { action: 'voices' | 'cancel' | 'speak' };
