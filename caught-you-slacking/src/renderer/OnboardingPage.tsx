import React, { useEffect, useState } from 'react';
import { Scout } from './Scout.js';
import {
  type OnboardingDraft, type UserProfile,
  ONBOARDING_STORAGE_STEP_KEY as STORAGE_STEP_KEY,
  ONBOARDING_STORAGE_DRAFT_KEY as STORAGE_DRAFT_KEY
} from '../shared/types.js';

interface Props {
  profile: UserProfile;
  onComplete: (draft: OnboardingDraft | null, start: boolean) => Promise<void>;
}

const spaces = ['coding', 'study', 'writing', 'design', 'deep-work', 'freelance', 'custom'];
const examples = {
  developer: 'Review a pull request', student: 'Read the next chapter', freelancer: 'Outline a proposal',
  'writer-designer': 'Sketch a first draft', 'remote-worker': 'Prepare the meeting agenda', custom: 'Pick one thing to finish'
};

function readDraft(profile: UserProfile): OnboardingDraft {
  let old: Partial<OnboardingDraft> = {};
  try { old = JSON.parse(localStorage.getItem(STORAGE_DRAFT_KEY) || '{}') || {}; } catch { /* Fresh start */ }
  return {
    step: 1,
    preferredName: old.preferredName ?? (profile.preferredName === 'Friend' ? '' : profile.preferredName),
    userType: old.userType ?? profile.userType, goal: old.goal ?? profile.currentGoal,
    communicationStyle: old.communicationStyle ?? profile.communicationStyle,
    taskTitle: old.taskTitle ?? '', taskMinutes: old.taskMinutes ?? profile.defaultFocusMinutes,
    workspacePreset: spaces.includes(old.workspacePreset || '') ? old.workspacePreset! : '',
    enableTracking: old.enableTracking === true,
    captureWindowTitles: old.enableTracking === true && old.captureWindowTitles === true
  };
}

export default function OnboardingPage({ profile, onComplete }: Props) {
  const [draft, setDraft] = useState(() => readDraft(profile));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const update = (value: Partial<OnboardingDraft>) => setDraft(d => ({ ...d, ...value }));
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_STEP_KEY, '1');
      localStorage.setItem(STORAGE_DRAFT_KEY, JSON.stringify(draft));
    } catch { /* Setup can continue without a saved draft. */ }
  }, [draft]);
  const finish = async (skip = false, start = false) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onComplete(skip ? null : draft, start);
      try {
        localStorage.removeItem(STORAGE_STEP_KEY);
        localStorage.removeItem(STORAGE_DRAFT_KEY);
      } catch { /* Disk storage is optional for this form. */ }
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Could not save setup.');
      setBusy(false);
    }
  };
  return <main className="account-gate scout-setup">
    <div className="account-welcome">
      <div className="account-greeting">
        <Scout size={198} mood={draft.taskTitle.trim() ? 'encouraging' : 'happy'}/>
        <h1>Let’s get started.</h1>
        <p>Tell me what you’d like to do first. I can help set up your workspace and keep your place when you take a break.</p>
      </div>
      <section className="account-access" aria-labelledby="setup-title">
        <h2 id="setup-title">Make this space yours</h2>
        <form aria-busy={busy} onSubmit={e => { e.preventDefault(); void finish(); }}>
          <label>What should I call you?
            <input autoComplete="nickname" placeholder="Your preferred name" maxLength={60} value={draft.preferredName}
              onChange={e => update({ preferredName: e.target.value })}/>
          </label>
          <label>First task
            <input placeholder={examples[draft.userType]} maxLength={160} value={draft.taskTitle}
              onChange={e => update({ taskTitle: e.target.value })}/>
          </label>
          <label>Where would you like to start?
            <select value={draft.workspacePreset} onChange={e => update({ workspacePreset: e.target.value })}>
              <option value="">Today</option>
              {spaces.map(id => <option key={id} value={id}>{id === 'deep-work' ? 'Deep work' : id.charAt(0).toUpperCase() + id.slice(1)} workspace</option>)}
            </select>
          </label>
          <details>
            <summary>Preferences and privacy</summary>
            <div className="setup-options">
              <label>What do you do?
                <select value={draft.userType} onChange={e => update({ userType: e.target.value as UserProfile['userType'] })}>
                  <option value="custom">Something else</option><option value="developer">Development</option>
                  <option value="student">Study</option><option value="freelancer">Freelance work</option>
                  <option value="writer-designer">Writing or design</option><option value="remote-worker">Remote work</option>
                </select>
              </label>
              <label>Current goal<input maxLength={240} value={draft.goal} onChange={e => update({ goal: e.target.value })}/></label>
              <label>How should I check in?
                <select value={draft.communicationStyle} onChange={e => update({ communicationStyle: e.target.value as UserProfile['communicationStyle'] })}>
                  {['supportive','gentle','direct','playful','concise','quiet'].map(s => <option value={s} key={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
                </select>
              </label>
              <label>Quick focus length
                <select value={draft.taskMinutes} onChange={e => update({ taskMinutes: Number(e.target.value) })}>
                  {Array.from(new Set([15,25,50,draft.taskMinutes])).sort((a,b) => a-b).map(m => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </label>
            </div>
            <label className="setup-toggle"><input type="checkbox" checked={draft.enableTracking}
              onChange={e => update({ enableTracking: e.target.checked, captureWindowTitles: false })}/>Track active app names and idle time on this device</label>
            <label className="setup-toggle"><input type="checkbox" checked={draft.captureWindowTitles} disabled={!draft.enableTracking}
              onChange={e => update({ captureWindowTitles: e.target.checked })}/>Include window titles, which can contain private text</label>
          </details>
          <small aria-live="polite">{draft.enableTracking ? 'Local activity tracking selected' + (draft.captureWindowTitles ? ', including window titles.' : '. Window titles are off.') : 'Activity tracking is off.'} You can change this in Settings.</small>
          {error && <p role="alert">{error}</p>}
          <button className="account-submit" disabled={busy}>{draft.workspacePreset ? 'Prepare workspace' : 'Open Today'}</button>
          {!draft.workspacePreset && draft.taskTitle.trim() && <button type="button" disabled={busy} className="account-link"
            onClick={() => void finish(false, true)}>Start a {draft.taskMinutes}-minute focus session</button>}
          <button className="account-link" type="button" disabled={busy} onClick={() => void finish(true)}>Skip setup and keep tracking off</button>
        </form>
      </section>
    </div>
  </main>;
}
