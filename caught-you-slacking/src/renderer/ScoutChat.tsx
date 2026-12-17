import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Mic, Square, X, Volume2 } from 'lucide-react';
import type { ScoutReply } from '../shared/scout.js';
import type { Expression } from './Scout.js';
import './chat.css';

const links = { p1: 'Journal', focus: 'Focus', missions: 'Projects', workspaces: 'Workspaces', profile: 'Profile', reports: 'Insights', automation: 'Reminders' };
type Stage = 'ready' | 'starting' | 'listening' | 'thinking' | 'speaking';
const errorText = (err: unknown) => err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Please try again.';

export function ScoutChat({ onMood, floating = false, help = false }: {
  onMood: (mood?: Expression) => void; floating?: boolean; help?: boolean
}) {
  const [draft, setDraft] = useState('');
  const [reply, setReply] = useState<ScoutReply>();
  const [stage, setStage] = useState<Stage>('ready');
  const [notice, setNotice] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const held = useRef(false);
  const operation = useRef<AbortController | null>(null);
  const finish = useRef<(() => Uint8Array) | null>(null);
  const active = stage === 'starting' || stage === 'listening';
  const busy = stage === 'thinking' || active;
  const stop = () => {
    if (operation.current) {
      operation.current.abort();
      operation.current = null;
      finish.current = null;
      void window.cys.voice({ action: 'cancel' }).catch(() => {});
    }
  };
  const reset = () => {
    stop();
    setStage('ready');
    setNotice('');
    onMood(undefined);
  };
  const start = async () => {
    if (operation.current && stage !== 'speaking') return;
    stop();
    const op = new AbortController();
    operation.current = op;
    setStage('starting');
    setNotice('');
    onMood('thinking');
    try {
      const { capture } = await import('./voice_capture.js');
      const done = await capture(op.signal, () => void transcribe());
      if (op.signal.aborted) return;
      finish.current = done;
      setStage('listening');
      onMood('listening');
    } catch {
      if (op.signal.aborted) return;
      reset();
      setNotice('Microphone unavailable. Check Windows microphone access and the selected input in Scout.');
    }
  };
  const transcribe = async () => {
    const op = operation.current;
    const read = finish.current;
    if (!op || !read) return;
    finish.current = null;
    setStage('thinking');
    onMood('thinking');
    try {
      const transcript = await window.cys.voice({ action: 'listen', pcm: read() });
      if (op.signal.aborted) return;
      if (transcript) setDraft(transcript.slice(0, 500));
      setNotice(transcript ? 'Review the transcript, then press Enter.' : 'I didn’t catch that. Try again or type instead.');
    } catch (error) {
      if (!op.signal.aborted) setNotice(errorText(error));
    } finally {
      if (!op.signal.aborted) {
        operation.current = null;
        setStage('ready');
        onMood('curious');
        requestAnimationFrame(() => field.current?.focus());
      }
    }
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && operation.current) { e.preventDefault(); reset(); }
      if (e.altKey && e.code === 'KeyM' && !e.repeat && !busy) { e.preventDefault(); held.current = true; void start(); }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'KeyM' || !operation.current || !held.current) return;
      held.current = false;
      if (finish.current) void transcribe();
      else if (stage === 'starting') reset();
    };
    const hide = () => { if (document.hidden) reset(); };
    const blur = () => { if (held.current || active) { held.current = false; reset(); } };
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
  useEffect(() => () => stop(), []);

  const submit = async (input: string) => {
    if (!input.trim() || busy) return;
    stop();
    const op = new AbortController();
    operation.current = op;
    setStage('thinking');
    setNotice('');
    onMood('thinking');
    try {
      const result = await window.cys.scout(input);
      if (op.signal.aborted) return;
      setReply(result);
      setDraft(result.draft ?? '');
      if (result.draft) requestAnimationFrame(() => field.current?.focus());
      if (result.work && floating) { await window.cys.scoutPanel(false); window.dispatchEvent(new Event('scout-fold')); }
      if (!result.work && !result.memory) {
        setStage('speaking');
        onMood('speaking');
        await window.cys.voice({ action: 'speak' });
      }
      if (!op.signal.aborted) onMood(result.mood);
    } catch (error) {
      if (!op.signal.aborted) { setNotice(errorText(error)); onMood('concerned'); }
    } finally {
      if (!op.signal.aborted) { operation.current = null; setStage('ready'); }
    }
  };
  const approve = async (memory: string) => {
    if (busy) return;
    setStage('thinking');
    try {
      await window.cys.remember(memory);
      setReply({ message: 'I’ll remember that. You can edit or forget it in your journal.', mood: 'happy', page: 'p1' });
      onMood('happy');
    } catch (err) { setNotice(errorText(err)); }
    finally { setStage('ready'); }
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
      <input aria-label="Message Scout" autoFocus={floating} ref={field} maxLength={500} disabled={busy} value={draft} onChange={e => setDraft(e.target.value)}
        placeholder={active ? 'Listening…' : 'Ask Scout or add a task…'} />
      <button type="button" className={active ? 'mic-on' : ''} disabled={stage === 'starting' || stage === 'thinking'} aria-label={active ? 'Finish recording' : 'Talk to Scout'} title={active ? 'Finish recording' : 'Record locally or hold Alt + M'} onClick={() => active ? void transcribe() : void start()}>
        {active ? <Square size={16} fill="currentColor"/> : <Mic size={19}/>}
      </button>
      {stage !== 'ready' ? <button type="button" onClick={reset} aria-label="Cancel voice" title="Cancel (Esc)"><X size={19}/></button> :
        <button className="chat-send" disabled={!draft.trim()} aria-label="Send to Scout"><ArrowUp size={19}/></button>}
    </form>
    {(notice || stage !== 'ready') && <div className="chat-note" role="status">{notice || ({ listening: 'Listening on this device · up to 20 seconds', starting: 'Starting microphone…', thinking: 'One moment…', speaking: 'Speaking · Esc to stop', ready: '' })[stage]}</div>}
    {suggestions.length > 0 && <div className="scout-choices">{suggestions.map(s => <button key={s} disabled={busy} onClick={() => void submit(s)}>{s}</button>)}</div>}
  </section>;
}

