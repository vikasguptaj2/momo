import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Code2,
  Focus,
  Globe,
  Heart,
  Monitor,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  UserRound,
  X
} from 'lucide-react';
import {
  type CommunicationStyle,
  type UserProfile,
  type WorkspaceConfig,
  type OnboardingCompletionOptions,
  type OnboardingDraft,
  ONBOARDING_STORAGE_STEP_KEY as STORAGE_STEP_KEY,
  ONBOARDING_STORAGE_DRAFT_KEY as STORAGE_DRAFT_KEY
} from '../shared/types.js';

export type { OnboardingCompletionOptions, OnboardingDraft };
export { STORAGE_STEP_KEY, STORAGE_DRAFT_KEY };

interface Props {
  profile: UserProfile;
  onComplete: (options: OnboardingCompletionOptions) => Promise<void>;
}

const STARTER_TASK_SUGGESTIONS: Record<string, string[]> = {
  developer: [
    'Review pull request & run test suite',
    'Set up local dependencies & build',
    'Refactor auth middleware'
  ],
  student: [
    'Read chapter 1 summary notes',
    'Outline essay argument structure',
    'Solve 3 practice questions'
  ],
  'writer-designer': [
    'Draft landing page copy outline',
    'Create hero layout wireframe',
    'Review user feedback notes'
  ],
  freelancer: [
    'Draft client proposal milestone',
    'Organize weekly deliverable checklist',
    'Review project scope'
  ],
  'remote-worker': [
    'Clear priority inbox items',
    'Prepare agenda for sync',
    'Deep work sprint on core ticket'
  ],
  custom: [
    'Plan my top 3 daily priorities',
    'Review project milestone',
    'Focus on the next smallest step'
  ]
};

