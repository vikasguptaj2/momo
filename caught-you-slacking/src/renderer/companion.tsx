import React, { useEffect, useState, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import type { CompanionEvent, ScoutMood, ScoutPersonality } from '../shared/types.js';
import {
  resolveScoutAnimationState,
  getGestureReaction,
  type ScoutAnimationState,
  type ScoutGesture,
  type ScoutIdleAnimation,
  type ScoutExpressionStyle,
  type ScoutSoundCategory
} from '../shared/scout_animation.js';
import { playScoutSoundEffect } from './scout_audio.js';
import { Scout, type Expression } from './Scout.js';
import { ScoutChat } from './ScoutChat.js';
import { X, GripHorizontal, VolumeX, Volume2, ChevronDown, PanelTopOpen } from 'lucide-react';
import { isWithinQuietHours } from '../shared/schedule.js';
import './companion.css';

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

  // P1.15 Interactive & Animation states
  const [activeReaction, setActiveReaction] = useState<{
    gesture: ScoutGesture;
    message: string;
    animation: ScoutAnimationState;
  } | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [mood, setMood] = useState<Expression>();
  const [sleeping, setSleeping] = useState(false);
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
  const messageTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const eventVersion = useRef(0);

  // Monitor document visibility & battery state to pause animations on battery saver / hidden window
  useEffect(() => {
    const onVisibility = () => setIsWindowVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    let disposed = false;
    let detachBattery: (() => void) | undefined;

    if (typeof navigator !== 'undefined' && 'getBattery' in navigator) {
      (navigator as any).getBattery().then((battery: any) => {
        if (disposed) return;
        const updateBattery = () => {
          setIsBatterySaver(!battery.charging && battery.level <= 0.2);
        };
        updateBattery();
        battery.addEventListener('chargingchange', updateBattery);
        battery.addEventListener('levelchange', updateBattery);
        detachBattery = () => {
          battery.removeEventListener('chargingchange', updateBattery);
          battery.removeEventListener('levelchange', updateBattery);
        };
      }).catch(() => {});
    }

    return () => {
      disposed = true;
      detachBattery?.();
      clearTimeout(messageTimer.current);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const fold = () => { setExpanded(false); setMood(undefined); };
  const toggle = () => {
    if (expanded) fold();
    else setExpanded(true);
    void window.cys.scoutPanel(!expanded);
  };
  useEffect(() => {
    window.addEventListener('scout-fold', fold);
    return () => {
      window.removeEventListener('scout-fold', fold);
      if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current);
    };
  }, []);
  useEffect(() => {
    setSleeping(false);
    if (expanded || event.kind === 'focus') return;
    const timer = setTimeout(() => setSleeping(true), 90000);
    return () => clearTimeout(timer);
  }, [expanded, event]);

  // Keep IPC and media listeners stable. The callbacks still see the latest
  // mute, quiet hours, sound preferences and gesture state.
  const play = React.useEffectEvent((category: ScoutSoundCategory) => triggerSound(category));
  const gestureFromEvent = React.useEffectEvent((gesture: ScoutGesture) => handleGesture(gesture));
  useEffect(() => {
    const off = window.cys.onCompanionEvent((ev) => {
      ++eventVersion.current;
      setEvent(ev);
      // Play contextual event sound & speech
      let cat: ScoutSoundCategory | null = null;
      if (ev.kind === 'focus') cat = 'focus';
      else if (ev.kind === 'break') cat = 'break';
      else if (ev.kind === 'complete' || ev.kind === 'milestone' || ev.kind === 'task_complete') cat = 'milestone';
      else if (ev.kind === 'distraction') cat = 'nudge';
      else if (ev.kind === 'productive' || ev.kind === 'recovery') cat = 'interaction';

      if (cat) {
        play(cat);
      }

    });

    // Listen for remote gestures triggered via IPC / main window
    const offGesture = window.cys.onCompanionGesture?.((gesture: string) => {
      if (['pet', 'highfive', 'stretch', 'listen'].includes(gesture)) {
        gestureFromEvent(gesture as ScoutGesture);
      }
    });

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

  // A main-window edit while chat was open can change quiet hours or
  // accessibility. Keep these reads on collapse as well as on opening.
  const receivedState = useRef(false);
  useEffect(() => {
    let active = true;
    const version = eventVersion.current;
    if (expanded || !receivedState.current) {
      receivedState.current = false;
      void window.cys.getCompanionState().then(st => {
        if (!active) return;
        receivedState.current = true;
        setIsMuted(st.isMuted);
        if (st.latestEvent && version === eventVersion.current) setEvent(st.latestEvent);
      }).catch(() => {});
    }
    void Promise.allSettled([
      window.cys.scoutPreferences().then(st => { if (active) setP1Prefs(st); }),
      window.cys.getProfile().then(p => {
        if (active && p) setQuietHoursConfig({
          timezone: p.timezone || 'UTC',
          quietStartTime: p.quietStartTime || '22:00',
          quietEndTime: p.quietEndTime || '08:00'
        });
      })
    ]);
    return () => { active = false; };
  }, [expanded]);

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

    const soundEnabled = p1Prefs.soundEnabled === true;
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
        gestureFromEvent('pet');
      } else if (e.key === '2') {
        e.preventDefault();
        gestureFromEvent('highfive');
      } else if (e.key === '3') {
        e.preventDefault();
        gestureFromEvent('stretch');
      } else if (e.key === '4') {
        e.preventDefault();
        gestureFromEvent('listen');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const act = async (action: Parameters<typeof window.cys.companionAction>[0], targetPage?: string) => {
    setBusy(true);
    setActionMessage('');
    try {
      await window.cys.companionAction(action, targetPage);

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
      clearTimeout(messageTimer.current);
      messageTimer.current = setTimeout(() => setActionMessage(''), 3000);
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

  const figure = <Scout size={expanded ? 91 : 124} mood={mood ?? activeReaction?.animation ?? (sleeping ? 'resting' : currentAnimationState)} still={isAnimationPaused || idleAnimation === 'none'}/>;
  if (!expanded) return <div className="ambient">
    <button className="scout-open" aria-label="Talk to Scout" title="Talk to Scout" onClick={toggle}>{figure}</button>
    <div className="grip" title="Drag Scout"><GripHorizontal size={16}/></div>
    <button className="hide-scout" aria-label="Hide Scout" onClick={() => void window.cys.closeCompanion()}><X size={14}/></button>
    {event.canRecover && <span className="prompt-dot" aria-label="Recovery options available"/>}
  </div>;
  return <main className="scout-pop">
    <header><div className="move-scout"><GripHorizontal size={16}/> Scout</div>
      <button aria-label="Open Today" onClick={() => void act('open-dashboard')}><PanelTopOpen size={17}/></button>
      <button aria-label={isMuted ? 'Unmute Scout' : 'Mute Scout for an hour'} onClick={() => void toggleMute()}>{isMuted ? <VolumeX size={17}/> : <Volume2 size={17}/>}</button>
      <button aria-label="Collapse" onClick={toggle}><ChevronDown size={18}/></button>
      <button aria-label="Hide Scout" onClick={() => void window.cys.closeCompanion()}><X size={17}/></button>
    </header>
    <div className="pop-event">
      <button title="Pet Scout" aria-label="Pet Scout" onClick={() => handleGesture('pet')}>{figure}</button>
      <span role="status">{actionMessage || activeReaction?.message || event.message}</span>
    </div>
    <ScoutChat floating onMood={setMood}/>
    <div className="pop-options">
      {event.canRecover && (['replan', 'snooze', 'intentional', 'dismiss'] as const).map((action,i) =>
        <button key={action} onClick={() => void window.cys.recordRecovery({ action, appName: event.appName }).catch(err => setActionMessage(err.message))}>{['Replan','Snooze','Intentional','Dismiss'][i]}</button>)}
      {event.choices?.map(choice => <button key={choice.title} disabled={busy} onClick={() => void act(choice.action as never, choice.targetPage)}>{choice.title}</button>)}
      <button disabled={busy} onClick={() => void act('open-workspaces')}>Workspaces</button>
      <button disabled={busy} onClick={() => void act('open-focus')}>Focus</button>
      <button disabled={busy} onClick={() => void act('take-break')}>Take a break</button>
    </div>
    <div className="pop-options gestures">{(['pet','highfive','stretch','listen'] as const).map((gesture,i) =>
      <button key={gesture} onClick={() => handleGesture(gesture)}>{['Pet','High five','Stretch','Perk up'][i]}</button>)}</div>
  </main>;
}

ReactDOM.createRoot(document.getElementById('root')!).render(<Companion/>);
