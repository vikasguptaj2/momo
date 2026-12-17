import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Mic, Square, X, Volume2 } from 'lucide-react';
import { SCOUT_MESSAGE_LIMIT, type Recognizer, type ScoutReply } from '../shared/scout.js';
import { insertTranscript, canSend, type DraftSelection } from './dictation.js';
import type { Expression } from './Scout.js';
import './chat.css';

const links = { p1: 'Journal', focus: 'Focus', missions: 'Projects', workspaces: 'Workspaces', profile: 'Profile', reports: 'Insights', automation: 'Reminders' };

type Stage = 'ready' | 'starting' | 'listening' | 'transcribing' | 'thinking' | 'speaking';
type Operation = {
  id: string; controller: AbortController;
  original?: DraftSelection; held?: boolean;
  read?: () => Promise<Uint8Array>;
};
const errorText = (err: unknown) => err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Please try again.';

export function ScoutChat({ onMood, floating = false, help = false }: {
  onMood: (mood?: Expression) => void; floating?: boolean; help?: boolean
}) {
  const [draft, setDraft] = useState('');
  const [reply, setReply] = useState<ScoutReply>();
  const [stage, setStage] = useState<Stage>('ready');
  const [notice, setNotice] = useState('');
  const [locale, setLocale] = useState('');
  const [undo, setUndo] = useState<DraftSelection>();
  const field = useRef<HTMLTextAreaElement>(null);
  const current = useRef<Operation | null>(null);
  const busy = stage !== 'ready' && stage !== 'speaking';
  const excess = draft.length - SCOUT_MESSAGE_LIMIT;
  const restore = (snapshot: DraftSelection) => {
    setDraft(snapshot.value);
    requestAnimationFrame(() => {
      const el = field.current;
      if (!el || current.current || el.value !== snapshot.value) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(snapshot.start, snapshot.end);
    });
  };
  const stop = (notify = true) => {
    const op = current.current;
    if (!op) return;
    current.current = null;
    op.controller.abort();
    if (notify) void window.cys.voice({ action: 'cancel', id: op.id }).catch(() => {});
    return op;
  };
  const reset = (message = '', notify = true) => {
    const op = stop(notify);
    if (op?.original) restore(op.original);
    setStage('ready');
    setNotice(message);
    onMood(undefined);
  };
  const begin = () => {
    const op: Operation = { id: crypto.randomUUID(), controller: new AbortController() };
    current.current = op;
    setNotice('');
    onMood('thinking');
    return op;
  };
  const transcribe = async (op: Operation) => {
    if (current.current !== op || !op.read || !op.original) return;
    const read = op.read;
    op.read = undefined;
    op.held = false;
    setStage('transcribing');
    onMood('thinking');
    try {
      const pcm = await read();
      if (current.current !== op) return;
      const text = await window.cys.voice({ action: 'listen', id: op.id, pcm });
      if (current.current !== op) return;
      current.current = null;
      setStage('ready');
      if (text.trim()) {
        restore(insertTranscript(op.original, text));
        setUndo(op.original);
        setNotice('Review your draft before sending.');
      } else {
        restore(op.original);
        setNotice('I didn’t catch that. Try again or type instead.');
      }
      onMood('curious');
    } catch (err) {
      if (current.current === op) reset(errorText(err));
    }
  };
  const start = async (held: boolean) => {
    const el = field.current;
    if (!el || busy || (current.current && stage !== 'speaking')) return;
    stop();
    const op = begin();
    op.held = held;
    op.original = { value: el.value, start: el.selectionStart, end: el.selectionEnd };
    setStage('starting');
    const fail = (message: string) => { if (current.current === op) reset(message); };
    try {
      const [selected, { capture }] = await Promise.all([
        window.cys.voice({ action: 'reserve', id: op.id }), import('./voice_capture.js')
      ]);
      if (current.current !== op) return;
      if (!selected) return fail('Recording cancelled.');
      setLocale(selected);
      try {
        op.read = await capture(op.controller.signal, () => void transcribe(op), fail);
      } catch {
        return fail('Microphone unavailable. Check Windows access and the selected microphone in Scout.');
      }
      if (current.current !== op) return;
      setStage('listening');
      onMood('listening');
    } catch (error) { fail(errorText(error)); }
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && current.current) { e.preventDefault(); reset(); }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyM' && !e.repeat && !busy) {
        e.preventDefault();
        void start(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      const op = current.current;
      if (e.code !== 'KeyM' || !op?.held) return;
      if (op.read) void transcribe(op);
      else reset('Hold Alt + M until the microphone is ready.');
    };
    const hide = () => { if (document.hidden && current.current) reset(); };
    const blur = () => { if (current.current?.original && stage !== 'transcribing') reset(); };
    window.addEventListener('blur', blur);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('blur', blur);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [stage]);
  useEffect(() => {
    const off = window.cys.onVoiceCancelled(id => {
      if (current.current?.id === id) reset(current.current.original ? 'Recording cancelled.' : '', false);
    });
    return () => { off(); stop(); };
  }, []);

  const submit = async (input: string) => {
    if (!canSend(input) || excess > 0 || busy) return;
    if (stage === 'speaking') stop();
    if (current.current) return;
    const op = begin();
    setStage('thinking');
    try {
      const result = await window.cys.scout(input);
      if (op.controller.signal.aborted) return;
      setReply(result);
      setUndo(undefined);
      const value = result.draft ?? '';
      if (value) restore({ value, start: value.length, end: value.length });
      else setDraft('');
      if (result.work && floating) { await window.cys.scoutPanel(false); window.dispatchEvent(new Event('scout-fold')); }
      if (result.speak) {
        setStage('speaking');
        onMood('speaking');
        await window.cys.voice({ action: 'speak', id: op.id });
      }
      if (current.current === op) onMood(result.mood);
    } catch (error) {
      if (current.current === op) { setNotice(errorText(error)); onMood('concerned'); }
    } finally {
      if (current.current === op) { current.current = null; setStage('ready'); }
    }
  };
  const approve = async (memory: string) => {
    if (busy) return;
    stop();
    const op = begin();
    setStage('thinking');
    try {
      await window.cys.remember(memory);
      if (current.current !== op) return;
      setReply({ message: 'I’ll remember that. You can edit or forget it in your journal.', mood: 'happy', page: 'p1' });
      onMood('happy');
    } catch (err) {
      if (current.current === op) { setNotice(errorText(err)); onMood('concerned'); }
    } finally {
      if (current.current === op) { current.current = null; setStage('ready'); }
    }
  };
  const suggestions = reply?.suggestions ?? (!reply && help ? ['What should I work on?', 'How long should I focus?', 'Remember this', 'Daily summary'] : []);
  return <section className="scout-chat" aria-label="Talk to Scout">
    {reply && <div className="scout-reply">
      <button className="chat-clear" aria-label="Clear reply" onClick={() => { reset(); setReply(undefined); }}><X size={15}/></button>
      <span role="status">{reply.message}</span>
      {reply.page && <button className="chat-link" onClick={() => void window.cys.companionAction('open-dashboard', reply.page)}>{links[reply.page]}</button>}
      {reply.memory && <div className="scout-choices"><button disabled={busy} onClick={() => void approve(reply.memory!)}>Save memory</button><button disabled={busy} onClick={() => { setReply(undefined); reset(); }}>Discard</button></div>}
    </div>}
    <form className="scout-form" onSubmit={e => { e.preventDefault(); void submit(draft); }}>
      <textarea aria-label="Message Scout" autoFocus={floating} ref={field} rows={1} disabled={busy} value={draft}
        aria-invalid={excess > 0} onChange={e => { setDraft(e.target.value); setUndo(undefined); setNotice(''); }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) {
            e.preventDefault();
            if (!e.repeat) void submit(draft);
          }
        }} placeholder="Ask Scout or add a task…" />
      <button type="button" className={stage === 'listening' ? 'mic-on' : ''} disabled={busy && stage !== 'listening'}
        aria-label={stage === 'listening' ? 'Finish recording' : 'Talk to Scout'}
        title={stage === 'listening' ? 'Finish recording' : 'Record locally or hold Alt + M'}
        onMouseDown={e => e.preventDefault()} onClick={() => current.current?.read ? void transcribe(current.current) : void start(false)}>
        {stage === 'listening' ? <Square size={16} fill="currentColor"/> : <Mic size={19}/>}
      </button>
      {stage !== 'ready' ? <button type="button" disabled={stage === 'thinking'} onClick={() => reset()} aria-label="Cancel voice" title="Cancel (Esc)"><X size={19}/></button> :
        <button className="chat-send" disabled={!canSend(draft)} aria-label="Send to Scout"><ArrowUp size={19}/></button>}
    </form>
    {(notice || stage !== 'ready' || excess > 0) && <div className="chat-note" role="status">
      {stage !== 'ready' ? ({ listening: 'Listening · ' + locale + ' · up to 20 seconds', starting: 'Preparing microphone…', transcribing: 'Transcribing on this device…', thinking: 'One moment…', speaking: 'Speaking · Esc to stop' })[stage]
        : excess > 0 ? 'All text kept. Shorten by ' + excess + ' to send (500 character limit).' : notice}
      {undo && stage === 'ready' && <button className="chat-link" onClick={() => { restore(undo); setUndo(undefined); setNotice(''); }}>Undo dictation</button>}
    </div>}
    {!draft && suggestions.length > 0 && <div className="scout-choices">{suggestions.map(s => <button key={s} disabled={busy} onClick={() => void submit(s)}>{s}</button>)}</div>}
  </section>;
}

