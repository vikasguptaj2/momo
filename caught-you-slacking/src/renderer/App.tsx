import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Today } from './Today.js';
import { serializeRefresh } from './refresh.js';
import { AccountSettings } from './Account.js';
import type { WorkRequest } from '../shared/work.js';
import { CalendarDays, PanelsTopLeft, MessagesSquare, ChartNoAxesCombined, Activity, ArrowUpRight, BarChart3, Check, CheckCircle2, ChevronRight, CircleHelp, Clock3, Coffee, Focus, Heart, Home, Monitor, MoreHorizontal, Pause, Play, Plus, Settings, ShieldCheck, Sparkles, PawPrint, Trophy, Trash2, X, Code2, UserRound, ListChecks, Download, Copy, AlertTriangle, Eye } from 'lucide-react';
import type { AppCategory, AppRule, DashboardData, DailyReport, UserSettings, ReflectionOutcome, DeleteHistoryOptions, HistoryDeletionCategory } from '../shared/types.js';
import OnboardingPage from './OnboardingPage.js';
import './desktop.css';
import { AriaLiveRegion, announce, useKeyboardShortcuts, KeyboardShortcutsModal } from './accessibility.js';
import { DEFAULT_DASHBOARD_LAYOUT, type DashboardWidgetId } from '../shared/customization_presets.js';
import { applyThemePreferences } from './theme_preferences.js';

const WorkspacePage = React.lazy(() => import('./WorkspacePage.js').then(m => ({ default: m.WorkspacePage })));
const P1Page = React.lazy(() => import('./P1Page.js').then(m => ({ default: m.P1Page })));
const P2Page = React.lazy(() => import('./P2Page.js').then(m => ({ default: m.P2Page })));
const MissionsPage = React.lazy(() => import('./P0Pages.js').then(m => ({ default: m.MissionsPage })));
const RoutinesPage = React.lazy(() => import('./P0Pages.js').then(m => ({ default: m.RoutinesPage })));
const ProfilePage = React.lazy(() => import('./P0Pages.js').then(m => ({ default: m.ProfilePage })));
const ScoutPage = React.lazy(() => import('./P0Pages.js').then(m => ({ default: m.ScoutPage })));

const NAV = [
  { id: 'overview', label: 'Today', icon: Home, pages: [['overview','Today'],['focus','Focus session']] },
  { id: 'scout', label: 'Scout', icon: MessagesSquare, pages: [['scout','Chat & voice'],['p1','Journal & preferences'],['checkin','Check in']] },
  { id: 'workspaces', label: 'Workspaces', icon: PanelsTopLeft, pages: [['workspaces','My workspaces'],['workspace','Applications'],['protection','Focus protection']] },
  { id: 'missions', label: 'Projects', icon: ListChecks, pages: [['missions','Projects']] },
  { id: 'calendar', label: 'Planner', icon: CalendarDays, pages: [['calendar','Calendar'],['routines','Routines'],['automation','Reminders & automation']] },
  { id: 'reports', label: 'Insights', icon: ChartNoAxesCombined, pages: [['reports','Daily report'],['activity','Activity'],['analytics','Trends & export'],['widgets','My summary']] },
  { id: 'settings', label: 'Settings', icon: Settings, pages: [['settings','Account & privacy'],['profile','Profile'],['customize','Appearance'],['apps','App rules'],['browser','Browser']] }
] as const;
type Page = typeof NAV[number]['pages'][number][0];
function groupFor(page: string) { return NAV.find(item => item.pages.some(([id]) => id === page)); }
const fmt = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds)); const h = Math.floor(total / 3600); const m = Math.floor((total % 3600) / 60); const s = total % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s).padStart(2, '0')}s`;
};
const clock = (seconds: number) => `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
const dateLabel = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
const localDate = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;

