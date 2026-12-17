import React, { useEffect, useState } from 'react';
import {
  Activity, Layers, CalendarDays, Download, Globe, Play, Plus, RefreshCw,
  Save, Shield, Trash2, Workflow, SlidersHorizontal, Database, Copy,
  Pause, Clock, CheckCircle, AlertTriangle, Eye, ArrowUp, ArrowDown,
  Check, ExternalLink, Link2, ListPlus, Sparkles, User, X,
  Lock, Unlock, ShieldAlert, FileText, CheckCircle2, Upload, Info,
  Volume2, VolumeX, Mic, MicOff, Monitor, Palette, EyeOff, Edit3
} from 'lucide-react';
import type {
  P2Analytics, P2State, WorkspacePreset, P2Frequency, P2TriggerType,
  P2MissedRunPolicy, P2WorkflowStep, P2Condition, P2ConditionLeaf, P2WorkflowAction, BrowserBridgeStatus,
  CalendarSource, CalendarScheduleView, FocusBlockSuggestion, MeetingOverlapWarning,
  TaskCalendarSyncItem, TaskRecord, ProtectionProfileRecord, ProtectionRuleRecord,
  ProtectionStateView, ProtectionHistoryItem, ProtectionScheduleWindow, DnrRule,
  DatabaseBackupItem, BackupVerificationResult, StagedRestoreResult, DataImportPreviewResult,
  P2CustomizationProfile, P2CustomizationInput, CustomizationPreview,
  EffectiveCustomizationResolution, CustomDurationPreset, ScoutPosition, ScoutPlacementStatus,
  ScoutAppearance, ScoutIdleAnimation, ScoutAnimationIntensity,
  SoundLibraryChoice, NotificationStyle, NotificationFrequency,
  TextScaleLevel, ThemeMode
} from '../shared/types.js';
import { DEFAULT_DASHBOARD_LAYOUT, ROLE_CUSTOMIZATION_PRESETS, getAccentForeground, type DashboardLayoutItem, type DashboardWidgetId, type RoleCustomizationPresetId } from '../shared/customization_presets.js';
import { applyThemePreferences } from './theme_preferences.js';

type Tab = 'automation'|'workspace'|'browser'|'calendar'|'protection'|'analytics'|'customize';
type Row = Record<string, unknown>;
const asString=(v:unknown,d='')=>typeof v==='string'?v:d;
const asNumber=(v:unknown,d=0)=>typeof v==='number'?v:d;
const parseArray=(v:unknown):string[]=>{try{const r=JSON.parse(String(v??'[]'));return Array.isArray(r)?r.map(String):[]}catch{return[]}};
const shortDate=(v:unknown)=>{const d=new Date(String(v??''));return Number.isNaN(d.getTime())?'Not scheduled':d.toLocaleString();};
const minutes=(n:number)=>`${Math.floor(n/60)}h ${n%60}m`;

export default function P2Page(){
  const [tab,setTab]=useState<Tab>('automation');const [state,setState]=useState<P2State|null>(null);const [analytics,setAnalytics]=useState<P2Analytics|null>(null);const [presets,setPresets]=useState<WorkspacePreset[]>([]);const [days,setDays]=useState(30);const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [error,setError]=useState('');
  const load=async()=>{try{const [next,presetList]=await Promise.all([window.cys.p2GetState(),window.cys.listWorkspacePresets()]);setState(next);setPresets(presetList);const active=next.activeCustomization?.config;applyThemePreferences((active ?? {}) as Record<string, unknown>);const root=document.documentElement;root.dataset.cysReducedMotion=String(Boolean(active?.reducedMotion));root.dataset.focusMinutes=String(active?.focusMinutes??50);root.dataset.breakMinutes=String(active?.breakMinutes??10);setError('')}catch(e){setError(e instanceof Error?e.message:'Could not load P2 data.')}};
  const loadAnalytics=async(range: number | { days?: number; startDate?: string; endDate?: string } = days)=>{try{setAnalytics(await window.cys.p2GetAnalytics(range))}catch(e){setError(e instanceof Error?e.message:'Could not load analytics.')}};
  useEffect(()=>{void load();void loadAnalytics(30);},[]);
  const act=async(fn:()=>Promise<unknown>,success='Saved.'):Promise<boolean>=>{setBusy(true);setError('');setMessage('');try{await fn();await load();if(tab==='analytics')await loadAnalytics();setMessage(success);return true}catch(e){setError(e instanceof Error?e.message:'Action failed.');return false}finally{setBusy(false)}};
  const tabs:[Tab,string,React.ElementType][]=[['automation','Routine automation',Workflow],['workspace','Workspace groups',Layers],['browser','Browser awareness',Globe],['calendar','Calendar',CalendarDays],['protection','Focus protection',Shield],['analytics','Analytics & export',Activity],['customize','Customization',SlidersHorizontal]];
  if(!state)return <div className="page-content"><section className="panel">{error||'Loading advanced productivity features…'}</section></div>;
  return <div className="page-content p2-page">
    <div className="page-heading"><div><div className="eyebrow">P2 · ADVANCED PRODUCTIVITY</div><h1>Make your workspace work for you.</h1><p>Automation, browser awareness, calendar planning, focus protection and deeper insight — stored locally and controlled by you.</p></div><button className="button button-light" onClick={()=>void load()}><RefreshCw size={15}/> Refresh</button></div>
    <div className="p2-summary-grid"><div className="p2-summary"><span>Automations</span><strong>{state.totals.automations}</strong><small>Saved schedules</small></div><div className="p2-summary"><span>Website rules</span><strong>{state.totals.websiteRules}</strong><small>Domain classifications</small></div><div className="p2-summary"><span>Browser time today</span><strong>{minutes(Math.floor(state.browserSummary.seconds/60))}</strong><small>{state.browserSummary.domains} domains · {state.browserSummary.sessions} activity samples</small></div><div className="p2-summary"><span>Calendar connections</span><strong>{state.calendarConnections.filter(x=>Boolean(x.connected)).length}</strong><small>Connected providers</small></div></div>
    <div className="p2-tabs">{tabs.map(([id,label,Icon])=><button key={id} className={tab===id?'selected':''} onClick={()=>{setTab(id);setMessage('');setError('')}}><Icon size={16}/>{label}</button>)}</div>
    {message&&<div className="success-banner">{message}</div>}{error&&<div className="error-banner">{error}</div>}
    {tab==='automation'&&<AutomationTab state={state} presets={presets} busy={busy} act={act}/>}
    {tab==='workspace'&&<WorkspaceAppsTab state={state} presets={presets} busy={busy} act={act} setError={setError}/>}
    {tab==='browser'&&<BrowserTab state={state} presets={presets} busy={busy} act={act}/>}
    {tab==='calendar'&&<CalendarTab state={state} busy={busy} act={act}/>}
    {tab==='protection'&&<ProtectionTab state={state} presets={presets} busy={busy} act={act}/>}
    {tab==='analytics'&&<AnalyticsTab analytics={analytics} days={days} setDays={setDays} loadAnalytics={loadAnalytics} busy={busy} act={act}/>}
    {tab==='customize'&&<CustomizeTab state={state} busy={busy} act={act} setError={setError}/>}
    <div className="p2-footnote"><Shield size={14}/> Local-first by design. Browser tracking is opt-in. Application blocking never force-closes apps. Calendar access requires your own OAuth app registration.</div>
  </div>;
}

