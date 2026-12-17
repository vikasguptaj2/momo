import { SCOUT_MESSAGE_LIMIT } from '../shared/scout.js';

export type DraftSelection = { value: string; start: number; end: number };

export function insertTranscript(original: DraftSelection, transcript: string) {
  const { value, start, end } = original;
  const words = transcript.trim();
  if (!words) return original;
  const before = value.slice(0, start);
  const after = value.slice(end);
  const touchesWord = /[\p{L}\p{N}\p{M}]$/u;
  const startsWord = /^[\p{L}\p{N}]/u;
  const left = start === end && touchesWord.test(before) && startsWord.test(words) ? ' ' : '';
  const right = start === end && touchesWord.test(words) && startsWord.test(after) ? ' ' : '';
  const inserted = left + words + right;
  const caret = before.length + inserted.length;
  return { value: before + inserted + after, start: caret, end: caret };
}

export function canSend(value: string) {
  return !!value.trim() && value.length <= SCOUT_MESSAGE_LIMIT;
}