export default function App() {
  const [page, setPage] = useState<Page>('overview');
  const [work, setWork] = useState<{ request: WorkRequest; key: number }>({ request: {}, key: 0 });
  const openWork = useCallback((request: WorkRequest) => {
    setWork(old => ({ request, key: old.key + 1 }));
    setPage('workspaces');
    setError('');
  }, []);
  const [data, setData] = useState<DashboardData | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [report, setReport] = useState<DailyReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const interactiveReported = useRef(false);
  const refresh = React.useMemo(() => serializeRefresh(async () => {
    try {
      const dashboard = await window.cys.getDashboard();
      setData(dashboard);
      setSettings(dashboard.settings);
      if (!interactiveReported.current) {
        interactiveReported.current = true;
        requestAnimationFrame(() => requestAnimationFrame(() => { void window.cys.markDiagnosticsInteractive(); }));
      }
      if (dashboard?.profile) {
        document.documentElement.dataset.focusMinutes = String(dashboard.profile.defaultFocusMinutes);
        document.documentElement.dataset.breakMinutes = String(dashboard.profile.defaultBreakMinutes);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your local workspace.');
    }
  }), []);
  useEffect(() => {
    void refresh();
    const off1 = window.cys.onDashboardUpdated(() => void refresh());
    const off2 = window.cys.onMonitorStatus(() => void refresh());
    const off3 = window.cys.onWorkRequest(openWork);
    const off4 = window.cys.onNavigate(target => {
      const next = target === 'p2' ? 'automation' : target;
      if (next === 'workspaces') openWork({});
      else if (groupFor(next)) setPage(next as Page);
    });
    return () => { off1(); off2(); off3(); off4(); };
  }, [refresh, openWork]);
  useEffect(() => {
    // Setup has no live dashboard. Its completion already requests fresh data.
    if (!settings?.onboardingCompleted) return;
    let interval: number | undefined;
    const schedule = () => {
      window.clearInterval(interval);
      if (!document.hidden) interval = window.setInterval(() => void refresh(), 15000);
    };
    const refreshWhenVisible = () => {
      schedule();
      if (!document.hidden) void refresh();
    };
    schedule();
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', refreshWhenVisible); };
  }, [refresh, settings?.onboardingCompleted]);
  const [showShortcuts, setShowShortcuts] = useState(false);

  useEffect(() => {
    let alive = true;
    const applyThemesAndA11y = async () => {
      try {
        const [p1State, p2State] = await Promise.all([
          window.cys.scoutPreferences().catch(() => null),
          window.cys.p2GetEffectiveCustomization().catch(() => null)
        ]);
        if (!alive) return;

        const p1Prefs = p1State || {};
        const p2Config = p2State?.effective;
        const root = document.documentElement;

        applyThemePreferences((p2Config ?? {}) as Record<string, unknown>, Boolean(p1Prefs.highContrast));

        // Reduced motion (P1 preference, P2 config, or OS media query)
        const osReducedMotion = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
        const isReducedMotion = Boolean(p1Prefs.reducedMotion || p2Config?.reducedMotion || osReducedMotion);
        root.dataset.cysReducedMotion = String(isReducedMotion);

        // Text scale (80% to 140%)
        const scaleVal = typeof p1Prefs.textScale === 'number' ? Math.max(80, Math.min(140, p1Prefs.textScale)) : 100;
        root.style.setProperty('--cys-text-scale', String(scaleVal / 100));


      } catch {
        /* fallback */
      }
    };

    void applyThemesAndA11y();

    if (typeof window !== 'undefined' && window.matchMedia) {
      const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      const contrastQuery = window.matchMedia('(prefers-contrast: more)');
      const colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => void applyThemesAndA11y();
      motionQuery.addEventListener('change', handler);
      contrastQuery.addEventListener('change', handler);
      colorSchemeQuery.addEventListener('change', handler);
      return () => {
        alive = false;
        motionQuery.removeEventListener('change', handler);
        contrastQuery.removeEventListener('change', handler);
        colorSchemeQuery.removeEventListener('change', handler);
      };
    }

    return () => { alive = false; };
  }, []);

  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setError(''); try { await fn(); await refresh(); } catch (e) { const msg = e instanceof Error ? e.message : 'Something went wrong.'; setError(msg); announce(`Error: ${msg}`, 'assertive'); } finally { setBusy(false); } };
  const session = data?.activeSession ?? null;
  const activeBreak = data?.activeBreak ?? null;
  const [clockNow, setClockNow] = useState(Date.now());
  useEffect(() => {
    const shouldTick = session?.status === 'running' || activeBreak?.status === 'running';
    setClockNow(Date.now());
    if (!shouldTick) return;
    let id: number | undefined;
    const schedule = () => {
      window.clearInterval(id);
      if (document.hidden) return;
      setClockNow(Date.now());
      id = window.setInterval(() => setClockNow(Date.now()), 1000);
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', schedule); };
  }, [session?.status, session?.resumedAt, activeBreak?.status, activeBreak?.resumedAt]);
  const currentElapsed = session ? session.accumulatedSeconds + (session.status === 'running' && session.resumedAt ? Math.max(0, Math.floor((clockNow - new Date(session.resumedAt).getTime()) / 1000)) : 0) : 0;
  const currentBreakElapsed = activeBreak ? activeBreak.accumulatedSeconds + (activeBreak.status === 'running' && activeBreak.resumedAt ? Math.max(0, Math.floor((clockNow - new Date(activeBreak.resumedAt).getTime()) / 1000)) : 0) : 0;
  const onPage = (next: Page) => {
    if (next === 'workspaces') return openWork({});
    setPage(next);
    setError('');
  };
  const group = groupFor(page) ?? NAV[0];
  useEffect(() => {
    document.getElementById('main-content')?.scrollTo(0, 0);
  }, [page]);

  // Keyboard Shortcuts Hook
  useKeyboardShortcuts({
    '?': () => setShowShortcuts(prev => !prev),
    'Escape': () => {
      setShowShortcuts(false);
      setError('');
    },
    ' ': (e) => {
      if (session) {
        e.preventDefault();
        if (session.status === 'running') {
          void run(async () => {
            await window.cys.pauseFocus();
            announce('Focus session paused', 'polite');
          });
        } else if (session.status === 'paused') {
          void run(async () => {
            await window.cys.resumeFocus();
            announce('Focus session resumed', 'polite');
          });
        }
      }
    },
    'Alt+1': (e) => { e.preventDefault(); onPage('overview'); announce('Navigated to Today'); },
    'Alt+2': (e) => { e.preventDefault(); onPage('missions'); announce('Navigated to Missions & Projects'); },
    'Alt+3': (e) => { e.preventDefault(); onPage('routines'); announce('Navigated to Routines'); },
    'Alt+4': (e) => { e.preventDefault(); onPage('focus'); announce('Navigated to Focus Room'); },
    'Alt+5': (e) => { e.preventDefault(); onPage('workspaces'); announce('Navigated to Workspaces'); },
    'Alt+6': (e) => { e.preventDefault(); onPage('scout'); announce('Navigated to Scout Companion'); },
    'Alt+7': (e) => { e.preventDefault(); onPage('p1'); announce('Navigated to Scout Memories & Basecamp'); },
    'Alt+8': (e) => { e.preventDefault(); onPage('automation'); announce('Navigated to Reminders'); },
    'Alt+9': (e) => { e.preventDefault(); onPage('activity'); announce('Navigated to Activity'); },
    'Alt+t': (e) => {
      e.preventDefault();
      if (data) {
        void run(async () => {
          const next = !data.trackingEnabled;
          await window.cys.setTracking(next);
          announce(next ? 'Activity tracking enabled' : 'Activity tracking paused', 'polite');
        });
      }
    },
    'Alt+c': (e) => {
      e.preventDefault();
      void window.cys.openCompanion();
      announce('Opened floating Scout companion window', 'polite');
    }
  }, Boolean(settings?.onboardingCompleted));

  if ((!data || !settings) && error) return <div className="loading-screen" role="alert">{error}<button onClick={() => void refresh()}>Retry</button></div>;
  if (!data || !settings) return <div className="loading-screen" role="status"><div className="brand-mark"><Sparkles size={22}/></div><strong>Getting your space ready</strong><span>Opening your local workspace…</span></div>;

  if (!settings.onboardingCompleted) return <OnboardingPage profile={data.profile} onComplete={async (draft, start) => {
    const result = await window.cys.completeSetup(draft);
    setSettings(result.settings);
    if (draft?.workspacePreset) {
      openWork({ presetId: draft.workspacePreset === 'coding' ? 'coding-workspace-default' : 'starter-' + draft.workspacePreset, taskId: result.taskId });
    } else if (start && result.taskId && draft) {
      await run(async () => {
        await window.cys.startFocus({ taskId: result.taskId, taskTitle: draft.taskTitle.trim(), plannedMinutes: draft.taskMinutes });
        setPage('focus');
      });
    }
    await refresh();
  }}/>;

  return <div className="app-shell">
    {/* Screen Reader Announcements Live Region */}
    <AriaLiveRegion />

    {/* Accessible Skip Link for Keyboard Navigation */}
    <a href="#main-content" className="skip-link">Skip to main content</a>

    <aside className="side-rail" aria-label="Primary sidebar navigation">
      <div className="wordmark"><PawPrint size={21}/>CaughtYouSlacking</div>
      <nav aria-label="Main navigation">{NAV.map(item => <button key={item.id} onClick={() => onPage(item.id)} aria-current={group.id === item.id ? 'page' : undefined}><item.icon size={19}/>{item.label}</button>)}</nav>
      {(session || activeBreak) && <button className="side-timer" onClick={() => onPage('focus')}><Clock3 size={17}/>{activeBreak ? 'Break' : 'Focus'} {clock(activeBreak ? currentBreakElapsed : currentElapsed)}</button>}
      <button className="side-name" onClick={() => onPage('profile')}><span>{data.profile.preferredName.trim().slice(0,1).toUpperCase() || <UserRound size={17}/>}</span>{data.profile.preferredName || 'Profile'}</button>
    </aside>
    <main id="main-content" className="main-area" tabIndex={-1}>
      <header className="desk-head">
        <strong>{group.label}</strong>
        {page === 'overview' && <time>{new Intl.DateTimeFormat('en', { weekday:'long', month:'long', day:'numeric', timeZone:data.profile.timezone }).format(new Date())}</time>}
        <div className="top-actions">
          {data.trackingEnabled && <button className="tracking-state" onClick={() => onPage('activity')}><Activity size={15}/>{trackingLabel(data)}</button>}
          <button
            className="icon-button"
            title="Keyboard shortcuts (?)"
            aria-label="Open keyboard shortcuts help (Press ?)"
            onClick={() => setShowShortcuts(true)}
          >
            <CircleHelp size={17}/>
          </button>
          <button className="show-pal" title="Open floating Scout (Alt+C)" onClick={() => void run(() => window.cys.openCompanion())}><PawPrint size={16}/> Desktop Scout</button>
        </div>
      </header>
      {error && <div className="error-banner" role="alert"><CircleHelp size={16}/><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X size={15}/></button></div>}
      {data.trackingEnabled && data.monitorStatus !== 'running' && <div className="error-banner" role="status"><CircleHelp size={16}/><span>{monitorLabel(data.monitorStatus)}</span></div>}
      {group.pages.length > 1 && page !== 'overview' && <nav className="desk-tabs" aria-label={group.label}>{group.pages.map(([id, label]) => <button key={id} onClick={() => onPage(id)} aria-current={id === page ? 'page' : undefined}>{label}</button>)}</nav>}
      <React.Suspense fallback={<p className="page-content" role="status">Opening {group.label}…</p>}>
      {(page === 'overview' || page === 'scout') && <Today data={data} elapsed={activeBreak ? currentBreakElapsed : currentElapsed} busy={busy} chatOnly={page === 'scout'} run={run} open={openWork} onPage={onPage}/>}
      {page === 'widgets' && <Overview data={data} session={session} elapsed={currentElapsed} busy={busy} onPage={onPage} run={run}/>}
      {page === 'missions' && <MissionsPage/>}
      {page === 'routines' && <RoutinesPage activeSession={session} activeBreak={activeBreak} onNavigate={target => onPage(target)} />}
      {page === 'checkin' && <ScoutPage onNavigate={target => onPage(target)} />}
      {page === 'p1' && <P1Page />}
      {(page === 'calendar' || page === 'automation' || page === 'analytics' || page === 'workspace' || page === 'protection' || page === 'browser' || page === 'customize') && <P2Page key={page} tab={page}/>}
      {page === 'profile' && <ProfilePage/>}
      {page === 'focus' && <FocusPage session={session} elapsed={currentElapsed} activeBreak={activeBreak} breakElapsed={currentBreakElapsed} busy={busy} run={run} today={data.today}/>}
      {page === 'workspaces' && <WorkspacePage key={work.key} request={Object.values(work.request).some(Boolean) ? work.request : undefined} activeBreak={activeBreak} trackingEnabled={data.trackingEnabled} activeSession={session} onFocusRoom={() => onPage('focus')}/>}
      {page === 'activity' && <ActivityPage data={data} busy={busy} run={run} />}
      {page === 'reports' && <ReportsPage report={report} setReport={setReport}/>}
      {page === 'apps' && <AppsPage rules={data.rules} run={run}/>}
      {page === 'settings' && <><div className="account-area"><AccountSettings/></div><SettingsPage settings={settings} setSettings={setSettings} run={run} activeSession={session} activeBreak={activeBreak}/></>}
      </React.Suspense>
      <KeyboardShortcutsModal isOpen={showShortcuts} onClose={() => setShowShortcuts(false)} />
    </main>
  </div>;
}

function trackingLabel(data: DashboardData) {
  if (!data.trackingEnabled) return 'Tracking off';
  if (data.monitorStatus === 'running') return 'Tracking on';
  if (data.monitorStatus === 'starting') return 'Starting monitor';
  if (data.monitorStatus === 'unavailable') return 'Monitor unavailable';
  if (data.monitorStatus === 'error') return 'Monitor error';
  return 'Monitor stopped';
}
function monitorLabel(status: DashboardData['monitorStatus']) {
  if (status === 'unavailable') return 'The Windows activity monitor is unavailable on this device. Use Windows 10/11 and install the .NET 10 SDK for development, or use the packaged installer.';
  if (status === 'error') return 'The activity monitor could not start. Check that the Windows helper is built and available.';
  if (status === 'starting') return 'The Windows activity monitor is starting.';
  return 'Tracking is enabled, but the activity monitor is not running.';
}

function PageHeading({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>;
}
function Overview({ data, session, elapsed, busy, onPage, run }: { data: DashboardData; session: DashboardData['activeSession']; elapsed: number; busy: boolean; onPage: (p: Page) => void; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [task, setTask] = useState('');
  const [minutes, setMinutes] = useState(50);
  const report = data.today;
  const widgetContent: Record<DashboardWidgetId, React.ReactNode> = {
    focus: <section className="focus-card"><div className="focus-card-top"><div className="eyebrow light">{session ? 'CURRENT FOCUS SESSION' : 'READY WHEN YOU ARE'}</div><span className="live-tag"><i/>{session?.status === 'running' ? 'IN SESSION' : session?.status === 'paused' ? 'PAUSED' : 'NO SESSION'}</span></div><div className="hero-title">{session ? session.taskTitle : 'What matters most\nto you right now?'}</div><p>{session ? 'Stay with this one thing. You are doing fine.' : 'Pick one intention. We will take it one step at a time.'}</p>
      {session ? <div className="timer-row"><div className="timer-display">{clock(elapsed)}</div><div className="timer-actions">{session.status === 'running' ? <button className="button button-cream" onClick={() => void run(() => window.cys.pauseFocus())} disabled={busy}><Pause size={15}/> Pause</button> : <button className="button button-cream" onClick={() => void run(() => window.cys.resumeFocus())} disabled={busy}><Play size={15}/> Resume</button>}<button className="button button-outline-light" onClick={() => void run(() => window.cys.endFocus(true))} disabled={busy}><Check size={15}/> Finish</button></div></div> : <form className="quick-focus-form" onSubmit={e => { e.preventDefault(); if (task.trim()) void run(async () => { const saved = await window.cys.createTask({ title: task.trim() }); await window.cys.startFocus({ taskId: saved.id, taskTitle: saved.title, plannedMinutes: minutes }); setTask(''); }); }}><input value={task} onChange={e => setTask(e.target.value)} placeholder="e.g. Finish the landing page" aria-label="Focus intention"/><select value={minutes} onChange={e => setMinutes(Number(e.target.value))} aria-label="Focus duration"><option value={25}>25 min</option><option value={50}>50 min</option><option value={60}>60 min</option><option value={90}>90 min</option><option value={120}>2 hours</option></select><button className="button button-cream" disabled={busy || !task.trim()}><Play size={15}/> Start focus</button></form>}
      <div className="focus-card-bottom"><span><Sparkles size={14}/> SMALL STEPS. REAL MOMENTUM.</span><button onClick={() => onPage('focus')}>Focus room <ArrowUpRight size={14}/></button></div></section>,
    scout: <section className="companion-card-large scout-showcase"><div className="companion-card-head"><span>MEET YOUR ACCOUNTABILITY COMPANION</span><button onClick={() => void run(() => window.cys.openCompanion())} title="Open Scout's floating companion"><ArrowUpRight size={16}/></button></div><div className="scout-showcase-body"><div className="scout-portrait-wrap"><img className="scout-portrait" src="./assets/scout-hero.jpg" alt="Scout, your friendly accountability companion"/><span className="scout-paw-mark">🐾</span></div><div className="scout-intro"><div className="scout-name">Scout <span>YOUR SIDEKICK</span></div><strong>I'm rooting for you.</strong><p>I'll help you notice distractions, return to your intention and celebrate every bit of progress.</p><button className="scout-open-button" onClick={() => void run(() => window.cys.openCompanion())}>Open floating Scout <ArrowUpRight size={14}/></button></div></div><div className="buddy-status"><span><i/> HERE WITH YOU</span><span>✳ SUPPORTIVE · CURIOUS · ENCOURAGING</span></div></section>,
    stats: <section className="dashboard-stats-widget"><div className="section-title-row"><div><div className="eyebrow">THE BIG PICTURE</div><h2>Your day, in a nutshell.</h2></div><button className="text-link" onClick={() => onPage('reports')}>Full report <ArrowUpRight size={15}/></button></div><div className="stats-grid"><StatCard icon={<Clock3 size={18}/>} label="FOREGROUND APP TIME" value={fmt(report.totalActiveSeconds)} note="Observed app foreground duration" tone="orange"/><StatCard icon={<Focus size={18}/>} label="FOCUS TIME" value={fmt(report.focusSeconds)} note={`${report.sessionCount} sessions today`} tone="green"/><StatCard icon={<Coffee size={18}/>} label="DISTRACTION TIME" value={fmt(report.distractingSeconds)} note="Based on your app rules" tone="pink"/><StatCard icon={<CheckCircle2 size={18}/>} label="PRODUCTIVE TIME" value={fmt(report.productiveSeconds)} note="Apps you marked productive" tone="violet"/></div></section>,
    milestones: <section className="panel milestones-panel"><div className="panel-heading"><div><div className="eyebrow">SCOUT'S FIELD BADGES</div><h3>Little wins worth keeping.</h3></div><span className="milestone-count">{data.milestones.filter(m => m.achievedAt).length} / {data.milestones.length} earned</span></div><div className="milestone-grid">{data.milestones.map(m => <div className={`milestone-card ${m.achievedAt ? 'earned' : ''}`} key={m.code}><div className="milestone-icon"><Trophy size={17}/></div><div className="milestone-copy"><strong>{m.title}</strong><span>{m.description}</span><div className="milestone-progress"><i style={{ width: `${Math.min(100, Math.round(m.progress / m.target * 100))}%` }}/></div></div><b className="milestone-state">{m.achievedAt ? 'EARNED' : `${Math.round(m.progress / m.target * 100)}%`}</b></div>)}</div></section>,
    activity: <section className="panel activity-panel"><div className="panel-heading"><div><div className="eyebrow">RECENTLY ACTIVE</div><h3>Your activity</h3></div><button className="more-link" onClick={() => onPage('activity')}>View all <ChevronRight size={14}/></button></div>{data.recentActivity.length ? <ActivityList items={data.recentActivity.slice(0, 4)}/> : <EmptyState icon={<Activity size={20}/>} title="Your activity will show up here" copy="Enable tracking and spend a little time on your computer."/>}</section>,
    intentions: <section className="panel intention-panel"><div className="panel-heading"><div><div className="eyebrow">YOUR INTENTIONS</div><h3>Things to do</h3></div><button className="round-plus" onClick={() => onPage('focus')}><Plus size={17}/></button></div><div className="task-list">{data.tasks.filter(t => !t.completedAt).slice(0, 4).map(t => <div className="task-row" key={t.id}><span className="task-bullet"/><span>{t.title}</span><button onClick={() => void run(() => window.cys.completeTask(t.id))} title="Complete task"><Check size={14}/></button></div>)}{!data.tasks.some(t => !t.completedAt) && <div className="empty-task">No open intentions yet. Start with one small thing.</div>}</div><button className="add-task-link" onClick={() => onPage('focus')}><Plus size={14}/> Add an intention</button></section>
  };
  const layout = data.dashboardLayout ?? DEFAULT_DASHBOARD_LAYOUT;
  return <div className="page-content">
    <PageHeading eyebrow={`YOUR DAILY SPACE · ${new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(new Date()).toUpperCase()}`} title="Make today count." subtitle={`${dateLabel}. A little progress is still progress.`} action={<div className="date-chip"><span className="date-chip-dot"/> TODAY <b>{new Date().toLocaleDateString('en', { day: '2-digit' })}</b></div>}/>
    {!data.trackingEnabled && <div className="consent-banner"><div className="consent-icon"><ShieldCheck size={20}/></div><div><strong>Your focus, your boundaries.</strong><p>Activity tracking is off. Enable it when you're ready. Your activity stays local, and no keystrokes or screenshots are collected.</p></div><button className="button button-dark" onClick={() => void run(() => window.cys.setTracking(true))} disabled={busy}>Enable tracking <ChevronRight size={15}/></button></div>}
    {(!data.profile.currentGoal.trim() || data.profile.preferredName === 'Friend') && <div className="consent-banner profile-setup-banner"><div className="consent-icon"><Heart size={20}/></div><div><strong>Give Scout a little context.</strong><p>Set your preferred name, main goal and working hours. Scout uses these preferences to keep ambient interactions relevant.</p></div><button className="button button-dark" onClick={() => onPage('profile')}>Set up profile <ChevronRight size={15}/></button></div>}
    <div className="overview-widgets">{layout.filter(item => item.visible).map(item => <div className={`overview-widget overview-widget-${item.id}`} key={item.id}>{widgetContent[item.id]}</div>)}</div>
  </div>;
}
function StatCard({ icon, label, value, note, tone }: { icon: React.ReactNode; label: string; value: string; note: string; tone: string }) { return <div className="stat-card"><div className={`stat-icon ${tone}`}>{icon}</div><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-note">{note}</div></div>; }
function ActivityList({ items }: { items: DashboardData['recentActivity'] }) {
  return (
    <div className="activity-list" role="list" aria-label="Recent activity log">
      {items.map(item => (
        <div className="activity-row" key={item.id} role="listitem">
          <div className={`app-icon ${item.category}`} aria-hidden="true"><Monitor size={15}/></div>
          <div className="activity-meta">
            <strong>{item.appName.replace(/\.exe$/i, '')}</strong>
            <span>{item.windowTitle || 'Window title not recorded'}</span>
          </div>
          <span className={`category-tag ${item.category}`} title={`Categorized as ${item.category}`}>
            {item.category === 'productive' && <CheckCircle2 size={11} aria-hidden="true" />}
            {item.category === 'distracting' && <AlertTriangle size={11} aria-hidden="true" />}
            {item.category === 'unclassified' && <CircleHelp size={11} aria-hidden="true" />}
            <span>{item.category}</span>
          </span>
          <b className="activity-time">{fmt(item.durationSeconds)}</b>
        </div>
      ))}
    </div>
  );
}
function EmptyState({ icon, title, copy }: { icon: React.ReactNode; title: string; copy: string }) { return <div className="empty-state"><div>{icon}</div><strong>{title}</strong><p>{copy}</p></div>; }

function FocusPage({ session, elapsed, activeBreak, breakElapsed, busy, run, today }: { session: DashboardData['activeSession']; elapsed: number; activeBreak: DashboardData['activeBreak']; breakElapsed: number; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void>; today?: DashboardData['today'] }) {
  const [title, setTitle] = useState(''); const [minutes, setMinutes] = useState(() => Math.max(5,Math.min(240,Number(document.documentElement.dataset.focusMinutes)||50)));
  const preferredBreakMinutes = Math.max(1,Math.min(90,Number(document.documentElement.dataset.breakMinutes)||10));
  const [meetingWarning, setMeetingWarning] = useState<import('../shared/types.js').MeetingOverlapWarning | null>(null);

  useEffect(() => {
    let alive = true;
    window.cys.p2CheckMeetingOverlap(minutes)
      .then(res => { if (alive) setMeetingWarning(res.hasOverlap ? res : null); })
      .catch(() => { if (alive) setMeetingWarning(null); });
    return () => { alive = false; };
  }, [minutes]);

  const [step, setStep] = useState('');
  const [stepSaved, setStepSaved] = useState(false);
  const [reflectionSessionId, setReflectionSessionId] = useState<string | null>(null);
  const [reflectionLinkedTaskId, setReflectionLinkedTaskId] = useState<string | null>(null);
  const [reflectionOutcome, setReflectionOutcome] = useState<ReflectionOutcome>('completed');
  const [reflectionNote, setReflectionNote] = useState('');
  const [reflectionNextAction, setReflectionNextAction] = useState('');
  const [markTaskComplete, setMarkTaskComplete] = useState(false);
  const [breakOutcome, setBreakOutcome] = useState('rested');
  const [breakNote, setBreakNote] = useState('');
  const [showBreakReflection, setShowBreakReflection] = useState(false);
  const saveReflection = () => {
    if (!reflectionSessionId) return;
    void run(async () => {
      await window.cys.saveSessionReflection({
        sessionId: reflectionSessionId,
        outcome: reflectionOutcome,
        note: reflectionNote,
        nextAction: reflectionNextAction,
        markTaskComplete
      });
      setReflectionSessionId(null);
      setReflectionLinkedTaskId(null);
      setReflectionNote('');
      setReflectionNextAction('');
      setMarkTaskComplete(false);
    });
  };
  const finishSession = () => {
    if (!session) return;
    const id = session.id;
    const tId = session.taskId;
    void run(async () => {
      await window.cys.endFocus(true);
      announce('Focus session completed. Take a moment to reflect on your progress.', 'polite');
      setReflectionSessionId(id);
      setReflectionLinkedTaskId(tId);
    });
  };
  const finishBreak = () => {
    void run(async () => {
      await window.cys.endBreak(true, { outcome: breakOutcome, note: breakNote });
      announce('Break completed. Welcome back.', 'polite');
      setShowBreakReflection(false);
      setBreakNote('');
    });
  };
  const remaining = session ? Math.max(0, session.plannedMinutes * 60 - elapsed) : 0;
  const planReached = Boolean(session && remaining === 0);
  const breakRemaining = activeBreak ? Math.max(0, activeBreak.plannedMinutes * 60 - breakElapsed) : 0;
  return <div className="page-content"><PageHeading eyebrow="FOCUS ROOM" title="One thing at a time." subtitle="Give your attention somewhere meaningful to go."/>
    {activeBreak && <section className="panel p0-panel break-active-panel"><div className="eyebrow">{activeBreak.kind.toUpperCase()} BREAK</div><h3>Take a moment away from work.</h3><div className="big-timer">{clock(breakRemaining)}</div><div className="timer-progress"><span style={{ width: `${Math.min(100, breakElapsed / (activeBreak.plannedMinutes * 60) * 100)}%` }}/></div><div className="timer-subline"><span>{fmt(breakElapsed)} elapsed</span><span>{activeBreak.plannedMinutes} min planned</span></div>
      {showBreakReflection && <div className="p0-form-grid" style={{margin:'12px 0'}}><label>How was your break?<select value={breakOutcome} onChange={e=>setBreakOutcome(e.target.value)}><option value="rested">Rested & refreshed</option><option value="stretched">Stretched / moved</option><option value="hydrated">Drank water / stepped away</option><option value="screen_break">Took eyes off screen</option></select></label><label className="p0-wide">Break note (optional)<input value={breakNote} onChange={e=>setBreakNote(e.target.value)} maxLength={140} placeholder="e.g. Stepped onto balcony, feeling recharged"/></label></div>}
      <div className="focus-room-actions">
        {activeBreak.status === 'running' ? <button className="button button-light" onClick={() => void run(async () => { await window.cys.pauseBreak(); announce('Break paused', 'polite'); })} disabled={busy}><Pause size={15}/> Pause break</button> : <button className="button button-dark" onClick={() => void run(async () => { await window.cys.resumeBreak(); announce('Break resumed', 'polite'); })} disabled={busy}><Play size={15}/> Resume break</button>}
        {!showBreakReflection ? <button className="button button-light" onClick={()=>setShowBreakReflection(true)}>Add break note</button> : null}
        <button className="button button-dark" onClick={finishBreak} disabled={busy}>Finish break</button>
        <button className="button button-ghost" onClick={() => void run(async () => { await window.cys.endBreak(false); announce('Break cancelled', 'polite'); })} disabled={busy}>Cancel break</button>
      </div><p className="small-muted">Your focus session stays safely paused until you choose to resume it.</p></section>}
    {reflectionSessionId && (
      <section className="panel p0-panel focus-reflection">
        <div className="eyebrow">SESSION REFLECTION</div>
        <h3>What happened in that session?</h3>
        <p className="small-muted">A short reflection helps separate time spent from real progress. This is completely optional.</p>
        <div className="p0-form-grid">
          <label>
            Session outcome
            <select value={reflectionOutcome} onChange={e => setReflectionOutcome(e.target.value as ReflectionOutcome)}>
              <option value="completed">Completed intended work</option>
              <option value="partial">Made partial progress</option>
              <option value="changed_plan">Changed plan during session</option>
              <option value="interrupted">Interrupted / cut short</option>
              <option value="other">Other / exploratory</option>
            </select>
          </label>
          <label className="p0-wide">
            What did you accomplish or learn? (optional)
            <textarea
              rows={2}
              value={reflectionNote}
              onChange={e => setReflectionNote(e.target.value)}
              maxLength={2000}
              placeholder="A brief note on progress, breakthroughs, or roadblocks"
            />
          </label>
          <label className="p0-wide">
            Next action when you return (optional)
            <input
              value={reflectionNextAction}
              onChange={e => setReflectionNextAction(e.target.value)}
              maxLength={500}
              placeholder="e.g. Write integration test for cache layer"
            />
          </label>
          {reflectionLinkedTaskId && (
            <label className="p0-wide" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={markTaskComplete}
                onChange={e => setMarkTaskComplete(e.target.checked)}
                style={{ width: 'auto' }}
              />
              <span><strong>Mark linked task as completed</strong> <small style={{ color: 'var(--text-muted)' }}>(Optional: timers never automatically complete tasks)</small></span>
            </label>
          )}
        </div>
        <div className="p0-actions">
          <button className="button button-light" onClick={() => { setReflectionSessionId(null); setReflectionLinkedTaskId(null); setReflectionNote(''); setReflectionNextAction(''); setMarkTaskComplete(false); }}>
            Skip reflection
          </button>
          <button className="button button-dark" onClick={saveReflection}>
            Save reflection
          </button>
        </div>
      </section>
    )}
    {session && <form className="leave-step" onSubmit={e => {
      e.preventDefault();
      void run(async () => {
        await window.cys.createBreadcrumb({ taskId: session.taskId, sessionId: session.id, text: step.trim() });
        setStepSaved(true);
        setStep('');
      });
    }}><label htmlFor="next-action">Next step</label><input id="next-action" placeholder="Where should we pick up?" maxLength={500} value={step} onChange={e => {setStep(e.target.value); setStepSaved(false);}}/>
      <button className="button button-dark" disabled={busy || !step.trim()}>Save</button>{stepSaved && <span role="status">Saved</span>}</form>}
    <div className="focus-room-layout"><section className="panel focus-room-main">{session ? <><div className="session-status"><span className="status-badge-wrap">{session.status === 'running' ? <Play size={13} style={{ color: '#87a98b' }} aria-hidden="true" /> : <Pause size={13} style={{ color: '#d39c65' }} aria-hidden="true" />}<span className={`status-badge ${session.status}`}/>{session.status === 'running' ? 'YOU ARE IN A FOCUS SESSION' : 'SESSION PAUSED'}</span></div><div className="focus-room-task">{session.taskTitle}</div><div className="big-timer">{clock(remaining)}</div><div className="timer-progress"><span style={{ width: `${Math.min(100, elapsed / (session.plannedMinutes * 60) * 100)}%` }}/></div><div className="timer-subline"><span>{fmt(elapsed)} elapsed</span><span>{session.plannedMinutes} min planned</span></div>{planReached && <div className="success-banner">Your planned focus block is complete. You can extend it or finish and reflect on your progress.</div>}<div className="focus-room-actions">{session.status === 'running' ? <button className="button button-dark" onClick={() => void run(async () => { await window.cys.pauseFocus(); announce('Focus session paused', 'polite'); })} disabled={busy}><Pause size={16}/> Pause session</button> : <button className="button button-dark" onClick={() => void run(async () => { await window.cys.resumeFocus(); announce('Focus session resumed', 'polite'); })} disabled={busy || Boolean(activeBreak)}><Play size={16}/> Resume session</button>}{planReached && session.status === 'running' && <button className="button button-light" onClick={() => void run(() => window.cys.extendFocus(10))} disabled={busy}>Add 10 minutes</button>}{session.status === 'running' && !activeBreak && <><button className="button button-light" onClick={() => void run(async () => { await window.cys.startBreak({ plannedMinutes: preferredBreakMinutes, kind: 'short' }); announce(`Started ${preferredBreakMinutes} minute break`, 'polite'); })} disabled={busy}>{preferredBreakMinutes} min break</button><button className="button button-light" onClick={() => void run(async () => { await window.cys.startBreak({ plannedMinutes: Math.min(90,preferredBreakMinutes*2), kind: 'long' }); announce(`Started ${Math.min(90, preferredBreakMinutes*2)} minute break`, 'polite'); })} disabled={busy}>{Math.min(90,preferredBreakMinutes*2)} min break</button></>}<button className="button button-light" onClick={finishSession} disabled={busy || Boolean(activeBreak)}><Check size={16}/> Complete & reflect</button><button className="button button-ghost" onClick={() => void run(async () => { await window.cys.endFocus(false); announce('Focus session ended early', 'polite'); })} disabled={busy || Boolean(activeBreak)}>End early</button></div></> : <><div className="empty-focus-art">✳</div>{activeBreak && <div className="success-banner">Finish your break before starting another focus session.</div>}<div className="eyebrow">MAKE A LITTLE SPACE FOR YOURSELF</div><h2>What would you like to focus on?</h2><p>Pick a task. Set a time. We'll be right here with you.</p><form className="focus-create-form" onSubmit={e => { e.preventDefault(); if (title.trim()) void run(async () => { const saved = await window.cys.createTask({ title: title.trim() }); await window.cys.startFocus({ taskId: saved.id, taskTitle: saved.title, plannedMinutes: minutes }); announce(`Focus session started for ${saved.title}`, 'polite'); setTitle(''); }); }}><label>YOUR INTENTION<input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Study data structures"/></label><label>SESSION LENGTH<select value={minutes} onChange={e => setMinutes(Number(e.target.value))}><option value={25}>25 minutes</option><option value={50}>50 minutes</option><option value={60}>60 minutes</option><option value={90}>90 minutes</option><option value={120}>120 minutes</option><option value={180}>180 minutes</option><option value={240}>240 minutes</option></select></label>{meetingWarning && (<div className="p2-callout" style={{ margin: '10px 0', borderLeft: '3px solid #f59e0b', background: 'rgba(245, 158, 11, 0.1)', padding: '10px', borderRadius: '4px' }}><div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#b45309' }}><AlertTriangle size={16} /><strong>Meeting Conflict Ahead</strong></div><p style={{ margin: '4px 0', fontSize: '13px' }}>{meetingWarning.warningMessage}</p>{(meetingWarning.safeFocusMinutes ?? 0) > 0 && (<button type="button" className="button button-light" style={{ marginTop: '6px', fontSize: '12px', padding: '3px 8px' }} onClick={() => setMinutes(meetingWarning.safeFocusMinutes!)}>Adjust duration to {meetingWarning.safeFocusMinutes} min</button>)}</div>)}<button className="button button-dark" disabled={busy || !title.trim() || Boolean(activeBreak)}><Play size={16}/> Start focus session</button></form></>}</section><aside className="focus-side"><div className="panel focus-note"><div className="note-icon"><Heart size={19}/></div><div className="eyebrow">A SMALL REMINDER</div><h3>You don't have to do it all. Just the next thing.</h3><p>Progress isn't always loud. Sometimes it's just choosing to come back to what matters.</p></div><div className="panel focus-guidelines"><div className="eyebrow">YOUR FOCUS CHECKLIST</div>{['Know what you want to finish','Keep one task in front of you','Take a break when you need one','Celebrate showing up'].map((t,i)=><div key={t}><span>{String(i+1).padStart(2,'0')}</span>{t}</div>)}</div></aside></div>
    <section className="panel" style={{ marginTop: '16px' }}>
      <div className="panel-heading">
        <div>
          <div className="eyebrow">FOCUS HISTORY</div>
          <h3>Today's sessions</h3>
        </div>
        <span className="muted-caption">{today?.sessionCount ?? 0} sessions today</span>
      </div>
      {(today?.sessionCount ?? 0) === 0 ? (
        <div className="empty-state" style={{ padding: '24px', textAlign: 'center' }}>
          <Clock3 size={24} style={{ margin: '0 auto 8px', color: 'var(--accent, #6366f1)' }} />
          <strong>No focus history recorded yet today</strong>
          <p style={{ maxWidth: '480px', margin: '4px auto' }}>
            Start your first focus session above. Scout will join you, track your intentional work time, and help you reflect when you're done.
          </p>
        </div>
      ) : (
        <p className="small-muted" style={{ margin: '8px 0' }}>
          You have completed {today?.sessionCount} focus session{today?.sessionCount === 1 ? '' : 's'} today with {fmt(today?.focusSeconds ?? 0)} total focus time.
        </p>
      )}
    </section>
  </div>;
}

function ActivityPage({ data, busy, run }: { data: DashboardData; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  return <div className="page-content">
    <PageHeading
      eyebrow="ACTIVITY AWARENESS"
      title="Where your time went."
      subtitle="A clear picture of the apps that had your attention."
      action={
        <div className="tracking-control-wrap">
          <div className={`tracking-pill ${data.trackingEnabled && data.monitorStatus === 'running' ? 'is-on' : ''}`}><span className="status-dot"/>{trackingLabel(data)}</div>
          <button className="tracking-toggle-btn" onClick={() => void run(() => window.cys.setTracking(!data.trackingEnabled))} disabled={busy} title={data.trackingEnabled ? 'Pause activity tracking' : 'Resume activity tracking'}>
            {data.trackingEnabled ? <><Pause size={12}/> Pause</> : <><Play size={12}/> Start</>}
          </button>
        </div>
      }
    />
    <section className="panel full-panel">
      <div className="panel-heading">
        <div><div className="eyebrow">RECENT APP ACTIVITY</div><h3>Activity timeline</h3></div>
        <span className="muted-caption">Most recent first</span>
      </div>
      {data.recentActivity.length ? <ActivityList items={data.recentActivity}/> : <EmptyState icon={<Activity size={20}/>} title="Nothing tracked yet" copy="Turn on tracking to start building your activity timeline."/>}
    </section>
    <div className="notice-row"><ShieldCheck size={17}/><span>Only foreground application names are collected by default. Window titles are optional and off by default.</span></div>
  </div>;
}

function ReportsPage({ report, setReport }: { report: DailyReport | null; setReport: React.Dispatch<React.SetStateAction<DailyReport | null>> }) {
  const [date, setDate] = useState(localDate(new Date()));
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [showTableView, setShowTableView] = useState(false);
  const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    void window.cys.getReport(date, userTz)
      .then(value => { if (active) setReport(value); })
      .catch(error => { if (active) setLoadError(error instanceof Error ? error.message : 'Could not load this report.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [date, userTz, setReport]);

  if (loading || ((!report || report.date !== date) && !loadError)) {
    return (
      <div className="page-content">
        <PageHeading eyebrow="YOUR PROGRESS" title="The bigger picture." subtitle="Notice what is working, then keep going."/>
        <div className="panel report-loading">Putting your day together…</div>
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="page-content">
        <PageHeading eyebrow="YOUR PROGRESS" title="The bigger picture." subtitle="Notice what is working, then keep going."/>
        <div className="panel report-loading">{loadError}</div>
      </div>
    );
  }
  if (!report) {
    return (
      <div className="page-content">
        <PageHeading eyebrow="YOUR PROGRESS" title="The bigger picture." subtitle="Notice what is working, then keep going."/>
        <div className="panel report-loading">No report data is available for this date.</div>
      </div>
    );
  }

  const bars = [
    { label: 'Productive', value: report.productiveSeconds, color: 'var(--green)' },
    { label: 'Distracting', value: report.distractingSeconds, color: 'var(--pink)' },
    { label: 'Unclassified', value: report.unclassifiedSeconds, color: 'var(--purple)' }
  ];

  const isEmptyDay = report.totalActiveSeconds === 0 && report.sessionCount === 0 && report.plannedMissions === 0 && report.breakSeconds === 0;

  return (
    <div className="page-content">
      <PageHeading
        eyebrow={`YOUR PROGRESS · ${userTz}`}
        title="The bigger picture."
        subtitle="Notice what is working, then keep going."
        action={
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '11px', color: 'var(--muted)' }}>Timezone: {userTz}</span>
            <input type="date" className="date-input" value={date} onChange={e => setDate(e.target.value)}/>
          </div>
        }
      />

      <div className="privacy-banner-card">
        <ShieldCheck size={18} />
        <div>
          <strong>Application Foreground Time Notice</strong>
          <div>All observed metrics represent foreground application presence on this device. They are not an evaluation of attention, effort, focus quality, or work output. Idle time beyond your configured threshold is strictly excluded from active totals.</div>
        </div>
      </div>

      {isEmptyDay && (
        <div className="panel" style={{ padding: '24px', textAlign: 'center', marginBottom: '16px' }}>
          <div className="eyebrow">NO RECORDED DATA</div>
          <h3 style={{ margin: '8px 0' }}>No activity recorded for {report.date}</h3>
          <p className="small-muted" style={{ maxWidth: '520px', margin: '0 auto' }}>
            Zero recorded data indicates that tracking was paused or no application was active during this calendar day. Empty data is never interpreted as failure or inactivity.
          </p>
        </div>
      )}

      <div className="report-highlight">
        <div>
          <div className="eyebrow light">OBSERVED APPLICATION FOREGROUND TIME</div>
          <div className="report-big-number">{fmt(report.totalActiveSeconds)}</div>
          <p>
            Observed foreground application duration. Long idle periods ({fmt(report.idleSeconds)}) are excluded from foreground active totals after your configured idle threshold.
          </p>
        </div>
        <div className="report-highlight-side">
          <span>FOCUS TIME (ACCUMULATED / PLANNED)</span>
          <strong>{fmt(report.focusSeconds)} / {fmt(report.focusPlannedSeconds)}</strong>
          <span>SESSIONS (STARTED / COMPLETED / EARLY)</span>
          <strong>{report.sessionCount} started · {report.completedSessions} finished · {report.sessionsEndedEarly} early</strong>
        </div>
      </div>

      <div className="report-grid">
        <section className="panel" aria-labelledby="activity-breakdown-heading">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
            <div>
              <div className="eyebrow">ACTIVITY BREAKDOWN</div>
              <h3 id="activity-breakdown-heading" style={{ margin: '4px 0 0' }}>How your time was classified.</h3>
            </div>
            <button
              type="button"
              className="button button-light"
              style={{ fontSize: '11px', padding: '3px 8px', height: '28px' }}
              onClick={() => {
                const next = !showTableView;
                setShowTableView(next);
                announce(next ? 'Switched to accessible data table view' : 'Switched to visual chart view', 'polite');
              }}
              aria-expanded={showTableView}
              aria-controls="report-activity-data"
            >
              <BarChart3 size={13} aria-hidden="true" />
              <span>{showTableView ? 'Chart View' : 'Table View'}</span>
            </button>
          </div>

          {!showTableView ? (
            <div className="bar-stack" role="img" aria-label="Visual breakdown of observed foreground duration across productive, distracting, and unclassified categories">
              {bars.map(b => (
                <div className="bar-line" key={b.label}>
                  <div className="bar-label">
                    <span>{b.label}</span>
                    <b>{fmt(b.value)}</b>
                  </div>
                  <div className="bar-track">
                    <span style={{ width: `${report.totalActiveSeconds ? (b.value / report.totalActiveSeconds) * 100 : 0}%`, background: b.color }}/>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Accessible Data Table (Visible when toggled, or always available to screen-readers) */}
          <div
            id="report-activity-data"
            className={showTableView ? 'report-table-visible' : 'sr-only'}
            style={showTableView ? { margin: '18px 0 12px' } : undefined}
          >
            <table
              style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}
              aria-label="Observed foreground activity breakdown table"
            >
              <caption className="sr-only">Observed foreground duration breakdown across productive, distracting, and unclassified categories</caption>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--line)', textAlign: 'left' }}>
                  <th scope="col" style={{ padding: '6px 4px', color: 'var(--muted)', fontWeight: 600 }}>Category</th>
                  <th scope="col" style={{ padding: '6px 4px', color: 'var(--muted)', fontWeight: 600, textAlign: 'right' }}>Foreground Duration</th>
                  <th scope="col" style={{ padding: '6px 4px', color: 'var(--muted)', fontWeight: 600, textAlign: 'right' }}>Share</th>
                </tr>
              </thead>
              <tbody>
                {bars.map(b => {
                  const pct = report.totalActiveSeconds ? Math.round((b.value / report.totalActiveSeconds) * 100) : 0;
                  return (
                    <tr key={b.label} style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.05)' }}>
                      <th scope="row" style={{ padding: '8px 4px', fontWeight: 600, textAlign: 'left' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: b.color, display: 'inline-block' }} aria-hidden="true" />
                          {b.label}
                        </span>
                      </th>
                      <td style={{ padding: '8px 4px', textAlign: 'right', fontFamily: 'Consolas, monospace' }}>{fmt(b.value)}</td>
                      <td style={{ padding: '8px 4px', textAlign: 'right', fontFamily: 'Consolas, monospace' }}>{pct}%</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr style={{ borderTop: '2px solid var(--line)', fontWeight: 700 }}>
                  <th scope="row" style={{ padding: '8px 4px', textAlign: 'left' }}>Total Observed Active</th>
                  <td style={{ padding: '8px 4px', textAlign: 'right', fontFamily: 'Consolas, monospace' }}>{fmt(report.totalActiveSeconds)}</td>
                  <td style={{ padding: '8px 4px', textAlign: 'right', fontFamily: 'Consolas, monospace' }}>100%</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <p className="small-muted">App categories are based on user-defined rules. Unclassified time is never assumed to be unproductive or slacking.</p>
        </section>

        <section className="panel">
          <div className="eyebrow">SESSION CHECK-IN</div>
          <h3>Showing up matters.</h3>
          <div className="report-count"><strong>{report.sessionCount}</strong><span>focus sessions started</span></div>
          <div className="report-count"><strong>{report.completedSessions}</strong><span>sessions completed to plan</span></div>
          <div className="report-count"><strong>{report.sessionsEndedEarly}</strong><span>sessions ended early</span></div>
          <div className="report-count"><strong>{report.distractionCount}</strong><span>distraction reminders prompted</span></div>
        </section>
      </div>

      <div className="stats-grid report-extra-stats">
        <StatCard icon={<CheckCircle2 size={18}/>} label="DAILY MISSIONS" value={`${report.completedMissions}/${report.plannedMissions}`} note={`${report.carriedForwardMissions} carried forward`} tone="green"/>
        <StatCard icon={<Coffee size={18}/>} label="TIMED BREAKS" value={`${report.completedBreaks} done`} note={`${fmt(report.breakSeconds)} actual / ${fmt(report.breakPlannedSeconds)} planned`} tone="pink"/>
        <StatCard icon={<Clock3 size={18}/>} label="LONG IDLE TIME" value={fmt(report.idleSeconds)} note="Excluded from foreground totals" tone="orange"/>
        <StatCard icon={<ArrowUpRight size={18}/>} label="RETURNED TO FOCUS" value={`${report.successfulRecoveries}/${report.recoveryPrompts}`} note="Prompts followed by restart" tone="violet"/>
      </div>

      <section className="panel full-panel" style={{ marginTop: '16px' }}>
        <div className="panel-heading">
          <div>
            <div className="eyebrow">RECOVERY & ACCOUNTABILITY ACTIONS</div>
            <h3>Distraction reminder responses</h3>
          </div>
          <span className="muted-caption">{report.distractionCount} total reminders</span>
        </div>
        <div className="report-recovery-grid">
          <div className="report-recovery-chip"><span>Restart focus</span><strong>{report.recoveryActions.restart}</strong></div>
          <div className="report-recovery-chip"><span>Take timed break</span><strong>{report.recoveryActions.break}</strong></div>
          <div className="report-recovery-chip"><span>Allowed intentionally</span><strong>{report.recoveryActions.intentional}</strong></div>
          <div className="report-recovery-chip"><span>Dismissed</span><strong>{report.recoveryActions.dismiss}</strong></div>
          <div className="report-recovery-chip"><span>Snoozed</span><strong>{report.recoveryActions.snooze}</strong></div>
          <div className="report-recovery-chip"><span>Replanned task</span><strong>{report.recoveryActions.replan}</strong></div>
        </div>
      </section>

      <section className="panel full-panel" style={{ marginTop: '16px' }}>
        <div className="eyebrow">TOP APPLICATIONS</div>
        <h3>Where foreground time was recorded.</h3>
        {report.topApps.length ? (
          report.topApps.map(app => (
            <div className="top-app-row" key={app.appName}>
              <span>{app.appName.replace(/\.exe$/i, '')}</span>
              <span className={`category-tag ${app.category}`} title={`Categorized as ${app.category}`}>
                {app.category === 'productive' && <CheckCircle2 size={11} aria-hidden="true" />}
                {app.category === 'distracting' && <AlertTriangle size={11} aria-hidden="true" />}
                {app.category === 'unclassified' && <CircleHelp size={11} aria-hidden="true" />}
                <span>{app.category}</span>
              </span>
              <strong>{fmt(app.durationSeconds)}</strong>
            </div>
          ))
        ) : (
          <p className="small-muted">No foreground application activity recorded for this date.</p>
        )}
      </section>

      <section className="panel full-panel" style={{ marginTop: '16px' }}>
        <div className="panel-heading">
          <div>
            <div className="eyebrow">SELF-REPORTED REFLECTIONS & CHECK-INS</div>
            <h3>Your words, not algorithms</h3>
          </div>
          <span className="muted-caption">Explicit self-reports only</span>
        </div>
        <p className="small-muted" style={{ marginBottom: '12px' }}>
          Check-ins and reflections are entered voluntarily by you. They are never inferred from foreground activity, process monitoring, or heuristic scoring.
        </p>

        {Boolean(report.checkins?.length || report.reflections?.length) ? (
          <div className="report-checkin-list">
            {report.checkins?.map(c => (
              <div className="report-checkin-card" key={c.id}>
                <div>
                  <strong>Mood: {c.mood} · Energy: {c.energy}/5 · Motivation: {c.motivation}/5</strong>
                  <div style={{ color: 'var(--muted)', fontSize: '10px', marginTop: '2px' }}>
                    Support: {c.supportStyle.replace(/_/g, ' ')}{c.note ? ` — "${c.note}"` : ''}
                  </div>
                </div>
                <small style={{ color: 'var(--muted)' }}>{c.createdAt.slice(11, 16)}</small>
              </div>
            ))}
            {report.reflections?.map(r => (
              <div className="report-checkin-card" key={r.id}>
                <div>
                  <strong>Focus reflection: {r.outcome.replace(/_/g, ' ')}</strong>
                  <div style={{ color: 'var(--muted)', fontSize: '10px', marginTop: '2px' }}>
                    {r.note ? `"${r.note}"` : 'No note'}{r.nextAction ? ` · Next: ${r.nextAction}` : ''}
                  </div>
                </div>
                <small style={{ color: 'var(--muted)' }}>{r.createdAt.slice(11, 16)}</small>
              </div>
            ))}
          </div>
        ) : (
          <p className="small-muted">No self-reported check-ins or reflections recorded for this date.</p>
        )}
      </section>
    </div>
  );
}

function AppsPage({ rules, run }: { rules: AppRule[]; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [appName, setAppName] = useState(''); const [category, setCategory] = useState<AppCategory>('productive');
  return <div className="page-content"><PageHeading eyebrow="YOUR OWN RULES" title="You decide what counts." subtitle="The same app can help one person and distract another. Your rules, your call."/><section className="panel full-panel"><div className="panel-heading"><div><div className="eyebrow">ADD AN APPLICATION</div><h3>Set a new app rule</h3></div></div><form className="rule-form" onSubmit={e => { e.preventDefault(); if (appName.trim()) void run(() => window.cys.saveRule({ appName: appName.trim(), category })).then(() => setAppName('')); }}><input value={appName} onChange={e => setAppName(e.target.value)} placeholder="Application name, e.g. chrome.exe"/><select value={category} onChange={e => setCategory(e.target.value as AppCategory)}><option value="productive">Productive</option><option value="distracting">Distracting</option><option value="unclassified">Unclassified</option></select><button className="button button-dark" disabled={!appName.trim()}><Plus size={15}/> Save rule</button></form></section><section className="panel full-panel"><div className="panel-heading"><div><div className="eyebrow">YOUR APP LIBRARY</div><h3>Application classifications</h3></div><span className="muted-caption">{rules.length} rules</span></div><div className="rules-list">{rules.map(rule => <div className="rule-row" key={rule.appName}><div className={`app-icon ${rule.category}`}><Monitor size={15}/></div><strong>{rule.appName}</strong><span className={`category-tag ${rule.category}`}>{rule.category}</span><button className="remove-rule" onClick={() => void run(() => window.cys.deleteRule(rule.appName))} title="Remove rule"><Trash2 size={15}/></button></div>)}</div><p className="small-muted">Anything without a rule remains unclassified. No assumptions are made about browsers, video players or communication tools.</p></section></div>;
}

function SettingsPage({
  settings,
  setSettings,
  run,
  activeSession,
  activeBreak
}: {
  settings: UserSettings;
  setSettings: (s: UserSettings) => void;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  activeSession?: DashboardData['activeSession'];
  activeBreak?: DashboardData['activeBreak'];
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState<HistoryDeletionCategory[]>([]);
  const [deleteMode, setDeleteMode] = useState<'all' | 'custom'>('all');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportMessage, setExportMessage] = useState('');
  const [exportError, setExportError] = useState('');
  const [readiness, setReadiness] = useState<import('../shared/types.js').SystemReadiness | null>(null);
  const [performanceDiagnostics, setPerformanceDiagnostics] = useState<import('../shared/types.js').PerformanceDiagnosticsSnapshot | null>(null);
  const [diagnosticsPreview, setDiagnosticsPreview] = useState('');
  const [diagMessage, setDiagMessage] = useState('');

  const isSessionActive = Boolean(
    (activeSession && activeSession.status !== 'completed' && activeSession.status !== 'cancelled') ||
    (activeBreak && activeBreak.status !== 'completed' && activeBreak.status !== 'cancelled')
  );

  useEffect(() => {
    void window.cys.getSystemReadiness().then(setReadiness).catch(() => {});
    void window.cys.getPerformanceDiagnostics().then(setPerformanceDiagnostics).catch(() => {});
  }, []);

  const refreshDiagnostics = async () => {
    try {
      const [health, metrics] = await Promise.all([window.cys.getSystemReadiness(), window.cys.getPerformanceDiagnostics()]);
      setReadiness(health);
      setPerformanceDiagnostics(metrics);
      setDiagMessage('Diagnostics refreshed locally.');
    } catch { setDiagMessage('Could not refresh diagnostics.'); }
  };

  const previewDiagnostics = async () => {
    try {
      const preview = await window.cys.getSanitizedDiagnostics();
      setDiagnosticsPreview(preview);
      setDiagMessage('Review the sanitized bundle preview before saving or copying it.');
    } catch { setDiagMessage('Could not prepare the diagnostics preview.'); }
  };

  const saveDiagnostics = async () => {
    try {
      const path = await window.cys.exportDiagnosticBundle();
      if (path) setDiagMessage(`Sanitized diagnostic bundle saved to ${path}`);
    } catch { setDiagMessage('Could not save the diagnostic bundle.'); }
  };

  const copyDiagnostics = async () => {
    try {
      const report = diagnosticsPreview || await window.cys.getSanitizedDiagnostics();
      await navigator.clipboard.writeText(report);
      setDiagMessage('Sanitized diagnostic report copied to clipboard.');
      setTimeout(() => setDiagMessage(''), 4000);
    } catch {
      setDiagMessage('Could not copy diagnostics.');
    }
  };

  const exportData = async () => {
    setExportBusy(true);
    setExportError('');
    setExportMessage('');
    try {
      const path = await window.cys.exportData();
      if (path) setExportMessage(`Backup saved to ${path}`);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Could not export local data.');
    } finally {
      setExportBusy(false);
    }
  };

  const executeDelete = async () => {
    const opts: DeleteHistoryOptions = deleteMode === 'custom' && selectedCategories.length > 0
      ? { categories: selectedCategories }
      : {};
    await run(() => window.cys.deleteHistory(opts));
    setConfirmDelete(false);
  };

  const update = (patch: Partial<UserSettings>) => void run(async () => {
    const next = await window.cys.updateSettings(patch);
    setSettings(next);
  });

  return (
    <div className="page-content">
      <PageHeading eyebrow="YOUR SPACE, YOUR RULES" title="Make it feel right." subtitle="Choose how CaughtYouSlacking supports you."/>

      <section className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">PRIVACY & PERMISSIONS</div>
            <h3>Consent controls</h3>
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-symbol"><Activity size={18}/></div>
          <div className="settings-copy">
            <strong>Activity tracking consent</strong>
            <span>Observe the foreground app name while you use your computer. Keystrokes, clipboard, screen captures, and browsing history are never collected. Tracking starts off by default.</span>
          </div>
          <button className={`switch ${settings.trackingEnabled ? 'on' : ''}`} onClick={() => update({ trackingEnabled: !settings.trackingEnabled })} aria-label="Toggle activity tracking"><i/></button>
        </div>

        <div className="settings-row">
          <div className="settings-symbol"><Monitor size={18}/></div>
          <div className="settings-copy">
            <strong>Window title capture consent</strong>
            <span>Active window titles are optional and off by default. Because titles may contain private document titles or web addresses, capture requires separate explicit opt-in.</span>
          </div>
          <button className={`switch ${settings.captureWindowTitles ? 'on' : ''}`} onClick={() => update({ captureWindowTitles: !settings.captureWindowTitles })} aria-label="Toggle window title capture"><i/></button>
        </div>

        <div className="settings-row">
          <div className="settings-symbol"><Heart size={18}/></div>
          <div className="settings-copy">
            <strong>Floating Scout companion</strong>
            <span>Keep your accountability companion visible above other windows.</span>
          </div>
          <button className={`switch ${settings.showCompanion ? 'on' : ''}`} onClick={() => update({ showCompanion: !settings.showCompanion })} aria-label="Toggle companion"><i/></button>
        </div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-heading"><div><div className="eyebrow">GENTLE REMINDERS</div><h3>Distraction preferences</h3></div></div>
        <div className="setting-number"><label>Trigger after</label><select value={settings.distractionThresholdSeconds} onChange={e => update({ distractionThresholdSeconds: Number(e.target.value) })}><option value={5}>5 seconds</option><option value={10}>10 seconds</option><option value={15}>15 seconds</option><option value={30}>30 seconds</option><option value={60}>1 minute</option></select></div>
        <div className="setting-number"><label>Reminder cooldown</label><select value={settings.reminderCooldownSeconds} onChange={e => update({ reminderCooldownSeconds: Number(e.target.value) })}><option value={30}>30 seconds</option><option value={60}>1 minute</option><option value={120}>2 minutes</option><option value={300}>5 minutes</option><option value={600}>10 minutes</option></select></div>
        <div className="setting-number"><label>Consider idle after</label><select value={settings.idleThresholdSeconds} onChange={e => update({ idleThresholdSeconds: Number(e.target.value) })}><option value={30}>30 seconds</option><option value={60}>1 minute</option><option value={120}>2 minutes</option><option value={300}>5 minutes</option></select></div>
      </section>

      <section className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">PORTABILITY</div>
            <h3>Export your local data</h3>
          </div>
          <button className="button button-light" onClick={() => void exportData()} disabled={exportBusy}>
            {exportBusy ? 'Preparing…' : <><Download size={15}/> Export JSON</>}
          </button>
        </div>
        <p className="small-muted">
          Create a versioned local JSON backup containing your profile, tasks, projects, workspace presets, daily plans, routines, focus sessions, timed breaks, activity segments, and reflections.
        </p>
        <div className="privacy-banner-card" style={{ marginTop: '10px' }}>
          <ShieldCheck size={16}/>
          <div>
            <strong>Zero Secrets Export Policy</strong>
            <div>Browser bridge pairing tokens, OAuth secrets, authentication keys, and passwords are strictly excluded and never written to the export file.</div>
          </div>
        </div>
        {exportMessage && <div className="success-banner">{exportMessage}</div>}
        {exportError && <div className="error-banner">{exportError}</div>}
      </section>

      <section className="panel settings-panel">
        <div className="panel-heading">
          <div><div className="eyebrow">Readiness & health</div><h3>System readiness & diagnostics</h3></div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><button className="button button-light" onClick={() => void refreshDiagnostics()}><Monitor size={15}/> Refresh local status</button><button className="button button-light" onClick={() => void previewDiagnostics()}><Eye size={15}/> Preview bundle</button></div>
        </div>
        {diagMessage && <div className="success-banner">{diagMessage}</div>}
        {readiness && (
          <div className="p2-summary-grid">
            <div className="p2-summary"><span>Platform</span><strong>{readiness.os.platform}</strong><small>{readiness.os.isSupportedWindows ? 'Windows 10/11 Compatible' : 'Development / Non-Windows'}</small></div>
            <div className="p2-summary"><span>Database</span><strong>{readiness.database.integrity === 'ok' ? 'Healthy' : readiness.database.integrity}</strong><small>v{readiness.database.schemaVersion} · {readiness.database.tablesCount} tables</small></div>
            <div className="p2-summary"><span>Foreground monitor</span><strong>{readiness.monitor.status.toUpperCase()}</strong><small>{readiness.monitor.helperAvailable ? 'Helper binary ready' : 'Helper unavailable'}</small></div>
            <div className="p2-summary"><span>Integration bridge</span><strong>127.0.0.1:{readiness.browserBridge.port}</strong><small>{readiness.browserBridge.paired ? 'Token active' : 'Awaiting extension'}</small></div>
          </div>
        )}
        {performanceDiagnostics && (
          <>
            <div className="p2-summary-grid" style={{ marginTop: 12 }}>
              <div className="p2-summary"><span>Startup to interactive</span><strong>{performanceDiagnostics.startup.mainModuleToInteractiveMs === null ? 'Waiting for sample' : `${performanceDiagnostics.startup.mainModuleToInteractiveMs} ms`}</strong><small>{performanceDiagnostics.startup.withinInteractiveBudget === null ? 'Measured after the main screen loads' : performanceDiagnostics.startup.withinInteractiveBudget ? 'Under 2.5 s budget' : 'Over 2.5 s budget'} · Window ready {performanceDiagnostics.startup.mainModuleToWindowReadyMs ?? 'pending'} ms</small></div>
              <div className="p2-summary"><span>Memory · main / app</span><strong>{performanceDiagnostics.processes.mainMemoryMb} / {performanceDiagnostics.processes.appWorkingSetMb} MB</strong><small>Electron app working set includes renderer/helper processes reported by Electron</small></div>
              <div className="p2-summary"><span>Sampled app CPU</span><strong>{performanceDiagnostics.processes.sampledCpuPercent === null ? 'Waiting' : `${performanceDiagnostics.processes.sampledCpuPercent}%`}</strong><small>{performanceDiagnostics.processes.sampleCount} sample(s) · {performanceDiagnostics.processes.sampleWindowSeconds}s window; recent activity may affect it</small><small>By process: {Object.entries(performanceDiagnostics.processes.sampledCpuByProcessType).map(([kind, value]) => `${kind} ${value}%`).join(' · ') || 'waiting for sample'}</small></div>
              <div className="p2-summary"><span>Database size / query latency</span><strong>{(performanceDiagnostics.database.sizeBytes / (1024 * 1024)).toFixed(1)} MB · p95 {performanceDiagnostics.database.queryPerformance.p95Ms} ms</strong><small>Max {performanceDiagnostics.database.queryPerformance.maxMs} ms · {performanceDiagnostics.database.queryPerformance.over50Ms} query sample(s) over 50 ms</small></div>
              <div className="p2-summary"><span>Monitor / extension</span><strong>{performanceDiagnostics.monitorStatus} / {performanceDiagnostics.extensionStatus}</strong><small>Calendar: {performanceDiagnostics.calendarProviders.length ? performanceDiagnostics.calendarProviders.join(', ') : 'none connected'}</small></div>
              <div className="p2-summary"><span>Background schedulers</span><strong>{Object.values(performanceDiagnostics.scheduler).filter(Boolean).length} active</strong><small>{Object.entries(performanceDiagnostics.scheduler).filter(([, active]) => active).map(([name]) => name).join(', ') || 'none reported'}</small></div>
            </div>
            <div className="p2-callout" style={{ marginTop: 12 }}><ShieldCheck size={16}/><div><strong>Private by design</strong><p style={{ margin: '4px 0 0' }}>Bundle content excludes task, journal and window-title text; tokens; and absolute file paths. Error details are replaced with source and error type.</p></div></div>
            {performanceDiagnostics.recentErrors.length > 0 && <div className="diagnostics-error-list" aria-label="Recent sanitized errors">{performanceDiagnostics.recentErrors.map((item, index) => <div key={`${item.at}-${index}`}>{new Date(item.at).toLocaleString()} · {item.source} · {item.kind} · details redacted</div>)}</div>}
          </>
        )}
        {diagnosticsPreview && <section className="diagnostics-preview"><div className="panel-heading"><div><div className="eyebrow">EXACT SANITIZED CONTENT</div><h4>Diagnostic bundle preview</h4></div><button className="button button-ghost" onClick={() => setDiagnosticsPreview('')}>Close preview</button></div><pre>{diagnosticsPreview}</pre><div style={{ display: 'flex', gap: 8 }}><button className="button button-dark" onClick={() => void saveDiagnostics()}><Download size={14}/> Save JSON bundle</button><button className="button button-light" onClick={() => void copyDiagnostics()}><Copy size={14}/> Copy preview</button></div></section>}
        <p className="small-muted">First-run readiness verification is non-blocking. Core task and focus workflows remain operational even if native monitoring or browser extensions are not yet configured.</p>
      </section>

      <section className="panel danger-panel">
        <div>
          <div className="eyebrow">LOCAL DATA CONTROLS</div>
          <h3>Clear activity & session history</h3>
          <p>
            Choose what history to remove from this device. By design, your <strong>projects, task definitions, daily plans, workspace presets, app rules, profile, and preferences are strictly preserved</strong>.
          </p>
        </div>

        {isSessionActive && (
          <div className="error-banner" style={{ margin: '12px 0' }}>
            <CircleHelp size={16}/>
            <span>A focus session or break is currently active. Finish or cancel active sessions before clearing history to prevent data inconsistency.</span>
          </div>
        )}

        {confirmDelete ? (
          <div style={{ marginTop: '14px' }}>
            <div style={{ marginBottom: '10px', fontSize: '11px', color: 'var(--ink)' }}>
              <strong>Select scope of deletion:</strong>
            </div>
            <div style={{ display: 'flex', gap: '12px', marginBottom: '10px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', cursor: 'pointer' }}>
                <input type="radio" name="deleteScope" checked={deleteMode === 'all'} onChange={() => setDeleteMode('all')} />
                All activity & session history (recommended)
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', cursor: 'pointer' }}>
                <input type="radio" name="deleteScope" checked={deleteMode === 'custom'} onChange={() => setDeleteMode('custom')} />
                Specific categories
              </label>
            </div>

            {deleteMode === 'custom' && (
              <div className="delete-category-grid">
                {[
                  { id: 'activity' as HistoryDeletionCategory, label: 'Activity segments' },
                  { id: 'focus_sessions' as HistoryDeletionCategory, label: 'Focus sessions' },
                  { id: 'break_sessions' as HistoryDeletionCategory, label: 'Break sessions' },
                  { id: 'distractions' as HistoryDeletionCategory, label: 'Distraction events' },
                  { id: 'mood_and_reflections' as HistoryDeletionCategory, label: 'Mood check-ins & reflections' },
                  { id: 'workspace_runs' as HistoryDeletionCategory, label: 'Workspace launch history' },
                  { id: 'routine_runs' as HistoryDeletionCategory, label: 'Routine run history' }
                ].map(cat => (
                  <label className="delete-category-label" key={cat.id}>
                    <input
                      type="checkbox"
                      checked={selectedCategories.includes(cat.id)}
                      onChange={e => {
                        if (e.target.checked) setSelectedCategories([...selectedCategories, cat.id]);
                        else setSelectedCategories(selectedCategories.filter(c => c !== cat.id));
                      }}
                    />
                    <span>{cat.label}</span>
                  </label>
                ))}
              </div>
            )}

            <div className="confirm-actions" style={{ marginTop: '12px' }}>
              <button
                className="button button-danger"
                onClick={() => void executeDelete()}
                disabled={isSessionActive || (deleteMode === 'custom' && selectedCategories.length === 0)}
              >
                Confirm and delete selected history
              </button>
              <button className="button button-light" onClick={() => setConfirmDelete(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button
            className="button button-danger-outline"
            onClick={() => setConfirmDelete(true)}
            disabled={isSessionActive}
            style={{ marginTop: '12px' }}
          >
            <Trash2 size={15}/> Choose history to delete
          </button>
        )}
      </section>
    </div>
  );
}