export function VoiceSettings() {
  const [prefs, set] = useState<Record<string, unknown>>({});
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [voices, setVoices] = useState<string[]>([]);
  const [engines, setEngines] = useState<Recognizer[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    void window.cys.scoutPreferences().then(set).catch(e => setError(errorText(e)));
    void window.cys.voice({ action: 'recognizers' }).then(setEngines).catch(e => setError(errorText(e)));
    const load = () => void navigator.mediaDevices.enumerateDevices()
      .then(items => setDevices(items.filter(d => d.kind === 'audioinput' && d.deviceId)))
      .catch(() => setError('Could not list recording devices.'));
    load();
    navigator.mediaDevices.addEventListener('devicechange', load);
    return () => navigator.mediaDevices.removeEventListener('devicechange', load);
  }, []);
  useEffect(() => {
    if (prefs.voiceEnabled !== true) return;
    void window.cys.voice({ action: 'voices' }).then(list => setVoices(list.split(/\r?\n/).filter(Boolean))).catch(e => setError(errorText(e)));
  }, [prefs.voiceEnabled]);
  const save = (key: string, value: unknown) => {
    setError('');
    void window.cys.p1SavePreference(key, value).then(state => set(state.preferences)).catch(e => setError(errorText(e)));
  };
  const defaultEngine = engines?.find(r => r.locale === Intl.DateTimeFormat().resolvedOptions().locale) ?? engines?.[0];
  const missing = prefs.recognizerId && engines && !engines.some(r => r.id === prefs.recognizerId);
  return <section className="voice-settings">
    <h2><Volume2 size={20}/> Voice</h2>
    <p>Tap the mic or hold Alt + M here, on Today or in floating chat. Review the words before sending. Escape cancels recording or playback.</p>
    <div>
      <label>Microphone<select value={String(prefs.microphone || '')} onChange={e => save('microphone', e.target.value)}>
        <option value="">Windows default</option>{devices.map((d,i) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Input ' + (i+1)}</option>)}
      </select></label>
      <label>Speech recognition<select disabled={!engines?.length} value={String(prefs.recognizerId || '')} onChange={e => save('recognizerId', e.target.value)}>
        <option value="">{defaultEngine ? 'Automatic · ' + defaultEngine.locale : engines ? 'No English recognizer' : 'Checking Windows…'}</option>
        {!!missing && <option value={String(prefs.recognizerId)}>Unavailable</option>}
        {engines?.map(r => <option key={r.id} value={r.id}>{r.locale} · {r.name}</option>)}
      </select></label>
    </div>
    {engines && !engines.length && <p role="status">Type to Scout or install English speech recognition in Windows language settings.</p>}
    <p>Audio and unsent drafts stay on this device. Sent tasks and next steps can sync if you turn on personal sync.</p>
    <div>
      <label><input type="checkbox" checked={prefs.voiceEnabled === true} onChange={e => save('voiceEnabled', e.target.checked)}/> Speak replies</label>
      {prefs.voiceEnabled === true && <>
        <label>Voice<select value={String(prefs.voiceName || '')} onChange={e => save('voiceName', e.target.value)}><option value="">Windows default</option>{voices.map(v => <option key={v}>{v}</option>)}</select></label>
        <label>Speed<select value={Number(prefs.voiceRate ?? 0)} onChange={e => save('voiceRate', Number(e.target.value))}>{[-4,-2,0,2,4].map((v,i) => <option key={v} value={v}>{['Slow','Relaxed','Normal','Quick','Fast'][i]}</option>)}</select></label>
      </>}
    </div>
    <p>Spoken replies use a Windows voice and respect mute and quiet hours.</p>
    {error && <p role="alert">{error}</p>}
  </section>;
}
