import { describe, expect, it } from 'vitest';
import { canSend, insertTranscript } from './dictation.js';

describe('one editable Scout draft', () => {
  const start = { value: 'Add a task ', start: 11, end: 11 };
  it('keeps the suggested command', () => {
    expect(insertTranscript(start, 'Read chapter 3')).toEqual({ value: 'Add a task Read chapter 3', start: 25, end: 25 });
  });
  it('replaces only selected text or inserts at the caret, preserving script and punctuation', () => {
    const selected = { value: 'Read chapter three, today', start: 13, end: 18 };
    expect(insertTranscript(selected, 'तीन').value).toBe('Read chapter तीन, today');
    expect(insertTranscript({ ...selected, end: 13 }, 'two or').value).toBe('Read chapter two or three, today');
    expect(insertTranscript(selected, '  ')).toBe(selected);
  });
  it('keeps all over-limit text editable and blocks submission until it fits', () => {
    const value = insertTranscript(start, 'X'.repeat(503)).value;
    expect(value).toBe(start.value + 'X'.repeat(503));
    expect(canSend(value)).toBe(false);
    expect(canSend(value.slice(0, 501))).toBe(false);
    expect(canSend(value.slice(0, 500))).toBe(true);
    expect(canSend('  ')).toBe(false);
  });
});
