import React, { useEffect, useRef, useState } from 'react';
import {
  Archive, ArrowLeft, ArrowRight, Check, CircleAlert, Clock3, Copy, Download, FileText,
  Folder, FolderOpen, Globe2, Monitor, Pause, Play, RotateCcw, Save, Terminal, Trash2, Upload, X
} from 'lucide-react';
import type {
  AppCategory, AppRule, BreakSession, FocusSession, ProjectRecord, TaskRecord, WorkspaceAnalyticsSummary,
  WorkspaceConfig, WorkspacePreset, WorkspaceRunHistoryItem, WorkspaceStartResult, WorkspaceStateSnapshot
} from '../shared/types.js';
import type { WorkContext, WorkPreview, WorkRequest } from '../shared/work.js';
import { Scout } from './Scout.js';
import './workspaces.css';

type Props = {
  trackingEnabled: boolean;
  activeSession: FocusSession | null;
  activeBreak?: BreakSession | null;
  onFocusRoom: () => void;
  request?: WorkRequest;
};
type Config = WorkspaceConfig & { isArchived?: boolean };
const home = 'coding-workspace-default';
const templates = ['coding', 'study', 'writing', 'design', 'deep-work', 'freelance', 'custom'] as const;
const filename = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) || path;
const elapsed = (seconds: number) => seconds < 60 ? seconds + ' sec' : Math.floor(seconds / 60) + ' min';
const available = (task: TaskRecord) => !task.isArchived && !task.completedAt && !['cancelled','completed'].includes(task.status || '');

