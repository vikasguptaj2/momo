import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, ArrowRight, CheckCircle2, CircleAlert, Clock3, Code2,
  Copy, Folder, FolderOpen, Globe, Loader2,
  Play, RotateCcw, ShieldCheck, Sparkles, Terminal, Trash2, XCircle,
  Archive, ArchiveRestore, Download, Upload, BarChart3, RefreshCw
} from 'lucide-react';
import type {
  FocusSession, WorkspaceConfig, WorkspaceLaunchResult, WorkspacePreview,
  WorkspaceStartResult, WorkspacePreset, AppRule, AppCategory,
  WorkspaceRunHistoryItem, WorkspaceAnalyticsSummary, WorkspaceStateSnapshot
} from '../shared/types.js';

type Props = {
  trackingEnabled: boolean;
  activeSession: FocusSession | null;
  onFocusRoom: () => void;
};

type Stage = 'setup' | 'preview' | 'result';

const FALLBACK_CONFIG: WorkspaceConfig = {
  name: 'Coding Workspace',
  intentionTemplate: 'Make meaningful progress on my coding project',
  focusMinutes: 50,
  breakMinutes: 10,
  longBreakMinutes: 20,
  longBreakEvery: 3,
  idePath: '',
  projectPath: '',
  terminalPath: '',
  docsUrl: '',
  launchArgs: '',
  workingDirectory: '',
  scoutMode: 'quiet'
};

function fileName(path: string) {
  return path.split(/[\\/]/).filter(Boolean).at(-1) || path;
}

