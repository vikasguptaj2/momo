import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Circle, Clock3, Coffee, FolderOpen, Pause, Play, Plus, RotateCcw, X } from 'lucide-react';
import type { DashboardData, WorkspacePreset } from '../shared/types.js';
import type { WorkContext, WorkRequest } from '../shared/work.js';
import { Scout, type Expression } from './Scout.js';
import { ScoutChat, VoiceSettings } from './ScoutChat.js';

function Foothills() {
  return <svg className="foothills" viewBox="0 0 600 330" preserveAspectRatio="xMaxYMax slice" aria-hidden>
    <defs>
      <linearGradient id="sky"><stop stopColor="#e5f1e8"/><stop offset="1" stopColor="#bbddd7"/></linearGradient>
      <linearGradient id="mist"><stop stopColor="#e5f1e8"/><stop offset="1" stopColor="#e5f1e8" stopOpacity="0"/></linearGradient>
      <g id="fir"><path d="M0 0L-10 25L-5 23L-16 43L-9 40L-21 62L-3 60L-3 70L3 70L3 60L21 62L9 40L16 43L5 23L10 25Z"/></g>
    </defs>
    <path fill="url(#sky)" d="M0 0h600v330H0z"/>
    <circle cx="423" cy="99" r="61" fill="#fff0be"/>
    <path fill="#f6fcf2" opacity=".83" d="M202 81Q211 69 233 71Q257 39 292 67Q325 65 338 81ZM438 119Q453 101 476 106Q497 75 529 107Q549 104 568 119Z"/>
    <path fill="#a6cbc4" d="M0 199L155 168L267 92L348 174L390 147L429 168L538 77L600 145V330H0Z"/>
    <path fill="#e7f3ed" d="M223 123L267 92L303 128L278 117L272 125L256 112ZM495 113L538 77L580 123L548 107L536 116L527 100Z"/>
    <path fill="#84b9aa" d="M0 216Q147 99 314 187Q432 226 600 123V330H0Z"/>
    {Array.from({length:34},(_,i) => <use key={i} href="#fir" transform={'translate('+(130+i*15)+' '+(177+25*Math.sin(i/8) - (i%3)*8)+') scale('+(0.5+(i%5)/9)+')'} fill="#659d8d" />)}
    <path fill="#578f80" d="M0 223Q164 177 315 231Q406 246 600 186V330H0Z"/>
    <path fill="#bcd6ac" d="M20 300Q322 186 600 239V330H20Z"/>
    <path fill="#97ba8c" d="M87 330Q299 283 600 248V330Z"/>
    <g fill="#357466"><use href="#fir" transform="translate(523 139) scale(1.5)"/><use href="#fir" transform="translate(581 72) scale(2.8)"/><use href="#fir" transform="translate(210 164) scale(1.2)"/></g>
    <path fill="#457f69" d="M126 330Q136 298 161 307Q165 282 196 291Q215 257 241 281Q260 277 265 301Q304 304 320 330ZM444 330Q465 291 491 308Q499 272 538 277Q551 240 575 262Q586 237 600 238V330Z"/>
    <path fill="#2a6457" d="M184 330Q179 303 209 310Q227 293 249 319Q269 303 286 330ZM477 330Q511 295 548 311Q569 280 600 292V330Z"/>
    <g fill="#ffda75">{[[514,293],[536,301],[565,279],[248,287],[265,312],[464,307]].map(([x,y]) => <circle key={x} cx={x} cy={y} r="4"/>)}</g>
    <path d="M337 53q8-1 11 6q4-9 13-10m-48 17q6 0 9 5q3-6 9-6" fill="none" stroke="#547c73" strokeWidth="2.5" strokeLinecap="round"/>
    <path fill="url(#mist)" d="M0 0H290V330H0Z"/>
  </svg>;
}

interface Props {
  data: DashboardData;
  elapsed: number;
  busy: boolean;
  chatOnly?: boolean;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  open: (request: WorkRequest) => void;
  onPage: (page: 'missions' | 'focus' | 'workspaces' | 'p1' | 'profile') => void;
}

