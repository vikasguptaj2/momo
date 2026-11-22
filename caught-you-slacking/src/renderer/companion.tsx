import React, { useEffect, useState, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import type { CompanionEvent, ScoutMood, ScoutPersonality } from '../shared/types.js';
import {
  resolveScoutAnimationState,
  getGestureReaction,
  isVoiceEligible,
  type ScoutAnimationState,
  type ScoutGesture,
  type ScoutIdleAnimation,
  type ScoutExpressionStyle,
  type ScoutSoundCategory
} from '../shared/scout_animation.js';
import { playScoutSoundEffect } from './scout_audio.js';
import { ScoutFallbackAvatar } from './ScoutFallbackAvatar.js';
import { isWithinQuietHours } from '../shared/schedule.js';
import './styles.css';
import './companion.css';

const titleFor = (event: CompanionEvent): string => {
  if (event.title) return event.title;
  switch (event.kind) {
    case 'focus':
      return 'Focus mode, activated!';
    case 'productive':
      return 'Nice work. Keep going!';
    case 'distraction':
      return 'A gentle nudge';
    case 'idle':
      return 'Taking a little breather?';
    case 'complete':
      return 'You did it!';
    case 'timer':
      return 'Your planned time is up.';
    case 'break':
      return 'Rest is part of progress.';
    case 'recovery':
      return 'Good to have you back.';
    case 'checkin':
      return 'Thanks for checking in.';
    case 'planning':
      return 'Today’s intentions.';
    case 'milestone':
      return 'Milestone achieved!';
    case 'task_complete':
      return 'Task completed!';
    case 'wrapup':
      return 'Day complete.';
    case 'welcome':
    default:
      return 'Scout is by your side.';
  }
};

type BranchCategory = 'none' | 'start';

function Companion() {
  const [event, setEvent] = useState<CompanionEvent>({
    kind: 'welcome',
    message: 'I am here. One small step at a time.',
    createdAt: new Date().toISOString(),
    mood: 'happy'
  });
  const [isMuted, setIsMuted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [branch, setBranch] = useState<BranchCategory>('none');

  // P1.15 Interactive & Animation states
  const [activeReaction, setActiveReaction] = useState<{
    gesture: ScoutGesture;
    message: string;
    animation: ScoutAnimationState;
  } | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [imageError, setImageError] = useState(false);
  const [imageFallbackTried, setImageFallbackTried] = useState(false);
  const [p1Prefs, setP1Prefs] = useState<Record<string, unknown>>({});
  const [quietHoursConfig, setQuietHoursConfig] = useState({
    timezone: 'UTC',
    quietStartTime: '22:00',
    quietEndTime: '08:00'
  });
  const [osReducedMotion, setOsReducedMotion] = useState(false);
  const [isWindowVisible, setIsWindowVisible] = useState(!document.hidden);
  const [isBatterySaver, setIsBatterySaver] = useState(false);

  const reactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Monitor document visibility & battery state to pause animations on battery saver / hidden window
  useEffect(() => {
    const onVisibility = () => setIsWindowVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);

    if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
      (navigator as any).getBattery().then((battery: any) => {
        const updateBattery = () => {
          setIsBatterySaver(!battery.charging && battery.level <= 0.2);
        };
        updateBattery();
        battery.addEventListener('chargingchange', updateBattery);
        battery.addEventListener('levelchange', updateBattery);
      }).catch(() => {});
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Truthful local speech synthesis for Scout lines (strictly identical to displayed text)
  const speakScoutLine = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const isQuiet = isWithinQuietHours(
      new Date(),
      quietHoursConfig.quietStartTime,
      quietHoursConfig.quietEndTime,
      quietHoursConfig.timezone
    );
    const volume = typeof p1Prefs.soundVolume === 'number' ? p1Prefs.soundVolume : 70;
    const voiceEnabled = Boolean(p1Prefs.voiceEnabled);

    const check = isVoiceEligible(
      text,
      {
        voiceEnabled,
        isMuted,
        isQuietHours: isQuiet,
        volume
      },
      true
    );

    if (!check.canSpeak) return;

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(check.textToSpeak);
      utterance.volume = check.effectiveVolume;
      utterance.rate = 1.0;
      utterance.pitch = 1.0;

      const voices = window.speechSynthesis.getVoices();
      const localVoice = voices.find(v => v.localService) || voices[0];
      if (localVoice) utterance.voice = localVoice;

      window.speechSynthesis.speak(utterance);
    } catch (err) {
      console.warn('[companion] Speech synthesis error:', err);
    }
  };

  // Load preferences, companion state and system settings
  useEffect(() => {
    const off = window.cys.onCompanionEvent((ev) => {
      setEvent(ev);
      // Play contextual event sound & speech
      let cat: ScoutSoundCategory | null = null;
      if (ev.kind === 'focus') cat = 'focus';
      else if (ev.kind === 'break') cat = 'break';
      else if (ev.kind === 'complete' || ev.kind === 'milestone' || ev.kind === 'task_complete') cat = 'milestone';
      else if (ev.kind === 'distraction') cat = 'nudge';
      else if (ev.kind === 'productive' || ev.kind === 'recovery') cat = 'interaction';

      if (cat) {
        triggerSound(cat);
      }
      speakScoutLine(ev.message);
    });

    // Listen for remote gestures triggered via IPC / main window
    const offGesture = window.cys.onCompanionGesture?.((gesture: string) => {
      if (['pet', 'highfive', 'stretch', 'listen'].includes(gesture)) {
        handleGesture(gesture as ScoutGesture);
      }
    });

    void window.cys.getCompanionState().then(st => {
      setIsMuted(st.isMuted);
      if (st.latestEvent) setEvent(st.latestEvent);
    }).catch(() => {});

    void window.cys.p1GetState().then(st => {
      if (st?.preferences) setP1Prefs(st.preferences);
    }).catch(() => {});

    void window.cys.getProfile().then(p => {
      if (p) {
        setQuietHoursConfig({
          timezone: p.timezone || 'UTC',
          quietStartTime: p.quietStartTime || '22:00',
          quietEndTime: p.quietEndTime || '08:00'
        });
      }
    }).catch(() => {});

    // Listen for OS reduced-motion & high-contrast preferences
    let motionListener: ((e: MediaQueryListEvent) => void) | null = null;
    let motionMedia: MediaQueryList | null = null;
    if (typeof window !== 'undefined' && window.matchMedia) {
      motionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
      setOsReducedMotion(motionMedia.matches);
      motionListener = (e: MediaQueryListEvent) => setOsReducedMotion(e.matches);
      motionMedia.addEventListener('change', motionListener);
    }

    return () => {
      off();
      offGesture?.();
      if (motionMedia && motionListener) {
        motionMedia.removeEventListener('change', motionListener);
      }
    };
  }, []);

  // Synchronize accessibility styles to companion window root
  useEffect(() => {
    const root = document.documentElement;
    const isReduced = osReducedMotion || Boolean(p1Prefs.reducedMotion);
    const osHighContrast = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-contrast: more)').matches : false;
    const isHighContrast = Boolean(p1Prefs.highContrast || osHighContrast);
    const scale = typeof p1Prefs.textScale === 'number' ? Math.max(80, Math.min(140, p1Prefs.textScale)) : 100;

    root.dataset.cysReducedMotion = String(isReduced);
    root.dataset.cysHighContrast = String(isHighContrast);
    root.style.setProperty('--cys-text-scale', String(scale / 100));
  }, [p1Prefs, osReducedMotion]);

  const triggerSound = (category: ScoutSoundCategory) => {
    const isQuiet = isWithinQuietHours(
      new Date(),
      quietHoursConfig.quietStartTime,
      quietHoursConfig.quietEndTime,
      quietHoursConfig.timezone
    );

    const soundEnabled = p1Prefs.soundEnabled !== false;
    const volume = typeof p1Prefs.soundVolume === 'number' ? p1Prefs.soundVolume : 70;

    const categoryPreferences = {
      focus: p1Prefs.soundCategoryFocus !== false,
      break: p1Prefs.soundCategoryBreak !== false,
      milestone: p1Prefs.soundCategoryMilestone !== false,
      interaction: p1Prefs.soundCategoryInteraction !== false,
      nudge: p1Prefs.soundCategoryNudge !== false
    };

    playScoutSoundEffect(category, {
      soundEnabled,
      isMuted,
      isQuietHours: isQuiet,
      volume,
      category,
      categoryPreferences
    });
  };

  const handleGesture = (gesture: ScoutGesture) => {
    const personality = (p1Prefs.personality as ScoutPersonality) || 'supportive';
    const reaction = getGestureReaction(gesture, personality);

    if (reactionTimerRef.current) {
      clearTimeout(reactionTimerRef.current);
    }

    setActiveReaction({
      gesture,
      message: reaction.message,
      animation: reaction.animation
    });
    setLiveAnnouncement(reaction.message);

    triggerSound(reaction.soundCategory);
    speakScoutLine(reaction.message);

    reactionTimerRef.current = setTimeout(() => {
      setActiveReaction(null);
    }, 3200);
  };

  // Keyboard accessibility: 1-4 triggers gestures
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if typing in an input
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }
      if (e.key === '1') {
        e.preventDefault();
        handleGesture('pet');
      } else if (e.key === '2') {
        e.preventDefault();
        handleGesture('highfive');
      } else if (e.key === '3') {
        e.preventDefault();
        handleGesture('stretch');
      } else if (e.key === '4') {
        e.preventDefault();
        handleGesture('listen');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [p1Prefs, isMuted, quietHoursConfig]);

  const act = async (action: Parameters<typeof window.cys.companionAction>[0], targetPage?: string) => {
    setBusy(true);
    setActionMessage('');
    try {
      await window.cys.companionAction(action, targetPage);
      setBranch('none');
    } catch (error) {
      setActionMessage(error instanceof Error ? error.message : 'Could not complete that action.');
    } finally {
      setBusy(false);
    }
  };

  const toggleMute = async () => {
    try {
      if (isMuted) {
        await window.cys.unmuteCompanion();
        setIsMuted(false);
        setActionMessage('Scout unmuted.');
      } else {
        await window.cys.muteCompanion(60);
        setIsMuted(true);
        setActionMessage('Scout muted for 1 hour.');
      }
      setTimeout(() => setActionMessage(''), 3000);
    } catch {
      setActionMessage('Could not toggle mute.');
    }
  };

  const expressionStyle = (p1Prefs.expressionStyle as ScoutExpressionStyle) || 'expressive';
  const idleAnimation = (p1Prefs.idleAnimation as ScoutIdleAnimation) || 'subtle';
  const isReducedMotion = osReducedMotion || Boolean(p1Prefs.reducedMotion);
  const isAnimationPaused = !isWindowVisible || isBatterySaver || isReducedMotion;

  // Compute active animation state
  const baseAnimationState = resolveScoutAnimationState(event.kind, event.mood, expressionStyle);
  const currentAnimationState: ScoutAnimationState = activeReaction ? activeReaction.animation : baseAnimationState;

  // Determine image filename mood
  const imageMoodMap: Record<ScoutAnimationState, string> = {
    idle: 'resting',
    focused: 'focused',
    curious: 'thoughtful',
    happy: 'happy',
    concerned: 'concerned',
    resting: 'resting',
    encouraging: 'encouraging',
    celebration: 'celebrating'
  };
  const currentImageMood = imageMoodMap[currentAnimationState] || 'happy';

  const modeLabel = event.workspaceMode === 'playful' ? 'PLAYFUL SIDEKICK' : event.workspaceMode === 'encouraging' ? 'HERE TO CHEER YOU ON' : 'QUIET COMPANION';

  return (
    <main className={`companion-shell ${isReducedMotion ? 'reduced-motion' : ''} ${isAnimationPaused ? 'anim-paused' : ''}`}>
      {/* Accessible live region for screen-readers */}
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      <div className={`companion-card scout-companion-card ${event.kind} mode-${event.workspaceMode ?? 'quiet'}`}>
        <div className="companion-drag" />
        <div className="companion-topline">
          <span><b>🐾</b> SCOUT · YOUR SIDEKICK</span>
          <div className="companion-controls-row">
            <button
              className={`companion-mute-btn ${isMuted ? 'is-muted' : ''}`}
              onClick={() => void toggleMute()}
              title={isMuted ? 'Scout is muted for 1 hour (click to unmute)' : 'Mute Scout for 1 hour'}
            >
              {isMuted ? '🔇 Muted' : '🔔 Mute'}
            </button>
            <button className="companion-close" onClick={() => void window.cys.closeCompanion()} aria-label="Close companion">×</button>
          </div>
        </div>

        <div className="companion-main">
          {/* Interactive Scout Avatar */}
          <div
            className={`scout-avatar-container anim-${idleAnimation} ${activeReaction ? `avatar-reaction-${activeReaction.gesture}` : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => handleGesture('pet')}
            onDoubleClick={(e) => {
              e.preventDefault();
              void act('start-short-focus');
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setBranch(prev => prev === 'none' ? 'start' : 'none');
            }}
            onKeyDown={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                handleGesture('pet');
              }
            }}
            title="Click to pet Scout, double-click for 25m sprint, right-click for quick menu (1: Pet, 2: High-five, 3: Stretch, 4: Listen)"
            aria-label={`Scout avatar expressing ${currentAnimationState}. Press Space or Enter to pet, double-click to start focus sprint, right-click for menu.`}
          >
            {!imageError ? (
              <img
                className="companion-scout-image"
                src={`./assets/scout-${currentImageMood}.jpg`}
                onError={(e) => {
                  if (!imageFallbackTried) {
                    setImageFallbackTried(true);
                    (e.currentTarget as HTMLImageElement).src = './assets/scout-happy.jpg';
                  } else {
                    setImageError(true);
                  }
                }}
                alt={`Scout looking ${currentAnimationState}`}
              />
            ) : (
              <ScoutFallbackAvatar state={currentAnimationState} size={68} />
            )}
          </div>

          <div className="companion-copy">
            <strong>{titleFor(event)}</strong>
            <p>{activeReaction ? activeReaction.message : event.message}</p>
          </div>
        </div>

        {/* Gesture Palette Bar */}
        <div className="scout-gestures-bar" aria-label="Interactive gestures">
          <button
            className="scout-gesture-btn"
            onClick={() => handleGesture('pet')}
            title="Pet Scout (Press 1 or Space)"
            aria-label="Pet Scout"
          >
            <span>🐾</span> Pet <kbd>1</kbd>
          </button>
          <button
            className="scout-gesture-btn"
            onClick={() => handleGesture('highfive')}
            title="High-five Scout (Press 2)"
            aria-label="High-five Scout"
          >
            <span>✋</span> High-five <kbd>2</kbd>
          </button>
          <button
            className="scout-gesture-btn"
            onClick={() => handleGesture('stretch')}
            title="Take a breath & stretch (Press 3)"
            aria-label="Stretch and breathe"
          >
            <span>🧘</span> Stretch <kbd>3</kbd>
          </button>
          <button
            className="scout-gesture-btn"
            onClick={() => handleGesture('listen')}
            title="Ask Scout to listen (Press 4)"
            aria-label="Ask Scout to listen"
          >
            <span>👂</span> Listen <kbd>4</kbd>
          </button>
        </div>

        {/* Authored Event Choices / Branches */}
        {event.choices && event.choices.length > 0 && branch === 'none' && (
          <div className="companion-choices">
            {event.choices.map(choice => (
              <button
                key={choice.title}
                className="companion-choice-btn"
                disabled={busy}
                onClick={() => void act(choice.action as never, choice.targetPage)}
              >
                <span><b>{choice.title}</b>{choice.detail ? <small style={{ display: 'block', opacity: 0.8 }}>{choice.detail}</small> : null}</span>
                <span>→</span>
              </button>
            ))}
          </div>
        )}

        {/* Distraction Recovery Toolbar */}
        {event.kind === 'distraction' && (
          <div className="companion-recovery-actions">
            <button disabled={busy} onClick={() => void act('resume-focus')}>Back to work</button>
            <button disabled={busy} onClick={() => void act('take-break')}>Take a break</button>
            <button disabled={busy} onClick={() => void window.cys.recordRecovery({ action: 'replan', appName: event.appName ?? '' })}>Replan</button>
            <button disabled={busy} onClick={() => void window.cys.recordRecovery({ action: 'snooze', appName: event.appName ?? '', minutes: 10 })}>Snooze 10m</button>
            <button disabled={busy} onClick={() => void window.cys.recordRecovery({ action: 'intentional', appName: event.appName ?? '' })}>Intentional</button>
            <button disabled={busy} onClick={() => void window.cys.recordRecovery({ action: 'dismiss', appName: event.appName ?? '' })}>Dismiss</button>
          </div>
        )}

        {/* Quick Branch Triggers */}
        {branch === 'none' && !event.choices?.length && event.kind !== 'distraction' && (
          <div className="companion-quick-actions">
            <button disabled={busy} onClick={() => void act('start-short-focus')}>Start 25 min</button>
            <button disabled={busy} onClick={() => void act('motivate')}>Motivate me</button>
            <button disabled={busy} onClick={() => setBranch('start')}>Help me start</button>
          </div>
        )}

        {/* Branch: Help Me Start */}
        {branch === 'start' && (
          <div className="companion-choices">
            <button className="companion-choice-btn" disabled={busy} onClick={() => void act('start-short-focus')}>
              <span><b>Start 25 min sprint</b><small style={{ display: 'block', opacity: 0.8 }}>Begin with today's primary mission</small></span>
              <span>→</span>
            </button>
            <button className="companion-choice-btn" disabled={busy} onClick={() => void act('open-missions')}>
              <span><b>Choose a mission</b><small style={{ display: 'block', opacity: 0.8 }}>Review your task board</small></span>
              <span>→</span>
            </button>
            <button className="companion-choice-btn" disabled={busy} onClick={() => void act('open-workspaces')}>
              <span><b>Launch workspace</b><small style={{ display: 'block', opacity: 0.8 }}>Open Coding, Study or Design workspace</small></span>
              <span>→</span>
            </button>
            <button className="companion-nav-pill" style={{ alignSelf: 'flex-start', marginTop: 4 }} onClick={() => setBranch('none')}>Back</button>
          </div>
        )}

        {/* Quick App Navigation Pills */}
        <div className="companion-nav-pills">
          <span style={{ fontSize: 9, opacity: 0.6, alignSelf: 'center', marginRight: 2 }}>JUMP TO:</span>
          <button className="companion-nav-pill" onClick={() => void act('open-missions')}>Missions</button>
          <button className="companion-nav-pill" onClick={() => void act('open-workspaces')}>Workspaces</button>
          <button className="companion-nav-pill" onClick={() => void act('open-focus')}>Focus</button>
          <button className="companion-nav-pill" onClick={() => void act('open-journal')}>Journal</button>
          <button className="companion-nav-pill" onClick={() => void act('open-dashboard')}>App</button>
        </div>

        {actionMessage && <div className="companion-action-message">{actionMessage}</div>}
        <div className="companion-foot">
          <span>{modeLabel} · YOUR PERSONAL ACCOUNTABILITY PARTNER</span>
          <b>✦</b>
        </div>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Companion />
  </React.StrictMode>
);