export function WorkspacePage({ trackingEnabled, activeSession, activeBreak, onFocusRoom, request }: Props) {
  const [config, setConfig] = useState<Config>();
  const [presets, setPresets] = useState<WorkspacePreset[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [missions, setMissions] = useState<string[]>([]);
  const [taskId, setTaskId] = useState('');
  const [context, setContext] = useState<WorkContext | null>(null);
  const [rules, setRules] = useState<AppRule[]>([]);
  const [history, setHistory] = useState<WorkspaceRunHistoryItem[]>([]);
  const [analytics, setAnalytics] = useState<WorkspaceAnalyticsSummary>();
  const [restore, setRestore] = useState<WorkspaceStateSnapshot>();
  const [selectedApps, setSelectedApps] = useState<string[]>([]);
  const [preview, setPreview] = useState<WorkPreview>();
  const [result, setResult] = useState<WorkspaceStartResult>();
  const [note, setNote] = useState('');
  const [ruleName, setRuleName] = useState('');
  const [category, setCategory] = useState<AppCategory>('productive');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const actionLock = useRef(false);
  const workRunId = activeSession?.workspaceRunId;
  const continuing = Boolean(context && context.presetId === config?.id);
  const pausedHere = Boolean(continuing && activeSession?.status === 'paused' && context?.runId === workRunId);

  const act = async (fn: () => Promise<void>) => {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try { await fn(); }
    catch (e) { setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Could not complete that action.'); }
    finally { actionLock.current = false; setBusy(false); }
  };

  const load = async (selection: WorkRequest, live = () => true) => {
    const [list, projectList, allTasks, plan, runs, last] = await Promise.all([
      window.cys.listWorkspacePresets(true), window.cys.listProjects(), window.cys.tasksList({ limit: 500, sortBy: 'updated' }),
      window.cys.getDailyPlan(), window.cys.listWorkspaceRuns(12), window.cys.latestWork(selection.runId)
    ]);
    const prior = selection.runId ? last : null;
    const linkedId = selection.taskId || prior?.taskId;
    const linkedTask = allTasks.find(t => t.id === linkedId && available(t));
    const presetId = selection.presetId || prior?.presetId || (linkedTask?.projectId
      ? list.find(p => !p.isArchived && p.projectId === linkedTask.projectId)?.id : undefined) || home;
    if (!list.some(p => p.id === presetId)) throw new Error('This workspace is no longer available.');
    const [setup, appRules] = await Promise.all([window.cys.getWorkspaceConfig(presetId), window.cys.getWorkspaceAppRules(presetId)]);
    if (!live()) return;
    setPresets(list);
    setProjects(projectList.filter(p => !['archived', 'completed'].includes(p.status)));
    setTasks(allTasks.filter(available));
    setMissions(plan.items.map(i => i.taskId));
    setHistory(runs);
    setContext(prior || (last?.runId === workRunId ? last : null));
    setTaskId(linkedTask?.id || '');
    setConfig(linkedTask ? { ...setup, projectId: linkedTask.projectId ?? null } : setup);
    setRules(appRules);
    setPreview(undefined);
    setResult(undefined);
    setRestore(undefined);
    setAnalytics(undefined);
    setRuleName('');
    if (linkedId && !linkedTask) {
      setContext(null);
      setError('This task is no longer in the open task list. Choose another task or enter an intention.');
    }
    if (selection.runId && !prior) setError('This session is no longer available. Choose a workspace to begin.');
  };

  useEffect(() => {
    let alive = true;
    void load(request ?? (workRunId ? { runId: workRunId } : {}), () => alive)
      .catch(e => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [request?.presetId, request?.runId, request?.taskId]);

  useEffect(() => {
    if (!config) return;
    let alive = true;
    void Promise.all([window.cys.listWorkspaceRuns(12), window.cys.latestWork(workRunId || context?.runId)])
      .then(([runs, last]) => {
        if (!alive) return;
        setHistory(runs);
        if (last && (last.runId === workRunId || last.runId === context?.runId)) setContext(last);
      }).catch(e => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [activeSession?.id, activeSession?.status, workRunId]);

  useEffect(() => {
    if (preview || result) heading.current?.focus();
  }, [preview, result]);

  const problem = error && <div role="alert" className="ws-alert"><CircleAlert size={17}/>{error}<button aria-label="Dismiss" onClick={() => setError('')}><X size={16}/></button></div>;
  if (!config) return <div className="page-content workbench">{problem || 'Loading workspaces…'}
    {error && <button className="button button-light" onClick={() => void act(() => load({}))}>Open library</button>}</div>;
  const id = config.id || home;
  const selected = tasks.find(t => t.id === taskId);
  const visibleTasks = tasks.filter(t => !config.projectId || t.projectId === config.projectId);
  const unavailableProject = config.projectId && !projects.some(p => p.id === config.projectId);
  const canSave = !config.isArchived && config.name.trim() && config.intentionTemplate.trim()
    && config.focusMinutes >= 5 && config.focusMinutes <= 240 && config.breakMinutes >= 1 && config.breakMinutes <= 60;
  const canReview = canSave && !unavailableProject && !activeBreak && (!activeSession || pausedHere);
  const edit = (patch: Partial<Config>) => {
    setConfig({ ...config, ...patch });
    setMessage('');
    if (!pausedHere && ('projectId' in patch || 'intentionTemplate' in patch)) setContext(null);
  };
  const save = async () => {
    const saved = await window.cys.saveWorkspaceConfig(config);
    setConfig(saved);
    setPresets(await window.cys.listWorkspacePresets(true));
  };
  const review = () => act(async () => {
    await save();
    const checked = await window.cys.prepareWork({
      presetId: id, taskId: taskId || undefined, runId: continuing ? context?.runId : undefined
    });
    setPreview(checked);
    setResult(undefined);
  });
  const confirm = () => act(async () => {
    if (!preview?.token) return;
    try {
      const response = await window.cys.confirmWork(preview.token);
      setResult(response);
      if (response.started) setContext(await window.cys.latestWork(response.runId));
      setHistory(await window.cys.listWorkspaceRuns(12));
    } finally { setPreview(undefined); }
  });
  const exportFile = (shareable: boolean) => act(async () => {
    if (!shareable && !window.confirm('This local copy can contain paths, arguments, environment values and private links. Keep it private. Export now?')) return;
    const pkg = await window.cys.exportWorkspacePreset(id, { shareable });
    const url = URL.createObjectURL(new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = config.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + (shareable ? '-template.json' : '-workspace.json');
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  const inspectApps = (runId: string) => act(async () => {
    const snapshot = await window.cys.captureWorkspaceRunState(runId);
    setSelectedApps(snapshot.apps.map(app => app.appId || app.label));
    setRestore(snapshot);
  });
  const pathPicker = (field: 'idePath' | 'terminalPath' | 'projectPath' | 'workingDirectory' | 'resourcePath', label: string, Icon: typeof Monitor) => {
    const path = config[field] || '';
    return <div className="ws-item" key={field}>
      <Icon size={18}/><div className="ws-grow"><strong>{label}</strong>{path && <small title={path}>{filename(path)}</small>}</div>
      <button className="button button-light" aria-label={'Choose ' + label} onClick={() => void act(async () => {
        const chosen = await (field === 'resourcePath' ? window.cys.pickWorkspaceFile()
          : field === 'idePath' || field === 'terminalPath' ? window.cys.pickWorkspaceExecutable() : window.cys.pickWorkspaceFolder());
        if (chosen) edit({ [field]: chosen });
      })}>{path ? 'Change' : 'Choose'}</button>
      {path && <button aria-label={'Remove ' + label} onClick={() => edit({ [field]: '' })}><X size={16}/></button>}
    </div>;
  };

  return <div className="page-content workbench" aria-busy={busy}>
    <div className="ws-head">
      <div className="ws-grow">
        <h1 ref={heading} tabIndex={-1}>{preview ? 'Review your session' : result ? (result.started ? 'You’re set' : 'Launch stopped') : 'Workspaces'}</h1>
        <p>{preview ? 'Check what will open before you start.' : result ? result.message : 'Choose what to work on and what to open with it.'}</p>
      </div>
      {!preview && !result && <select className="ws-picker" aria-label="Choose workspace" value={id} disabled={busy}
        onChange={e => { const presetId = e.target.value; void act(() => load({ presetId })); }}>
        {presets.map(p => <option key={p.id} value={p.id}>{p.name}{p.isArchived ? ' (archived)' : ''}</option>)}
      </select>}
    </div>
    {problem}
    {message && <p role="status" className="ws-feedback">{message}</p>}

    {preview && <section className="ws-sheet">
      <div className="ws-head"><Scout size={92} mood={preview.ready ? 'focused' : 'concerned'}/>
        <div className="ws-grow"><h2>{preview.intention}</h2><p>{[config.name, preview.projectName, preview.focusMinutes + ' min', 'Tracking ' + (preview.trackingEnabled ? 'on' : 'off')].filter(Boolean).join(' · ')}</p>
          {preview.nextStep && <p>Next step — {preview.nextStep}</p>}
        </div>
      </div>
      {preview.items.length === 0 && <p>Only your focus timer will start. No other apps or files will open.</p>}
      {preview.items.map((item, i) => <div key={item.id + i} className="ws-item">
        {item.status === 'ready' ? <Check size={18}/> : <CircleAlert size={18}/>}
        <div className="ws-grow"><strong>{item.label}{item.status === 'missing' && !item.required ? ' (will skip)' : ''}</strong>
          <div className="ws-detail">{item.detail}</div><small>{item.message}</small></div>
      </div>)}
      {preview.blockingIssues.map((issue, i) => <p role="alert" key={i}>{issue}</p>)}
      <div className="ws-actions">
        {busy ? <button className="button button-light" onClick={() => void window.cys.cancelWorkspaceRun(preview.runId).catch(e => setError(e.message))}>Cancel launch</button>
          : <button className="button button-light" onClick={() => { setPreview(undefined); setError(''); }}><ArrowLeft size={16}/> Edit</button>}
        <button className="button button-dark" disabled={!preview.ready || busy} onClick={() => void confirm()}><Play size={16}/>{busy ? 'Opening…' : preview.resuming ? 'Confirm and resume' : 'Confirm and start'}</button>
      </div>
    </section>}

    {result && <section className="ws-sheet">
      {result.launchResults.map((item, i) => <div className="ws-item" key={i}>
        {item.status === 'launched' ? <Check size={18}/> : <CircleAlert size={18}/>}
        <div className="ws-grow"><strong>{item.label}</strong><small>{item.message}</small></div>
      </div>)}
      {!result.started && <p>Apps already opened will stay open.</p>}
      <div className="ws-actions">
        <button className="button button-light" onClick={() => setResult(undefined)}>Back to workspace</button>
        {result.started && <button className="button button-dark" onClick={onFocusRoom}>View timer <ArrowRight size={16}/></button>}
      </div>
    </section>}

    {!preview && !result && <>
      {activeSession && <section className="ws-active">
        <div className="ws-head">
          <Clock3 size={22}/><div className="ws-grow"><strong>{activeSession.taskTitle}</strong>
            <p>{activeBreak ? 'On a break' : activeSession.status === 'paused' ? 'Paused' : 'Focusing'}{context?.runId === workRunId && context?.nextStep ? ' · ' + context.nextStep : ''}</p>
          </div>
          {!activeBreak && activeSession.status === 'paused' && <button className="button button-light" disabled={busy} onClick={() => void act(async () => { await window.cys.resumeFocus(); })}><Play size={15}/> Resume timer</button>}
          <button className="button button-dark" onClick={onFocusRoom}>View session</button>
        </div>
        {workRunId && !activeBreak && <form className="ws-actions" onSubmit={e => {
          e.preventDefault();
          void act(async () => {
            if (note.trim()) {
              await window.cys.createBreadcrumb({ taskId: activeSession.taskId, sessionId: activeSession.id, text: note });
              setNote('');
              setContext(await window.cys.latestWork(workRunId));
            }
            if (activeSession.status === 'running') await window.cys.pauseFocus();
          });
        }}>
          <input className="ws-grow" aria-label="Next step when you return" placeholder="What’s your next step when you return?" value={note} maxLength={1000} onChange={e => setNote(e.target.value)}/>
          <button className="button button-light" type="submit" disabled={busy || (activeSession.status === 'paused' && !note.trim())}>
            {activeSession.status === 'running' ? <><Pause size={15}/> {note.trim() ? 'Save and pause' : 'Pause'}</> : 'Save next step'}
          </button>
        </form>}
      </section>}
      {activeBreak && !activeSession && <div className="ws-head"><p>Finish your break before starting.</p><button className="button button-light" onClick={onFocusRoom}>View break</button></div>}

      <fieldset className="ws-fields" disabled={busy}>
        <div className="ws-sheet">
          <div className="ws-columns">
            <section>
              <h2>Your focus</h2>
              <label>Project
                <select value={config.projectId || ''} disabled={pausedHere} onChange={e => { edit({ projectId: e.target.value || null }); setTaskId(''); }}>
                  <option value="">All projects</option>
                  {unavailableProject && <option value={config.projectId!}>Unavailable — choose another</option>}
                  {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label>Task
                <select value={taskId} disabled={pausedHere} onChange={e => {
                  const task = tasks.find(t => t.id === e.target.value);
                  setTaskId(e.target.value);
                  setContext(null);
                  if (task) edit({ projectId: task.projectId ?? null });
                }}>
                  <option value="">Use a session intention</option>
                  {visibleTasks.filter(t => missions.includes(t.id)).map(t => <option key={t.id} value={t.id}>Today · {t.title}</option>)}
                  {visibleTasks.filter(t => !missions.includes(t.id)).map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </label>
              {!selected && <label>Session intention<input maxLength={160} disabled={pausedHere} value={config.intentionTemplate} onChange={e => edit({ intentionTemplate: e.target.value })}/></label>}
              {continuing && context?.nextStep && <p className="ws-feedback">Next step — {context.nextStep}</p>}
              <div className="ws-pair">
                <label>Focus (min)<input type="number" min="5" max="240" value={config.focusMinutes} disabled={pausedHere} onChange={e => edit({ focusMinutes: Number(e.target.value) })}/></label>
                <label>Break (min)<input type="number" min="1" max="60" value={config.breakMinutes} onChange={e => edit({ breakMinutes: Number(e.target.value) })}/></label>
              </div>
            </section>
            <section>
              <h2>Open with this session</h2>
              <p>Choose any resources you need, or leave these empty for a timer only.</p>
              {pathPicker('idePath', 'Application', Monitor)}
              {pathPicker('projectPath', 'Project folder', Folder)}
              {pathPicker('resourcePath', 'Document', FileText)}
              <label><span><Globe2 size={15}/> Reference link</span>
                <input type="url" maxLength={2048} value={config.docsUrl} onChange={e => edit({ docsUrl: e.target.value })} placeholder="https://"/>
              </label>
            </section>
          </div>
          <div className="ws-start">
            <Scout size={76} mood={pausedHere ? 'encouraging' : 'focused'}/>
            <div className="ws-grow">
              <strong>{pausedHere ? 'Reopen resources and resume' : config.isArchived ? 'Archived workspace' : config.name}</strong>
              <small>{trackingEnabled ? 'Activity tracking is on' : 'Activity tracking is off'} · {config.scoutMode === 'quiet' ? 'Quiet' : config.scoutMode === 'encouraging' ? 'Encouraging' : 'Playful'} Scout</small>
            </div>
            <button className="button button-light" disabled={!canSave} onClick={() => void act(async () => { await save(); setMessage('Workspace saved.'); })}><Save size={15}/> Save</button>
            <button className="button button-dark" disabled={!canReview} onClick={() => void review()}>{pausedHere ? 'Review and resume' : 'Review launch'} <ArrowRight size={15}/></button>
          </div>
        </div>

        <details className="ws-settings">
          <summary>Workspace settings</summary>
          <div className="ws-columns">
            <section>
              <label>Workspace name<input maxLength={80} value={config.name} onChange={e => edit({ name: e.target.value })}/></label>
              <label>Scout’s presence
                <select value={config.scoutMode} onChange={e => edit({ scoutMode: e.target.value as Config['scoutMode'] })}>
                  <option value="quiet">Quiet</option><option value="encouraging">Encouraging</option><option value="playful">Playful</option>
                </select>
              </label>
              <label>Create a workspace
                <select value="" onChange={e => {
                  const kind = e.target.value as typeof templates[number];
                  if (kind) void act(async () => load({ presetId: (await window.cys.createWorkspacePreset(kind)).id }));
                }}>
                  <option value="">Choose a template</option>
                  {templates.map(kind => <option key={kind} value={kind}>{kind[0]?.toUpperCase()}{kind.slice(1).replace('-', ' ')}</option>)}
                </select>
              </label>
              <div className="ws-actions">
                <button className="button button-light" onClick={() => void act(async () => load({ presetId: (await window.cys.duplicateWorkspacePreset(id)).id }))}><Copy size={15}/> Duplicate</button>
                <button className="button button-light" onClick={() => void act(async () => {
                  if (!window.confirm('Reset this workspace’s name, timing and intention to template defaults?')) return;
                  await window.cys.resetWorkspacePreset(id);
                  await load({ presetId: id });
                })}><RotateCcw size={15}/> Reset</button>
                {id !== home && <>
                  <button className="button button-light" onClick={() => void act(async () => {
                    if (config.isArchived) await window.cys.restoreWorkspacePreset(id);
                    else await window.cys.archiveWorkspacePreset(id);
                    await load({ presetId: id });
                  })}><Archive size={15}/>{config.isArchived ? 'Restore' : 'Archive'}</button>
                  <button className="button button-light" onClick={() => void act(async () => {
                    if (!window.confirm('Delete “' + config.name + '”? Your previous session history will remain.')) return;
                    await window.cys.deleteWorkspacePreset(id);
                    await load({});
                  })}><Trash2 size={15}/> Delete</button>
                </>}
              </div>
            </section>
            <section>
              {pathPicker('terminalPath', 'Terminal', Terminal)}
              {pathPicker('workingDirectory', 'Working directory', FolderOpen)}
              <label>Application arguments<input maxLength={2048} value={config.launchArgs || ''} placeholder="Optional" onChange={e => edit({ launchArgs: e.target.value })}/></label>
              <div className="ws-actions">
                <button className="button button-light" onClick={() => void exportFile(true)}><Download size={15}/> Export template</button>
                <button className="button button-light" onClick={() => void exportFile(false)}>Private copy</button>
                <input type="file" ref={picker} hidden accept=".json" onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void act(async () => {
                    if (file.size > 512 * 1024) throw new Error('Choose a workspace file smaller than 512 KB.');
                    const imported = await window.cys.importWorkspacePreset(await file.text());
                    await load({ presetId: imported.id });
                    setMessage('Template imported. Choose trusted local apps and files again. Arguments and environment values were removed.');
                  });
                }}/>
                <button className="button button-light" onClick={() => picker.current?.click()}><Upload size={15}/> Import</button>
              </div>
              <p>Exports use your saved settings. Templates omit paths, arguments and links.</p>
            </section>
          </div>
          <div className="ws-actions"><button className="button button-dark" disabled={!canSave} onClick={() => void act(async () => { await save(); setMessage('Workspace saved.'); })}>Save settings</button></div>
        </details>

        <details className="ws-settings">
          <summary>Activity rules for this workspace</summary>
          <p>These rules override global app categories while this workspace is running.</p>
          <form className="ws-actions" onSubmit={e => {
            e.preventDefault();
            void act(async () => {
              await window.cys.saveWorkspaceAppRule({ presetId: id, appName: ruleName, category });
              setRuleName('');
              setRules(await window.cys.getWorkspaceAppRules(id));
            });
          }}>
            <input className="ws-grow" aria-label="Application name" value={ruleName} maxLength={100} placeholder="App name, e.g. chrome.exe" onChange={e => setRuleName(e.target.value)}/>
            <select aria-label="Application category" value={category} onChange={e => setCategory(e.target.value as AppCategory)}>
              <option value="productive">Productive</option><option value="distracting">Distracting</option><option value="unclassified">Unclassified</option>
            </select>
            <button className="button button-light" disabled={!ruleName.trim()}>Add rule</button>
          </form>
          {rules.map(rule => <div className="ws-item" key={rule.appName}>
            <strong className="ws-grow">{rule.appName}</strong>{rule.category}
            <button aria-label={'Remove ' + rule.appName} onClick={() => void act(async () => {
              await window.cys.deleteWorkspaceAppRule({ presetId: id, appName: rule.appName });
              setRules(await window.cys.getWorkspaceAppRules(id));
            })}><X size={16}/></button>
          </div>)}
        </details>

        <details className="ws-settings">
          <summary>Recent sessions and launch history</summary>
          <button className="button button-light" onClick={() => void act(async () => setAnalytics(analytics ? undefined : await window.cys.getWorkspaceAnalytics(30)))}>
            {analytics ? 'Hide totals' : 'Show 30-day totals'}
          </button>
          {analytics && <section>
            <p>{analytics.totalLaunches} launches · {analytics.successRate}% started · {analytics.partialFailureLaunches} with warnings · {analytics.failedLaunches} failed</p>
            {analytics.mostUsedWorkspaces.map(w => <small key={w.presetName}>{w.presetName} · {w.runs} sessions · {w.focusMinutes} min planned</small>)}
            {analytics.frequentAppFailures.map((a, i) => <small key={i}>{a.appLabel} failed {a.failureCount} times</small>)}
          </section>}
          {!history.length && <p>Your workspace sessions will appear here.</p>}
          {history.map(run => <React.Fragment key={run.id}>
            <div className="ws-item">
              <div className="ws-grow"><strong>{run.taskTitle}</strong>
                <small>{run.presetName} · {new Date(run.startedAt).toLocaleString()} · {run.focusStatus || run.status}</small>
                <small>{run.actualSeconds !== undefined && elapsed(run.actualSeconds) + ' focused · '}{run.focusMinutes} min planned</small>
              </div>
              {run.presetId && run.focusSessionId && !activeSession && <button className="button button-light" onClick={() => void act(async () => {
                await load({ runId: run.id });
                heading.current?.focus();
              })}>Continue</button>}
              {run.focusSessionId && <button className="button button-light" onClick={() => void inspectApps(run.id)}>Review apps</button>}
            </div>
            {restore?.runId === run.id && <section className="ws-restore">
              <h2>Reopen applications</h2>
              <p>{restore.apps.length ? 'This reopens the selected apps. Unsaved edits and window positions depend on each app.' : 'This session has no saved applications.'}</p>
              {restore.apps.map(app => {
                const appId = app.appId || app.label;
                return <label className="ws-item" key={appId}>
                  <input type="checkbox" checked={selectedApps.includes(appId)} onChange={e =>
                    setSelectedApps(e.target.checked ? [...selectedApps, appId] : selectedApps.filter(t => t !== appId))}/>
                  <span className="ws-grow">{app.label}<small>{[app.executablePath, ...app.arguments].join(' ')}</small><small>{app.workingDirectory}</small></span>
                </label>;
              })}
              <div className="ws-actions">
                <button className="button button-light" onClick={() => setRestore(undefined)}>Close</button>
                <button className="button button-dark" disabled={!selectedApps.length} onClick={() => void act(async () => {
                  const restored = await window.cys.restoreWorkspaceRunState({ snapshot: restore, selectedAppIds: selectedApps, confirmRestore: true });
                  setMessage(restored.message);
                  if (restored.restored) setRestore(undefined);
                  heading.current?.focus();
                })}>Confirm restore</button>
              </div>
            </section>}
          </React.Fragment>)}
        </details>
      </fieldset>
    </>}
  </div>;
}