export default function OnboardingPage({ profile, onComplete }: Props) {
  // Load persisted state if user previously paused/restarted the app during onboarding
  const initialStep = (() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_STEP_KEY));
      return saved >= 1 && saved <= 8 ? saved : 1;
    } catch {
      return 1;
    }
  })();

  const initialDraft = (() => {
    try {
      const raw = localStorage.getItem(STORAGE_DRAFT_KEY);
      if (raw) return JSON.parse(raw) as Partial<OnboardingDraft>;
    } catch {
      /* ignore */
    }
    return null;
  })();

  const [step, setStep] = useState<number>(initialStep);
  const [preferredName, setPreferredName] = useState<string>(
    initialDraft?.preferredName ?? (profile.preferredName === 'Friend' ? '' : profile.preferredName)
  );
  const [userType, setUserType] = useState<UserProfile['userType']>(
    initialDraft?.userType ?? (profile.userType === 'custom' ? 'developer' : profile.userType)
  );
  const [goal, setGoal] = useState<string>(initialDraft?.goal ?? profile.currentGoal);
  const [communicationStyle, setCommunicationStyle] = useState<CommunicationStyle>(
    initialDraft?.communicationStyle ?? profile.communicationStyle
  );
  const [taskTitle, setTaskTitle] = useState<string>(initialDraft?.taskTitle ?? '');
  const [taskMinutes, setTaskMinutes] = useState<number>(initialDraft?.taskMinutes ?? 25);
  const [workspacePreset, setWorkspacePreset] = useState<string>(
    initialDraft?.workspacePreset ?? 'coding'
  );
  const [enableTracking, setEnableTracking] = useState<boolean>(
    initialDraft?.enableTracking ?? false
  );
  const [captureWindowTitles, setCaptureWindowTitles] = useState<boolean>(
    initialDraft?.captureWindowTitles ?? false
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Persist draft and step whenever they update
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_STEP_KEY, String(step));
      const draft: OnboardingDraft = {
        step,
        preferredName,
        userType,
        goal,
        communicationStyle,
        taskTitle,
        taskMinutes,
        workspacePreset,
        enableTracking,
        captureWindowTitles
      };
      localStorage.setItem(STORAGE_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* ignore */
    }
  }, [
    step,
    preferredName,
    userType,
    goal,
    communicationStyle,
    taskTitle,
    taskMinutes,
    workspacePreset,
    enableTracking,
    captureWindowTitles
  ]);

  const clearStorage = () => {
    try {
      localStorage.removeItem(STORAGE_STEP_KEY);
      localStorage.removeItem(STORAGE_DRAFT_KEY);
    } catch {
      /* ignore */
    }
  };

  const handleSkipAll = async () => {
    setBusy(true);
    setError('');
    clearStorage();
    try {
      await onComplete({
        enableTracking: false,
        captureWindowTitles: false
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not complete setup.');
    } finally {
      setBusy(false);
    }
  };

  const finalizeOnboarding = async (startFocus: boolean) => {
    setBusy(true);
    setError('');
    try {
      // 1. Save profile updates
      await window.cys.saveProfile({
        preferredName: preferredName.trim() || 'Friend',
        userType,
        currentGoal: goal.trim(),
        workingDays: profile.workingDays,
        workStartTime: profile.workStartTime,
        workEndTime: profile.workEndTime,
        breakStartTime: profile.breakStartTime,
        breakEndTime: profile.breakEndTime,
        quietStartTime: profile.quietStartTime,
        quietEndTime: profile.quietEndTime,
        timezone: profile.timezone,
        communicationStyle,
        interactionFrequency: profile.interactionFrequency
      });

      // 2. Create first task if provided
      let createdTask: { id: string; title: string } | undefined;
      if (taskTitle.trim()) {
        const saved = await window.cys.createTask({
          title: taskTitle.trim(),
          description: 'Created during first-run onboarding. (Feel free to edit or delete anytime)',
          estimatedMinutes: taskMinutes
        });
        createdTask = { id: saved.id, title: saved.title };

        // Also add to today's daily mission plan
        try {
          const plan = await window.cys.getDailyPlan();
          await window.cys.saveDailyPlan({
            date: plan.date,
            primaryTaskId: saved.id,
            taskIds: [saved.id]
          });
        } catch {
          /* daily plan linking is best-effort */
        }
      }

      clearStorage();

      // 3. Complete onboarding
      await onComplete({
        enableTracking,
        captureWindowTitles,
        firstTask: createdTask,
        startFocus,
        focusMinutes: taskMinutes
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not finish onboarding.');
    } finally {
      setBusy(false);
    }
  };

  const suggestions = (STARTER_TASK_SUGGESTIONS[userType] || STARTER_TASK_SUGGESTIONS.custom) ?? [];

  return (
    <div className="onboarding-overlay">
      <div className="onboarding-card">
        {/* Step Indicator */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="onboarding-step-indicator" style={{ display: 'flex', gap: '4px' }}>
            {[1, 2, 3, 4, 5, 6, 7, 8].map(s => (
              <span
                key={s}
                style={{
                  width: '28px',
                  height: '4px',
                  borderRadius: '2px',
                  background: s <= step ? 'var(--gold, #d6a84b)' : 'rgba(255,255,255,0.15)',
                  transition: 'background 0.2s'
                }}
              />
            ))}
          </div>
          <button
            type="button"
            className="text-link"
            style={{ fontSize: '11px', color: 'var(--muted)' }}
            onClick={() => void handleSkipAll()}
            disabled={busy}
          >
            Skip all & go to dashboard
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        {/* STEP 1: Introduction & Scout Philosophy */}
        {step === 1 && (
          <div style={{ display: 'grid', gap: '16px' }}>
            <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
              <div className="onboarding-art">
                <img
                  src="./assets/scout-hero.jpg"
                  onError={e => {
                    (e.currentTarget as HTMLImageElement).src = './assets/scout-happy.jpg';
                  }}
                  alt="Scout"
                />
              </div>
              <div>
                <div className="eyebrow">MEET YOUR ACCOUNTABILITY COMPANION</div>
                <h1>Welcome to CaughtYouSlacking</h1>
              </div>
            </div>

            <p style={{ fontSize: '13px', lineHeight: '1.6', color: 'var(--ink)' }}>
              A supportive desktop companion created to help you show up for meaningful work. CaughtYouSlacking is built on a simple principle: <strong>real progress happens one small step at a time</strong>, not through pressure, surveillance, or guilt.
            </p>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                gap: '12px',
                margin: '8px 0'
              }}
            >
              <div
                style={{
                  padding: '14px',
                  borderRadius: '12px',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--line)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--gold)' }}>
                  <Focus size={18} />
                  <strong>Small steps first</strong>
                </div>
                <p className="small-muted" style={{ margin: '6px 0 0', fontSize: '11px' }}>
                  Pick one task. Set a timer. Work at your own pace without multitasking overload.
                </p>
              </div>

              <div
                style={{
                  padding: '14px',
                  borderRadius: '12px',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--line)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--green, #87c99e)' }}>
                  <Heart size={18} />
                  <strong>Scout is your sidekick</strong>
                </div>
                <p className="small-muted" style={{ margin: '6px 0 0', fontSize: '11px' }}>
                  Scout stays nearby, gently notices when you drift, and celebrates your wins.
                </p>
              </div>

              <div
                style={{
                  padding: '14px',
                  borderRadius: '12px',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--line)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#92b0ea' }}>
                  <ShieldCheck size={18} />
                  <strong>Local & private</strong>
                </div>
                <p className="small-muted" style={{ margin: '6px 0 0', fontSize: '11px' }}>
                  Everything stays on your device. No cloud analytics, no LLM spying, and zero telemetry.
                </p>
              </div>
            </div>

            <div className="onboarding-actions" style={{ marginTop: '12px' }}>
              <button
                type="button"
                className="button button-light"
                onClick={() => void handleSkipAll()}
                disabled={busy}
              >
                Skip setup
              </button>
              <button
                type="button"
                className="button button-dark"
                onClick={() => setStep(2)}
                disabled={busy}
              >
                Personalize your space <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: Display Name & Audience Profile */}
        {step === 2 && (
          <div style={{ display: 'grid', gap: '16px' }}>
            <div>
              <div className="eyebrow">STEP 2 OF 8 · PROFILE</div>
              <h1>What should Scout call you?</h1>
              <p className="small-muted">
                Scout uses your preferred name and working context for friendly, ambient check-ins.
              </p>
            </div>

            <div className="p0-form-grid">
              <label>
                Your preferred name
                <input
                  autoFocus
                  value={preferredName}
                  onChange={e => setPreferredName(e.target.value)}
                  maxLength={60}
                  placeholder="e.g. Alex"
                />
              </label>

              <label>
                Audience / Work profile
                <select
                  value={userType}
                  onChange={e => setUserType(e.target.value as UserProfile['userType'])}
                >
                  <option value="developer">Developer / Programmer</option>
                  <option value="student">Student</option>
                  <option value="freelancer">Freelancer</option>
                  <option value="writer-designer">Writer / Designer</option>
                  <option value="remote-worker">Remote Worker</option>
                  <option value="custom">General / Custom</option>
                </select>
              </label>

              <label className="p0-wide">
                How should Scout communicate?
                <select
                  value={communicationStyle}
                  onChange={e => setCommunicationStyle(e.target.value as CommunicationStyle)}
                >
                  <option value="supportive">Supportive and gentle (encouraging & kind)</option>
                  <option value="concise">Concise and direct (brief, minimal chatter)</option>
                  <option value="playful">Playful and energetic (spirited reminders)</option>
                  <option value="quiet">Mostly quiet (only major milestones)</option>
                </select>
              </label>
            </div>

            <div className="onboarding-actions" style={{ marginTop: '12px' }}>
              <button
                type="button"
                className="button button-light"
                onClick={() => setStep(1)}
                disabled={busy}
              >
                <ArrowLeft size={15} /> Back
              </button>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="button button-ghost"
                  onClick={() => setStep(3)}
                  disabled={busy}
                >
                  Skip name
                </button>
                <button
                  type="button"
                  className="button button-dark"
                  onClick={() => setStep(3)}
                  disabled={busy}
                >
                  Continue <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: Personal Goal */}
        {step === 3 && (
          <div style={{ display: 'grid', gap: '16px' }}>
            <div>
              <div className="eyebrow">STEP 3 OF 8 · CURRENT INTENTION</div>
              <h1>What are you working toward right now?</h1>
              <p className="small-muted">
                Pick one meaningful project, exam, or deliverable. Setting one clear outcome gives your focus sprints direction.
              </p>
            </div>

            <div className="p0-form-grid">
              <label className="p0-wide">
                Your main goal or project (optional)
                <input
                  autoFocus
                  value={goal}
                  onChange={e => setGoal(e.target.value)}
                  maxLength={240}
                  placeholder="e.g. Ship the MVP release, Finish thesis chapter 2, Learn Rust"
                />
              </label>
            </div>

            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: 'rgba(214,168,75,0.08)',
                border: '1px solid rgba(214,168,75,0.2)',
                fontSize: '11px',
                color: 'var(--ink)'
              }}
            >
              <strong>Tip:</strong> Keep it broad enough to guide your week, but specific enough that you know what progress looks like. You can change this anytime from your Profile tab.
            </div>

            <div className="onboarding-actions" style={{ marginTop: '12px' }}>
              <button
                type="button"
                className="button button-light"
                onClick={() => setStep(2)}
                disabled={busy}
              >
                <ArrowLeft size={15} /> Back
              </button>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="button button-ghost"
                  onClick={() => {
                    setGoal('');
                    setStep(4);
                  }}
                  disabled={busy}
                >
                  Skip goal
                </button>
                <button
                  type="button"
                  className="button button-dark"
                  onClick={() => setStep(4)}
                  disabled={busy}
                >
                  Continue <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: First Task */}
        {step === 4 && (
          <div style={{ display: 'grid', gap: '16px' }}>
            <div>
              <div className="eyebrow">STEP 4 OF 8 · FIRST TASK</div>
              <h1>Let's pick a small first step.</h1>
              <p className="small-muted">
                What is one concrete, manageable task you can work on today?
              </p>
            </div>

            <div style={{ display: 'grid', gap: '8px' }}>
              <span style={{ fontSize: '11px', fontWeight: 650, color: 'var(--muted)' }}>
                Suggestions based on your profile:
              </span>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {suggestions.map(sug => (
                  <button
                    key={sug}
                    type="button"
                    className="button button-light"
                    style={{
                      fontSize: '11px',
                      padding: '8px 12px',
                      borderColor: taskTitle === sug ? 'var(--gold)' : undefined,
                      background: taskTitle === sug ? 'rgba(214,168,75,0.1)' : undefined
                    }}
                    onClick={() => setTaskTitle(sug)}
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>

            <div className="p0-form-grid" style={{ marginTop: '8px' }}>
              <label className="p0-wide">
                Or write your own task
                <input
                  value={taskTitle}
                  onChange={e => setTaskTitle(e.target.value)}
                  maxLength={160}
                  placeholder="e.g. Read through authentication spec"
                />
              </label>

              <label>
                Planned focus block
                <select
                  value={taskMinutes}
                  onChange={e => setTaskMinutes(Number(e.target.value))}
                >
                  <option value={15}>15 minutes (quick sprint)</option>
                  <option value={25}>25 minutes (standard pomodoro)</option>
                  <option value={50}>50 minutes (deep work)</option>
                </select>
              </label>
            </div>

            <p className="small-muted" style={{ fontSize: '10px' }}>
              Notice: Tasks created here are stored locally in your task library and can be edited, completed, or deleted anytime.
            </p>

            <div className="onboarding-actions" style={{ marginTop: '12px' }}>
              <button
                type="button"
                className="button button-light"
                onClick={() => setStep(3)}
                disabled={busy}
              >
                <ArrowLeft size={15} /> Back
              </button>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="button button-ghost"
                  onClick={() => {
                    setTaskTitle('');
                    setStep(5);
                  }}
                  disabled={busy}
                >
                  Skip task
                </button>
                <button
                  type="button"
                  className="button button-dark"
                  onClick={() => setStep(5)}
                  disabled={busy}
                >
                  Continue <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 5: Starter Workspace */}
        {step === 5 && (
          <div style={{ display: 'grid', gap: '16px' }}>
            <div>
              <div className="eyebrow">STEP 5 OF 8 · WORKSPACE PRESET</div>
              <h1>Choose a starter workspace (optional)</h1>
              <p className="small-muted">
                Workspaces bundle your primary application, terminal, documentation URLs, and app classifications together so you can start with one click.
              </p>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                gap: '10px'
              }}
            >
              {[
                { id: 'coding', title: 'Coding', desc: 'IDE, terminal & dev docs' },
                { id: 'study', title: 'Study', desc: 'Notes, browser & course materials' },
                { id: 'writing', title: 'Writing', desc: 'Distraction-free editing' },
                { id: 'deep-work', title: 'Deep Work', desc: 'Strict classification overrides' }
              ].map(w => (
                <div
                  key={w.id}
                  onClick={() => setWorkspacePreset(w.id)}
                  style={{
                    padding: '14px',
                    borderRadius: '12px',
                    border: `1px solid ${workspacePreset === w.id ? 'var(--gold)' : 'var(--line)'}`,
                    background:
                      workspacePreset === w.id ? 'rgba(214,168,75,0.08)' : 'rgba(255,255,255,0.02)',
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>{w.title}</strong>
                    {workspacePreset === w.id && <Check size={16} color="var(--gold)" />}
                  </div>
                  <small style={{ color: 'var(--muted)', display: 'block', marginTop: '4px' }}>
                    {w.desc}
                  </small>
                </div>
              ))}
            </div>

            <p className="small-muted">
              You can configure folder paths, change launch arguments, or add custom presets anytime in the Workspaces tab. Applications are never launched without your explicit confirmation.
            </p>

            <div className="onboarding-actions" style={{ marginTop: '12px' }}>
              <button
                type="button"
                className="button button-light"
                onClick={() => setStep(4)}
                disabled={busy}
              >
                <ArrowLeft size={15} /> Back
              </button>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="button button-ghost"
                  onClick={() => {
                    setWorkspacePreset('');
                    setStep(6);
                  }}
                  disabled={busy}
                >
                  Skip workspace
                </button>
                <button
                  type="button"
                  className="button button-dark"
                  onClick={() => setStep(6)}
                  disabled={busy}
                >
                  Continue <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 6: Activity Awareness & Privacy Boundaries (CRITICAL PRIVACY STEP) */}
        {step === 6 && (
          <div style={{ display: 'grid', gap: '16px' }}>
            <div>
              <div className="eyebrow">STEP 6 OF 8 · PRIVACY BOUNDARIES</div>
              <h1>Your focus, your boundaries.</h1>
              <p className="small-muted">
                CaughtYouSlacking is 100% functional without activity tracking. Both tracking choices below start off by default.
              </p>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '12px',
                margin: '4px 0'
              }}
            >
              <div
                style={{
                  padding: '12px',
                  borderRadius: '10px',
                  background: 'rgba(74,170,119,0.08)',
                  border: '1px solid rgba(74,170,119,0.2)'
                }}
              >
                <strong style={{ color: '#a7e4bd', fontSize: '12px' }}>What tracking observes:</strong>
                <ul
                  style={{
                    margin: '6px 0 0',
                    paddingLeft: '16px',
                    fontSize: '11px',
                    color: 'var(--ink)'
                  }}
                >
                  <li>Foreground application name (e.g. <code>Code.exe</code>)</li>
                  <li>Idle duration (to know when you've stepped away)</li>
                </ul>
              </div>

              <div
                style={{
                  padding: '12px',
                  borderRadius: '10px',
                  background: 'rgba(205,95,112,0.08)',
                  border: '1px solid rgba(205,95,112,0.2)'
                }}
              >
                <strong style={{ color: '#eab6c3', fontSize: '12px' }}>What is NEVER collected:</strong>
                <ul
                  style={{
                    margin: '6px 0 0',
                    paddingLeft: '16px',
                    fontSize: '11px',
                    color: 'var(--ink)'
                  }}
                >
                  <li>No keystrokes or typing</li>
                  <li>No screenshots or camera</li>
                  <li>No clipboard or document reading</li>
                  <li>No cloud upload or external telemetry</li>
                </ul>
              </div>
            </div>

            {/* Separate explicit opt-in choices, both default OFF */}
            <div style={{ display: 'grid', gap: '10px', marginTop: '6px' }}>
              <label className="onboarding-consent">
                <input
                  type="checkbox"
                  checked={enableTracking}
                  onChange={e => setEnableTracking(e.target.checked)}
                />
                <span>
                  <strong>Enable desktop application tracking (Default: OFF)</strong>
                  <small>
                    Observe active application names locally to calculate focus sprint time and trigger gentle recovery nudges.
                  </small>
                </span>
              </label>

              <label className="onboarding-consent">
                <input
                  type="checkbox"
                  checked={captureWindowTitles}
                  onChange={e => setCaptureWindowTitles(e.target.checked)}
                />
                <span>
                  <strong>Record window titles (Default: OFF)</strong>
                  <small>
                    Window titles may contain private document names or paths. Strictly opt-in only.
                  </small>
                </span>
              </label>
            </div>

            <p className="small-muted" style={{ fontSize: '11px' }}>
              All permission settings can be changed, enabled, or paused anytime in the Settings page or via the topbar toggle.
            </p>

            <div className="onboarding-actions" style={{ marginTop: '12px' }}>
              <button
                type="button"
                className="button button-light"
                onClick={() => setStep(5)}
                disabled={busy}
              >
                <ArrowLeft size={15} /> Back
              </button>
              <button
                type="button"
                className="button button-dark"
                onClick={() => setStep(7)}
                disabled={busy}
              >
                Continue <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 7: Optional Future Integrations */}
        {step === 7 && (
          <div style={{ display: 'grid', gap: '16px' }}>
            <div>
              <div className="eyebrow">STEP 7 OF 8 · OPTIONAL INTEGRATIONS</div>
              <h1>Optional extras for when you're ready</h1>
              <p className="small-muted">
                CaughtYouSlacking is fully functional on its own. Advanced browser and calendar tools are completely optional.
              </p>
            </div>

            <div style={{ display: 'grid', gap: '12px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '14px',
                  padding: '16px',
                  borderRadius: '12px',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--line)'
                }}
              >
                <div style={{ color: 'var(--gold)', marginTop: '2px' }}>
                  <Globe size={22} />
                </div>
                <div style={{ flex: 1 }}>
                  <strong>Browser Extension (Chrome / Edge MV3)</strong>
                  <p className="small-muted" style={{ margin: '4px 0 6px', fontSize: '11px' }}>
                    Provides optional domain-level tracking and distraction warnings inside web browsers. Connects locally over loopback; never reads page contents or full URLs.
                  </p>
                  <span
                    style={{
                      fontSize: '10px',
                      color: 'var(--muted)',
                      textTransform: 'uppercase',
                      fontWeight: 600
                    }}
                  >
                    Optional · Setup anytime in Advanced tab
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '14px',
                  padding: '16px',
                  borderRadius: '12px',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--line)'
                }}
              >
                <div style={{ color: '#92b0ea', marginTop: '2px' }}>
                  <Calendar size={22} />
                </div>
                <div style={{ flex: 1 }}>
                  <strong>Calendar Integration (Google / Microsoft)</strong>
                  <p className="small-muted" style={{ margin: '4px 0 6px', fontSize: '11px' }}>
                    Synchronize your focus blocks to your personal calendar. Uses your own private desktop OAuth client; tokens are stored in the OS credential vault.
                  </p>
                  <span
                    style={{
                      fontSize: '10px',
                      color: 'var(--muted)',
                      textTransform: 'uppercase',
                      fontWeight: 600
                    }}
                  >
                    Optional · Setup anytime in Advanced tab
                  </span>
                </div>
              </div>
            </div>

            <p className="small-muted">
              You do not need to configure these now. They are ready whenever you want extra capabilities.
            </p>

            <div className="onboarding-actions" style={{ marginTop: '12px' }}>
              <button
                type="button"
                className="button button-light"
                onClick={() => setStep(6)}
                disabled={busy}
              >
                <ArrowLeft size={15} /> Back
              </button>
              <button
                type="button"
                className="button button-dark"
                onClick={() => setStep(8)}
                disabled={busy}
              >
                Review & begin <ArrowRight size={15} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 8: Final Review & First Focus Launch */}
        {step === 8 && (
          <div style={{ display: 'grid', gap: '16px' }}>
            <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
              <div className="onboarding-art">
                <img
                  src="./assets/scout-happy.jpg"
                  onError={e => {
                    (e.currentTarget as HTMLImageElement).src = './assets/scout-hero.jpg';
                  }}
                  alt="Scout"
                />
              </div>
              <div>
                <div className="eyebrow">STEP 8 OF 8 · READY TO SHOW UP</div>
                <h1>You're all set, {preferredName || 'Friend'}.</h1>
              </div>
            </div>

            <p className="small-muted">
              Here is your setup summary. You can start your first focus sprint right now, or explore your dashboard first.
            </p>

            <div
              style={{
                padding: '16px',
                borderRadius: '12px',
                background: 'rgba(255,255,255,0.03)',
                border: '1px solid var(--line)',
                display: 'grid',
                gap: '8px',
                fontSize: '12px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--muted)' }}>Accountability Name:</span>
                <strong>{preferredName || 'Friend'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--muted)' }}>First Task:</span>
                <strong>{taskTitle || 'Unlinked focus sprint'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--muted)' }}>Focus Block:</span>
                <strong>{taskMinutes} minutes</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--muted)' }}>Activity Tracking:</span>
                <strong style={{ color: enableTracking ? 'var(--green)' : 'var(--muted)' }}>
                  {enableTracking ? 'Enabled (App names only)' : 'Off (Private)'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--muted)' }}>Window Titles:</span>
                <strong style={{ color: captureWindowTitles ? 'var(--green)' : 'var(--muted)' }}>
                  {captureWindowTitles ? 'Enabled' : 'Off'}
                </strong>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                marginTop: '10px'
              }}
            >
              <button
                type="button"
                className="button button-dark"
                style={{ padding: '12px', justifyContent: 'center' }}
                onClick={() => void finalizeOnboarding(true)}
                disabled={busy}
              >
                <Play size={16} /> Start first focus session ({taskMinutes} min)
              </button>

              <button
                type="button"
                className="button button-light"
                style={{ padding: '12px', justifyContent: 'center' }}
                onClick={() => void finalizeOnboarding(false)}
                disabled={busy}
              >
                Go to dashboard
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-start', marginTop: '4px' }}>
              <button
                type="button"
                className="button button-ghost"
                onClick={() => setStep(7)}
                disabled={busy}
              >
                <ArrowLeft size={14} /> Back
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
