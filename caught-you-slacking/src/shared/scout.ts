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
  speak?: boolean;
}

export const SCOUT_MESSAGE_LIMIT = 500;
export const PCM_RATE = 16000;
export const RECORD_SECONDS = 20;
export const PCM_LIMIT = PCM_RATE * RECORD_SECONDS * 2;
export interface Recognizer { id: string; name: string; locale: string }
export type VoiceRequest =
  | { action: 'reserve' | 'cancel' | 'speak'; id: string }
  | { action: 'listen'; id: string; pcm: Uint8Array }
  | { action: 'recognizers' }
  | { action: 'voices' };
export type VoiceResult<R extends VoiceRequest> = R extends { action: 'recognizers' } ? Recognizer[] : string;