export function Today({ data, busy, run, onPage, elapsed, open, chatOnly }: Props) {
  const { profile, todayPlan, activeSession: session, activeBreak: rest } = data;
  const [mood, setMood] = useState<Expression>();
  const [latest, setLatest] = useState<WorkContext | null>(null);
  const [presets, setPresets] = useState<WorkspacePreset[]>([]);
  const [capture, setCapture] = useState(false);
  const [title, setTitle] = useState('');
  const [notice, setNotice] = useState('');
  const [hidden, setHidden] = useState(document.hidden);
  useEffect(() => {
    if (!mood || ['listening', 'thinking', 'speaking'].includes(mood)) return;
    const timer = window.setTimeout(() => setMood(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [mood]);
  useEffect(() => {
    const visibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, []);
  useEffect(() => {
    if (chatOnly) return;
    let current = true;
    void Promise.all([window.cys.latestWork(), window.cys.listWorkspacePresets()]).then(([work, list]) => {
      if (current) { setLatest(work); setPresets(list); }
    }).catch(() => setNotice('Couldn’t read the last workspace. Try opening Workspaces.'));
    return () => { current = false; };
  }, [chatOnly, session?.id, session?.status, data.todayPlan.updatedAt]);
  const pending = todayPlan.items.filter(t => !['completed','cancelled','deferred'].includes(t.status));
  const priority = pending.find(t => t.kind === 'primary') ?? pending[0];
  const active = rest || session;
  const timeLeft = active ? Math.max(0, active.plannedMinutes * 60 - elapsed) : 0;
  const clock = Math.floor(timeLeft/60) + ':' + String(timeLeft%60).padStart(2, '0');
  const hour = Number(new Intl.DateTimeFormat('en', { hourCycle: 'h23', hour: 'numeric', timeZone: profile.timezone }).format(new Date()));
  const name = !profile.preferredName || profile.preferredName === 'Friend' ? '' : ', ' + profile.preferredName;
  const greeting = 'Good ' + (hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening') + name + '.';
  const canResume = latest && !todayPlan.items.some(i => i.taskId === latest.taskId && i.status === 'completed');
  const prompt = rest ? 'Take your time. I’ll keep your place.' : session ? 'I’m here with you while you work.' : canResume ? 'We can pick up where you left off.' : priority ? 'Shall we start with “' + priority.title + '”?' : 'What would you like to work on today?';
  const taskRequest = (taskId?: string, projectId?: string | null) => {
    const linked = projectId ? presets.find(p => p.projectId === projectId) : undefined;
    open({ taskId, presetId: linked?.id });
  };
  const ask = (text: string) => run(async () => {
    const result = await window.cys.scout(text);
    setNotice(result.message);
    setMood(result.mood);
  });
  return <div className="day">
    <div className="meadow">
      <Foothills/>
      <div className="day-talk">
        <h1>{chatOnly ? 'Talk to Scout' : greeting}</h1>
        <p>{chatOnly ? 'Ask about your day, prepare a workspace or tell me what to remember.' : prompt}</p>
        <ScoutChat help={chatOnly} onMood={setMood}/>
      </div>
      <button className="day-scout" aria-label="Pet Scout" title="Pet Scout" onClick={() => setMood(mood === 'celebrating' ? 'curious' : 'celebrating')}>
        <Scout mood={mood || (rest ? 'resting' : session ? 'focused' : 'happy')} size={242} still={hidden}/>
      </button>
    </div>
    {chatOnly ? <VoiceSettings/> :
      <div className="day-columns">
        <section className="work-now">
          <h2>{rest ? 'Break' : session ? 'Your focus' : canResume ? 'Continue your work' : 'Start working'}</h2>
          <div className="day-work">
            <div className="session-title">
              <span>{rest ? <Coffee/> : active ? <Clock3/> : <FolderOpen/>}</span>
              <div><strong>{rest ? 'A little time away' : session?.taskTitle || (canResume ? latest.taskTitle : priority?.title || 'Prepare a workspace')}</strong>
              <p>{active ? clock + ' remaining' + (active.status === 'paused' ? ' · Paused' : '') : canResume ? latest.presetName : 'Choose your tools and set a focus timer.'}</p></div>
            </div>
            {latest?.nextStep && (canResume && !active || session?.id === latest.sessionId) && <p className="next-step">{latest.nextStep}</p>}
            <div className="day-actions">
              {active ? <>
                {rest ? <button className="lead" disabled={busy} onClick={() => void run(async () => { await window.cys.endBreak(true); if (session?.status === 'paused') await window.cys.resumeFocus(); })}><Play size={16}/>{session ? 'Back to work' : 'End break'}</button> :
                <button className="lead" disabled={busy} onClick={() => void ask(active.status === 'running' ? 'Pause focus' : 'Resume work')}>{active.status === 'running' ? <><Pause size={16}/>Pause</> : <><Play size={16}/>Resume</>}</button>}
                {!rest && session?.status === 'running' && <button disabled={busy} onClick={() => void ask('Take a break')}><Coffee size={16}/>Take a break</button>}
                {!rest && session?.status === 'paused' && session.workspaceRunId &&
                  <button onClick={() => open({runId: session.workspaceRunId!})}>Reopen tools</button>}
                <button onClick={() => onPage('focus')}>Session details</button>
              </> : <>
                <button className="lead" onClick={() => canResume ? open({ runId: latest.runId }) : taskRequest(priority?.taskId, priority?.projectId)}>
                  {canResume ? <><RotateCcw size={16}/>Resume work</> : <><Play size={16}/>Choose workspace</>}
                </button>
                <button disabled={busy} onClick={() => void ask('Start focus')}><Clock3 size={16}/>Quick focus · {profile.defaultFocusMinutes} min</button>
              </>}
            </div>
          </div>
          {!active && presets.slice(0,3).map(p => <button className="preset-link" key={p.id} onClick={() => open({ presetId: p.id, taskId: !p.projectId || p.projectId === priority?.projectId ? priority?.taskId : undefined })}><FolderOpen size={17}/>{p.name}<span>{p.focusMinutes} min</span><ArrowRight size={16}/></button>)}
          {notice && <p role="status" className="day-notice">{notice}</p>}
        </section>
        <section className="priorities">
          <div className="priority-title"><h2>Today’s priorities</h2><button onClick={() => onPage('missions')}>Projects <ArrowRight size={15}/></button></div>
          {!todayPlan.items.length && <p>Choose a task from Projects or add one here.</p>}
          {todayPlan.items.map(item => <div className="day-item" key={item.taskId}>
            <button disabled={busy} aria-label={(item.status === 'completed' ? 'Reopen ' : 'Complete ') + item.title} onClick={() => void run(async () => {
              if (item.status === 'completed') await window.cys.reopenTask(item.taskId);
              else { await window.cys.completeTask(item.taskId); setMood('celebrating'); }
            })}>{item.status === 'completed' ? <Check size={20}/> : <Circle size={19}/>}</button>
            <span className={item.status === 'completed' ? 'done' : ''}>{item.title}{item.kind === 'primary' && <small>Main priority</small>}</span>
            {!active && item.status !== 'completed' && <button title="Prepare workspace" aria-label={'Prepare workspace for ' + item.title} onClick={() => taskRequest(item.taskId,item.projectId)}><Play size={16}/></button>}
          </div>)}
          {!capture ? <button className="new-priority" onClick={() => setCapture(true)}><Plus size={17}/> Add a task</button> :
          <form className="day-add" onSubmit={e => {
            e.preventDefault();
            void run(async () => {
              const answer = await window.cys.scout('Add a task ' + title.trim());
              setNotice(answer.message);
              if (answer.mood === 'encouraging') { setTitle(''); setCapture(false); }
            });
          }}>
            <input autoFocus aria-label="Task name" value={title} maxLength={160} onChange={e => setTitle(e.target.value)} placeholder="What needs doing?"/>
            <button disabled={busy || !title.trim()}>Add</button>
            <button type="button" aria-label="Cancel new task" onClick={() => setCapture(false)}><X size={16}/></button>
          </form>}
        </section>
      </div>}
  </div>;
}