function AutomationTab({state,presets,busy,act}:{state:P2State;presets:WorkspacePreset[];busy:boolean;act:(fn:()=>Promise<unknown>,success?:string)=>Promise<boolean>}){
  const [name,setName]=useState('Start my workday');
  const [triggerType,setTriggerType]=useState<P2TriggerType>('time');
  const [frequency,setFrequency]=useState<P2Frequency>('weekdays');
  const [time,setTime]=useState('09:00');
  const [onceAt,setOnceAt]=useState(localDateTimeInput(new Date(Date.now()+60*60*1000)));
  const [interval,setInterval]=useState(60);
  const [dayOfMonth,setDayOfMonth]=useState(1);
  const [missedPolicy,setMissedPolicy]=useState<P2MissedRunPolicy>('skip');
  const [days,setDays]=useState([1,2,3,4,5]);
  const [permission,setPermission]=useState(false);
  const [editingId,setEditingId]=useState('');

  // Safe constrained condition builder state
  const [hasCondition,setHasCondition]=useState(false);
  const [condType,setCondType]=useState<P2ConditionLeaf['type']>('focus_state');
  const [condAfter,setCondAfter]=useState('09:00');
  const [condBefore,setCondBefore]=useState('18:00');
  const [condFocusState,setCondFocusState]=useState<'none'|'running'|'paused'|'any'>('none');
  const [condWorkspaceId,setCondWorkspaceId]=useState('');
  const [condTaskCheck,setCondTaskCheck]=useState<'hasDueTasksToday'|'hasUnfinishedMissions'|'primaryTaskCompleted'>('hasDueTasksToday');

  // Multi-step workflow state
  const [steps,setSteps]=useState<P2WorkflowStep[]>([
    { id: 'step-1', name: 'Show reminder', action: { type: 'notify', message: 'Time to choose your first meaningful task.' }, retryLimit: 0, retryBackoffSeconds: 2 }
  ]);

  // Preview & inspection state
  const [previewRuns,setPreviewRuns]=useState<{ id: string; dates: string[] } | null>(null);
  const [inspectRun,setInspectRun]=useState<Row | null>(null);

  const rows = state.automations as Row[], runs = state.automationRuns as Row[];

  const reset = () => {
    setName('Start my workday');
    setTriggerType('time');
    setFrequency('weekdays');
    setTime('09:00');
    setOnceAt(localDateTimeInput(new Date(Date.now()+60*60*1000)));
    setInterval(60);
    setDayOfMonth(1);
    setMissedPolicy('skip');
    setDays([1,2,3,4,5]);
    setPermission(false);
    setHasCondition(false);
    setCondType('focus_state');
    setCondAfter('09:00');
    setCondBefore('18:00');
    setCondFocusState('none');
    setCondWorkspaceId('');
    setCondTaskCheck('hasDueTasksToday');
    setSteps([
      { id: 'step-1', name: 'Show reminder', action: { type: 'notify', message: 'Time to choose your first meaningful task.' }, retryLimit: 0, retryBackoffSeconds: 2 }
    ]);
    setEditingId('');
    setPreviewRuns(null);
  };

  const beginEdit = (row: Row, duplicate = false) => {
    setName(`${String(row.name)}${duplicate ? ' copy' : ''}`);
    setTriggerType((row.trigger_type ? String(row.trigger_type) : 'time') as P2TriggerType);
    setFrequency((row.frequency ? String(row.frequency) : 'weekdays') as P2Frequency);
    setTime(String(row.time_of_day ?? '09:00'));
    setOnceAt(localDateTimeInput(new Date(String(row.scheduled_at ?? row.next_run_at ?? Date.now()))));
    setInterval(Number(row.interval_minutes ?? 60));
    setDayOfMonth(Number(row.day_of_month ?? 1));
    setMissedPolicy((row.missed_run_policy ? String(row.missed_run_policy) : 'skip') as P2MissedRunPolicy);
    setPermission(Boolean(row.permission_granted));

    try {
      const weekdayValues = JSON.parse(String(row.weekdays_json ?? '[1,2,3,4,5]'));
      setDays(Array.isArray(weekdayValues) ? weekdayValues.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 6) : [1,2,3,4,5]);
    } catch {
      setDays([1,2,3,4,5]);
    }

    // Load steps
    let loadedSteps: P2WorkflowStep[] = [];
    if (row.steps_json) {
      try { loadedSteps = JSON.parse(String(row.steps_json)) as P2WorkflowStep[]; } catch { loadedSteps = []; }
    }
    if (!loadedSteps.length && row.action_json) {
      try {
        const singleAction = JSON.parse(String(row.action_json)) as P2WorkflowAction;
        loadedSteps = [{ id: 'step-1', name: singleAction.type, action: singleAction }];
      } catch { loadedSteps = []; }
    }
    setSteps(loadedSteps.length > 0 ? loadedSteps : [{ id: 'step-1', name: 'Show reminder', action: { type: 'notify', message: 'Time to focus.' } }]);

    // Load conditions
    if (row.conditions_json) {
      try {
        const cond = JSON.parse(String(row.conditions_json)) as P2Condition;
        if ('type' in cond) {
          setHasCondition(true);
          setCondType(cond.type);
          if (cond.type === 'time_window') {
            if (cond.afterTime) setCondAfter(cond.afterTime);
            if (cond.beforeTime) setCondBefore(cond.beforeTime);
          } else if (cond.type === 'focus_state') {
            setCondFocusState(cond.state);
          } else if (cond.type === 'active_workspace') {
            setCondWorkspaceId(cond.presetId ?? '');
          } else if (cond.type === 'task_state') {
            setCondTaskCheck(cond.check);
          }
        }
      } catch { setHasCondition(false); }
    } else {
      setHasCondition(false);
    }

    setEditingId(duplicate ? '' : String(row.id));
    document.querySelector('.p2-page')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const buildCondition = (): P2Condition | undefined => {
    if (!hasCondition) return undefined;
    if (condType === 'time_window') {
      return { type: 'time_window', afterTime: condAfter, beforeTime: condBefore };
    }
    if (condType === 'focus_state') {
      return { type: 'focus_state', state: condFocusState };
    }
    if (condType === 'active_workspace') {
      return { type: 'active_workspace', presetId: condWorkspaceId || undefined, isRunning: true };
    }
    if (condType === 'task_state') {
      return { type: 'task_state', check: condTaskCheck };
    }
    return undefined;
  };

  const addStep = () => {
    const nextId = `step-${steps.length + 1}`;
    setSteps([...steps, { id: nextId, name: `Step ${steps.length + 1}`, action: { type: 'notify', message: 'Take a mindful pause.' }, retryLimit: 0, retryBackoffSeconds: 2 }]);
  };

  const removeStep = (index: number) => {
    if (steps.length <= 1) return;
    setSteps(steps.filter((_, i) => i !== index));
  };

  const moveStep = (index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= steps.length) return;
    const copy = [...steps];
    const [moved] = copy.splice(index, 1);
    if (moved) copy.splice(target, 0, moved);
    setSteps(copy);
  };

  const updateStepAction = (index: number, patch: Partial<P2WorkflowAction>) => {
    const copy = [...steps];
    const current = copy[index];
    if (!current) return;
    copy[index] = { ...current, action: { ...current.action, ...patch } as P2WorkflowAction };
    setSteps(copy);
  };

  const requiresPermission = steps.some(s => s.action.type !== 'notify');

  const saveAutomation = () => {
    const payload = {
      ...(editingId ? { id: editingId } : {}),
      name,
      triggerType,
      frequency,
      timeOfDay: time,
      scheduledAt: (triggerType === 'time' && frequency === 'once') ? new Date(onceAt).toISOString() : undefined,
      intervalMinutes: interval,
      dayOfMonth: frequency === 'monthly' ? dayOfMonth : null,
      weekdays: days,
      missedRunPolicy: missedPolicy,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      conditions: buildCondition(),
      steps,
      permissionGranted: permission
    };

    void act(() => window.cys.p2SaveAutomation(payload), editingId ? 'Routine automation updated.' : 'Routine automation saved.')
      .then(ok => { if (ok) reset(); });
  };

  const loadPreview = async (id: string) => {
    try {
      const dates = await window.cys.p2PreviewNextRuns(id, 5);
      setPreviewRuns({ id, dates });
    } catch {
      setPreviewRuns(null);
    }
  };

  return <>
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">P2.19 · WORKFLOW ENGINE</div>
          <h3>{editingId ? 'Edit routine automation' : 'Create an advanced routine'}</h3>
        </div>
        <span className="p2-status"><Clock size={13}/> Runs safely while desktop app is active</span>
      </div>

      <div className="p2-form-grid">
        <label>Routine name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="e.g. Morning Startup Flow"/>
        </label>

        <label>Trigger event
          <select value={triggerType} onChange={e => setTriggerType(e.target.value as P2TriggerType)}>
            <option value="time">Scheduled time & recurrence</option>
            <option value="workspace_started">When a workspace starts</option>
            <option value="focus_started">When focus session starts</option>
            <option value="focus_paused">When focus session paused</option>
            <option value="focus_completed">When focus session completed</option>
            <option value="task_created">When a new task is created</option>
            <option value="task_completed">When a task is completed</option>
            <option value="manual">Manual trigger only (Run Now)</option>
          </select>
        </label>

        {triggerType === 'time' && <>
          <label>Recurrence
            <select value={frequency} onChange={e => setFrequency(e.target.value as P2Frequency)}>
              <option value="weekdays">Weekdays (Mon–Fri)</option>
              <option value="daily">Every day</option>
              <option value="weekly">Selected weekdays</option>
              <option value="interval">Repeating interval</option>
              <option value="monthly">Monthly recurrence</option>
              <option value="once">One-time schedule</option>
            </select>
          </label>

          {frequency === 'once' ? (
            <label>Run at
              <input type="datetime-local" value={onceAt} min={localDateTimeInput(new Date())} onChange={e => setOnceAt(e.target.value)}/>
            </label>
          ) : frequency === 'monthly' ? (
            <><label>Day of month (1–31)
              <input type="number" min={1} max={31} value={dayOfMonth} onChange={e => setDayOfMonth(Number(e.target.value))}/>
            </label>
            <label>Time
              <input type="time" value={time} onChange={e => setTime(e.target.value)}/>
            </label></>
          ) : frequency !== 'interval' ? (
            <label>Time of day
              <input type="time" value={time} onChange={e => setTime(e.target.value)}/>
            </label>
          ) : (
            <label>Every (minutes)
              <input type="number" min={15} max={10080} value={interval} onChange={e => setInterval(Number(e.target.value))}/>
            </label>
          )}

          <label>Missed-run policy
            <select value={missedPolicy} onChange={e => setMissedPolicy(e.target.value as P2MissedRunPolicy)}>
              <option value="skip">Skip missed runs (Recommended)</option>
              <option value="run_once">Run once on next app launch</option>
              <option value="catch_up">Bounded catch-up run</option>
            </select>
          </label>

          {frequency === 'weekly' && (
            <div className="wide p2-weekdays">
              {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d, i) => (
                <label key={d}>
                  <input type="checkbox" checked={days.includes(i)} onChange={e => setDays(e.target.checked ? [...days, i] : days.filter(x => x !== i))}/>
                  {d}
                </label>
              ))}
            </div>
          )}
        </>}

        {/* Constrained Condition Builder */}
        <div className="wide" style={{ marginTop: '8px', padding: '12px', background: 'var(--cys-card-subtle, rgba(255,255,255,0.03))', borderRadius: '8px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, cursor: 'pointer' }}>
            <input type="checkbox" checked={hasCondition} onChange={e => setHasCondition(e.target.checked)}/>
            Add execution condition (only run when state matches)
          </label>
          {hasCondition && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px', marginTop: '10px' }}>
              <label>Condition rule
                <select value={condType} onChange={e => setCondType(e.target.value as typeof condType)}>
                  <option value="focus_state">Current focus state</option>
                  <option value="time_window">Time of day window</option>
                  <option value="active_workspace">Active workspace</option>
                  <option value="task_state">Task progress state</option>
                </select>
              </label>

              {condType === 'focus_state' && (
                <label>Focus must be
                  <select value={condFocusState} onChange={e => setCondFocusState(e.target.value as typeof condFocusState)}>
                    <option value="none">No active focus session</option>
                    <option value="running">Focus session is running</option>
                    <option value="paused">Focus session is paused</option>
                    <option value="any">Any active session</option>
                  </select>
                </label>
              )}

              {condType === 'time_window' && (
                <><label>After time
                  <input type="time" value={condAfter} onChange={e => setCondAfter(e.target.value)}/>
                </label>
                <label>Before time
                  <input type="time" value={condBefore} onChange={e => setCondBefore(e.target.value)}/>
                </label></>
              )}

              {condType === 'active_workspace' && (
                <label>Workspace preset
                  <select value={condWorkspaceId} onChange={e => setCondWorkspaceId(e.target.value)}>
                    <option value="">Any active workspace</option>
                    {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
              )}

              {condType === 'task_state' && (
                <label>Task requirement
                  <select value={condTaskCheck} onChange={e => setCondTaskCheck(e.target.value as typeof condTaskCheck)}>
                    <option value="hasDueTasksToday">Must have tasks due today</option>
                    <option value="hasUnfinishedMissions">Must have unfinished daily missions</option>
                    <option value="primaryTaskCompleted">Primary mission is completed</option>
                  </select>
                </label>
              )}
            </div>
          )}
        </div>

        {/* Workflow Steps Builder */}
        <div className="wide" style={{ marginTop: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <strong>Workflow steps ({steps.length})</strong>
            <button type="button" className="button button-light" onClick={addStep}><Plus size={14}/> Add step</button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {steps.map((step, idx) => (
              <div key={step.id || idx} style={{ border: '1px solid var(--border, rgba(255,255,255,0.08))', borderRadius: '8px', padding: '12px', background: 'var(--card, rgba(255,255,255,0.02))' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="p2-chip">Step {idx + 1}</span>
                    <input
                      value={step.name}
                      onChange={e => {
                        const copy = [...steps];
                        copy[idx] = { ...step, name: e.target.value };
                        setSteps(copy);
                      }}
                      style={{ fontWeight: 600, width: '220px' }}
                      placeholder="Step name"
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button type="button" className="button button-ghost" disabled={idx === 0} onClick={() => moveStep(idx, 'up')} title="Move up"><ArrowUp size={13}/></button>
                    <button type="button" className="button button-ghost" disabled={idx === steps.length - 1} onClick={() => moveStep(idx, 'down')} title="Move down"><ArrowDown size={13}/></button>
                    <button type="button" className="remove-rule" disabled={steps.length <= 1} onClick={() => removeStep(idx)} title="Remove step"><Trash2 size={13}/></button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px' }}>
                  <label>Action type
                    <select
                      value={step.action.type}
                      onChange={e => {
                        const nextType = e.target.value as P2WorkflowAction['type'];
                        if (nextType === 'notify') updateStepAction(idx, { type: 'notify', message: 'Time for the next step.' });
                        else if (nextType === 'focus') updateStepAction(idx, { type: 'focus', taskTitle: 'Deep focus', plannedMinutes: 25 });
                        else if (nextType === 'break') updateStepAction(idx, { type: 'break', plannedMinutes: 5, kind: 'short' });
                        else if (nextType === 'workspace') updateStepAction(idx, { type: 'workspace', presetId: presets[0]?.id ?? '' });
                        else if (nextType === 'workspace_apps') updateStepAction(idx, { type: 'workspace_apps', presetId: presets[0]?.id ?? '' });
                        else if (nextType === 'task_create') updateStepAction(idx, { type: 'task_create', taskTitle: 'Daily priority task', priority: 'medium' });
                        else if (nextType === 'task_select') updateStepAction(idx, { type: 'task_select', selectPrimary: true });
                      }}
                    >
                      <option value="notify">Notification message</option>
                      <option value="focus">Start focus session</option>
                      <option value="break">Take a timed break</option>
                      <option value="workspace">Launch workspace preset</option>
                      <option value="workspace_apps">Launch workspace application group</option>
                      <option value="task_create">Create a task</option>
                      <option value="task_select">Select active task</option>
                    </select>
                  </label>

                  {step.action.type === 'notify' && (
                    <label style={{ gridColumn: 'span 2' }}>Message
                      <input
                        value={step.action.message}
                        onChange={e => updateStepAction(idx, { message: e.target.value })}
                        maxLength={300}
                      />
                    </label>
                  )}

                  {step.action.type === 'focus' && (
                    <><label>Task title
                      <input
                        value={step.action.taskTitle}
                        onChange={e => updateStepAction(idx, { taskTitle: e.target.value })}
                        maxLength={160}
                      />
                    </label>
                    <label>Duration (minutes)
                      <input
                        type="number" min={5} max={240}
                        value={step.action.plannedMinutes}
                        onChange={e => updateStepAction(idx, { plannedMinutes: Number(e.target.value) })}
                      />
                    </label></>
                  )}

                  {step.action.type === 'break' && (
                    <><label>Duration (minutes)
                      <input
                        type="number" min={1} max={60}
                        value={step.action.plannedMinutes}
                        onChange={e => updateStepAction(idx, { plannedMinutes: Number(e.target.value) })}
                      />
                    </label>
                    <label>Kind
                      <select
                        value={step.action.kind ?? 'short'}
                        onChange={e => updateStepAction(idx, { kind: e.target.value as 'short' | 'long' })}
                      >
                        <option value="short">Short break</option>
                        <option value="long">Long recovery break</option>
                      </select>
                    </label></>
                  )}

                  {(step.action.type === 'workspace' || step.action.type === 'workspace_apps') && (
                    <label>Workspace
                      <select
                        value={step.action.presetId}
                        onChange={e => updateStepAction(idx, { presetId: e.target.value })}
                      >
                        {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </label>
                  )}

                  {step.action.type === 'task_create' && (
                    <><label>Task title
                      <input
                        value={step.action.taskTitle}
                        onChange={e => updateStepAction(idx, { taskTitle: e.target.value })}
                        maxLength={160}
                      />
                    </label>
                    <label>Priority
                      <select
                        value={step.action.priority ?? 'medium'}
                        onChange={e => updateStepAction(idx, { priority: e.target.value as any })}
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </label></>
                  )}

                  <label>Retries
                    <select
                      value={step.retryLimit ?? 0}
                      onChange={e => {
                        const copy = [...steps];
                        copy[idx] = { ...step, retryLimit: Number(e.target.value) };
                        setSteps(copy);
                      }}
                    >
                      <option value={0}>No retries</option>
                      <option value={1}>1 retry on transient error</option>
                      <option value={2}>2 retries</option>
                      <option value={3}>3 retries</option>
                    </select>
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>

        {requiresPermission && (
          <label className="wide p2-permission">
            <input type="checkbox" checked={permission} onChange={e => setPermission(e.target.checked)}/>
            I authorize CaughtYouSlacking to automatically start focus sessions, breaks, workspaces, or applications as configured in these steps.
          </label>
        )}

        <div className="wide p2-form-actions">
          <button
            className="button button-dark"
            disabled={busy || !name.trim() || (requiresPermission && !permission)}
            onClick={saveAutomation}
          >
            {editingId ? <Save size={15}/> : <Plus size={15}/>} {editingId ? 'Save changes' : 'Save routine automation'}
          </button>
          {editingId && (
            <button className="button button-light" disabled={busy} onClick={reset}>
              Cancel edit
            </button>
          )}
        </div>
      </div>
    </section>

    {/* Routine Library */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">ROUTINE LIBRARY</div>
          <h3>Your automations ({rows.length})</h3>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state">No routine automations yet. Create one using the workflow builder above.</div>
      ) : (
        rows.map(row => {
          const isRunning = String(row.execution_state) === 'running';
          const isPaused = String(row.execution_state) === 'paused';
          let stepCount = 1;
          if (row.steps_json) {
            try { stepCount = JSON.parse(String(row.steps_json)).length; } catch { stepCount = 1; }
          }

          return (
            <div className="p2-row" key={String(row.id)}>
              <div className="p2-row-main">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <strong>{String(row.name)}</strong>
                  <span className={`p2-chip ${String(row.trigger_type || 'time')}`}>{String(row.trigger_type || 'time')}</span>
                  {isRunning && <span className="p2-chip running"><RefreshCw size={11} className="spin"/> Running</span>}
                  {isPaused && <span className="p2-chip paused"><Pause size={11}/> Paused</span>}
                </div>
                <span>
                  {String(row.trigger_type || 'time') === 'time'
                    ? `${String(row.frequency)} · ${String(row.frequency) === 'once' ? shortDate(row.scheduled_at ?? row.next_run_at) : String(row.time_of_day ?? '')} · Next: ${shortDate(row.next_run_at)}`
                    : `Trigger: ${String(row.trigger_type)}`}
                </span>
                <small>{stepCount} step(s) · Missed policy: {String(row.missed_run_policy ?? 'skip')}</small>
              </div>

              {/* Execution Controls */}
              <button
                className="button button-light"
                disabled={busy}
                onClick={() => void act(() => window.cys.p2TriggerAutomation(String(row.id)), `Routine "${String(row.name)}" triggered.`)}
                title="Run routine right now"
              >
                <Play size={13}/> Run now
              </button>

              {isRunning && (
                <button
                  className="button button-ghost"
                  disabled={busy}
                  onClick={() => void act(() => window.cys.p2PauseAutomation(String(row.id)), 'Routine execution paused.')}
                  title="Pause routine at next step boundary"
                >
                  <Pause size={13}/> Pause
                </button>
              )}

              {isPaused && (
                <button
                  className="button button-ghost"
                  disabled={busy}
                  onClick={() => void act(() => window.cys.p2ResumeAutomation(String(row.id)), 'Routine execution resumed.')}
                  title="Resume routine execution"
                >
                  <Play size={13}/> Resume
                </button>
              )}

              {(isRunning || isPaused) && (
                <button
                  className="button button-ghost"
                  disabled={busy}
                  onClick={() => void act(() => window.cys.p2CancelAutomation(String(row.id)), 'Routine execution cancelled.')}
                  title="Cancel routine execution"
                >
                  Cancel
                </button>
              )}

              {String(row.trigger_type || 'time') === 'time' && (
                <button
                  className="button button-ghost"
                  onClick={() => void loadPreview(String(row.id))}
                  title="Preview upcoming run times"
                >
                  <Eye size={13}/> Preview
                </button>
              )}

              <button className="button button-light" onClick={() => beginEdit(row)}>Edit</button>
              <button className="button button-ghost" onClick={() => beginEdit(row, true)} title="Duplicate automation"><Copy size={13}/> Copy</button>
              <button className={`switch ${Number(row.enabled) ? 'on' : ''}`} aria-label="Toggle automation" onClick={() => void act(() => window.cys.p2ToggleAutomation(String(row.id), !Number(row.enabled)))}><i/></button>
              <button className="remove-rule" title="Delete automation" onClick={() => void act(() => window.cys.p2DeleteAutomation(String(row.id)))}><Trash2 size={15}/></button>
            </div>
          );
        })
      )}

      {/* Upcoming Run Preview Modal/Callout */}
      {previewRuns && (
        <div style={{ marginTop: '16px', padding: '14px', background: 'var(--cys-card-subtle, rgba(255,255,255,0.04))', borderRadius: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <strong>Upcoming scheduled runs (Next 5)</strong>
            <button type="button" className="button button-ghost" onClick={() => setPreviewRuns(null)}>Close</button>
          </div>
          <ul style={{ margin: 0, paddingLeft: '20px' }}>
            {previewRuns.dates.map((d, i) => (
              <li key={i} style={{ marginBottom: '4px' }}>{shortDate(d)} ({new Date(d).toISOString()})</li>
            ))}
          </ul>
        </div>
      )}
    </section>

    {/* Execution History with step timeline audit trail */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">EXECUTION TIMELINE</div>
          <h3>Recent routine executions ({runs.length})</h3>
        </div>
      </div>

      {runs.length === 0 ? (
        <p className="small-muted">No executions recorded yet.</p>
      ) : (
        runs.map(run => {
          let timeline: Array<any> = [];
          if (run.steps_timeline_json) {
            try { timeline = JSON.parse(String(run.steps_timeline_json)); } catch { timeline = []; }
          }

          return (
            <div key={String(run.id)} style={{ borderBottom: '1px solid var(--border, rgba(255,255,255,0.06))', padding: '10px 0' }}>
              <div className="p2-row" style={{ padding: '4px 0' }}>
                <div className="p2-row-main">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <strong>{String(run.status).toUpperCase()}</strong>
                    <span className="p2-chip">{String(run.trigger_type || 'time')}</span>
                  </div>
                  <span>{shortDate(run.triggered_at)} · {run.completed_at ? `Finished ${shortDate(run.completed_at)}` : 'In progress'}</span>
                  <small>{String(run.result || run.error || '')}</small>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {timeline.length > 0 && (
                    <button
                      className="button button-ghost"
                      onClick={() => setInspectRun(inspectRun?.id === run.id ? null : run)}
                    >
                      {inspectRun?.id === run.id ? 'Hide steps' : `Inspect ${timeline.length} step(s)`}
                    </button>
                  )}
                  <span className={`p2-chip ${String(run.status)}`}>{String(run.status)}</span>
                </div>
              </div>

              {/* Step Timeline Audit Details */}
              {inspectRun?.id === run.id && timeline.length > 0 && (
                <div style={{ margin: '8px 0 12px 16px', padding: '10px 14px', background: 'var(--cys-card-subtle, rgba(255,255,255,0.02))', borderRadius: '6px', borderLeft: '3px solid var(--accent, #6366f1)' }}>
                  <div style={{ fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>Step-by-step audit log:</div>
                  {timeline.map((stepItem: any, sIdx: number) => (
                    <div key={sIdx} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px', padding: '3px 0' }}>
                      <span style={{ color: stepItem.status === 'completed' ? '#10b981' : stepItem.status === 'failed' ? '#ef4444' : '#6b7280' }}>
                        {stepItem.status === 'completed' ? <CheckCircle size={13}/> : stepItem.status === 'failed' ? <AlertTriangle size={13}/> : <Clock size={13}/>}
                      </span>
                      <strong>{stepItem.name}</strong>
                      <span className={`p2-chip ${stepItem.status}`} style={{ fontSize: '11px', padding: '1px 6px' }}>{stepItem.status}</span>
                      {stepItem.retryCount > 0 && <small>(Retried {stepItem.retryCount}x)</small>}
                      <span style={{ color: 'var(--muted, #9ca3af)', marginLeft: 'auto' }}>{stepItem.result || stepItem.error || ''}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })
      )}
    </section>
  </>;
}

function WorkspaceAppsTab({state,presets,busy,act,setError}:{state:P2State;presets:WorkspacePreset[];busy:boolean;act:(fn:()=>Promise<unknown>,success?:string)=>Promise<boolean>;setError:(msg:string)=>void}){
  const [presetId,setPresetId]=useState(presets[0]?.id??'');
  const [label,setLabel]=useState('Browser');
  const [path,setPath]=useState('');
  const [args,setArgs]=useState('');
  const [cwd,setCwd]=useState('');
  const [order,setOrder]=useState(1);
  const [delay,setDelay]=useState(0);
  const [required,setRequired]=useState(false);
  const [healthCheck,setHealthCheck]=useState<'process_spawn'|'file_exists'|'http_ping'|'none'>('process_spawn');
  const [healthTarget,setHealthTarget]=useState('');
  const [displayIndex,setDisplayIndex]=useState(0);
  const rows=state.workspaceApps as Row[];

  useEffect(()=>{if(!presetId&&presets[0])setPresetId(presets[0].id)},[presets,presetId]);

  const save=()=>act(()=>window.cys.p2SaveWorkspaceApp({
    presetId,
    label,
    executablePath:path,
    arguments:args.split('\n').map(x=>x.trim()).filter(Boolean),
    workingDirectory:cwd,
    launchOrder:order,
    delaySeconds:delay,
    required,
    healthCheck,
    healthCheckTarget:healthTarget,
    targetDisplayIndex:displayIndex
  }), 'Application added to workspace group.');

  return <>
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">P2.20 · ADVANCED APPLICATION GROUPS</div>
          <h3>Extend an existing workspace</h3>
        </div>
      </div>
      <p className="small-muted">Configure ordered launches, bounded delays, required vs optional flags, health checks, and monitor placement alongside your workspace preset.</p>
      <div className="p2-form-grid">
        <label>Workspace
          <select value={presetId} onChange={e=>setPresetId(e.target.value)}>
            {presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>Application label
          <input value={label} onChange={e=>setLabel(e.target.value)}/>
        </label>
        <label className="wide">Executable path (.exe)
          <div className="p2-path-picker">
            <input value={path} onChange={e=>setPath(e.target.value)} placeholder="C:\\Program Files\\App\\app.exe"/>
            <button type="button" className="button button-light" onClick={()=>void window.cys.p2PickWorkspaceApplication().then(value=>{if(value)setPath(value)}).catch(e=>setError(e instanceof Error?e.message:'Could not choose application.'))}>Browse</button>
          </div>
        </label>
        <label>Working directory
          <input value={cwd} onChange={e=>setCwd(e.target.value)} placeholder="Optional absolute path"/>
        </label>
        <label>Launch order
          <input type="number" min={0} max={99} value={order} onChange={e=>setOrder(Number(e.target.value))}/>
        </label>
        <label>Pre-launch delay (seconds)
          <input type="number" min={0} max={60} value={delay} onChange={e=>setDelay(Number(e.target.value))}/>
        </label>
        <label>Health-check method
          <select value={healthCheck} onChange={e=>setHealthCheck(e.target.value as any)}>
            <option value="process_spawn">Process spawn check</option>
            <option value="http_ping">HTTP ping endpoint</option>
            <option value="file_exists">Output file verification</option>
            <option value="none">Fire and forget</option>
          </select>
        </label>
        {(healthCheck === 'http_ping' || healthCheck === 'file_exists') && (
          <label className="wide">Health-check target
            <input value={healthTarget} onChange={e=>setHealthTarget(e.target.value)} placeholder={healthCheck==='http_ping'?'http://localhost:3000/api/health':'C:\\path\\to\\app.lock'}/>
          </label>
        )}
        <label>Target monitor / display
          <select value={displayIndex} onChange={e=>setDisplayIndex(Number(e.target.value))}>
            <option value={0}>Primary display (0)</option>
            <option value={1}>Secondary display (1)</option>
            <option value={2}>Display 3</option>
          </select>
        </label>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '24px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
            <input type="checkbox" checked={required} onChange={e=>setRequired(e.target.checked)}/>
            <strong>Required application</strong>
          </label>
        </div>
        <label className="wide">Arguments (one argument per line)
          <textarea rows={2} value={args} onChange={e=>setArgs(e.target.value)} placeholder="--new-window&#10;--disable-extensions"/>
        </label>
        <div className="wide">
          <button className="button button-dark" disabled={busy||!presetId||!label.trim()||!path.trim()} onClick={()=>void save()}><Plus size={15}/> Add application</button>
        </div>
      </div>
    </section>

    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">SAVED APPLICATIONS</div>
          <h3>Workspace launch groups</h3>
        </div>
      </div>
      {presets.map(p=>{
        const apps=rows.filter(x=>String(x.preset_id)===p.id);
        return <div className="p2-workspace-group" key={p.id}>
          <div className="p2-group-head">
            <strong>{p.name}</strong>
            <button className="button button-light" disabled={!apps.length||busy} onClick={()=>void act(async()=>{
              const results=await window.cys.p2LaunchWorkspaceApps(p.id);
              const failed=results.filter(x=>x.status==='failed').length;
              if(failed)throw new Error(`${failed} application(s) failed to launch. Check paths and permissions.`);
              return results;
            },'Workspace application group launched.')}><Play size={14}/> Launch group</button>
          </div>
          {apps.length===0?<p className="small-muted">No additional apps configured.</p>:apps.map(app=><div className="p2-row" key={String(app.id)}>
            <div className="p2-row-main">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <strong>{String(app.label)}</strong>
                <span className="p2-chip">#{String(app.launch_order ?? 0)}</span>
                {Boolean(app.required) && <span className="p2-chip failed" style={{ fontSize: '11px' }}>Required</span>}
                {Number(app.delay_seconds) > 0 && <span className="p2-chip" style={{ fontSize: '11px' }}>{String(app.delay_seconds)}s delay</span>}
                <span className="p2-chip" style={{ fontSize: '11px' }}>{String(app.health_check || 'process_spawn')}</span>
              </div>
              <span className="p2-path">{String(app.executable_path)}</span>
              <small>{parseArray(app.arguments_json).join(' ')||'No arguments'}</small>
            </div>
            <button className="remove-rule" onClick={()=>void act(()=>window.cys.p2DeleteWorkspaceApp(String(app.id)))}><Trash2 size={15}/></button>
          </div>)}
        </div>
      })}
    </section>
  </>;
}

function BrowserTab({state,presets,busy,act}:{state:P2State;presets:WorkspacePreset[];busy:boolean;act:(fn:()=>Promise<unknown>,success?:string)=>Promise<boolean>}){
  const [domain,setDomain]=useState('youtube.com');
  const [category,setCategory]=useState<'productive'|'distracting'|'neutral'>('distracting');
  const [action,setAction]=useState<'track'|'block'>('track');
  const [workspaceId,setWorkspaceId]=useState('');
  const [bridgeStatus,setBridgeStatus]=useState<BrowserBridgeStatus|null>(null);

  const rules=state.websiteRules as Row[];
  const events=state.browserEvents as Row[];

  const loadBridge=async()=>{
    try {
      const s = await window.cys.p2GetBrowserBridgeStatus();
      setBridgeStatus(s);
    } catch {}
  };

  useEffect(()=>{
    void loadBridge();
    const interval = setInterval(loadBridge, 3000);
    return () => clearInterval(interval);
  },[]);

  return <>
    {/* Bridge Health Banner */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">P2.21 · LOCAL LOOPBACK BRIDGE</div>
          <h3>Extension connection & bridge status</h3>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <span className={`p2-chip ${bridgeStatus?.bound ? 'ok' : 'failed'}`}>
            {bridgeStatus?.bound ? 'Bridge active · 127.0.0.1:47831' : 'Bridge offline'}
          </span>
          {bridgeStatus?.trackingEnabled ? (
            <span className="p2-chip ok">Tracking enabled</span>
          ) : (
            <span className="p2-chip">Tracking paused</span>
          )}
        </div>
      </div>

      {bridgeStatus?.portConflict && (
        <div className="p2-callout" style={{ borderColor: 'var(--danger, #ff7b72)', background: 'rgba(255, 123, 114, 0.08)', marginBottom: '16px' }}>
          <AlertTriangle size={18} color="#ff7b72" />
          <div>
            <strong style={{ color: '#ff7b72' }}>Port 47831 conflict detected</strong>
            <p>Another process is currently using local port 47831. The browser bridge cannot receive extension events until the conflicting application is stopped.</p>
          </div>
        </div>
      )}

      <div className="p2-analytics-grid" style={{ marginBottom: '16px' }}>
        <div className="p2-metric">
          <span>Bridge port</span>
          <strong>{bridgeStatus?.port ?? 47831}</strong>
          <small>Loopback only (127.0.0.1)</small>
        </div>
        <div className="p2-metric">
          <span>Events today</span>
          <strong>{bridgeStatus?.totalEventsToday ?? 0}</strong>
          <small>Domain duration samples</small>
        </div>
        <div className="p2-metric">
          <span>Last reporting browser</span>
          <strong>{bridgeStatus?.lastBrowser ? bridgeStatus.lastBrowser.toUpperCase() : 'None'}</strong>
          <small>Profile identity</small>
        </div>
        <div className="p2-metric">
          <span>Last event received</span>
          <strong style={{ fontSize: '13px' }}>{bridgeStatus?.lastReceivedAt ? shortDate(bridgeStatus.lastReceivedAt) : 'None today'}</strong>
          <small>{bridgeStatus?.lastError ? `Error: ${bridgeStatus.lastError}` : 'Status healthy'}</small>
        </div>
      </div>

      <p className="small-muted">Install the unpacked extension from the <code>browser-extension</code> directory. In the extension popup, paste the pairing token below. The extension captures only domain names and active duration — never page content, keystrokes, forms, or full URLs.</p>

      <div className="p2-token" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
        <code style={{ wordBreak: 'break-all' }}>{state.browserPairingToken}</code>
        <button className="button button-light" onClick={()=>void navigator.clipboard.writeText(state.browserPairingToken)}>
          <Copy size={14}/> Copy token
        </button>
        <button className="button button-ghost" onClick={()=>void act(async()=>{
          const token=await window.cys.p2RotateBrowserToken();
          await navigator.clipboard.writeText(token);
          await loadBridge();
        },'Pairing token rotated and copied.')}>
          <RefreshCw size={14}/> Rotate
        </button>
        <button className="button button-ghost" style={{ color: 'var(--danger, #ff7b72)' }} onClick={()=>void act(async()=>{
          await window.cys.p2UnpairBrowser();
          await loadBridge();
        },'Browser pairing revoked and reset.')}>
          Revoke & unpair
        </button>
      </div>
    </section>

    {/* Domain Rules & Classification */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">DOMAIN CLASSIFICATION</div>
          <h3>Website rules</h3>
        </div>
      </div>
      <div className="p2-form-grid">
        <label>Domain
          <input value={domain} onChange={e=>setDomain(e.target.value)} placeholder="example.com"/>
        </label>
        <label>Category
          <select value={category} onChange={e=>setCategory(e.target.value as typeof category)}>
            <option value="productive">Productive</option>
            <option value="distracting">Distracting</option>
            <option value="neutral">Neutral</option>
          </select>
        </label>
        <label>Focus action
          <select value={action} onChange={e=>setAction(e.target.value as typeof action)}>
            <option value="track">Track only</option>
            <option value="block">Block during protection</option>
          </select>
        </label>
        <label>Rule scope
          <select value={workspaceId} onChange={e=>setWorkspaceId(e.target.value)}>
            <option value="">All workspaces</option>
            {presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <div className="p2-form-actions">
          <button className="button button-dark" disabled={busy||!domain.trim()} onClick={()=>void act(()=>window.cys.p2SaveWebsiteRule({domain,category,action,workspaceId:workspaceId||null}))}>
            <Plus size={15}/> Save rule
          </button>
        </div>
      </div>

      {rules.map(rule=>(
        <div className="p2-row" key={String(rule.id)}>
          <div className="p2-row-main">
            <strong>{String(rule.domain)}</strong>
            <span>{String(rule.category)} · {String(rule.action)}{rule.workspace_id ? ' (workspace-specific)' : ''}</span>
          </div>
          <button className="button button-ghost" onClick={()=>void act(()=>window.cys.p2CreateWebsiteException(String(rule.domain),15),'Temporary 15-minute website exception created.')}>
            Allow 15 min
          </button>
          <button className="remove-rule" onClick={()=>void act(()=>window.cys.p2DeleteWebsiteRule(String(rule.id)))}>
            <Trash2 size={15}/>
          </button>
        </div>
      ))}

      {state.websiteExceptions.length > 0 && (
        <div className="p2-exceptions" style={{ marginTop: '16px' }}>
          <strong>Active temporary exceptions</strong>
          {(state.websiteExceptions as Row[]).map(item=>(
            <span key={String(item.id)} className="p2-chip" style={{ marginRight: '8px', marginBottom: '4px' }}>
              {String(item.domain)} · expires {shortDate(item.expires_at)}
            </span>
          ))}
        </div>
      )}
    </section>

    {/* Recent Activity Breakdown with Browser Badges */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">RECENT BROWSER ACTIVITY</div>
          <h3>Domain usage · last 7 days</h3>
        </div>
      </div>
      {events.length === 0 ? (
        <div className="empty-state" style={{ padding: '24px', textAlign: 'center' }}>
          <Globe size={24} style={{ margin: '0 auto 8px', color: 'var(--accent, #6366f1)' }}/>
          <strong>No browser extension activity recorded yet</strong>
          <p style={{ maxWidth: '480px', margin: '6px auto' }}>
            Browser awareness is strictly opt-in. Pair the extension above and ensure tracking is enabled in both settings and the extension popup.
          </p>
        </div>
      ) : (
        events.map((item, idx)=>(
          <div className="p2-row" key={String(item.domain || idx)}>
            <div className="p2-row-main">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <strong>{String(item.domain)}</strong>
                {item.browser ? (
                  <span className="p2-chip" style={{ fontSize: '10px', textTransform: 'uppercase' }}>
                    {String(item.browser)}
                  </span>
                ) : null}
              </div>
              <span>{String(item.category)} · {String(item.visits)} samples</span>
            </div>
            <b>{minutes(Math.floor(asNumber(item.duration_seconds)/60))}</b>
          </div>
        ))
      )}
    </section>
  </>;
}

function CalendarTab({state,busy,act}:{state:P2State;busy:boolean;act:(fn:()=>Promise<unknown>,success?:string)=>Promise<boolean>}){
  const [googleId,setGoogleId]=useState('');
  const [microsoftId,setMicrosoftId]=useState('');
  const [tenant,setTenant]=useState('common');
  const [blockProvider,setBlockProvider]=useState<'google'|'microsoft'>('google');
  const [blockTime,setBlockTime]=useState(localDateTimeInput(new Date(Date.now()+3600000)));
  const [blockMinutes,setBlockMinutes]=useState(50);
  const [blockTitle,setBlockTitle]=useState('Deep Focus Block');
  const [selectedTaskId,setSelectedTaskId]=useState('');
  const [prepBuffer,setPrepBuffer]=useState(10);

  const [sources,setSources]=useState<CalendarSource[]>([]);
  const [schedule,setSchedule]=useState<CalendarScheduleView|null>(null);
  const [suggestions,setSuggestions]=useState<FocusBlockSuggestion[]>([]);
  const [tasks,setTasks]=useState<TaskRecord[]>([]);
  const [syncPreview,setSyncPreview]=useState<TaskCalendarSyncItem[]>([]);
  const [showSyncDrift,setShowSyncDrift]=useState(false);
  const [overlapWarning,setOverlapWarning]=useState<MeetingOverlapWarning|null>(null);

  const connections=state.calendarConnections as Row[];
  const events=state.calendarEvents as Row[];
  const connection=(p:string)=>connections.find(x=>x.provider===p);

  const configure=(p:'google'|'microsoft',client:string)=>act(()=>window.cys.p2ConfigureCalendar(p,client,tenant),`${p==='google'?'Google':'Microsoft'} OAuth configuration saved.`);

  const loadData=async()=>{
    try {
      const [sched, sugg, taskList, preview] = await Promise.all([
        window.cys.p2GetCalendarSchedule({ days: 7, bufferMinutes: prepBuffer }).catch(()=>null),
        window.cys.p2GetFocusSuggestions(3, prepBuffer).catch(()=>[]),
        window.cys.tasksList({ status: 'todo', limit: 50 }).catch(()=>[]),
        window.cys.p2GetTaskCalendarSyncPreview().catch(()=>[])
      ]);
      if (sched) setSchedule(sched);
      if (sugg) setSuggestions(sugg);
      if (taskList) setTasks(taskList);
      if (preview) setSyncPreview(preview);

      // Load sources for connected providers
      for (const p of ['google', 'microsoft'] as const) {
        if (connection(p)?.connected) {
          const s = await window.cys.p2ListCalendarSources(p).catch(()=>[]);
          if (s.length > 0) setSources(prev => [...prev.filter(x => x.provider !== p), ...s]);
        }
      }
    } catch {}
  };

  useEffect(()=>{
    void loadData();
  },[prepBuffer, connections.map(c=>`${c.provider}:${c.connected}`).join(',')]);

  // Preflight meeting overlap check
  useEffect(()=>{
    let active = true;
    const check = async () => {
      try {
        const startIso = new Date(blockTime).toISOString();
        const warn = await window.cys.p2CheckMeetingOverlap(blockMinutes, startIso, prepBuffer);
        if (active) setOverlapWarning(warn);
      } catch {
        if (active) setOverlapWarning(null);
      }
    };
    void check();
    return () => { active = false; };
  }, [blockTime, blockMinutes, prepBuffer]);

  const toggleSource = async (src: CalendarSource) => {
    await act(async () => {
      const updated = await window.cys.p2ToggleCalendarSource(src.provider, src.id, !src.selected);
      setSources(prev => [...prev.filter(x => x.provider !== src.provider), ...updated]);
      await window.cys.p2SyncCalendar(src.provider);
    }, `Updated source ${src.name}`);
    await loadData();
  };

  const handleCreateBlock = async () => {
    const ok = await act(
      () => window.cys.p2CreateCalendarFocusBlock(
        blockProvider,
        new Date(blockTime).toISOString(),
        blockMinutes,
        blockTitle.trim() || undefined,
        selectedTaskId || null,
        prepBuffer
      ),
      'Focus block created and synchronized with calendar!'
    );
    if (ok) await loadData();
  };

  const handleDeleteFocusBlock = async (eventRow: Row) => {
    const prov = String(eventRow.provider) as 'google'|'microsoft';
    const eid = String(eventRow.provider_event_id || eventRow.id);
    await act(
      () => window.cys.p2DeleteCalendarFocusBlock(prov, eid),
      'Focus block removed from calendar.'
    );
    await loadData();
  };

  const handleImportTask = async (eventId: string) => {
    await act(
      () => window.cys.p2ImportTasksFromCalendar([eventId]),
      'Calendar event imported as task.'
    );
    await loadData();
  };

  const applySuggestion = (s: FocusBlockSuggestion) => {
    setBlockTime(localDateTimeInput(new Date(s.startAt)));
    setBlockMinutes(s.durationMinutes);
    if (s.suggestedTaskId) setSelectedTaskId(s.suggestedTaskId);
    if (s.reason) setBlockTitle(s.reason);
  };

  return <>
    {/* Provider Connections Section */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">P2.22 · PROVIDER CONNECTIONS</div>
          <h3>Calendar integrations</h3>
        </div>
      </div>
      <div className="p2-calendar-grid">
        {/* Google Calendar */}
        <div className="p2-provider">
          <div className="p2-provider-top">
            <div>
              <strong>Google Calendar</strong>
              {Boolean(connection('google')?.display_name) && (
                <div style={{ fontSize: '11px', color: 'var(--muted)' }}>
                  <User size={11} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '3px' }}/>
                  {String(connection('google')?.display_name)}
                </div>
              )}
            </div>
            <span className={`p2-chip ${connection('google')?.connected?'ok':''}`}>
              {connection('google')?.connected?'Connected':'Not connected'}
            </span>
          </div>
          {Boolean(connection('google')?.last_error) && (
            <div className="p2-error-inline" style={{ color: '#dc2626', fontSize: '11px', margin: '4px 0' }}>
              Error: {String(connection('google')?.last_error)}
            </div>
          )}
          <label>OAuth Desktop Client ID
            <input value={googleId} onChange={e=>setGoogleId(e.target.value)} placeholder={asString(connection('google')?.client_id,'Paste Google client ID')}/>
          </label>
          <div className="p2-actions">
            <button className="button button-light" disabled={!googleId.trim()||busy} onClick={()=>void configure('google',googleId)}>Save client ID</button>
            <button className="button button-dark" disabled={busy||(!googleId.trim()&&!connection('google')?.client_id)} onClick={()=>void act(()=>window.cys.p2ConnectCalendar('google'),'Google authorization opened in your browser.')}>Connect</button>
          </div>
          <div className="p2-actions">
            <button className="button button-ghost" disabled={!connection('google')?.connected||busy} onClick={()=>void act(async ()=>{ await window.cys.p2SyncCalendar('google'); await loadData(); },'Google Calendar synchronized.')}>
              <RefreshCw size={14}/> Sync events
            </button>
            <button className="button button-ghost" disabled={!connection('google')?.connected} onClick={()=>void act(async ()=>{ await window.cys.p2DisconnectCalendar('google'); await loadData(); },'Google Calendar disconnected.')}>
              Disconnect
            </button>
          </div>
          <small>Redirect URI: http://127.0.0.1:47831/oauth/google</small>
          {Boolean(connection('google')?.last_sync_at) && (
            <small style={{ display: 'block', color: 'var(--muted)', marginTop: '2px' }}>
              Last synced: {shortDate(connection('google')?.last_sync_at)}
            </small>
          )}
        </div>

        {/* Microsoft Outlook */}
        <div className="p2-provider">
          <div className="p2-provider-top">
            <div>
              <strong>Microsoft Outlook</strong>
              {Boolean(connection('microsoft')?.display_name) && (
                <div style={{ fontSize: '11px', color: 'var(--muted)' }}>
                  <User size={11} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '3px' }}/>
                  {String(connection('microsoft')?.display_name)}
                </div>
              )}
            </div>
            <span className={`p2-chip ${connection('microsoft')?.connected?'ok':''}`}>
              {connection('microsoft')?.connected?'Connected':'Not connected'}
            </span>
          </div>
          {Boolean(connection('microsoft')?.last_error) && (
            <div className="p2-error-inline" style={{ color: '#dc2626', fontSize: '11px', margin: '4px 0' }}>
              Error: {String(connection('microsoft')?.last_error)}
            </div>
          )}
          <label>Application (Client) ID
            <input value={microsoftId} onChange={e=>setMicrosoftId(e.target.value)} placeholder={asString(connection('microsoft')?.client_id,'Paste Microsoft client ID')}/>
          </label>
          <label>Tenant ID
            <input value={tenant} onChange={e=>setTenant(e.target.value)} placeholder="common"/>
          </label>
          <div className="p2-actions">
            <button className="button button-light" disabled={!microsoftId.trim()||busy} onClick={()=>void configure('microsoft',microsoftId)}>Save client ID</button>
            <button className="button button-dark" disabled={busy||(!microsoftId.trim()&&!connection('microsoft')?.client_id)} onClick={()=>void act(()=>window.cys.p2ConnectCalendar('microsoft'),'Microsoft authorization opened in your browser.')}>Connect</button>
          </div>
          <div className="p2-actions">
            <button className="button button-ghost" disabled={!connection('microsoft')?.connected||busy} onClick={()=>void act(async ()=>{ await window.cys.p2SyncCalendar('microsoft'); await loadData(); },'Outlook Calendar synchronized.')}>
              <RefreshCw size={14}/> Sync events
            </button>
            <button className="button button-ghost" disabled={!connection('microsoft')?.connected} onClick={()=>void act(async ()=>{ await window.cys.p2DisconnectCalendar('microsoft'); await loadData(); },'Outlook disconnected.')}>
              Disconnect
            </button>
          </div>
          <small>Redirect URI: http://localhost:47831/oauth/microsoft</small>
          {Boolean(connection('microsoft')?.last_sync_at) && (
            <small style={{ display: 'block', color: 'var(--muted)', marginTop: '2px' }}>
              Last synced: {shortDate(connection('microsoft')?.last_sync_at)}
            </small>
          )}
        </div>
      </div>
      <p className="small-muted">
        Tokens are encrypted locally using Electron safeStorage (Windows DPAPI) and never exported, shared, or written to log files.
      </p>
    </section>

    {/* Multi-Calendar Source Selection (if connected) */}
    {sources.length > 0 && (
      <section className="panel p2-panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">SYNC CONFIGURATION</div>
            <h3>Included calendars</h3>
          </div>
        </div>
        <p className="small-muted">Choose which calendars are synchronized for meeting awareness and focus suggestions.</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '8px', marginTop: '10px' }}>
          {sources.map(src => (
            <div key={`${src.provider}:${src.id}`} className="p2-row" style={{ padding: '8px 12px', background: 'var(--card-bg, #1e2238)' }}>
              <div className="p2-row-main">
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <strong>{src.name}</strong>
                  {src.is_primary && <span className="p2-chip ok" style={{ fontSize: '10px' }}>Primary</span>}
                </div>
                <small style={{ textTransform: 'capitalize' }}>{src.provider}</small>
              </div>
              <button
                type="button"
                className={`switch ${src.selected ? 'on' : ''}`}
                onClick={() => void toggleSource(src)}
                aria-label={`Toggle ${src.name}`}
              >
                <i/>
              </button>
            </div>
          ))}
        </div>
      </section>
    )}

    {/* Schedule & Focus Suggestions View */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">SCHEDULE INTELLIGENCE</div>
          <h3>Focus suggestions & available slots</h3>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '12px', color: 'var(--muted)' }}>Prep buffer:</span>
          <select value={prepBuffer} onChange={e=>setPrepBuffer(Number(e.target.value))} style={{ width: 'auto', padding: '4px 8px' }}>
            <option value={5}>5 min</option>
            <option value={10}>10 min</option>
            <option value={15}>15 min</option>
          </select>
        </div>
      </div>

      {schedule && (
        <div className="p2-analytics-grid" style={{ marginBottom: '16px' }}>
          <div className="p2-metric">
            <span>Scheduled events</span>
            <strong>{schedule.events.length}</strong>
            <small>Next 7 days</small>
          </div>
          <div className="p2-metric">
            <span>Busy time</span>
            <strong>{minutes(schedule.busyWindows.reduce((acc, b) => acc + Math.round((new Date(b.end).getTime() - new Date(b.start).getTime()) / 60000), 0))}</strong>
            <small>Including buffers</small>
          </div>
          <div className="p2-metric">
            <span>Available focus slots</span>
            <strong>{schedule.availableSlots.length}</strong>
            <small>&ge; 15 min open</small>
          </div>
          <div className="p2-metric">
            <span>Smart suggestions</span>
            <strong>{suggestions.length}</strong>
            <small>Ready to schedule</small>
          </div>
        </div>
      )}

      {suggestions.length > 0 ? (
        <div>
          <h4 style={{ margin: '12px 0 8px', fontSize: '13px', color: 'var(--muted)', textTransform: 'uppercase' }}>Recommended Focus Slots</h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '10px' }}>
            {suggestions.map((sug, idx) => (
              <div key={idx} className="p2-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '6px', padding: '12px', background: 'var(--card-bg, #1e2238)', border: '1px solid var(--border-color, #2a2e48)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                  <span className="p2-chip ok" style={{ fontSize: '11px' }}>
                    <Sparkles size={11} style={{ display: 'inline', marginRight: '3px' }}/>
                    {sug.durationMinutes} min block
                  </span>
                  <small style={{ color: 'var(--muted)' }}>{shortDate(sug.startAt)}</small>
                </div>
                <strong style={{ fontSize: '13px' }}>{sug.reason}</strong>
                <button
                  type="button"
                  className="button button-light"
                  style={{ width: '100%', marginTop: '6px', justifyContent: 'center' }}
                  onClick={() => applySuggestion(sug)}
                >
                  <Plus size={14}/> Use this slot
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="small-muted">No focus suggestions found for the next few days. Ensure your calendars are connected and profile working hours are set.</p>
      )}
    </section>

    {/* Conflict-Free Focus Block Creator */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">CONFLICT-FREE SCHEDULER</div>
          <h3>Schedule a calendar focus block</h3>
        </div>
      </div>
      <p className="small-muted">
        Creates a dedicated focus event on your provider calendar. Preflight checks ensure sessions never collide with existing meetings or prep buffers.
      </p>

      <div className="p2-form-grid">
        <label>Calendar provider
          <select value={blockProvider} onChange={e=>setBlockProvider(e.target.value as typeof blockProvider)}>
            <option value="google">Google Calendar</option>
            <option value="microsoft">Microsoft Outlook</option>
          </select>
        </label>
        <label>Focus block title
          <input value={blockTitle} onChange={e=>setBlockTitle(e.target.value)} placeholder="e.g. Deep Work Focus Block" maxLength={100}/>
        </label>
        <label>Start time
          <input type="datetime-local" value={blockTime} onChange={e=>setBlockTime(e.target.value)}/>
        </label>
        <label>Duration (minutes)
          <input type="number" min={15} max={240} step={5} value={blockMinutes} onChange={e=>setBlockMinutes(Number(e.target.value))}/>
        </label>
        <label className="wide">Link to task (optional)
          <select value={selectedTaskId} onChange={e=>setSelectedTaskId(e.target.value)}>
            <option value="">No linked task</option>
            {tasks.map(t => (
              <option key={t.id} value={t.id}>{t.title} ({t.priority} priority)</option>
            ))}
          </select>
        </label>
      </div>

      {/* Preflight meeting overlap warning banner */}
      {overlapWarning?.hasOverlap && (
        <div className="p2-callout" style={{ margin: '14px 0', borderLeft: '3px solid #f59e0b', background: 'rgba(245, 158, 11, 0.1)', padding: '12px', borderRadius: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#b45309' }}>
            <AlertTriangle size={18} />
            <strong>Schedule Conflict Detected</strong>
          </div>
          <p style={{ margin: '6px 0', fontSize: '13px' }}>{overlapWarning.warningMessage}</p>
          {(overlapWarning.safeFocusMinutes ?? 0) > 0 && (
            <button
              type="button"
              className="button button-light"
              style={{ marginTop: '8px', fontSize: '12px', padding: '4px 10px' }}
              onClick={() => setBlockMinutes(overlapWarning.safeFocusMinutes!)}
            >
              Adjust duration to {overlapWarning.safeFocusMinutes} min (fits safely before meeting)
            </button>
          )}
        </div>
      )}

      <div className="p2-form-actions" style={{ marginTop: '12px' }}>
        <button
          className="button button-dark"
          disabled={busy || !connection(blockProvider)?.connected || Boolean(overlapWarning?.hasOverlap)}
          onClick={() => void handleCreateBlock()}
        >
          <Plus size={15}/> Create focus block
        </button>
      </div>
    </section>

    {/* Upcoming Events & Focus Blocks */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">UPCOMING EVENTS & FOCUS BLOCKS</div>
          <h3>Next 30 days · {events.length} cached events</h3>
        </div>
        <button
          className="button button-ghost"
          style={{ fontSize: '12px' }}
          onClick={() => setShowSyncDrift(!showSyncDrift)}
        >
          <Link2 size={13}/> {showSyncDrift ? 'Hide task drift preview' : 'View task sync preview'}
        </button>
      </div>

      {showSyncDrift && (
        <div style={{ background: 'var(--card-bg, #1a1e36)', padding: '12px', borderRadius: '6px', marginBottom: '14px' }}>
          <strong style={{ fontSize: '13px' }}>Two-Way Task Synchronization Drift Preview</strong>
          <p className="small-muted" style={{ margin: '4px 0 10px' }}>
            Calendar owns event start and end times. CaughtYouSlacking owns task state, title, and completion. No data is silently overwritten.
          </p>
          {syncPreview.length === 0 ? (
            <p className="small-muted">No linked task-calendar events found.</p>
          ) : (
            syncPreview.map(item => (
              <div key={item.taskId} className="p2-row" style={{ padding: '6px 0' }}>
                <div className="p2-row-main">
                  <strong>{item.taskTitle}</strong>
                  <small>
                    Calendar: {shortDate(item.eventStartAt)} · Drift: {item.hasTimeDrift ? 'Times out of sync' : 'Aligned'}
                  </small>
                </div>
                <span className={`p2-chip ${item.hasTimeDrift ? 'failed' : 'ok'}`}>
                  {item.hasTimeDrift ? 'Drift detected' : 'Synced'}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {events.length === 0 ? (
        <p className="small-muted">Connect and synchronize a calendar to show upcoming events.</p>
      ) : (
        events.map(event => (
          <div className="p2-row" key={String(event.id)}>
            <div className="p2-row-main">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <strong>{String(event.title)}</strong>
                {Boolean(event.is_focus_block) && (
                  <span className="p2-chip ok" style={{ fontSize: '10px' }}>Focus Block</span>
                )}
                {Boolean(event.task_id) && (
                  <span className="p2-chip" style={{ fontSize: '10px' }}>Linked Task</span>
                )}
              </div>
              <span>{shortDate(event.start_at)} – {shortDate(event.end_at)}</span>
              <small style={{ textTransform: 'capitalize' }}>{String(event.provider)}</small>
            </div>

            <div style={{ display: 'flex', gap: '6px' }}>
              {!event.is_focus_block && !event.task_id && (
                <button
                  type="button"
                  className="button button-light"
                  style={{ fontSize: '11px', padding: '4px 8px' }}
                  onClick={() => void handleImportTask(String(event.id))}
                  title="Import this meeting as a CaughtYouSlacking task"
                >
                  <ListPlus size={13}/> Import as task
                </button>
              )}
              {Boolean(event.is_focus_block) && (
                <button
                  type="button"
                  className="remove-rule"
                  onClick={() => void handleDeleteFocusBlock(event)}
                  title="Remove focus block from calendar"
                >
                  <Trash2 size={14}/>
                </button>
              )}
            </div>
          </div>
        ))
      )}
    </section>
  </>;
}

function localDateTimeInput(value:Date){const pad=(n:number)=>String(n).padStart(2,'0');return `${value.getFullYear()}-${pad(value.getMonth()+1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;}

function ProtectionTab({state,presets,busy,act}:{state:P2State;presets:WorkspacePreset[];busy:boolean;act:(fn:()=>Promise<unknown>,success?:string)=>Promise<boolean>}){
  const [protState,setProtState]=useState<ProtectionStateView|null>(null);
  const [name,setName]=useState('Deep Work');
  const [mode,setMode]=useState<'warn'|'block-websites'|'strict'>('block-websites');
  const [strictOptIn,setStrictOptIn]=useState(false);
  const [strictAck,setStrictAck]=useState(false);
  const [workspaceId,setWorkspaceId]=useState('');
  const [focusOnly,setFocusOnly]=useState(false);
  const [breakOverride,setBreakOverride]=useState(true);
  const [hasSchedule,setHasSchedule]=useState(false);
  const [scheduleDays,setScheduleDays]=useState<number[]>([1,2,3,4,5]);
  const [scheduleStart,setScheduleStart]=useState('09:00');
  const [scheduleEnd,setScheduleEnd]=useState('17:00');

  // Rule creation state
  const [profileId,setProfileId]=useState('');
  const [pattern,setPattern]=useState('');
  const [entity,setEntity]=useState<'website'|'application'>('website');
  const [action,setAction]=useState<'warn'|'block'|'allow'>('block');
  const [ruleReason,setRuleReason]=useState('');

  // Modals & previews
  const [showOverrideModal,setShowOverrideModal]=useState(false);
  const [overrideReasonInput,setOverrideReasonInput]=useState('');
  const [overrideAck,setOverrideAck]=useState(false);
  const [showDnrPreview,setShowDnrPreview]=useState(false);
  const [historyFilter,setHistoryFilter]=useState<string>('all');

  const loadProtection=async()=>{
    try {
      const s = await window.cys.p2GetProtectionState();
      setProtState(s);
      if(!profileId && s.profiles.length > 0) {
        setProfileId(s.profiles[0]!.id);
      }
    } catch {}
  };

  useEffect(()=>{
    void loadProtection();
    const interval = setInterval(loadProtection, 4000);
    return () => clearInterval(interval);
  },[]);

  const profiles = (protState?.profiles || (state.protectionProfiles as Row[])) as ProtectionProfileRecord[];
  const rules = (protState?.rules || (state.protectionRules as Row[])) as ProtectionRuleRecord[];
  const activeProfile = protState?.activeProfile;

  const handleSaveProfile = async () => {
    const scheduledWindows: ProtectionScheduleWindow[] = hasSchedule ? [{
      daysOfWeek: scheduleDays,
      startTime: scheduleStart,
      endTime: scheduleEnd,
      enabled: true
    }] : [];

    await act(async () => {
      await window.cys.p2SaveProtectionProfile({
        name,
        mode,
        enabled: false,
        workspaceId: workspaceId || null,
        focusSessionOnly: focusOnly,
        strictModeEnabled: strictOptIn,
        strictModeAcknowledged: strictAck,
        scheduledWindows,
        breakOverrideEnabled: breakOverride
      });
      await loadProtection();
    }, `Protection profile "${name}" created.`);

    setName('');
    setStrictOptIn(false);
    setStrictAck(false);
    setHasSchedule(false);
  };

  const handleActivateQuick = async (id: string, mins?: number) => {
    await act(async () => {
      await window.cys.p2ActivateProtectionProfile(id, mins);
      await loadProtection();
    }, mins ? `Profile active for ${mins} minutes.` : 'Profile activated.');
  };

  const handlePause = async (minutes: number) => {
    await act(async () => {
      await window.cys.p2PauseProtection(minutes, `User paused protection for ${minutes} min`);
      await loadProtection();
    }, `Protection paused for ${minutes} minutes.`);
  };

  const handleResume = async () => {
    await act(async () => {
      await window.cys.p2ResumeProtection();
      await loadProtection();
    }, 'Focus protection resumed.');
  };

  const handleEmergencyOverride = async () => {
    if (!overrideAck) return;
    await act(async () => {
      await window.cys.p2EmergencyOverride(overrideReasonInput || 'Emergency override requested by user', true, 30);
      setShowOverrideModal(false);
      setOverrideReasonInput('');
      setOverrideAck(false);
      await loadProtection();
    }, 'Emergency override activated. Protection suspended for 30 minutes.');
  };

  const handleAddRule = async () => {
    if (!profileId || !pattern.trim()) return;
    await act(async () => {
      await window.cys.p2SaveProtectionRule({
        profileId,
        entityType: entity,
        pattern: pattern.trim(),
        action,
        reason: ruleReason.trim() || undefined
      });
      setPattern('');
      setRuleReason('');
      await loadProtection();
    }, 'Protection rule added.');
  };

  const filteredHistory = (protState?.recentHistory || []).filter(h => {
    if (historyFilter === 'all') return true;
    return h.eventType === historyFilter;
  });

  return <>
    {/* Active Focus Protection Banner */}
    <section className="panel p2-panel" style={{ borderLeft: protState?.isOverridden ? '4px solid #f85149' : (protState?.isPaused ? '4px solid #f59e0b' : (activeProfile ? '4px solid #2ea043' : undefined)) }}>
      <div className="panel-heading">
        <div>
          <div className="eyebrow">P2.23 · ADVANCED FOCUS PROTECTION</div>
          <h3>Live protection status & controls</h3>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {protState?.isOverridden ? (
            <span className="p2-chip failed" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <ShieldAlert size={12}/> Emergency Override Active
            </span>
          ) : protState?.isPaused ? (
            <span className="p2-chip" style={{ display: 'flex', alignItems: 'center', gap: '4px', borderColor: '#f59e0b', color: '#f59e0b' }}>
              <Pause size={12}/> Protection Paused
            </span>
          ) : activeProfile ? (
            <span className="p2-chip ok" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Lock size={12}/> {activeProfile.name} Active
            </span>
          ) : (
            <span className="p2-chip">Protection Idle</span>
          )}

          {activeProfile && Boolean(activeProfile.strict_mode_enabled) && (
            <span className="p2-chip" style={{ background: 'rgba(235, 87, 87, 0.15)', color: '#ff7b72', border: '1px solid rgba(235, 87, 87, 0.3)' }}>
              Strict Mode Opt-in
            </span>
          )}
        </div>
      </div>

      {protState?.isOverridden && (
        <div className="p2-callout" style={{ borderColor: 'var(--danger, #ff7b72)', background: 'rgba(255, 123, 114, 0.08)', marginBottom: '16px' }}>
          <AlertTriangle size={18} color="#ff7b72" />
          <div>
            <strong style={{ color: '#ff7b72' }}>Emergency Override in effect until {protState.overrideUntil ? shortDate(protState.overrideUntil) : 'expiry'}</strong>
            <p>Reason: {protState.overrideReason || 'User acknowledged override'}. All website and application restrictions are temporarily lifted.</p>
          </div>
        </div>
      )}

      {protState?.isPaused && (
        <div className="p2-callout" style={{ borderColor: '#f59e0b', background: 'rgba(245, 158, 11, 0.08)', marginBottom: '16px' }}>
          <Pause size={18} color="#f59e0b" />
          <div>
            <strong style={{ color: '#d97706' }}>Focus protection is paused until {protState.pausedUntil ? shortDate(protState.pausedUntil) : 'expiry'}</strong>
            <p>Enforcement will automatically resume once the pause duration elapses.</p>
          </div>
        </div>
      )}

      <div className="p2-analytics-grid" style={{ marginBottom: '16px' }}>
        <div className="p2-metric">
          <span>Active profile</span>
          <strong>{activeProfile ? activeProfile.name : 'None (Idle)'}</strong>
          <small>{activeProfile ? `Mode: ${activeProfile.mode}` : 'Select or schedule a profile'}</small>
        </div>
        <div className="p2-metric">
          <span>Website rules active</span>
          <strong>{protState?.blockedDomains.length ?? 0} blocked</strong>
          <small>{protState?.allowedDomains.length ?? 0} allowed / exceptions</small>
        </div>
        <div className="p2-metric">
          <span>DNR rules compiled</span>
          <strong>{protState?.dnrRules.length ?? 0} dynamic rules</strong>
          <small>Manifest V3 engine sync</small>
        </div>
        <div className="p2-metric">
          <span>Next scheduled window</span>
          <strong style={{ fontSize: '12px' }}>{protState?.nextScheduledActivation ? shortDate(protState.nextScheduledActivation) : 'None scheduled'}</strong>
          <small>Quiet hours / routine sync</small>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
        {protState?.isPaused ? (
          <button className="button button-dark" disabled={busy} onClick={() => void handleResume()}>
            <Play size={14}/> Resume protection now
          </button>
        ) : (
          <>
            <button className="button button-light" disabled={busy || !activeProfile} onClick={() => void handlePause(15)}>
              <Pause size={14}/> Pause 15m
            </button>
            <button className="button button-light" disabled={busy || !activeProfile} onClick={() => void handlePause(30)}>
              <Pause size={14}/> Pause 30m
            </button>
          </>
        )}

        <button
          className="button button-ghost"
          style={{ color: 'var(--danger, #ff7b72)' }}
          disabled={busy || protState?.isOverridden}
          onClick={() => setShowOverrideModal(true)}
        >
          <ShieldAlert size={14}/> Emergency override...
        </button>

        <button className="button button-ghost" onClick={() => setShowDnrPreview(!showDnrPreview)}>
          <FileText size={14}/> {showDnrPreview ? 'Hide DNR rule preview' : 'View DeclarativeNetRequest rules'}
        </button>
      </div>

      {showDnrPreview && (
        <div style={{ marginTop: '16px', padding: '12px', background: 'var(--card-bg, #1a1e36)', borderRadius: '6px' }}>
          <strong style={{ fontSize: '13px' }}>Chrome / Edge DeclarativeNetRequest Rules ({protState?.dnrRules.length ?? 0} compiled)</strong>
          <p className="small-muted" style={{ margin: '4px 0 10px' }}>
            Generated dynamically by CaughtYouSlacking and synced to the paired browser extension over the secure local bridge.
          </p>
          <pre style={{ fontSize: '11px', maxHeight: '180px', overflowY: 'auto', background: '#0d1117', padding: '8px', borderRadius: '4px' }}>
            {JSON.stringify(protState?.dnrRules ?? [], null, 2)}
          </pre>
        </div>
      )}
    </section>

    {/* Emergency Override Modal */}
    {showOverrideModal && (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}>
        <div className="panel" style={{ maxWidth: '480px', width: '100%', border: '1px solid #f85149', background: '#1c1f36' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#ff7b72', marginBottom: '12px' }}>
            <ShieldAlert size={22}/>
            <h3 style={{ margin: 0 }}>Emergency Focus Override</h3>
          </div>
          <p style={{ fontSize: '13px', lineHeight: '1.5', color: 'var(--text-muted)' }}>
            This suspends focus protection, application reminders, and website blocking for 30 minutes. Your reason is saved in the local audit history. {activeProfile?.strict_mode_enabled ? 'Strict mode adds a five-second pause before the override takes effect.' : 'The emergency exit remains available without a delay.'}
          </p>

          <label style={{ display: 'block', margin: '12px 0 6px', fontSize: '12px' }}>
            Reason for emergency override:
            <input
              style={{ width: '100%', marginTop: '4px' }}
              value={overrideReasonInput}
              onChange={e => setOverrideReasonInput(e.target.value)}
              placeholder="e.g. Urgent client support request"
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', margin: '14px 0', fontSize: '12px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={overrideAck}
              onChange={e => setOverrideAck(e.target.checked)}
              style={{ marginTop: '2px' }}
            />
            <span>I acknowledge this override will be logged in the protection audit history and pause all focus enforcement.</span>
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
            <button className="button button-light" onClick={() => setShowOverrideModal(false)}>
              Cancel
            </button>
            <button className="button button-dark" style={{ background: '#da3633' }} disabled={!overrideAck || busy} onClick={() => void handleEmergencyOverride()}>
              {activeProfile?.strict_mode_enabled ? 'Confirm 30m Override · 5 sec' : 'Confirm 30m Override'}
            </button>
          </div>
        </div>
      </div>
    )}

    {/* Named Protection Profiles */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">CONFIGURED PROFILES</div>
          <h3>Protection profiles</h3>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        {profiles.map(p => {
          const isCurrent = activeProfile?.id === p.id;
          return (
            <div
              key={String(p.id)}
              className="p2-row"
              style={{
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: '8px',
                padding: '14px',
                background: isCurrent ? 'rgba(46, 160, 67, 0.08)' : 'var(--card-bg, #1a1e36)',
                border: isCurrent ? '1px solid #2ea043' : '1px solid var(--border-color, #2a2e48)',
                borderRadius: '8px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                <strong style={{ fontSize: '15px' }}>{String(p.name)}</strong>
                <button
                  className={`switch ${Number(p.enabled) ? 'on' : ''}`}
                  onClick={() => void act(() => window.cys.p2ToggleProtectionProfile(String(p.id), !Number(p.enabled)))}
                  aria-label="Toggle profile"
                >
                  <i/>
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                <span className="p2-chip" style={{ fontSize: '10px' }}>Mode: {String(p.mode)}</span>
                {Boolean(p.strict_mode_enabled) && <span className="p2-chip failed" style={{ fontSize: '10px' }}>Strict</span>}
                {Boolean(p.focus_session_only) && <span className="p2-chip" style={{ fontSize: '10px' }}>Focus Only</span>}
                {Boolean(p.workspace_id) && <span className="p2-chip" style={{ fontSize: '10px' }}>Workspace Bound</span>}
              </div>

              <div style={{ display: 'flex', gap: '6px', width: '100%', marginTop: '6px' }}>
                <button
                  className="button button-light"
                  style={{ fontSize: '11px', padding: '4px 8px', flex: 1, justifyContent: 'center' }}
                  onClick={() => void handleActivateQuick(String(p.id), 25)}
                >
                  +25m
                </button>
                <button
                  className="button button-light"
                  style={{ fontSize: '11px', padding: '4px 8px', flex: 1, justifyContent: 'center' }}
                  onClick={() => void handleActivateQuick(String(p.id), 50)}
                >
                  +50m
                </button>
                <button
                  className="button button-light"
                  style={{ fontSize: '11px', padding: '4px 8px', flex: 1, justifyContent: 'center' }}
                  onClick={() => void handleActivateQuick(String(p.id), 90)}
                >
                  +90m
                </button>
                <button
                  className="remove-rule"
                  style={{ padding: '4px 8px' }}
                  onClick={() => void act(() => window.cys.p2DeleteProtectionProfile(String(p.id)))}
                  title="Delete profile"
                >
                  <Trash2 size={14}/>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create New Profile Form */}
      <div style={{ borderTop: '1px solid var(--border-color, #2a2e48)', paddingTop: '16px' }}>
        <h4 style={{ margin: '0 0 12px', fontSize: '14px' }}>Create custom protection profile</h4>
        <div className="p2-form-grid">
          <label>Profile name
            <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Study Session" />
          </label>
          <label>Enforcement mode
            <select value={mode} onChange={e => setMode(e.target.value as typeof mode)}>
              <option value="warn">Gentle reminders & warnings</option>
              <option value="block-websites">Block distracting websites in paired browser</option>
              <option value="strict">Strict application & website protection</option>
            </select>
          </label>
          <label>Workspace binding (optional)
            <select value={workspaceId} onChange={e => setWorkspaceId(e.target.value)}>
              <option value="">No workspace binding (applies globally)</option>
              {presets.map(ws => <option key={ws.id} value={ws.id}>{ws.name}</option>)}
            </select>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', paddingTop: '20px' }}>
            <input type="checkbox" checked={focusOnly} onChange={e => setFocusOnly(e.target.checked)}/>
            <span>Activate only during active focus sessions</span>
          </label>
        </div>

        {/* Strict Mode Opt-in Warning Callout */}
        <div style={{ margin: '14px 0', padding: '12px', background: 'rgba(235, 87, 87, 0.08)', border: '1px solid rgba(235, 87, 87, 0.25)', borderRadius: '6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#ff7b72', marginBottom: '6px' }}>
            <AlertTriangle size={16}/>
            <strong>Strict Mode Opt-In & Safety Boundary</strong>
          </div>
          <p style={{ margin: 0, fontSize: '12px', lineHeight: '1.5', color: 'var(--text-muted)' }}>
            Strict Mode prevents new distraction launches and displays confirmation prompts. <strong>CaughtYouSlacking will NEVER terminate an application with unsaved work automatically.</strong> Explicit user confirmation is required to enable this mode.
          </p>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '10px', fontSize: '12px', cursor: 'pointer' }}>
            <input type="checkbox" checked={strictOptIn} onChange={e => setStrictOptIn(e.target.checked)}/>
            <span>Enable Strict Mode for this profile</span>
          </label>
          {strictOptIn && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', fontSize: '12px', cursor: 'pointer', color: '#ff7b72' }}>
              <input type="checkbox" checked={strictAck} onChange={e => setStrictAck(e.target.checked)}/>
              <span>I acknowledge the application limitations and process safety guardrails.</span>
            </label>
          )}
        </div>

        {/* Scheduled Windows Toggle */}
        <div style={{ margin: '14px 0' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px' }}>
            <input type="checkbox" checked={hasSchedule} onChange={e => setHasSchedule(e.target.checked)}/>
            <span>Configure scheduled quiet/protection window (auto-activates on schedule)</span>
          </label>

          {hasSchedule && (
            <div className="p2-form-grid" style={{ marginTop: '10px', padding: '12px', background: 'var(--card-bg, #1a1e36)', borderRadius: '6px' }}>
              <label>Start time (HH:MM)
                <input type="time" value={scheduleStart} onChange={e => setScheduleStart(e.target.value)}/>
              </label>
              <label>End time (HH:MM)
                <input type="time" value={scheduleEnd} onChange={e => setScheduleEnd(e.target.value)}/>
              </label>
            </div>
          )}
        </div>

        <button
          className="button button-dark"
          disabled={busy || !name.trim() || (strictOptIn && !strictAck)}
          onClick={() => void handleSaveProfile()}
        >
          <Plus size={15}/> Create profile
        </button>
      </div>
    </section>

    {/* Protection Rules: Allowlists & Blocklists */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">ALLOWLISTS & BLOCKLISTS</div>
          <h3>Application and website protection rules</h3>
        </div>
      </div>

      <div className="p2-form-grid">
        <label>Profile
          <select value={profileId} onChange={e => setProfileId(e.target.value)}>
            {profiles.map(p => <option key={String(p.id)} value={String(p.id)}>{String(p.name)}</option>)}
          </select>
        </label>
        <label>Target type
          <select value={entity} onChange={e => setEntity(e.target.value as typeof entity)}>
            <option value="website">Website domain</option>
            <option value="application">Application process name</option>
          </select>
        </label>
        <label>Pattern
          <input
            value={pattern}
            onChange={e => setPattern(e.target.value)}
            placeholder={entity === 'website' ? 'social.example.com' : 'Discord.exe'}
          />
        </label>
        <label>Action
          <select value={action} onChange={e => setAction(e.target.value as typeof action)}>
            <option value="block">{entity === 'application' ? 'Prompt me (leave app open)' : 'Block website during focus'}</option>
            <option value="warn">Warn / Non-destructive reminder</option>
            <option value="allow">Allowlist (explicit permit)</option>
          </select>
        </label>
        <label className="wide">Rule reason / explanation (shown in the reminder or block page)
          <input
            value={ruleReason}
            onChange={e => setRuleReason(e.target.value)}
            placeholder="e.g. Distracting messaging during deep work"
          />
        </label>
      </div>

      <div style={{ marginTop: '12px' }}>
        <button
          className="button button-dark"
          disabled={busy || !profileId || !pattern.trim()}
          onClick={() => void handleAddRule()}
        >
          <Plus size={15}/> Add rule
        </button>
      </div>

      {/* Rules list */}
      <div style={{ marginTop: '16px' }}>
        {rules.length === 0 ? (
          <p className="small-muted">No protection rules configured yet.</p>
        ) : (
          rules.map(rule => (
            <div className="p2-row" key={String(rule.id)}>
              <div className="p2-row-main">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <strong>{String(rule.pattern)}</strong>
                  <span className={`p2-chip ${rule.action === 'block' && rule.entity_type === 'website' ? 'failed' : (rule.action === 'allow' ? 'ok' : '')}`} style={{ fontSize: '10px' }}>
                    {rule.entity_type === 'application' && rule.action === 'block' ? 'PROMPT' : String(rule.action).toUpperCase()}
                  </span>
                  <span className="p2-chip" style={{ fontSize: '10px' }}>{String(rule.entity_type)}</span>
                </div>
                <small>{rule.reason || `Action: ${rule.action}`}</small>
              </div>
              <button className="remove-rule" onClick={() => void act(() => window.cys.p2DeleteProtectionRule(String(rule.id)))}>
                <Trash2 size={15}/>
              </button>
            </div>
          ))
        )}
      </div>

      {/* System exempt apps callout */}
      <div className="p2-callout" style={{ marginTop: '16px' }}>
        <Shield size={16}/>
        <div>
          <strong>System-Protected & Developer Process Exemption</strong>
          <p>
            Operating system and developer tooling (<code>explorer.exe</code>, <code>taskmgr.exe</code>, <code>powershell.exe</code>, <code>code.exe</code>, <code>devenv.exe</code>, <code>cmd.exe</code>, <code>git.exe</code>, <code>node.exe</code>) are hard-exempt from blocking. Processes that fail secure identity verification fail safe to avoid accidental disruption.
          </p>
        </div>
      </div>
    </section>

    {/* Protection Audit History */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">FULL AUDIT TRAIL</div>
          <h3>Protection history & reports</h3>
        </div>
        <select value={historyFilter} onChange={e => setHistoryFilter(e.target.value)}>
          <option value="all">All events</option>
          <option value="block">Blocks only</option>
          <option value="warn">Warnings only</option>
          <option value="override_emergency">Emergency overrides</option>
          <option value="pause">Pauses</option>
          <option value="schedule_activated">Scheduled activations</option>
        </select>
      </div>
      <p className="small-muted">
        Complete visibility into protection activity. All enforcement decisions, temporary exceptions, and user overrides are recorded with full explanations.
      </p>

      {filteredHistory.length === 0 ? (
        <p className="small-muted">No protection events recorded yet.</p>
      ) : (
        filteredHistory.map(item => (
          <div className="p2-row" key={item.id} style={{ padding: '8px 0' }}>
            <div className="p2-row-main">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <strong style={{ fontSize: '13px' }}>{item.targetName}</strong>
                <span className={`p2-chip ${item.actionTaken === 'blocked' ? 'failed' : (item.actionTaken === 'overridden' ? 'failed' : 'ok')}`} style={{ fontSize: '10px' }}>
                  {item.actionTaken.toUpperCase()}
                </span>
                <span className="p2-chip" style={{ fontSize: '10px' }}>{item.targetType}</span>
                <small style={{ color: 'var(--muted)' }}>{shortDate(item.createdAt)}</small>
              </div>
              <small>{item.ruleReason} {item.profileName ? `(Profile: ${item.profileName})` : ''}</small>
            </div>
          </div>
        ))
      )}
    </section>
  </>;
}

function AnalyticsTab({analytics,days,setDays,loadAnalytics,busy,act}:{analytics:P2Analytics|null;days:number;setDays:(d:number)=>void;loadAnalytics:(d?:number|{days?:number;startDate?:string;endDate?:string})=>Promise<void>;busy:boolean;act:(fn:()=>Promise<unknown>,success?:string)=>Promise<boolean>}){
  const [csvDataset, setCsvDataset] = useState<'all' | 'focus' | 'tasks' | 'apps' | 'websites' | 'workspaces'>('all');
  const [customRange, setCustomRange] = useState(false);
  const [startDate, setStartDate] = useState(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));

  // Backups and restore state
  const [backups, setBackups] = useState<DatabaseBackupItem[]>([]);
  const [verificationResults, setVerificationResults] = useState<Record<string, BackupVerificationResult>>({});
  const [stagedRestoreInfo, setStagedRestoreInfo] = useState<StagedRestoreResult | null>(null);

  // Import preview state
  const [importPreview, setImportPreview] = useState<DataImportPreviewResult | null>(null);
  const [importJsonRaw, setImportJsonRaw] = useState<string>('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');

  const loadBackups = async () => {
    try {
      const list = await window.cys.p2ListDatabaseBackups();
      setBackups(list);
    } catch {}
  };

  useEffect(() => {
    void loadBackups();
  }, []);

  const handleApplyCustomDates = () => {
    if (!startDate || !endDate) return;
    void loadAnalytics({ startDate, endDate });
  };

  const handleVerifyBackup = async (filePath: string, id: string) => {
    await act(async () => {
      const res = await window.cys.p2VerifyBackup(filePath);
      setVerificationResults(prev => ({ ...prev, [id]: res }));
    }, 'Backup integrity verified.');
  };

  const handleStageRestore = async (filePath?: string) => {
    await act(async () => {
      const res = await window.cys.p2StageDatabaseRestore(filePath);
      setStagedRestoreInfo(res);
      await loadBackups();
    }, 'Restore preview is ready. Review the table counts before confirming.');
  };

  const handleConfirmStagedRestore = async () => {
    await act(async () => {
      const confirmed = await window.cys.p2ConfirmStagedRestore();
      setStagedRestoreInfo(confirmed);
      await loadBackups();
    }, 'Restore confirmed. It will apply after the app restarts.');
  };

  const handleCancelStagedRestore = async () => {
    await act(async () => {
      await window.cys.p2CancelStagedRestore();
      setStagedRestoreInfo(null);
    }, 'Staged restore cancelled.');
  };

  const handleSelectImportFile = async () => {
    try {
      const res = await window.cys.p2PreviewDataImport('');
      if (res) {
        setImportPreview(res);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not inspect file.');
    }
  };

  const handleExecuteImport = async () => {
    if (!importPreview) return;
    await act(async () => {
      await window.cys.p2ExecuteDataImport(importJsonRaw || '', importMode);
      setImportPreview(null);
      setImportJsonRaw('');
      await loadAnalytics();
      await loadBackups();
    }, `Data package successfully imported in ${importMode} mode.`);
  };

  return <>
    {/* Header & Date Range Selector */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">P2.24 · ADVANCED ANALYTICS</div>
          <h3>Productivity insights & calculation engine</h3>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            className={`button ${!customRange ? 'button-light' : 'button-ghost'}`}
            onClick={() => setCustomRange(false)}
          >
            Presets
          </button>
          <button
            className={`button ${customRange ? 'button-light' : 'button-ghost'}`}
            onClick={() => setCustomRange(true)}
          >
            Custom date range
          </button>

          {!customRange ? (
            <select
              value={days}
              onChange={e => {
                const n = Number(e.target.value);
                setDays(n);
                void loadAnalytics(n);
              }}
            >
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
              <option value={365}>Last 12 months</option>
            </select>
          ) : (
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} />
              <span>to</span>
              <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} />
              <button className="button button-dark" onClick={handleApplyCustomDates}>Apply</button>
            </div>
          )}
        </div>
      </div>

      {/* Foreground Observation Caveat Banner */}
      <div className="p2-callout" style={{ marginBottom: '16px', background: 'rgba(99, 102, 241, 0.08)', borderColor: 'rgba(99, 102, 241, 0.3)' }}>
        <Info size={18} color="#6366f1" style={{ flexShrink: 0, marginTop: '2px' }} />
        <div>
          <strong style={{ color: '#818cf8' }}>Measurement Methodology & Foreground Observation Boundary</strong>
          <p style={{ margin: 0, fontSize: '12px', lineHeight: '1.5', color: 'var(--text-muted)' }}>
            {analytics?.caveatText || 'Foreground time reflects active application and tab duration sampled locally on your device. It does not measure cognitive attention, deep focus quality, or intellectual output.'}
          </p>
        </div>
      </div>

      {!analytics ? (
        <p className="small-muted">Loading analytics engine…</p>
      ) : (
        <>
          {/* Summary Metric Cards with Period Comparison Deltas */}
          <div className="p2-analytics-grid">
            <div className="p2-metric">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Focus Time</span>
                {analytics.comparison?.hasPreviousData && analytics.comparison.focusSeconds.deltaPercentage !== null && (
                  <span style={{ fontSize: '11px', display: 'flex', alignItems: 'center', gap: '2px', color: analytics.comparison.focusSeconds.trendDirection === 'up' ? '#10b981' : (analytics.comparison.focusSeconds.trendDirection === 'down' ? '#f59e0b' : 'inherit') }}>
                    {analytics.comparison.focusSeconds.trendDirection === 'up' ? <ArrowUp size={12}/> : <ArrowDown size={12}/>}
                    {Math.abs(analytics.comparison.focusSeconds.deltaPercentage)}%
                  </span>
                )}
              </div>
              <strong>{minutes(Math.floor(analytics.focus.seconds / 60))}</strong>
              <small>{analytics.focus.sessions} sessions · {analytics.focus.completed} completed</small>
            </div>

            <div className="p2-metric">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Rest & Rhythm</span>
                <span style={{ fontSize: '11px', color: 'var(--muted)' }}>Ratio {analytics.restRhythm?.workRestRatio || '—'}</span>
              </div>
              <strong>{minutes(Math.floor(analytics.breaks.seconds / 60))}</strong>
              <small>{analytics.restRhythm?.shortBreaks ?? 0} short · {analytics.restRhythm?.longBreaks ?? 0} long breaks</small>
            </div>

            <div className="p2-metric">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Tasks Completed</span>
                {analytics.comparison?.hasPreviousData && analytics.comparison.tasksCompleted.deltaPercentage !== null && (
                  <span style={{ fontSize: '11px', display: 'flex', alignItems: 'center', gap: '2px', color: analytics.comparison.tasksCompleted.trendDirection === 'up' ? '#10b981' : '#f59e0b' }}>
                    {analytics.comparison.tasksCompleted.trendDirection === 'up' ? <ArrowUp size={12}/> : <ArrowDown size={12}/>}
                    {Math.abs(analytics.comparison.tasksCompleted.deltaPercentage)}%
                  </span>
                )}
              </div>
              <strong>{analytics.tasks.completed} / {analytics.tasks.total}</strong>
              <small>{analytics.estimateAccuracy?.accuracyPercentage ?? 0}% accurate estimates</small>
            </div>

            <div className="p2-metric">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Distraction Rate</span>
                <span style={{ fontSize: '11px', color: 'var(--muted)' }}>{analytics.distractionAnalysis?.distractionsPerHour ?? 0}/hr</span>
              </div>
              <strong>{analytics.distractionAnalysis?.totalDistractions ?? 0} events</strong>
              <small>{analytics.automation.completed}/{analytics.automation.total} automation runs</small>
            </div>
          </div>

          {/* Categorized Observed Time Distribution */}
          {analytics.categoryBreakdown && (
            <div style={{ margin: '20px 0 24px', padding: '16px', background: 'var(--cys-card-subtle, rgba(255,255,255,0.03))', borderRadius: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <strong>Observed Time by Category ({minutes(Math.floor(analytics.categoryBreakdown.totalObservedSeconds / 60))} total)</strong>
                <span style={{ fontSize: '12px', color: 'var(--muted)' }}>Zero-denominator safe</span>
              </div>

              {/* Progress bar */}
              <div style={{ display: 'flex', height: '10px', borderRadius: '5px', overflow: 'hidden', background: '#334155', margin: '8px 0' }}>
                <div style={{ width: `${analytics.categoryBreakdown.productivePercentage}%`, background: '#10b981' }} title={`Productive: ${analytics.categoryBreakdown.productivePercentage}%`} />
                <div style={{ width: `${analytics.categoryBreakdown.neutralPercentage}%`, background: '#6366f1' }} title={`Neutral: ${analytics.categoryBreakdown.neutralPercentage}%`} />
                <div style={{ width: `${analytics.categoryBreakdown.distractingPercentage}%`, background: '#ef4444' }} title={`Distracting: ${analytics.categoryBreakdown.distractingPercentage}%`} />
                <div style={{ width: `${analytics.categoryBreakdown.unclassifiedPercentage}%`, background: '#64748b' }} title={`Unclassified: ${analytics.categoryBreakdown.unclassifiedPercentage}%`} />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', fontSize: '12px', marginTop: '10px' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981' }} />
                  Productive: <strong>{analytics.categoryBreakdown.productivePercentage}%</strong> ({minutes(Math.floor(analytics.categoryBreakdown.productiveSeconds / 60))})
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#6366f1' }} />
                  Neutral: <strong>{analytics.categoryBreakdown.neutralPercentage}%</strong> ({minutes(Math.floor(analytics.categoryBreakdown.neutralSeconds / 60))})
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#ef4444' }} />
                  Distracting: <strong>{analytics.categoryBreakdown.distractingPercentage}%</strong> ({minutes(Math.floor(analytics.categoryBreakdown.distractingSeconds / 60))})
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#64748b' }} />
                  Unclassified: <strong>{analytics.categoryBreakdown.unclassifiedPercentage}%</strong> ({minutes(Math.floor(analytics.categoryBreakdown.unclassifiedSeconds / 60))})
                </span>
              </div>
            </div>
          )}

          {/* Task Estimate Accuracy Section */}
          <div style={{ marginTop: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <h4>Task Estimation Accuracy ({analytics.estimateAccuracy?.totalTasks ?? 0} tasks evaluated)</h4>
              <span className="small-muted">
                {analytics.estimateAccuracy?.accurateCount ?? 0} accurate (±15%) · {analytics.estimateAccuracy?.overestimatedCount ?? 0} over · {analytics.estimateAccuracy?.underestimatedCount ?? 0} under · {analytics.estimateAccuracy?.unestimatedCount ?? 0} unestimated
              </span>
            </div>

            {(!analytics.estimateAccuracy?.items || analytics.estimateAccuracy.items.length === 0) ? (
              <p className="small-muted">No task records with estimates or actual focus time in this period.</p>
            ) : (
              <div style={{ maxHeight: '240px', overflowY: 'auto', border: '1px solid var(--border, rgba(255,255,255,0.06))', borderRadius: '6px' }}>
                <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: 'var(--cys-card-subtle, rgba(255,255,255,0.04))', textAlign: 'left', borderBottom: '1px solid var(--border)' }}>
                      <th style={{ padding: '8px' }}>Task</th>
                      <th style={{ padding: '8px' }}>Project</th>
                      <th style={{ padding: '8px' }}>Estimated</th>
                      <th style={{ padding: '8px' }}>Actual Focus</th>
                      <th style={{ padding: '8px' }}>Variance</th>
                      <th style={{ padding: '8px' }}>Classification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.estimateAccuracy.items.slice(0, 30).map(t => (
                      <tr key={t.taskId} style={{ borderBottom: '1px solid var(--border, rgba(255,255,255,0.04))' }}>
                        <td style={{ padding: '8px' }}><strong>{t.title}</strong></td>
                        <td style={{ padding: '8px', color: 'var(--muted)' }}>{t.projectName || '—'}</td>
                        <td style={{ padding: '8px' }}>{t.estimatedMinutes !== null ? `${t.estimatedMinutes}m` : '—'}</td>
                        <td style={{ padding: '8px' }}>{t.actualMinutes}m</td>
                        <td style={{ padding: '8px' }}>{t.varianceMinutes !== null ? `${t.varianceMinutes > 0 ? `+${t.varianceMinutes}` : t.varianceMinutes}m` : '—'}</td>
                        <td style={{ padding: '8px' }}>
                          <span className={`p2-chip ${t.accuracyClass === 'accurate' ? 'ok' : (t.accuracyClass === 'underestimated' ? 'failed' : '')}`} style={{ fontSize: '10px' }}>
                            {t.accuracyClass.toUpperCase()}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Project Progress Trends & Focus Breakdown */}
          {analytics.projectTrends && analytics.projectTrends.length > 0 && (
            <div style={{ marginTop: '24px' }}>
              <h4>Project Outcomes & Focus Investment</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '12px', marginTop: '10px' }}>
                {analytics.projectTrends.map(p => (
                  <div key={p.id} style={{ padding: '12px', background: 'var(--cys-card-subtle, rgba(255,255,255,0.03))', borderRadius: '6px', borderLeft: `3px solid ${p.color || '#6366f1'}` }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{p.name}</strong>
                      <span className="p2-chip" style={{ fontSize: '10px' }}>{p.completionRate}%</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginTop: '6px', color: 'var(--muted)' }}>
                      <span>{p.completedTasks}/{p.totalTasks} completed</span>
                      <span>{p.focusMinutes} focus min</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Application and Website Usage Columns */}
          <div className="p2-report-columns" style={{ marginTop: '24px' }}>
            <div>
              <h4>Application usage</h4>
              {analytics.apps.length ? (
                analytics.apps.slice(0, 15).map(item => (
                  <div className="p2-usage-row" key={item.app_name}>
                    <span>{item.app_name} <small>{item.category}</small></span>
                    <b>{minutes(Math.floor(item.seconds / 60))}</b>
                  </div>
                ))
              ) : (
                <p className="small-muted">No application segments recorded.</p>
              )}
            </div>

            <div>
              <h4>Website usage</h4>
              {analytics.websites.length ? (
                analytics.websites.slice(0, 15).map(item => (
                  <div className="p2-usage-row" key={item.domain}>
                    <span>{item.domain} <small>{item.category}</small></span>
                    <b>{minutes(Math.floor(item.seconds / 60))}</b>
                  </div>
                ))
              ) : (
                <p className="small-muted">No browser events recorded.</p>
              )}
            </div>
          </div>

          {/* Workspace launch performance */}
          {analytics.workspacePerformance && analytics.workspacePerformance.length > 0 && (
            <div style={{ marginTop: '24px' }}>
              <h4>Workspace Preset Performance</h4>
              {analytics.workspacePerformance.map(item => (
                <div className="p2-usage-row" key={item.presetName}>
                  <span>{item.presetName} <small>{item.completedRuns}/{item.totalRuns} completed ({item.successRate}%)</small></span>
                  <b>{item.totalFocusMinutes} min focus</b>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>

    {/* DATA PORTABILITY & EXPORT */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">P2.24 · DATA PORTABILITY & EXPORTS</div>
          <h3>Export, import, and backup your workspace</h3>
        </div>
      </div>

      <p className="small-muted" style={{ marginBottom: '16px' }}>
        You own all your productivity data. Export filtered CSV spreadsheets, generate formal PDF summaries, or back up the underlying SQLite database with built-in integrity verification and staged restore safeguards.
      </p>

      {/* Export Controls */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', marginBottom: '20px' }}>
        <select value={csvDataset} onChange={e => setCsvDataset(e.target.value as typeof csvDataset)}>
          <option value="all">CSV: All sections combined</option>
          <option value="focus">CSV: Focus sessions list</option>
          <option value="tasks">CSV: Task estimates & accuracy</option>
          <option value="apps">CSV: Application usage</option>
          <option value="websites">CSV: Website usage</option>
          <option value="workspaces">CSV: Workspace performance</option>
        </select>

        <button
          className="button button-dark"
          disabled={busy}
          onClick={() => void act(() => window.cys.p2ExportAnalyticsCsv({ days, dataset: csvDataset }), `CSV report (${csvDataset}) exported.`)}
        >
          <Download size={14}/> Export CSV ({csvDataset})
        </button>

        <button
          className="button button-light"
          disabled={busy}
          onClick={() => void act(() => window.cys.p2ExportAnalyticsPdf({ days }), 'Professional PDF report exported.')}
        >
          <FileText size={14}/> Export PDF Report
        </button>

        <button
          className="button button-light"
          disabled={busy}
          onClick={() => void act(() => window.cys.p2ExportAllData(), 'All workspace data exported to JSON (OAuth secrets redacted).')}
          title="Export complete database records to versioned JSON package"
        >
          <Download size={14}/> Full JSON Export (Secrets redacted)
        </button>

        <button
          className="button button-ghost"
          disabled={busy}
          onClick={() => void handleSelectImportFile()}
          title="Inspect and preview a JSON export package before importing"
        >
          <Upload size={14}/> Inspect JSON to Import…
        </button>
      </div>

      {/* Data Import Preview Callout / Modal */}
      {importPreview && (
        <div style={{ margin: '16px 0', padding: '16px', background: 'var(--cys-card-subtle, rgba(255,255,255,0.04))', border: '1px solid var(--accent, #6366f1)', borderRadius: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <div>
              <strong>Data Import Preview & Conflict Analysis</strong>
              <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                Package version {importPreview.formatVersion} · Exported {shortDate(importPreview.exportedAt)}
              </div>
            </div>
            <button className="button button-ghost" onClick={() => setImportPreview(null)}><X size={14}/></button>
          </div>

          <div className="p2-analytics-grid" style={{ marginBottom: '14px' }}>
            <div className="p2-metric">
              <span>Total records</span>
              <strong>{importPreview.totalRecords}</strong>
              <small>{importPreview.tables.length} tables found</small>
            </div>
            <div className="p2-metric">
              <span>New records</span>
              <strong style={{ color: '#10b981' }}>+{importPreview.totalNew}</strong>
              <small>To insert</small>
            </div>
            <div className="p2-metric">
              <span>Updates</span>
              <strong style={{ color: '#6366f1' }}>{importPreview.totalUpdates}</strong>
              <small>Existing records to update</small>
            </div>
            <div className="p2-metric">
              <span>Conflicts</span>
              <strong style={{ color: importPreview.totalConflicts > 0 ? '#f59e0b' : 'inherit' }}>{importPreview.totalConflicts}</strong>
              <small>Divergent or unknown</small>
            </div>
          </div>

          {importPreview.warnings.length > 0 && (
            <div className="p2-callout" style={{ marginBottom: '12px', background: 'rgba(245, 158, 11, 0.1)', borderColor: '#f59e0b' }}>
              <AlertTriangle size={15} color="#f59e0b"/>
              <div>
                {importPreview.warnings.map((w, idx) => <p key={idx} style={{ margin: 0, fontSize: '12px' }}>{w}</p>)}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: '12px', alignItems: 'center', margin: '12px 0' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', cursor: 'pointer' }}>
              <input type="radio" name="importMode" checked={importMode === 'merge'} onChange={() => setImportMode('merge')}/>
              <span>Merge mode (Preserve local records and upsert incoming items)</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', cursor: 'pointer' }}>
              <input type="radio" name="importMode" checked={importMode === 'replace'} onChange={() => setImportMode('replace')}/>
              <span>Replace mode (Clean import)</span>
            </label>
          </div>

          <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
            <button
              className="button button-dark"
              disabled={busy}
              onClick={() => void handleExecuteImport()}
            >
              <Check size={14}/> Execute import (Automatic pre-import backup created)
            </button>
            <button className="button button-ghost" onClick={() => setImportPreview(null)}>Cancel</button>
          </div>
        </div>
      )}

      {/* SQLite Backup Manager & Staged Restore */}
      <div style={{ marginTop: '24px', borderTop: '1px solid var(--border, rgba(255,255,255,0.06))', paddingTop: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div>
            <h4 style={{ margin: 0 }}>SQLite Database Backups ({backups.length})</h4>
            <span className="small-muted">Automated WAL checkpoints, integrity checks, and staged atomic restore.</span>
          </div>
          <button
            className="button button-light"
            disabled={busy}
            onClick={() => void act(async () => { await window.cys.p2CreateDatabaseBackup(); await loadBackups(); }, 'SQLite database backup created.')}
          >
            <Database size={14}/> Create new backup
          </button>
        </div>

        {stagedRestoreInfo && (
          <div className="p2-callout" style={{ marginBottom: '16px', background: 'rgba(245, 158, 11, 0.1)', borderColor: '#f59e0b' }}>
            <AlertTriangle size={18} color="#f59e0b"/>
            <div>
              <strong style={{ color: '#d97706' }}>{stagedRestoreInfo.confirmed ? 'Restore Confirmed for Next Startup' : 'Review Restore Before Confirming'}</strong>
              <p style={{ margin: '2px 0 8px', fontSize: '12px' }}>
                {stagedRestoreInfo.message}
              </p>
              {stagedRestoreInfo.recordCounts && (
                <details style={{ margin: '6px 0 10px', fontSize: '12px' }}>
                  <summary style={{ cursor: 'pointer' }}>Preview {Object.values(stagedRestoreInfo.recordCounts).reduce((sum, count) => sum + count, 0).toLocaleString()} records across {Object.keys(stagedRestoreInfo.recordCounts).length} tables · migration v{stagedRestoreInfo.migrationVersion}</summary>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '3px 12px', maxHeight: '180px', overflowY: 'auto', marginTop: '8px' }}>
                    {Object.entries(stagedRestoreInfo.recordCounts).sort(([a], [b]) => a.localeCompare(b)).map(([table, count]) => (
                      <span key={table}>{table}: {count.toLocaleString()}</span>
                    ))}
                  </div>
                </details>
              )}
              {stagedRestoreInfo.requiresConfirmation && (
                <button className="button button-light" disabled={busy} onClick={() => void handleConfirmStagedRestore()} style={{ marginRight: '8px' }}>
                  <CheckCircle2 size={14}/> Confirm restore
                </button>
              )}
              <button className="button button-ghost" onClick={() => void handleCancelStagedRestore()}>
                {stagedRestoreInfo.confirmed ? 'Cancel scheduled restore' : 'Discard restore preview'}
              </button>
            </div>
          </div>
        )}

        {backups.length === 0 ? (
          <p className="small-muted">No database backups found in local backup store.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {backups.map(b => {
              const check = verificationResults[b.id];
              return (
                <div className="p2-row" key={b.id} style={{ padding: '8px 12px' }}>
                  <div className="p2-row-main">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <strong>{b.fileName}</strong>
                      <span className="p2-chip" style={{ fontSize: '11px' }}>{b.formattedSize}</span>
                      {check ? (
                        <span className={`p2-chip ${check.valid ? 'ok' : 'failed'}`} style={{ fontSize: '10px' }}>
                          {check.valid ? (check.checksumVerified ? 'Integrity + SHA-256 OK' : 'Integrity OK · no checksum') : check.integrity}
                        </span>
                      ) : (
                        b.isVerified && <span className="p2-chip ok" style={{ fontSize: '10px' }}>{b.hasChecksumManifest ? 'Integrity verified · SHA-256 manifest' : 'Integrity verified'}</span>
                      )}
                    </div>
                    <small>Created {shortDate(b.createdAt)} · SQLite schema v{b.schemaVersion}</small>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <button
                      className="button button-ghost"
                      disabled={busy}
                      onClick={() => void handleVerifyBackup(b.filePath, b.id)}
                      title="Verify SHA-256 checksum, SQLite integrity, and required table completeness"
                    >
                      <CheckCircle2 size={13}/> Verify
                    </button>

                    <button
                      className="button button-light"
                      disabled={busy}
                      onClick={() => void handleStageRestore(b.filePath)}
                      title="Migrate and preview this backup before you confirm restore"
                    >
                      <RefreshCw size={13}/> Stage restore
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  </>;
}

function CustomizeTab({state,busy,act,setError}:{state:P2State;busy:boolean;act:(fn:()=>Promise<unknown>,success?:string)=>Promise<boolean>;setError:(message:string)=>void}){
  // Profile Meta
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('Balanced Productivity');
  const [theme, setTheme] = useState<ThemeMode>('midnight');
  const [accentColor, setAccentColor] = useState('#6366f1');

  // Scout Companion
  const [scoutScale, setScoutScale] = useState(100);
  const [showScout, setShowScout] = useState(true);
  const [scoutAppearance, setScoutAppearance] = useState<ScoutAppearance>('classic');
  const [scoutAccessory, setScoutAccessory] = useState('none');
  const [scoutIdleAnimation, setScoutIdleAnimation] = useState<ScoutIdleAnimation>('gentle');
  const [scoutAnimationIntensity, setScoutAnimationIntensity] = useState<ScoutAnimationIntensity>('full');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [soundLibrary, setSoundLibrary] = useState<SoundLibraryChoice>('chime');
  const [focusVolume, setFocusVolume] = useState(80);
  const [breakVolume, setBreakVolume] = useState(80);
  const [distractionVolume, setDistractionVolume] = useState(80);
  const [milestoneVolume, setMilestoneVolume] = useState(90);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [voiceConsented, setVoiceConsented] = useState(false);

  // Notifications & Quiet Hours
  const [notificationStyle, setNotificationStyle] = useState<NotificationStyle>('banner');
  const [notificationFrequency, setNotificationFrequency] = useState<NotificationFrequency>('all');
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(false);
  const [quietHoursStart, setQuietHoursStart] = useState('22:00');
  const [quietHoursEnd, setQuietHoursEnd] = useState('08:00');
  const [osNotifications, setOsNotifications] = useState(true);
  const [sessionEvents, setSessionEvents] = useState(true);
  const [breakEvents, setBreakEvents] = useState(true);
  const [distractionAlerts, setDistractionAlerts] = useState(true);
  const [milestoneAlerts, setMilestoneAlerts] = useState(true);

  // Time Planning & Presets
  const [focusMinutes, setFocusMinutes] = useState(50);
  const [breakMinutes, setBreakMinutes] = useState(10);
  const [durationPresets, setDurationPresets] = useState<CustomDurationPreset[]>([
    { id: 'pomodoro', name: 'Pomodoro', focusMinutes: 25, breakMinutes: 5, isDefault: true },
    { id: 'deep-work', name: 'Deep Work', focusMinutes: 50, breakMinutes: 10, isDefault: true },
    { id: 'ultradian', name: 'Ultradian Sprint', focusMinutes: 90, breakMinutes: 20, isDefault: true },
    { id: 'quick', name: 'Quick Sprint', focusMinutes: 15, breakMinutes: 3, isDefault: true }
  ]);

  // Accessibility (P1 Integrated)
  const [textScale, setTextScale] = useState<TextScaleLevel>('standard');
  const [highContrast, setHighContrast] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [dashboardLayout, setDashboardLayout] = useState<DashboardLayoutItem[]>(state.dashboardLayout ?? DEFAULT_DASHBOARD_LAYOUT);
  const [savedRolePresetId, setSavedRolePresetId] = useState<string | null>(null);
  const [workspaceSuggestion, setWorkspaceSuggestion] = useState('');
  const [ritualSuggestions, setRitualSuggestions] = useState<string[]>([]);
  const [rolePresetId, setRolePresetId] = useState<RoleCustomizationPresetId>('student');
  const [rolePresetDetails, setRolePresetDetails] = useState<(typeof ROLE_CUSTOMIZATION_PRESETS)[number] | null>(null);
  const [roleUndoAvailable, setRoleUndoAvailable] = useState(false);
  useEffect(() => setRoleUndoAvailable(Boolean(state.customizationUndoAvailable)), [state.customizationUndoAvailable]);

  // Placement & Precedence Status
  const [placementStatus, setPlacementStatus] = useState<ScoutPlacementStatus | null>(null);
  const [effectiveResolution, setEffectiveResolution] = useState<EffectiveCustomizationResolution | null>(null);

  // Modals & Sub-dialogs
  const [previewModal, setPreviewModal] = useState<CustomizationPreview | null>(null);
  const [previewTargetId, setPreviewTargetId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [newPresetOpen, setNewPresetOpen] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [presetFocusInput, setPresetFocusInput] = useState(30);
  const [presetBreakInput, setPresetBreakInput] = useState(5);
  const [importJson, setImportJson] = useState('');
  const [importModalOpen, setImportModalOpen] = useState(false);

  const profiles = state.customizationProfiles as Row[];
  const activeProfile = state.activeCustomization;

  useEffect(() => {
    const profileLayout = activeProfile?.config.dashboardLayout;
    setDashboardLayout(Array.isArray(profileLayout) ? profileLayout as DashboardLayoutItem[] : state.dashboardLayout ?? DEFAULT_DASHBOARD_LAYOUT);
  }, [activeProfile?.id, state.dashboardLayout]);

  const refreshPlacementAndEffective = async () => {
    try {
      const placement = await window.cys.p2GetScoutPlacement();
      setPlacementStatus(placement);
    } catch {}
    try {
      const eff = await window.cys.p2GetEffectiveCustomization();
      setEffectiveResolution(eff);
    } catch {}
  };

  useEffect(() => {
    void refreshPlacementAndEffective();
  }, [state.activeCustomization]);

  const loadIntoEditor = (row: Row) => {
    setEditingId(String(row.id));
    setName(String(row.name));
    let cfg: Record<string, any> = {};
    try { cfg = JSON.parse(String(row.config_json ?? '{}')); } catch {}

    setTheme((cfg.theme as ThemeMode) || 'midnight');
    if (Array.isArray(cfg.dashboardLayout)) setDashboardLayout(cfg.dashboardLayout as DashboardLayoutItem[]);
    setSavedRolePresetId(typeof cfg.rolePresetId === 'string' ? cfg.rolePresetId : null);
    setWorkspaceSuggestion(typeof cfg.workspaceSuggestion === 'string' ? cfg.workspaceSuggestion : '');
    setRitualSuggestions(Array.isArray(cfg.ritualSuggestions) ? cfg.ritualSuggestions.map(String) : []);
    setAccentColor(cfg.accentColor || '#6366f1');
    setScoutScale(Number(cfg.scoutScale) || 100);
    setShowScout(cfg.showScout !== false);
    setScoutAppearance((cfg.scoutAppearance as ScoutAppearance) || 'classic');
    setScoutAccessory(cfg.scoutAccessory || 'none');
    setScoutIdleAnimation((cfg.scoutIdleAnimation as ScoutIdleAnimation) || 'gentle');
    setScoutAnimationIntensity((cfg.scoutAnimationIntensity as ScoutAnimationIntensity) || 'full');
    setSoundEnabled(cfg.soundEnabled !== false);
    setSoundLibrary((cfg.soundLibrary as SoundLibraryChoice) || 'chime');
    setFocusVolume(Number(cfg.focusVolume) ?? 80);
    setBreakVolume(Number(cfg.breakVolume) ?? 80);
    setDistractionVolume(Number(cfg.distractionVolume) ?? 80);
    setMilestoneVolume(Number(cfg.milestoneVolume) ?? 90);
    setVoiceEnabled(Boolean(cfg.voiceEnabled));
    setVoiceConsented(Boolean(cfg.voiceConsented));
    setNotificationStyle((cfg.notificationStyle as NotificationStyle) || 'banner');
    setNotificationFrequency((cfg.notificationFrequency as NotificationFrequency) || 'all');
    setQuietHoursEnabled(Boolean(cfg.quietHoursEnabled));
    setQuietHoursStart(cfg.quietHoursStart || '22:00');
    setQuietHoursEnd(cfg.quietHoursEnd || '08:00');
    setOsNotifications(cfg.osNotifications !== false);
    if (cfg.notificationCategories) {
      setSessionEvents(Boolean(cfg.notificationCategories.sessionEvents));
      setBreakEvents(Boolean(cfg.notificationCategories.breakEvents));
      setDistractionAlerts(Boolean(cfg.notificationCategories.distractionAlerts));
      setMilestoneAlerts(Boolean(cfg.notificationCategories.milestoneAlerts));
    }
    setFocusMinutes(Number(cfg.focusMinutes) || 50);
    setBreakMinutes(Number(cfg.breakMinutes) || 10);
    if (Array.isArray(cfg.durationPresets) && cfg.durationPresets.length > 0) {
      setDurationPresets(cfg.durationPresets);
    }
    setTextScale((cfg.textScale as TextScaleLevel) || 'standard');
    setHighContrast(Boolean(cfg.highContrast));
    setReducedMotion(Boolean(cfg.reducedMotion));
  };

  const handleSaveProfile = async () => {
    const input: P2CustomizationInput = {
      id: editingId ?? undefined,
      name,
      theme,
      accentColor,
      dashboardLayout,
      rolePresetId: savedRolePresetId,
      workspaceSuggestion: workspaceSuggestion || null,
      ritualSuggestions,
      scoutScale,
      showScout,
      scoutAppearance,
      scoutAccessory,
      scoutIdleAnimation,
      scoutAnimationIntensity: reducedMotion ? 'none' : scoutAnimationIntensity,
      soundEnabled,
      soundLibrary,
      focusVolume,
      breakVolume,
      distractionVolume,
      milestoneVolume,
      voiceEnabled: voiceConsented && voiceEnabled,
      voiceConsented,
      notificationStyle,
      notificationFrequency,
      quietHoursEnabled,
      quietHoursStart,
      quietHoursEnd,
      osNotifications,
      notificationCategories: {
        sessionEvents,
        breakEvents,
        distractionAlerts,
        milestoneAlerts
      },
      focusMinutes,
      breakMinutes,
      durationPresets,
      textScale,
      highContrast,
      reducedMotion
    };
    await act(async () => {
      await window.cys.p2SaveCustomization(input);
      setEditingId(null);
    }, 'Customization profile saved.');
  };

  const handlePreviewAndApply = async (id: string, profileName: string) => {
    try {
      const preview = await window.cys.p2PreviewCustomization(id);
      setPreviewModal(preview);
      setPreviewTargetId(id);
    } catch {
      await act(() => window.cys.p2ApplyCustomization(id), `Applied "${profileName}".`);
    }
  };

  const handlePreviewRolePreset = async () => {
    try {
      const result = await window.cys.p2PreviewRoleCustomizationPreset(rolePresetId);
      setRolePresetDetails(result.preset);
      setPreviewModal(result.preview);
      setPreviewTargetId(`role:${rolePresetId}`);
    } catch (e) {
      setRolePresetDetails(null);
      setError(e instanceof Error ? e.message : 'Could not preview this role preset.');
    }
  };

  const handleUndoRolePreset = async () => {
    await act(async () => {
      const restored = await window.cys.p2UndoCustomizationPreset();
      applyThemePreferences((restored?.config ?? {}) as Record<string, unknown>);
      setRoleUndoAvailable(false);
      await refreshPlacementAndEffective();
    }, 'Restored the previous active profile. Starter workspace and ritual were kept for review; no existing data was deleted.');
  };

  const persistDashboardLayout = async (next: DashboardLayoutItem[]) => {
    setDashboardLayout(next);
    await act(async () => {
      const saved = await window.cys.p2SaveDashboardLayout(next);
      setDashboardLayout(saved);
    }, 'Dashboard layout saved.');
  };

  const moveDashboardWidget = (id: DashboardWidgetId, offset: -1 | 1) => {
    const index = dashboardLayout.findIndex(item => item.id === id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= dashboardLayout.length) return;
    const next = [...dashboardLayout];
    [next[index], next[target]] = [next[target]!, next[index]!];
    void persistDashboardLayout(next);
  };

  const confirmApply = async () => {
    if (!previewTargetId) return;
    const id = previewTargetId;
    setPreviewModal(null);
    setPreviewTargetId(null);
    await act(async () => {
      const applied = id.startsWith('role:')
        ? await window.cys.p2ApplyRoleCustomizationPreset(id.slice('role:'.length))
        : await window.cys.p2ApplyCustomization(id);
      applyThemePreferences(applied.config as unknown as Record<string, unknown>);
      document.documentElement.dataset.cysReducedMotion = String(Boolean(applied.config.reducedMotion));
      setDashboardLayout(Array.isArray(applied.config.dashboardLayout) ? applied.config.dashboardLayout : DEFAULT_DASHBOARD_LAYOUT);
      if (id.startsWith('role:')) setRoleUndoAvailable(true);
      await refreshPlacementAndEffective();
    }, id.startsWith('role:') ? 'Role preset applied with a new path-free workspace and starter ritual. Previous workspace, ritual, task, and history data was preserved.' : 'Customization profile applied.');
  };

  const handleAddPreset = () => {
    if (!presetNameInput.trim()) return;
    const newPreset: CustomDurationPreset = {
      id: `preset-${Date.now()}`,
      name: presetNameInput.trim(),
      focusMinutes: presetFocusInput,
      breakMinutes: presetBreakInput,
      isDefault: false
    };
    setDurationPresets([...durationPresets, newPreset]);
    setNewPresetOpen(false);
    setPresetNameInput('');
  };

  const handleDeletePreset = (id: string) => {
    setDurationPresets(durationPresets.filter(p => p.id !== id));
  };

  const handleDuplicatePreset = (preset: CustomDurationPreset) => {
    const dup: CustomDurationPreset = {
      id: `preset-${Date.now()}`,
      name: `${preset.name} (Copy)`,
      focusMinutes: preset.focusMinutes,
      breakMinutes: preset.breakMinutes,
      isDefault: false
    };
    setDurationPresets([...durationPresets, dup]);
  };

  const handleResetScoutPosition = async () => {
    await act(async () => {
      await window.cys.p2SaveScoutPosition({ x: 100, y: 100, relativeX: 0.85, relativeY: 0.85 });
      await refreshPlacementAndEffective();
    }, 'Scout position reset to safe default.');
  };

  const resetAppearanceSection = () => { setTheme('system'); setAccentColor('#D6A84B'); };
  const resetScoutSection = () => { setScoutScale(100); setShowScout(true); setScoutAppearance('classic'); setScoutAccessory('none'); setScoutIdleAnimation('gentle'); setScoutAnimationIntensity('full'); };
  const resetSoundSection = () => { setSoundEnabled(true); setSoundLibrary('chime'); setFocusVolume(80); setBreakVolume(80); setDistractionVolume(80); setMilestoneVolume(90); setVoiceEnabled(false); setVoiceConsented(false); };
  const resetDurationSection = () => {
    setFocusMinutes(50); setBreakMinutes(10);
    setDurationPresets([
      { id: 'pomodoro', name: 'Pomodoro', focusMinutes: 25, breakMinutes: 5, isDefault: true },
      { id: 'deep-work', name: 'Deep Work', focusMinutes: 50, breakMinutes: 10, isDefault: true },
      { id: 'ultradian', name: 'Ultradian Sprint', focusMinutes: 90, breakMinutes: 20, isDefault: true },
      { id: 'quick', name: 'Quick Sprint', focusMinutes: 15, breakMinutes: 3, isDefault: true }
    ]);
  };
  const resetNotificationSection = () => { setNotificationStyle('banner'); setNotificationFrequency('all'); setQuietHoursEnabled(false); setQuietHoursStart('22:00'); setQuietHoursEnd('08:00'); setOsNotifications(true); setSessionEvents(true); setBreakEvents(true); setDistractionAlerts(true); setMilestoneAlerts(true); };
  const resetAccessibilitySection = () => { setTextScale('standard'); setHighContrast(false); setReducedMotion(false); };

  const handleExportProfile = async (id?: string) => {
    await act(async () => {
      await window.cys.p2ExportCustomization(id);
    }, 'Profile exported successfully.');
  };

  const handleImportProfile = async () => {
    if (importJson.trim()) {
      await act(async () => {
        await window.cys.p2ImportCustomization(importJson.trim());
        setImportModalOpen(false);
        setImportJson('');
      }, 'Profile imported successfully.');
    } else {
      await act(async () => {
        await window.cys.p2ImportCustomization();
      }, 'Profile imported successfully.');
    }
  };

  const ACCENT_PRESETS = ['#6366f1', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];

  return <>
    {/* ACTIVE PROFILE & PRECEDENCE BANNER */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">P2.25 · CUSTOMIZATION & PERSONALIZATION</div>
          <h3>Active Environment & Precedence</h3>
        </div>
      </div>

      <div className="p2-summary-grid" style={{ marginBottom: '16px' }}>
        <div className="p2-summary">
          <span>Active Profile</span>
          <strong>{activeProfile?.name || 'Default Preferences'}</strong>
          <small>Precedence: {effectiveResolution?.source === 'workspace' ? 'Workspace Override' : (effectiveResolution?.source === 'profile' ? 'Active Profile' : 'Global Default')}</small>
        </div>
        <div className="p2-summary">
          <span>Current Theme</span>
          <strong>{effectiveResolution?.effective.theme?.toUpperCase() || 'MIDNIGHT'}</strong>
          <small>Accent: {effectiveResolution?.effective.accentColor || '#6366f1'}</small>
        </div>
        <div className="p2-summary">
          <span>Scout Scale</span>
          <strong>{effectiveResolution?.effective.scoutScale || 100}%</strong>
          <small>{effectiveResolution?.effective.showScout ? 'Visible on Desktop' : 'Hidden'}</small>
        </div>
        <div className="p2-summary">
          <span>Default Rhythm</span>
          <strong>{effectiveResolution?.effective.focusMinutes || 50}m / {effectiveResolution?.effective.breakMinutes || 10}m</strong>
          <small>{effectiveResolution?.effective.soundEnabled ? 'Audio Chimes ON' : 'Audio Muted'}</small>
        </div>
      </div>

      {effectiveResolution && effectiveResolution.unsupportedOptions.length > 0 && (
        <div className="p2-callout" style={{ marginBottom: '16px', background: 'rgba(245, 158, 11, 0.1)', borderColor: '#f59e0b' }}>
          <AlertTriangle size={16} color="#f59e0b"/>
          <div>
            <strong style={{ color: '#d97706' }}>Platform / Display Notice</strong>
            {effectiveResolution.unsupportedOptions.map((opt, idx) => (
              <p key={idx} style={{ margin: '2px 0', fontSize: '12px' }}>{opt}</p>
            ))}
          </div>
        </div>
      )}

      <div className="p2-callout" style={{ background: 'var(--cys-card-subtle, rgba(255,255,255,0.02))' }}>
        <Info size={16} color="var(--accent, #6366f1)"/>
        <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
          <strong>Deterministic Resolution Hierarchy:</strong> Active Workspace Override (highest) &gt; Active Personalization Profile &gt; Global Defaults / User Profile. Changes persist safely across restarts.
        </div>
      </div>
    </section>

    <section className="panel p2-panel">
      <div className="panel-heading">
        <div><div className="eyebrow">ROLE STARTERS</div><h3>Start from a role preset</h3></div>
        {roleUndoAvailable && <button className="button button-light" disabled={busy} onClick={() => void handleUndoRolePreset()}>Undo last preset</button>}
      </div>
      <div className="p2-form-grid">
        <label className="wide">Choose a starting point
          <select value={rolePresetId} onChange={event => { setRolePresetId(event.target.value as RoleCustomizationPresetId); setRolePresetDetails(null); }}>
            {ROLE_CUSTOMIZATION_PRESETS.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
          </select>
        </label>
        {(() => {
          const preset = ROLE_CUSTOMIZATION_PRESETS.find(item => item.id === rolePresetId)!;
          return <div className="wide p2-callout role-preset-preview">
            <div><strong>{preset.description}</strong><p>Defaults: {preset.focusMinutes} min focus / {preset.breakMinutes} min break · Scout: {preset.scoutAppearance} · {preset.customDurations.map(item => `${item.name} ${item.focusMinutes}/${item.breakMinutes}`).join(' · ')}</p>
              <p><strong>Workspace starter:</strong> {preset.workspaceSuggestion}</p>
              <p><strong>Ritual steps:</strong> {preset.ritualSuggestions.join(' · ')}</p>
              <small>Applying creates or reuses one path-free workspace and one work ritual for this role. App and project paths stay blank for you to choose. Reapplying preserves your edits; undo restores the previous active settings and keeps the starter records for review.</small>
            </div>
          </div>;
        })()}
        <div className="wide"><button className="button button-dark" disabled={busy} onClick={() => void handlePreviewRolePreset()}><Eye size={14}/> Preview role preset</button></div>
      </div>
    </section>

    <section className="panel p2-panel">
      <div className="panel-heading"><div><div className="eyebrow">DASHBOARD LAYOUT</div><h3>Choose what appears on Overview</h3></div><button className="button button-light" disabled={busy} onClick={() => void persistDashboardLayout(DEFAULT_DASHBOARD_LAYOUT.map(item => ({ ...item })))}>Reset dashboard layout</button></div>
      <p className="small-muted">Move cards to reorder them and hide cards you do not use. At least one card stays visible.</p>
      <div className="dashboard-layout-editor" role="list" aria-label="Overview dashboard cards">
        {dashboardLayout.map((item, index) => <div className="dashboard-layout-row" role="listitem" key={item.id}>
          <label><input type="checkbox" checked={item.visible} disabled={item.visible && dashboardLayout.filter(entry => entry.visible).length === 1} onChange={event => void persistDashboardLayout(dashboardLayout.map(entry => entry.id === item.id ? { ...entry, visible: event.target.checked } : entry))}/>{item.id === 'intentions' ? 'Intentions and open tasks' : item.id === 'stats' ? 'Today summary cards' : item.id === 'scout' ? 'Scout companion' : item.id === 'focus' ? 'Focus card' : item.id === 'activity' ? 'Recent activity' : 'Milestones'}</label>
          <div><button className="button button-ghost" aria-label={`Move ${item.id} up`} disabled={busy || index === 0} onClick={() => moveDashboardWidget(item.id, -1)}><ArrowUp size={14}/></button><button className="button button-ghost" aria-label={`Move ${item.id} down`} disabled={busy || index === dashboardLayout.length - 1} onClick={() => moveDashboardWidget(item.id, 1)}><ArrowDown size={14}/></button></div>
        </div>)}
      </div>
    </section>

    {/* CUSTOMIZATION EDITOR FORM */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">{editingId ? 'EDITING SAVED PROFILE' : 'PERSONALIZATION STUDIO'}</div>
          <h3>{editingId ? `Editing "${name}"` : 'Configure your workspace and companion'}</h3>
        </div>
        {editingId && (
          <button className="button button-light" onClick={() => { setEditingId(null); setName('Balanced Productivity'); }}>
            Cancel edit
          </button>
        )}
      </div>

      <div className="p2-form-grid">
        <label className="wide">Profile name
          <input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="e.g. Deep Coding, Evening Chill, Minimalist"/>
        </label>

        {/* ENVIRONMENT & THEMES */}
        <div className="wide" style={{ marginTop: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}><Palette size={16}/> Environment & Visual Theme</h4>
            <button className="button button-ghost" onClick={resetAppearanceSection}>Reset appearance</button>
          </div>
        </div>

        <label>Theme
          <select value={theme} onChange={e => setTheme(e.target.value as ThemeMode)}>
            <option value="system">Match Windows appearance</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
            <option value="high-contrast">High contrast</option>
            <option value="midnight">Midnight Obsidian (legacy palette)</option>
            <option value="warm">Warm Terracotta</option>
            <option value="forest">Emerald Forest</option>
            <option value="lavender">Deep Lavender</option>
            <option value="nord">Nord Frost</option>
          </select>
        </label>

        <label>Accent color override
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
            {ACCENT_PRESETS.map(hex => (
              <button
                key={hex}
                type="button"
                style={{
                  width: '24px', height: '24px', borderRadius: '50%',
                  backgroundColor: hex, border: accentColor === hex ? '2px solid white' : '1px solid rgba(255,255,255,0.2)',
                  cursor: 'pointer', padding: 0
                }}
                aria-label={`Use ${hex} accent with ${getAccentForeground(hex) === '#000000' ? 'black' : 'white'} text`}
                aria-pressed={accentColor.toLowerCase() === hex.toLowerCase()}
                onClick={() => setAccentColor(hex)}
              />
            ))}
            <input
              type="color"
              value={accentColor}
              onChange={e => setAccentColor(e.target.value)}
              style={{ width: '32px', height: '26px', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
            />
            <span style={{ fontSize: '11px', color: 'var(--muted)', fontFamily: 'monospace' }}>{accentColor} · text {getAccentForeground(accentColor).toUpperCase()}</span>
          </div>
        </label>

        {/* SCOUT COMPANION CUSTOMIZATION */}
        <div className="wide" style={{ marginTop: '16px', borderTop: '1px solid var(--border, rgba(255,255,255,0.06))', paddingTop: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}><User size={16}/> Scout Companion Settings</h4>
            <button className="button button-ghost" onClick={resetScoutSection}>Reset Scout</button>
          </div>
        </div>

        <label>Character appearance
          <select value={scoutAppearance} onChange={e => setScoutAppearance(e.target.value as ScoutAppearance)}>
            <option value="classic">Classic Scout</option>
            <option value="fox">Swift Fox</option>
            <option value="owl">Scholar Owl</option>
            <option value="robot">Cosmo Robot</option>
          </select>
        </label>

        <label>Unlocked accessories (from Basecamp)
          <select value={scoutAccessory} onChange={e => setScoutAccessory(e.target.value)}>
            <option value="none">None</option>
            <option value="glasses">Study Glasses</option>
            <option value="scarf">Winter Scarf</option>
            <option value="backpack">Adventurer Backpack</option>
            <option value="hat">Explorer Hat</option>
          </select>
        </label>

        <label>Scout scale · {scoutScale}%
          <input type="range" min={70} max={160} step={5} value={scoutScale} onChange={e => setScoutScale(Number(e.target.value))}/>
        </label>

        <label>Idle animation style
          <select value={scoutIdleAnimation} onChange={e => setScoutIdleAnimation(e.target.value as ScoutIdleAnimation)}>
            <option value="gentle">Gentle breathing</option>
            <option value="playful">Playful bounce</option>
            <option value="minimal">Minimal pulse</option>
            <option value="off">Static / Off</option>
          </select>
        </label>

        <label>Animation intensity
          <select
            value={reducedMotion ? 'none' : scoutAnimationIntensity}
            disabled={reducedMotion}
            onChange={e => setScoutAnimationIntensity(e.target.value as ScoutAnimationIntensity)}
          >
            <option value="full">Full dynamics</option>
            <option value="gentle">Subtle motion</option>
            <option value="none">No animations (clamped by reduced motion)</option>
          </select>
          {reducedMotion && <small className="small-muted">Clamped to none because Reduced Motion is active.</small>}
        </label>

        {/* Audio & Voice */}
        <div className="wide" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 style={{ margin: '8px 0' }}>Sound and voice</h4><button className="button button-ghost" onClick={resetSoundSection}>Reset sound</button>
        </div>
        <label>Sound library
          <select value={soundLibrary} onChange={e => setSoundLibrary(e.target.value as SoundLibraryChoice)}>
            <option value="chime">Crystal Chime</option>
            <option value="wooden">Warm Marimba</option>
            <option value="subtle">Subtle Click</option>
            <option value="digital">Digital Synth</option>
            <option value="mute">Mute</option>
          </select>
        </label>

        <div className="wide p2-form-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
          <label>Focus volume · {focusVolume}%
            <input type="range" min={0} max={100} value={focusVolume} onChange={e => setFocusVolume(Number(e.target.value))}/>
          </label>
          <label>Break volume · {breakVolume}%
            <input type="range" min={0} max={100} value={breakVolume} onChange={e => setBreakVolume(Number(e.target.value))}/>
          </label>
          <label>Distraction alert · {distractionVolume}%
            <input type="range" min={0} max={100} value={distractionVolume} onChange={e => setDistractionVolume(Number(e.target.value))}/>
          </label>
          <label>Milestones · {milestoneVolume}%
            <input type="range" min={0} max={100} value={milestoneVolume} onChange={e => setMilestoneVolume(Number(e.target.value))}/>
          </label>
        </div>

        {/* Voice Consent Guardrail */}
        <div className="wide p2-callout" style={{ background: 'var(--cys-card-subtle, rgba(255,255,255,0.02))' }}>
          <Mic size={16}/>
          <div>
            <strong>Spoken Companion Feedback (Voice)</strong>
            <p style={{ margin: '4px 0 8px', fontSize: '12px', color: 'var(--muted)' }}>
              Spoken feedback uses the local OS speech engine. CaughtYouSlacking never sends voice prompts to external cloud endpoints.
            </p>
            <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', cursor: 'pointer' }}>
                <input type="checkbox" checked={voiceConsented} onChange={e => { setVoiceConsented(e.target.checked); if (!e.target.checked) setVoiceEnabled(false); }}/>
                <span>I explicitly consent to local voice speech synthesis</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', cursor: voiceConsented ? 'pointer' : 'not-allowed', opacity: voiceConsented ? 1 : 0.6 }}>
                <input type="checkbox" disabled={!voiceConsented} checked={voiceEnabled} onChange={e => setVoiceEnabled(e.target.checked)}/>
                <span>Enable spoken voice cues</span>
              </label>
            </div>
          </div>
        </div>

        {/* Multi-monitor & placement status */}
        {placementStatus && (
          <div className="wide p2-callout" style={{ background: 'var(--cys-card-subtle, rgba(255,255,255,0.03))' }}>
            <Monitor size={16}/>
            <div style={{ width: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Multi-Monitor Placement & Clamping</strong>
                <button className="button button-light" style={{ fontSize: '11px', padding: '3px 8px' }} onClick={() => void handleResetScoutPosition()}>
                  Reset Scout to primary center
                </button>
              </div>
              <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--muted)' }}>
                Current position: ({placementStatus.position?.x ?? 0}, {placementStatus.position?.y ?? 0}) · Display ID: {placementStatus.position?.displayId ?? 'Primary'} · {placementStatus.displays.length} monitor(s) detected.
              </p>
              {placementStatus.clamped && (
                <small style={{ color: '#f59e0b', display: 'block', marginTop: '2px' }}>
                  Notice: Scout was safely clamped within active display bounds after a screen configuration change.
                </small>
              )}
            </div>
          </div>
        )}

        {/* DURATION PRESETS & PLANNING */}
        <div className="wide" style={{ marginTop: '16px', borderTop: '1px solid var(--border, rgba(255,255,255,0.06))', paddingTop: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
              <Clock size={16}/> Focus & Break Duration Presets
            </h4>
            <div style={{ display: 'flex', gap: '6px' }}><button className="button button-ghost" onClick={resetDurationSection}>Reset durations</button><button className="button button-ghost" style={{ fontSize: '12px' }} onClick={() => setNewPresetOpen(true)}><Plus size={13}/> Add custom preset</button></div>
          </div>
        </div>

        <label>Focus duration · {focusMinutes} min
          <input type="range" min={5} max={240} step={5} value={focusMinutes} onChange={e => setFocusMinutes(Number(e.target.value))}/>
        </label>

        <label>Break duration · {breakMinutes} min
          <input type="range" min={1} max={90} step={1} value={breakMinutes} onChange={e => setBreakMinutes(Number(e.target.value))}/>
        </label>

        <div className="wide" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '8px', marginTop: '4px' }}>
          {durationPresets.map(preset => (
            <div
              key={preset.id}
              style={{
                padding: '10px',
                background: (focusMinutes === preset.focusMinutes && breakMinutes === preset.breakMinutes) ? 'rgba(99, 102, 241, 0.15)' : 'var(--cys-card-subtle, rgba(255,255,255,0.02))',
                border: (focusMinutes === preset.focusMinutes && breakMinutes === preset.breakMinutes) ? '1px solid var(--accent, #6366f1)' : '1px solid var(--border, rgba(255,255,255,0.06))',
                borderRadius: '6px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '13px' }}>{preset.name}</strong>
                <span className="p2-chip" style={{ fontSize: '10px' }}>{preset.focusMinutes}m / {preset.breakMinutes}m</span>
              </div>
              <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
                <button className="button button-light" style={{ fontSize: '11px', padding: '2px 8px' }} onClick={() => { setFocusMinutes(preset.focusMinutes); setBreakMinutes(preset.breakMinutes); }}>
                  Apply
                </button>
                <button className="button button-ghost" style={{ fontSize: '11px', padding: '2px 6px' }} title="Duplicate preset" onClick={() => handleDuplicatePreset(preset)}>
                  <Copy size={12}/>
                </button>
                {!preset.isDefault && (
                  <button className="remove-rule" style={{ padding: '2px 6px' }} title="Delete custom preset" onClick={() => handleDeletePreset(preset.id)}>
                    <Trash2 size={12}/>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* NOTIFICATIONS & QUIET HOURS */}
        <div className="wide" style={{ marginTop: '16px', borderTop: '1px solid var(--border, rgba(255,255,255,0.06))', paddingTop: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}><Shield size={16}/> Notification Styles & Quiet Hours</h4><button className="button button-ghost" onClick={resetNotificationSection}>Reset notifications</button></div>
        </div>

        <label>Notification style
          <select value={notificationStyle} onChange={e => setNotificationStyle(e.target.value as NotificationStyle)}>
            <option value="banner">Desktop banner toast</option>
            <option value="in-app">In-app message</option>
            <option value="companion-only">Scout companion reaction only</option>
            <option value="silent">Silent log only</option>
          </select>
        </label>

        <label>Notification frequency
          <select value={notificationFrequency} onChange={e => setNotificationFrequency(e.target.value as NotificationFrequency)}>
            <option value="all">All notifications</option>
            <option value="batched">Batched summaries</option>
            <option value="essential">Essential only</option>
            <option value="none">None (Strict silence)</option>
          </select>
        </label>

        <div className="wide" style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center', margin: '4px 0' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', cursor: 'pointer' }}>
            <input type="checkbox" checked={quietHoursEnabled} onChange={e => setQuietHoursEnabled(e.target.checked)}/>
            <span>Enable Quiet Hours</span>
          </label>
          {quietHoursEnabled && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
              <span>From:</span>
              <input type="time" value={quietHoursStart} onChange={e => setQuietHoursStart(e.target.value)} style={{ padding: '2px 6px' }}/>
              <span>To:</span>
              <input type="time" value={quietHoursEnd} onChange={e => setQuietHoursEnd(e.target.value)} style={{ padding: '2px 6px' }}/>
            </div>
          )}
        </div>

        <div className="wide p2-toggle-list">
          <label><input type="checkbox" checked={sessionEvents} onChange={e => setSessionEvents(e.target.checked)}/> Session start & end cues</label>
          <label><input type="checkbox" checked={breakEvents} onChange={e => setBreakEvents(e.target.checked)}/> Break interval reminders</label>
          <label><input type="checkbox" checked={distractionAlerts} onChange={e => setDistractionAlerts(e.target.checked)}/> Gentle slacking warnings</label>
          <label><input type="checkbox" checked={milestoneAlerts} onChange={e => setMilestoneAlerts(e.target.checked)}/> Milestone celebrations</label>
          <label><input type="checkbox" checked={osNotifications} onChange={e => setOsNotifications(e.target.checked)}/> OS native notifications</label>
        </div>

        {/* ACCESSIBILITY (P1 INTEGRATED) */}
        <div className="wide" style={{ marginTop: '16px', borderTop: '1px solid var(--border, rgba(255,255,255,0.06))', paddingTop: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}><Eye size={16}/> Global Accessibility Integration</h4><button className="button button-ghost" onClick={resetAccessibilitySection}>Reset accessibility</button></div>
        </div>

        <label>Text scaling
          <select value={textScale} onChange={e => setTextScale(e.target.value as TextScaleLevel)}>
            <option value="compact">Compact (85%)</option>
            <option value="standard">Standard (100%)</option>
            <option value="large">Large (115%)</option>
            <option value="extra-large">Extra Large (130%)</option>
          </select>
        </label>

        <div className="wide p2-toggle-list">
          <label><input type="checkbox" checked={showScout} onChange={e => setShowScout(e.target.checked)}/> Show Scout desktop companion</label>
          <label><input type="checkbox" checked={soundEnabled} onChange={e => setSoundEnabled(e.target.checked)}/> Master sound enabled</label>
          <label><input type="checkbox" checked={highContrast} onChange={e => setHighContrast(e.target.checked)}/> High contrast mode</label>
          <label><input type="checkbox" checked={reducedMotion} onChange={e => setReducedMotion(e.target.checked)}/> Reduced motion (suppresses bouncy animations)</label>
        </div>

        <p className="wide small-muted">Section resets edit this profile draft. Save the profile to persist and apply those changes.</p>
        <div className="wide p2-form-actions" style={{ marginTop: '16px' }}>
          <button className="button button-dark" disabled={busy || !name.trim()} onClick={() => void handleSaveProfile()}>
            <Save size={15}/> {editingId ? 'Save changes to profile' : 'Save as new profile'}
          </button>
          {editingId && (
            <button className="button button-light" onClick={() => { setEditingId(null); setName('Balanced Productivity'); }}>
              Cancel
            </button>
          )}
        </div>
      </div>
    </section>

    {/* PROFILES LIBRARY & IMPORT / EXPORT */}
    <section className="panel p2-panel">
      <div className="panel-heading">
        <div>
          <div className="eyebrow">SAVED PROFILES ({profiles.length})</div>
          <h3>Your Personalization Profiles</h3>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button className="button button-light" disabled={busy} onClick={() => void handleExportProfile()} title="Export active configuration to versioned JSON">
            <Download size={13}/> Export active
          </button>
          <button className="button button-ghost" disabled={busy} onClick={() => setImportModalOpen(true)} title="Import a profile from JSON">
            <Upload size={13}/> Import profile…
          </button>
        </div>
      </div>

      {profiles.length === 0 ? (
        <p className="small-muted">No customization profiles saved yet. Use the studio above to create your first setup.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {profiles.map(row => {
            const id = String(row.id);
            const rowName = String(row.name);
            const isActive = activeProfile?.id === id;
            let cfg: Record<string, any> = {};
            try { cfg = JSON.parse(String(row.config_json ?? '{}')); } catch {}

            return (
              <div className="p2-row" key={id}>
                <div className="p2-row-main">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <strong>{rowName}</strong>
                    {isActive && <span className="p2-chip ok" style={{ fontSize: '10px' }}>Active Profile</span>}
                    <span className="p2-chip" style={{ fontSize: '10px' }}>{String(cfg.theme || 'midnight').toUpperCase()}</span>
                    <span className="p2-chip" style={{ fontSize: '10px' }}>{cfg.focusMinutes || 50}m / {cfg.breakMinutes || 10}m</span>
                  </div>
                  <small>Updated {shortDate(row.updated_at)} · Scale: {cfg.scoutScale || 100}% · Sound: {cfg.soundEnabled ? 'On' : 'Off'} · Scout: {cfg.showScout ? 'Shown' : 'Hidden'}</small>
                </div>

                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <button className="button button-light" onClick={() => loadIntoEditor(row)}>
                    Load into editor
                  </button>
                  <button className="button button-dark" disabled={busy} onClick={() => void handlePreviewAndApply(id, rowName)}>
                    <Eye size={13}/> Preview & Apply
                  </button>
                  <button className="button button-ghost" disabled={busy} title="Duplicate profile" onClick={() => void act(() => window.cys.p2DuplicateCustomization(id), `Duplicated "${rowName}".`)}>
                    <Copy size={13}/>
                  </button>
                  <button className="button button-ghost" disabled={busy} title="Rename profile" onClick={() => { setRenamingId(id); setRenameInput(rowName); }}>
                    <Edit3 size={13}/>
                  </button>
                  <button className="button button-ghost" disabled={busy} title="Export profile to JSON" onClick={() => void handleExportProfile(id)}>
                    <Download size={13}/>
                  </button>
                  <button className="remove-rule" disabled={busy} title="Delete profile" onClick={() => void act(() => window.cys.p2DeleteCustomization(id), `Deleted "${rowName}".`)}>
                    <Trash2 size={13}/>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>

    {/* PREVIEW DIFF MODAL */}
    {previewModal && (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}>
        <div style={{ background: 'var(--cys-card-bg, #18181b)', border: '1px solid var(--accent, #6366f1)', borderRadius: '10px', maxWidth: '640px', width: '100%', maxHeight: '90vh', overflowY: 'auto', padding: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div>
              <h3 style={{ margin: 0 }}>Preview Profile Changes</h3>
              <span className="small-muted">Comparing current settings with "{previewModal.targetProfileName}"</span>
            </div>
            <button className="button button-ghost" onClick={() => { setPreviewModal(null); setPreviewTargetId(null); }}><X size={16}/></button>
          </div>

          <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
            <span className="p2-chip ok">{previewModal.summary.totalChanges} setting(s) changing</span>
            {previewModal.hasUnsupportedOptions && <span className="p2-chip failed">Contains platform/display notes</span>}
          </div>

          {previewModal.diffs.length === 0 ? (
            <p className="small-muted">The target profile matches your current effective settings exactly. No properties will change.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '20px' }}>
              {previewModal.diffs.map(d => (
                <div key={d.key} style={{ padding: '8px 12px', background: 'rgba(255,255,255,0.03)', borderRadius: '6px', borderLeft: '3px solid var(--accent, #6366f1)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '13px' }}>{d.label}</strong>
                    <span className="p2-chip" style={{ fontSize: '10px' }}>{d.category}</span>
                  </div>
                  <div style={{ display: 'flex', gap: '12px', fontSize: '12px', marginTop: '4px' }}>
                    <span style={{ color: '#ef4444' }}>Current: {String(d.currentValue)}</span>
                    <span style={{ color: 'var(--muted)' }}>&rarr;</span>
                    <span style={{ color: '#10b981', fontWeight: 600 }}>Target: {String(d.targetValue)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {previewModal.unsupportedReasons.length > 0 && (
            <div className="p2-callout" style={{ marginBottom: '16px', background: 'rgba(245, 158, 11, 0.1)', borderColor: '#f59e0b' }}>
              <AlertTriangle size={15} color="#f59e0b"/>
              <div>
                <strong style={{ color: '#d97706' }}>Unsupported on Current Display / Platform:</strong>
                {previewModal.unsupportedReasons.map((r, i) => <p key={i} style={{ margin: 0, fontSize: '12px' }}>{r}</p>)}
              </div>
            </div>
          )}
          {previewTargetId?.startsWith('role:') && <div className="p2-callout" style={{ marginBottom: 16 }}><strong>Starter records:</strong> Applying adds or reuses one workspace and one ritual. The workspace contains no executable or project paths. No existing records are changed or deleted; undo changes the active settings only.</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button className="button button-ghost" onClick={() => { setPreviewModal(null); setPreviewTargetId(null); }}>
              Cancel
            </button>
            <button className="button button-dark" disabled={busy} onClick={() => void confirmApply()}>
              <Check size={14}/> Confirm & Apply Profile
            </button>
          </div>
        </div>
      </div>
    )}

    {/* RENAME MODAL */}
    {renamingId && (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}>
        <div style={{ background: 'var(--cys-card-bg, #18181b)', border: '1px solid var(--border, rgba(255,255,255,0.1))', borderRadius: '8px', maxWidth: '400px', width: '100%', padding: '20px' }}>
          <h4 style={{ margin: '0 0 12px' }}>Rename Profile</h4>
          <input value={renameInput} onChange={e => setRenameInput(e.target.value)} maxLength={80} style={{ width: '100%', marginBottom: '16px' }}/>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button className="button button-ghost" onClick={() => setRenamingId(null)}>Cancel</button>
            <button
              className="button button-dark"
              disabled={busy || !renameInput.trim()}
              onClick={() => void act(async () => {
                await window.cys.p2RenameCustomization(renamingId, renameInput.trim());
                setRenamingId(null);
              }, 'Profile renamed.')}
            >
              Rename
            </button>
          </div>
        </div>
      </div>
    )}

    {/* ADD PRESET MODAL */}
    {newPresetOpen && (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}>
        <div style={{ background: 'var(--cys-card-bg, #18181b)', border: '1px solid var(--border, rgba(255,255,255,0.1))', borderRadius: '8px', maxWidth: '420px', width: '100%', padding: '20px' }}>
          <h4 style={{ margin: '0 0 12px' }}>Create Duration Preset</h4>
          <label style={{ display: 'block', marginBottom: '10px' }}>Preset name
            <input value={presetNameInput} onChange={e => setPresetNameInput(e.target.value)} maxLength={50} placeholder="e.g. Sprint, Thesis Focus"/>
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '16px' }}>
            <label>Focus (min)
              <input type="number" min={5} max={240} value={presetFocusInput} onChange={e => setPresetFocusInput(Number(e.target.value))}/>
            </label>
            <label>Break (min)
              <input type="number" min={1} max={90} value={presetBreakInput} onChange={e => setPresetBreakInput(Number(e.target.value))}/>
            </label>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button className="button button-ghost" onClick={() => setNewPresetOpen(false)}>Cancel</button>
            <button className="button button-dark" disabled={!presetNameInput.trim()} onClick={handleAddPreset}>
              <Plus size={14}/> Add preset
            </button>
          </div>
        </div>
      </div>
    )}

    {/* IMPORT PROFILE MODAL */}
    {importModalOpen && (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}>
        <div style={{ background: 'var(--cys-card-bg, #18181b)', border: '1px solid var(--border, rgba(255,255,255,0.1))', borderRadius: '8px', maxWidth: '500px', width: '100%', padding: '20px' }}>
          <h4 style={{ margin: '0 0 8px' }}>Import Personalization Profile</h4>
          <p className="small-muted" style={{ marginBottom: '12px' }}>
            Select a JSON export file from disk or paste the JSON package string below.
          </p>
          <textarea
            value={importJson}
            onChange={e => setImportJson(e.target.value)}
            rows={6}
            placeholder="Paste exported profile JSON here or leave blank to open file dialog..."
            style={{ width: '100%', fontFamily: 'monospace', fontSize: '11px', marginBottom: '16px' }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button className="button button-ghost" onClick={() => { setImportModalOpen(false); setImportJson(''); }}>Cancel</button>
            <button className="button button-dark" disabled={busy} onClick={() => void handleImportProfile()}>
              <Upload size={14}/> Import
            </button>
          </div>
        </div>
      </div>
    )}
  </>;
}