export function VoiceSettings() {
  const [prefs, set] = useState<Record<string, unknown>>({});
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [voices, setVoices] = useState<string[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    void window.cys.scoutPreferences().then(set).catch(e => setError(errorText(e)));
    void window.cys.voice({ action: 'voices' }).then(list => setVoices(list.split(/\r?\n/).filter(Boolean))).catch(e => setError(errorText(e)));
    const load = () => void navigator.mediaDevices.enumerateDevices().then(items => setDevices(items.filter(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default'))).catch(e => setError(errorText(e)));
    load();
    navigator.mediaDevices.addEventListener('devicechange', load);
    return () => navigator.mediaDevices.removeEventListener('devicechange', load);
  }, []);
  const save = (key: string, value: unknown) => {
    if (key === 'voiceEnabled' && !value) void window.cys.voice({ action: 'cancel' });
    void window.cys.p1SavePreference(key, value).then(state => set(state.preferences)).catch(e => setError(errorText(e)));
  };
  return <section className="voice-settings">
    <h2><Volume2 size={20}/> Voice</h2>
    <p>Tap the mic or hold Alt + M while chatting. Windows transcribes English on this device. Review the text before sending. Replies respect quiet hours and mute.</p>
    <div>
      <label>Microphone<select value={String(prefs.microphone || '')} onChange={e => save('microphone', e.target.value)}><option value="">Windows default</option>{devices.map((d,i) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Input ' + (i+1)}</option>)}</select></label>
      <label>Voice<select value={String(prefs.voiceName || '')} onChange={e => save('voiceName', e.target.value)}><option value="">Windows default</option>{voices.map(v => <option key={v}>{v}</option>)}</select></label>
      <label>Speed<select value={Number(prefs.voiceRate ?? 0)} onChange={e => save('voiceRate', Number(e.target.value))}>{[-4,-2,0,2,4].map((v,i) => <option key={v} value={v}>{['Slow','Relaxed','Normal','Quick','Fast'][i]}</option>)}</select></label>
      <label><input type="checkbox" checked={Boolean(prefs.voiceEnabled)} onChange={e => save('voiceEnabled', e.target.checked)}/> Speak replies</label>
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}