export default function WorkspacePage({ trackingEnabled, activeSession, onFocusRoom }: Props) {
  const [config, setConfig] = useState<WorkspaceConfig & { isArchived?: boolean }>(FALLBACK_CONFIG);
  const [presets, setPresets] = useState<WorkspacePreset[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [workspaceRules, setWorkspaceRules] = useState<AppRule[]>([]);
  const [ruleName, setRuleName] = useState('');
  const [ruleCategory, setRuleCategory] = useState<AppCategory>('productive');
  const [stage, setStage] = useState<Stage>('setup');
  const [preview, setPreview] = useState<WorkspacePreview | null>(null);
  const [result, setResult] = useState<WorkspaceStartResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [localError, setLocalError] = useState('');
  const [runHistory, setRunHistory] = useState<WorkspaceRunHistoryItem[]>([]);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [analyticsData, setAnalyticsData] = useState<WorkspaceAnalyticsSummary | null>(null);
  const [restoreSnapshot, setRestoreSnapshot] = useState<WorkspaceStateSnapshot | null>(null);
  const [selectedRestoreApps, setSelectedRestoreApps] = useState<string[]>([]);
  const [restoreMessage, setRestoreMessage] = useState('');
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    let alive = true;
    void Promise.all([
      window.cys.getWorkspaceConfig(),
      window.cys.listWorkspacePresets(showArchived),
      window.cys.listWorkspaceRuns(12)
    ]).then(([value, list, runs]) => {
      if (alive) {
        setConfig(value);
        setPresets(list);
        setRunHistory(runs);
        void window.cys.getWorkspaceAppRules(value.id ?? 'coding-workspace-default').then(setWorkspaceRules);
      }
    }).catch(error => {
      if (alive) setLocalError(error instanceof Error ? error.message : 'Could not load the workspace.');
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [showArchived]);

  const selectPreset = async (id: string) => {
    setLocalError('');
    try {
      const [value, rules] = await Promise.all([
        window.cys.getWorkspaceConfig(id),
        window.cys.getWorkspaceAppRules(id)
      ]);
      setConfig(value);
      setWorkspaceRules(rules);
      setStage('setup');
      setPreview(null);
      setResult(null);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Could not load this workspace.');
    }
  };

  const createPreset = async (kind: NonNullable<WorkspaceConfig['kind']>) => {
    setLocalError('');
    try {
      const created = await window.cys.createWorkspacePreset(kind);
      const [list, rules] = await Promise.all([
        window.cys.listWorkspacePresets(showArchived),
        window.cys.getWorkspaceAppRules(created.id)
      ]);
      setPresets(list);
      setConfig(created);
      setWorkspaceRules(rules);
      setStage('setup');
      setPreview(null);
      setResult(null);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Could not create the workspace.');
    }
  };

  const duplicatePreset = async () => {
    if (!config.id) return;
    setLocalError('');
    try {
      const duplicated = await window.cys.duplicateWorkspacePreset(config.id);
      const [list, rules] = await Promise.all([
        window.cys.listWorkspacePresets(showArchived),
        window.cys.getWorkspaceAppRules(duplicated.id)
      ]);
      setPresets(list);
      setConfig(duplicated);
      setWorkspaceRules(rules);
      setStage('setup');
      setPreview(null);
      setResult(null);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Could not duplicate this workspace.');
    }
  };

  const resetPreset = async () => {
    if (!config.id) return;
    if (!window.confirm(`Reset "${config.name}" to its original template defaults? Your configured file and folder paths will be preserved.`)) return;
    setLocalError('');
    try {
      const reset = await window.cys.resetWorkspacePreset(config.id);
      const list = await window.cys.listWorkspacePresets(showArchived);
      setPresets(list);
      setConfig(reset);
      setPreview(null);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Could not reset this workspace.');
    }
  };

  const toggleArchive = async () => {
    if (!config.id || config.id === 'coding-workspace-default') return;
    setLocalError('');
    try {
      if (config.isArchived) {
        const restored = await window.cys.restoreWorkspacePreset(config.id);
        const list = await window.cys.listWorkspacePresets(showArchived);
        setPresets(list);
        setConfig(restored);
      } else {
        const archived = await window.cys.archiveWorkspacePreset(config.id);
        const list = await window.cys.listWorkspacePresets(showArchived);
        setPresets(list);
        setConfig(archived);
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Could not update archive status.');
    }
  };

  const exportPreset = async () => {
    if (!config.id) return;
    try {
      const pkg = await window.cys.exportWorkspacePreset(config.id);
      const json = JSON.stringify(pkg, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${config.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-workspace.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'Could not export workspace preset.');
    }
  };

  const importPreset = async () => {
    const raw = window.prompt('Paste exported workspace JSON to import:');
    if (!raw?.trim()) return;
    try {
      const parsed = JSON.parse(raw);
      const imported = await window.cys.importWorkspacePreset(parsed);
      const list = await window.cys.listWorkspacePresets(showArchived);
      setPresets(list);
      setConfig(imported);
      setWorkspaceRules(await window.cys.getWorkspaceAppRules(imported.id));
      alert(`Imported workspace "${imported.name}" successfully!`);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'Failed to import workspace preset.');
    }
  };

  const openAnalytics = async () => {
    try {
      const data = await window.cys.getWorkspaceAnalytics(30);
      setAnalyticsData(data);
      setShowAnalytics(true);
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'Could not load workspace analytics.');
    }
  };

  const prepareRestore = async (runId: string) => {
    setLocalError('');
    setRestoreMessage('');
    try {
      const snapshot = await window.cys.captureWorkspaceRunState(runId);
      setRestoreSnapshot(snapshot);
      setSelectedRestoreApps(snapshot.apps.map(a => a.appId || a.label));
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : 'Could not inspect run state snapshot.');
    }
  };

  const executeRestore = async () => {
    if (!restoreSnapshot) return;
    setRestoring(true);
    setRestoreMessage('');
    try {
      const res = await window.cys.restoreWorkspaceRunState({
        snapshot: restoreSnapshot,
        selectedAppIds: selectedRestoreApps,
        confirmRestore: true
      });
      setRestoreMessage(res.message);
      if (res.restored) {
        setTimeout(() => setRestoreSnapshot(null), 2500);
      }
    } catch (e) {
      setRestoreMessage(e instanceof Error ? e.message : 'Restoration failed.');
    } finally {
      setRestoring(false);
    }
  };

  const removePreset = async () => {
    if (!config.id || config.id === 'coding-workspace-default') return;
    if (!window.confirm(`Permanently delete "${config.name}"? Previous workspace run history will be preserved.`)) return;
    try {
      await window.cys.deleteWorkspacePreset(config.id);
      const list = await window.cys.listWorkspacePresets(showArchived);
      setPresets(list);
      const fallback = await window.cys.getWorkspaceConfig();
      setConfig(fallback);
      setStage('setup');
      setPreview(null);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Could not delete this workspace.');
    }
  };

  const addWorkspaceRule = async () => {
    if (!config.id || !ruleName.trim()) return;
    setLocalError('');
    try {
      await window.cys.saveWorkspaceAppRule({ presetId: config.id, appName: ruleName.trim(), category: ruleCategory });
      const rules = await window.cys.getWorkspaceAppRules(config.id);
      setWorkspaceRules(rules);
      setRuleName('');
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Could not save workspace rule.');
    }
  };

  const setField = <K extends keyof WorkspaceConfig>(key: K, value: WorkspaceConfig[K]) => {
    setConfig(current => ({ ...current, [key]: value }));
    setPreview(null);
  };

  const browseExecutable = async (field: 'idePath' | 'terminalPath') => {
    setLocalError('');
    try {
      const selected = await window.cys.pickWorkspaceExecutable();
      if (selected) setField(field, selected);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Could not open the application picker.');
    }
  };

  const browseProject = async () => {
    setLocalError('');
    try {
      const selected = await window.cys.pickWorkspaceFolder();
      if (selected) setField('projectPath', selected);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Could not open the folder picker.');
    }
  };

  const browseWorkingDirectory = async () => {
    setLocalError('');
    try {
      const selected = await window.cys.pickWorkspaceFolder();
      if (selected) setField('workingDirectory', selected);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Could not open the working directory picker.');
    }
  };

  const openPreview = async () => {
    setSaving(true);
    setLocalError('');
    try {
      const saved = await window.cys.saveWorkspaceConfig(config);
      setConfig(saved);
      const nextPreview = await window.cys.previewWorkspace(saved);
      setPreview(nextPreview);
      setStage('preview');
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Could not prepare the launch preview.');
    } finally {
      setSaving(false);
    }
  };

  const confirmLaunch = async () => {
    if (!preview?.ready || launching) return;
    setLaunching(true);
    setLocalError('');
    try {
      const next = await window.cys.startWorkspace(config);
      setResult(next);
      setRunHistory(await window.cys.listWorkspaceRuns(12));
      setStage('result');
      if (!next.started) setLocalError(next.message);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'The workspace could not be started.');
    } finally {
      setLaunching(false);
    }
  };

  const items = useMemo(() => preview?.items ?? [], [preview]);
  const isTrackingEnabled = preview?.trackingEnabled ?? trackingEnabled;

  if (loading) {
    return <div className="page-content"><div className="workspace-loading"><Loader2 size={20} className="spin"/> Loading workspaces…</div></div>;
  }

  return <div className="page-content workspace-page">
    {stage === 'setup' && <>
      <div className="workspace-heading-row">
        <div>
          <div className="eyebrow">REUSABLE WORK ROUTINES</div>
          <h1>Workspaces that get you started.</h1>
          <p>Prepare a reusable environment once. Scout will help you begin with intention every time.</p>
        </div>
        <div className="workspace-heading-art"><img src="./assets/scout-focused.jpg" alt="Scout ready to focus"/></div>
      </div>

      <section className="panel workspace-library-strip">
        <div>
          <div className="eyebrow">YOUR WORKSPACE LIBRARY</div>
          <strong>Choose a reusable setup</strong>
          <span>{presets.length} presets available {showArchived ? '(including archived)' : ''}</span>
        </div>
        <select aria-label="Select workspace preset" value={config.id ?? 'coding-workspace-default'} onChange={event => void selectPreset(event.target.value)}>
          {presets.map(preset => <option key={preset.id} value={preset.id}>{preset.name}{preset.isArchived ? ' [Archived]' : ''}</option>)}
        </select>
        <select aria-label="Create a workspace template" value="" onChange={event => { if (event.target.value) void createPreset(event.target.value as NonNullable<WorkspaceConfig['kind']>); }}>
          <option value="">+ Add template</option>
          <option value="coding">Coding</option>
          <option value="study">Study</option>
          <option value="writing">Writing</option>
          <option value="design">Design</option>
          <option value="deep-work">Deep work</option>
          <option value="freelance">Freelance</option>
          <option value="custom">Custom</option>
        </select>
        <button className="button button-light" title="Duplicate this preset" onClick={() => void duplicatePreset()}><Copy size={14}/> Duplicate</button>
        <button className="button button-light" title="Export workspace profile" onClick={() => void exportPreset()}><Download size={14}/> Export</button>
        <button className="button button-light" title="Import workspace profile" onClick={() => void importPreset()}><Upload size={14}/> Import</button>
        <button className="button button-light" title="Workspace launch analytics" onClick={() => void openAnalytics()}><BarChart3 size={14}/> Analytics</button>
        <button className="button button-light" title="Reset to template defaults" onClick={() => void resetPreset()}><RotateCcw size={14}/> Reset</button>
        {config.id !== 'coding-workspace-default' && (
          <button className="button button-light" title={config.isArchived ? 'Restore preset' : 'Archive preset'} onClick={() => void toggleArchive()}>
            {config.isArchived ? <ArchiveRestore size={14}/> : <Archive size={14}/>} {config.isArchived ? 'Restore' : 'Archive'}
          </button>
        )}
        {config.id !== 'coding-workspace-default' && (
          <button className="button button-light" title="Delete preset" onClick={() => void removePreset()}><Trash2 size={14}/> Delete</button>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer', marginLeft: 'auto' }}>
          <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)}/>
          <span>Show archived</span>
        </label>
      </section>

      {presets.length === 0 && (
        <section className="panel empty-state" style={{ margin: '16px 0', padding: '24px', textAlign: 'center' }}>
          <div><Code2 size={24} /></div>
          <strong>No workspace presets in your library</strong>
          <p style={{ maxWidth: '520px', margin: '6px auto 12px' }}>
            Workspaces bundle your IDE, terminal, documentation URLs, and app classifications together for quick-launch focus sprints. Create a preset to get started.
          </p>
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
            <button className="button button-dark" onClick={() => void createPreset('coding')}>+ Add Coding Preset</button>
            <button className="button button-light" onClick={() => void createPreset('study')}>+ Add Study Preset</button>
          </div>
        </section>
      )}

      {localError && <div className="workspace-inline-error"><CircleAlert size={16}/>{localError}<button onClick={() => setLocalError('')} aria-label="Dismiss error"><XCircle size={15}/></button></div>}

      <section className="workspace-setup-banner">
        <div className="workspace-setup-icon"><Code2 size={21}/></div>
        <div className="workspace-setup-copy" style={{ flex: 1 }}>
          <span className="eyebrow">PRESET SETTINGS {config.isArchived ? '· [ARCHIVED]' : ''}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '4px 0' }}>
            <input
              aria-label="Preset name"
              value={config.name}
              onChange={e => setField('name', e.target.value)}
              maxLength={80}
              style={{ fontSize: '18px', fontWeight: 600, padding: '4px 8px', borderRadius: '4px', border: '1px solid var(--border-color,#334155)', background: 'transparent', color: 'inherit' }}
            />
          </div>
          <p>Prepare a reusable {config.kind ?? 'custom'} environment, set your intention and choose how Scout accompanies you.</p>
        </div>
        <div className="workspace-preset-tag">WINDOWS DESKTOP</div>
      </section>

      <div className="workspace-config-grid">
        <section className="panel workspace-config-panel">
          <div className="panel-heading">
            <div><div className="eyebrow">01 · YOUR PROJECT</div><h3>Choose your {config.kind === 'study' ? 'study' : config.kind === 'writing' ? 'writing' : config.kind === 'design' ? 'design' : config.kind === 'freelance' ? 'client work' : 'work'} environment</h3></div>
            <span className="workspace-step-count">2 required</span>
          </div>
          <div className="workspace-path-field">
            <div className="workspace-path-icon"><Code2 size={18}/></div>
            <div className="workspace-path-copy"><strong>Primary application <em>Required</em></strong><span>{config.idePath ? fileName(config.idePath) : 'Choose the main application executable (.exe)'}</span>{config.idePath && <small title={config.idePath}>{config.idePath}</small>}</div>
            <button className="button button-light workspace-browse" onClick={() => void browseExecutable('idePath')}><FolderOpen size={14}/> Browse</button>
          </div>
          <div className="workspace-path-field">
            <div className="workspace-path-icon"><Folder size={18}/></div>
            <div className="workspace-path-copy"><strong>Project folder <em>Required</em></strong><span>{config.projectPath ? fileName(config.projectPath) : 'Choose the folder you want to open'}</span>{config.projectPath && <small title={config.projectPath}>{config.projectPath}</small>}</div>
            <button className="button button-light workspace-browse" onClick={() => void browseProject()}><FolderOpen size={14}/> Browse</button>
          </div>
          <div className="workspace-path-field optional">
            <div className="workspace-path-icon"><Terminal size={18}/></div>
            <div className="workspace-path-copy"><strong>Terminal <em>Optional</em></strong><span>{config.terminalPath ? fileName(config.terminalPath) : 'Open a terminal in your project folder'}</span>{config.terminalPath && <small title={config.terminalPath}>{config.terminalPath}</small>}</div>
            {config.terminalPath ? <button className="button button-light workspace-browse" onClick={() => void setField('terminalPath', '')}><XCircle size={14}/> Remove</button> : <button className="button button-light workspace-browse" onClick={() => void browseExecutable('terminalPath')}><FolderOpen size={14}/> Add</button>}
          </div>
          <div className="workspace-path-field optional">
            <div className="workspace-path-icon"><FolderOpen size={18}/></div>
            <div className="workspace-path-copy"><strong>Working directory <em>Optional</em></strong><span>{config.workingDirectory ? fileName(config.workingDirectory) : 'Defaults to project folder'}</span>{config.workingDirectory && <small title={config.workingDirectory}>{config.workingDirectory}</small>}</div>
            {config.workingDirectory ? <button className="button button-light workspace-browse" onClick={() => void setField('workingDirectory', '')}><XCircle size={14}/> Remove</button> : <button className="button button-light workspace-browse" onClick={() => void browseWorkingDirectory()}><FolderOpen size={14}/> Choose</button>}
          </div>
          <div className="workspace-url-field">
            <label htmlFor="workspace-launch-args">Launch arguments <span>Optional · passed to application</span></label>
            <div className="workspace-url-input"><Code2 size={16}/><input id="workspace-launch-args" value={config.launchArgs ?? ''} onChange={event => setField('launchArgs', event.target.value)} placeholder="e.g. --reuse-window --disable-telemetry"/><button onClick={() => setField('launchArgs', '')} title="Clear arguments"><XCircle size={15}/></button></div>
          </div>
          <div className="workspace-url-field">
            <label htmlFor="workspace-docs">Documentation URL <span>Optional · HTTPS only</span></label>
            <div className="workspace-url-input"><Globe size={16}/><input id="workspace-docs" value={config.docsUrl} onChange={event => setField('docsUrl', event.target.value)} placeholder="https://react.dev"/><button onClick={() => setField('docsUrl', '')} title="Clear documentation URL"><XCircle size={15}/></button></div>
          </div>
        </section>

        <section className="panel workspace-config-panel">
          <div className="panel-heading"><div><div className="eyebrow">02 · YOUR INTENTION</div><h3>What matters this session?</h3></div><div className="workspace-mini-mark"><Sparkles size={17}/></div></div>
          <label className="workspace-label" htmlFor="workspace-intention">Focus intention</label>
          <textarea id="workspace-intention" className="workspace-intention-input" value={config.intentionTemplate} maxLength={160} onChange={event => setField('intentionTemplate', event.target.value)} placeholder="e.g. Complete Supabase authentication" rows={3}/>
          <div className="workspace-number-row">
            <label htmlFor="workspace-focus">Focus duration</label>
            <select id="workspace-focus" value={config.focusMinutes} onChange={event => setField('focusMinutes', Number(event.target.value))}>
              {[25, 40, 50, 60, 75, 90, 120].map(value => <option key={value} value={value}>{value} minutes</option>)}
            </select>
          </div>
          <div className="workspace-number-row">
            <label htmlFor="workspace-break">Break suggestion</label>
            <select id="workspace-break" value={config.breakMinutes} onChange={event => setField('breakMinutes', Number(event.target.value))}>
              {[5, 10, 15, 20].map(value => <option key={value} value={value}>{value} minutes</option>)}
            </select>
          </div>
          <div className="workspace-number-row">
            <label htmlFor="workspace-scout">Scout's presence</label>
            <select id="workspace-scout" value={config.scoutMode} onChange={event => setField('scoutMode', event.target.value as WorkspaceConfig['scoutMode'])}>
              <option value="quiet">Quiet companion</option>
              <option value="encouraging">Encouraging</option>
              <option value="playful">Playful</option>
            </select>
          </div>
          <div className="workspace-scout-note"><img src="./assets/scout-happy.jpg" alt="Scout"/><div><strong>Scout will join your session.</strong><span>{scoutDescription(config.scoutMode)}</span></div></div>
        </section>
      </div>

      <section className="panel workspace-rules-panel">
        <div className="panel-heading"><div><div className="eyebrow">03 · WORKSPACE ACTIVITY RULES</div><h3>What counts as focused work here?</h3></div><span className="workspace-step-count">{workspaceRules.length} overrides</span></div>
        <p className="small-muted">These rules apply only while this workspace run is actively running. Unlisted apps use your global app rules.</p>
        <form className="workspace-rule-form" onSubmit={event => { event.preventDefault(); void addWorkspaceRule(); }}>
          <input aria-label="Application name" value={ruleName} onChange={event => setRuleName(event.target.value)} placeholder="Application name, e.g. chrome.exe" maxLength={100}/>
          <select aria-label="Application category" value={ruleCategory} onChange={event => setRuleCategory(event.target.value as AppCategory)}><option value="productive">Productive</option><option value="distracting">Distracting</option><option value="unclassified">Unclassified</option></select>
          <button className="button button-light" type="submit" disabled={!ruleName.trim()}>Add rule</button>
        </form>
        <div className="workspace-rule-list">{workspaceRules.map(rule => <div className="workspace-rule-row" key={rule.appName}><strong>{rule.appName}</strong><span className={`category-tag ${rule.category}`}>{rule.category}</span><button className="icon-button" title={`Remove ${rule.appName} workspace override`} onClick={() => void window.cys.deleteWorkspaceAppRule({ presetId: config.id ?? 'coding-workspace-default', appName: rule.appName }).then(() => window.cys.getWorkspaceAppRules(config.id ?? 'coding-workspace-default').then(setWorkspaceRules)).catch(error => setLocalError(error instanceof Error ? error.message : 'Could not remove rule.'))}><XCircle size={15}/></button></div>)}</div>
      </section>

      <section className="workspace-privacy-note"><ShieldCheck size={17}/><div><strong>Your computer stays yours.</strong><span>Workspace launch only opens the applications and folder you selected. It launches safely with shell disabled, does not close existing apps or run scripts.</span></div></section>
      <section className="panel workspace-history-panel"><div className="panel-heading"><div><div className="eyebrow">WORKSPACE HISTORY</div><h3>Recent workspace runs</h3></div><span className="workspace-step-count">{runHistory.length} recent</span></div>{runHistory.length ? <div className="workspace-run-history">{runHistory.map(run=><div className="workspace-run-history-row" key={run.id}><div className="workspace-run-history-copy"><strong>{run.presetName}</strong><span>{run.taskTitle}</span><small>{new Date(run.startedAt).toLocaleString()} · {run.focusMinutes} min planned</small></div><div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><button className="button button-ghost" style={{ fontSize: '11px', padding: '3px 8px' }} onClick={() => void prepareRestore(run.id)}><RotateCcw size={12}/> Restore apps</button><span className={`workspace-run-status ${run.status}`}>{run.status.replaceAll('_',' ')}</span></div></div>)}</div> : <p className="small-muted">Your workspace runs will appear here after you start one.</p>}</section>
      {activeSession && <div className="workspace-inline-error"><CircleAlert size={16}/>You already have an active focus session. Finish or cancel it before starting a workspace.</div>}
      <div className="workspace-footer-actions">
        <span><Clock3 size={14}/> {config.focusMinutes}-minute focus · {config.breakMinutes}-minute break suggestion</span>
        <button className="button button-dark" onClick={() => void openPreview()} disabled={saving || !config.name.trim() || !config.intentionTemplate.trim() || Boolean(activeSession)}>{saving ? <Loader2 size={15} className="spin"/> : <ArrowRight size={15}/>} Preview launch</button>
      </div>
    </>}

    {stage === 'preview' && preview && <>
      <button className="workspace-back-link" onClick={() => setStage('setup')}><ArrowLeft size={15}/> Back to workspace setup</button>
      <div className="workspace-preview-hero">
        <div className="workspace-preview-copy"><div className="eyebrow">FINAL CHECK · {config.name.toUpperCase()}</div><h1>Scout is ready when you are.</h1><p>Review what will open and how your focus session will begin. Nothing launches until you explicitly confirm.</p></div>
        <img src="./assets/scout-focused.jpg" alt="Scout is ready"/>
      </div>
      {localError && <div className="workspace-inline-error"><CircleAlert size={16}/>{localError}</div>}
      <div className="workspace-preview-layout">
        <section className="panel workspace-preview-panel">
          <div className="panel-heading"><div><div className="eyebrow">LAUNCH CHECKLIST</div><h3>Your environment</h3></div><span className={`workspace-ready-pill ${preview.ready ? 'ready' : 'blocked'}`}><i/>{preview.ready ? 'Ready to launch' : 'Needs attention'}</span></div>
          <div className="workspace-preview-items">
            {items.map(item => <div className="workspace-preview-item" key={item.id}>
              <div className={`workspace-item-status ${item.status}`}>{item.status === 'ready' ? <CheckCircle2 size={17}/> : item.status === 'not-configured' ? <span>—</span> : <CircleAlert size={17}/>}</div>
              <div className="workspace-preview-item-copy"><strong>{item.label} {item.required && <em>Required</em>}</strong><span title={item.detail}>{item.detail}</span><small>{item.message}</small></div>
              <span className={`workspace-item-label ${item.status}`}>{statusLabel(item.status)}</span>
            </div>)}
          </div>
          {preview.blockingIssues.length > 0 && <div className="workspace-blocking-list"><strong>Before you can start</strong>{preview.blockingIssues.map(issue => <span key={issue}><CircleAlert size={14}/>{issue}</span>)}</div>}
        </section>

        <section className="panel workspace-session-summary">
          <div className="eyebrow">YOUR FOCUS SESSION</div>
          <h3>{config.intentionTemplate}</h3>
          <div className="workspace-summary-metrics"><div><Clock3 size={17}/><span><strong>{config.focusMinutes} min</strong><small>Focus duration</small></span></div><div><Sparkles size={17}/><span><strong>{capitalize(config.scoutMode)}</strong><small>Scout presence</small></span></div></div>
          <div className="workspace-summary-line"><span>Break suggestion</span><strong>{config.breakMinutes} minutes</strong></div>
          <div className="workspace-summary-line"><span>Session tracking</span><strong>{isTrackingEnabled ? 'Enabled' : 'Off'}</strong></div>
          {!isTrackingEnabled && <div className="workspace-tracking-warning"><ShieldCheck size={16}/><span>Activity tracking is off. Your applications and focus timer will start, but desktop app activity will not be recorded. Workspace launch will not force tracking on.</span></div>}
          <div className="workspace-scout-confirm"><img src="./assets/scout-happy.jpg" alt="Scout"/><div><strong>Scout will be nearby.</strong><span>{scoutDescription(config.scoutMode)}</span></div></div>
        </section>
      </div>
      <div className="workspace-confirm-bar">
        <div><strong>Ready to begin?</strong><span>Only the items confirmed above will be opened. Explicit confirmation required.</span></div>
        <div className="workspace-confirm-actions">
          <button className="button button-light" onClick={() => setStage('setup')} disabled={launching}>Edit setup</button>
          <button className="button button-dark" onClick={() => void confirmLaunch()} disabled={!preview.ready || launching}>{launching ? <Loader2 size={15} className="spin"/> : <Play size={15}/>} {launching ? 'Starting workspace…' : 'Confirm & start'}</button>
        </div>
      </div>
    </>}

    {stage === 'result' && result && <>
      <div className="workspace-result-hero">
        <div className={`workspace-result-icon ${result.started ? 'success' : 'failed'}`}>{result.started ? <CheckCircle2 size={28}/> : <CircleAlert size={28}/>}</div>
        <div><div className="eyebrow">WORKSPACE LAUNCH RESULT</div><h1>{result.started ? 'Your workspace is ready.' : 'A little setup is still needed.'}</h1><p>{result.message}</p></div>
      </div>
      <section className="panel workspace-result-panel">
        <div className="panel-heading"><div><div className="eyebrow">LAUNCH REPORT</div><h3>What happened</h3></div></div>
        {result.launchResults.map(item => <LaunchResultRow key={item.id} item={item}/>)}
      </section>
      {result.started ? <div className="workspace-confirm-bar"><div><strong>Scout is with you.</strong><span>Your focus session has started. You can review it in the Focus room.</span></div><button className="button button-dark" onClick={onFocusRoom}>Go to focus room <ArrowRight size={15}/></button></div> : <div className="workspace-confirm-bar"><div><strong>Your focus session was not started.</strong><span>Fix the issue and try again. Successfully opened applications may remain open.</span></div><div className="workspace-confirm-actions"><button className="button button-light" onClick={() => setStage('setup')}><RotateCcw size={14}/> Edit setup</button><button className="button button-dark" onClick={() => void openPreview()}>Review again <ArrowRight size={15}/></button></div></div>}
    </>}
    {/* State Restoration Modal */}
    {restoreSnapshot && (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}>
        <div style={{ background: 'var(--cys-card-bg, #1a1a24)', border: '1px solid var(--border, rgba(255,255,255,0.1))', borderRadius: '10px', maxWidth: '580px', width: '100%', padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h3 style={{ margin: 0 }}>Restore applications from run snapshot</h3>
            <button className="icon-button" onClick={() => setRestoreSnapshot(null)}><XCircle size={18}/></button>
          </div>
          <p className="small-muted" style={{ margin: '0 0 12px' }}>
            Select the applications you would like CaughtYouSlacking to relaunch for <strong>{restoreSnapshot.presetName}</strong>.
          </p>
          <div style={{ maxHeight: '200px', overflowY: 'auto', border: '1px solid var(--border, rgba(255,255,255,0.08))', borderRadius: '6px', padding: '8px', marginBottom: '12px' }}>
            {restoreSnapshot.apps.map(app => {
              const appId = app.appId || app.label;
              const isChecked = selectedRestoreApps.includes(appId);
              return (
                <label key={appId} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={e => {
                      if (e.target.checked) setSelectedRestoreApps([...selectedRestoreApps, appId]);
                      else setSelectedRestoreApps(selectedRestoreApps.filter(id => id !== appId));
                    }}
                  />
                  <div>
                    <strong>{app.label}</strong>
                    <div style={{ fontSize: '11px', color: 'var(--muted, #9ca3af)' }}>{app.executablePath}</div>
                  </div>
                </label>
              );
            })}
          </div>
          <div style={{ fontSize: '11px', background: 'var(--cys-card-subtle, rgba(255,255,255,0.03))', padding: '10px', borderRadius: '6px', marginBottom: '14px', borderLeft: '3px solid var(--accent, #6366f1)' }}>
            <strong>Safety & OS Boundary:</strong>
            <p style={{ margin: '4px 0 0' }}>{restoreSnapshot.limitations[0]}</p>
          </div>
          {restoreMessage && <div style={{ fontSize: '12px', marginBottom: '10px', color: restoreMessage.includes('failed') ? '#ef4444' : '#10b981' }}>{restoreMessage}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button className="button button-light" onClick={() => setRestoreSnapshot(null)} disabled={restoring}>Cancel</button>
            <button className="button button-dark" onClick={() => void executeRestore()} disabled={restoring || selectedRestoreApps.length === 0}>
              {restoring ? <Loader2 size={14} className="spin"/> : <RotateCcw size={14}/>} Confirm restore
            </button>
          </div>
        </div>
      </div>
    )}

    {/* Analytics Modal */}
    {showAnalytics && analyticsData && (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}>
        <div style={{ background: 'var(--cys-card-bg, #1a1a24)', border: '1px solid var(--border, rgba(255,255,255,0.1))', borderRadius: '10px', maxWidth: '640px', width: '100%', padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h3 style={{ margin: 0 }}>Workspace Run Analytics (Last 30 Days)</h3>
            <button className="icon-button" onClick={() => setShowAnalytics(false)}><XCircle size={18}/></button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', marginBottom: '16px' }}>
            <div style={{ padding: '10px', background: 'var(--cys-card-subtle, rgba(255,255,255,0.03))', borderRadius: '6px' }}>
              <span style={{ fontSize: '11px', color: 'var(--muted, #9ca3af)' }}>Total launches</span>
              <div style={{ fontSize: '18px', fontWeight: 700 }}>{analyticsData.totalLaunches}</div>
            </div>
            <div style={{ padding: '10px', background: 'var(--cys-card-subtle, rgba(255,255,255,0.03))', borderRadius: '6px' }}>
              <span style={{ fontSize: '11px', color: 'var(--muted, #9ca3af)' }}>Success rate</span>
              <div style={{ fontSize: '18px', fontWeight: 700, color: '#10b981' }}>{analyticsData.successRate}%</div>
            </div>
            <div style={{ padding: '10px', background: 'var(--cys-card-subtle, rgba(255,255,255,0.03))', borderRadius: '6px' }}>
              <span style={{ fontSize: '11px', color: 'var(--muted, #9ca3af)' }}>Partial warnings</span>
              <div style={{ fontSize: '18px', fontWeight: 700 }}>{analyticsData.partialFailureLaunches}</div>
            </div>
            <div style={{ padding: '10px', background: 'var(--cys-card-subtle, rgba(255,255,255,0.03))', borderRadius: '6px' }}>
              <span style={{ fontSize: '11px', color: 'var(--muted, #9ca3af)' }}>Failed runs</span>
              <div style={{ fontSize: '18px', fontWeight: 700, color: '#ef4444' }}>{analyticsData.failedLaunches}</div>
            </div>
          </div>

          <div style={{ marginBottom: '14px' }}>
            <strong>Most used workspaces:</strong>
            {analyticsData.mostUsedWorkspaces.length === 0 ? <p className="small-muted">No runs recorded.</p> : (
              <ul style={{ margin: '6px 0', paddingLeft: '18px', fontSize: '13px' }}>
                {analyticsData.mostUsedWorkspaces.map(w => (
                  <li key={w.presetName} style={{ marginBottom: '4px' }}>
                    <strong>{w.presetName}</strong>: {w.runs} launch(es) · {w.focusMinutes} focus min planned
                  </li>
                ))}
              </ul>
            )}
          </div>

          {analyticsData.frequentAppFailures.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <strong style={{ color: '#ef4444' }}>Frequent application launch issues:</strong>
              <ul style={{ margin: '6px 0', paddingLeft: '18px', fontSize: '12px' }}>
                {analyticsData.frequentAppFailures.map((f, i) => (
                  <li key={i}>{f.appLabel} ({f.executablePath}): {f.failureCount} failure(s)</li>
                ))}
              </ul>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button className="button button-dark" onClick={() => setShowAnalytics(false)}>Close</button>
          </div>
        </div>
      </div>
    )}
  </div>;
}

function LaunchResultRow({ item }: { item: WorkspaceLaunchResult }) {
  const Icon = item.status === 'launched' ? CheckCircle2 : item.status === 'failed' ? XCircle : CircleAlert;
  return <div className="workspace-result-row"><Icon className={item.status} size={17}/><div><strong>{item.label}</strong><span>{item.message}</span></div><em className={item.status}>{item.status}</em></div>;
}

function statusLabel(status: WorkspacePreview['items'][number]['status']) {
  if (status === 'ready') return 'Ready';
  if (status === 'not-configured') return 'Optional';
  return 'Missing';
}
function scoutDescription(mode: WorkspaceConfig['scoutMode']) {
  if (mode === 'encouraging') return 'Gentle reminders and milestone celebrations.';
  if (mode === 'playful') return 'More expressive reactions and playful moments.';
  return 'Quiet presence with important milestone reactions.';
}
function capitalize(value: string) { return value.charAt(0).toUpperCase() + value.slice(1); }
