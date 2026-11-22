import type { CommunicationStyle, CompanionEvent, ScoutMood, WorkspaceScoutMode } from '../../shared/types.js';
import { selectScoutDialogue, DialogueHistoryBuffer } from './scout_selector.js';

const runtimeHistoryBuffer = new DialogueHistoryBuffer(10);

export type ScoutEventKey =
  | 'welcome'
  | 'welcome_back'
  | 'planning'
  | 'focus_start'
  | 'focus_paused'
  | 'focus_complete'
  | 'distraction'
  | 'recovery'
  | 'break_start'
  | 'break_complete'
  | 'task_complete'
  | 'milestone'
  | 'daily_wrapup'
  | 'motivate'
  | 'overwhelmed';

export interface AuthoredDialogue {
  title: string;
  mood: ScoutMood;
  messages: Record<CommunicationStyle, string>;
  choices?: Array<{ title: string; action: string; targetPage?: string; detail?: string }>;
}

export const SCOUT_DIALOGUE_CATALOGUE: Record<ScoutEventKey, AuthoredDialogue> = {
  welcome: {
    title: 'Scout is by your side.',
    mood: 'happy',
    messages: {
      supportive: 'I am here. We can take today one manageable step at a time.',
      gentle: 'Take a gentle breath. Showing up today is already enough to begin.',
      direct: 'Ready to work. Pick your first objective and let us make progress.',
      concise: 'Scout ready. What is next?',
      playful: 'Scout reporting for duty! What little mission are we tackling first? 🐾',
      quiet: 'I am here when you need me. Move at your own pace.'
    },
    choices: [
      { title: 'Help me start', action: 'help-start', detail: 'Choose a small way to begin' },
      { title: 'Plan today', action: 'open-missions', targetPage: 'missions', detail: 'Open your mission board' },
      { title: 'Prepare workspace', action: 'open-workspaces', targetPage: 'workspaces', detail: 'Open Coding or Study workspace' }
    ]
  },

  welcome_back: {
    title: 'Good to have you back.',
    mood: 'encouraging',
    messages: {
      supportive: 'Welcome back. Take a moment to settle in before choosing your next step.',
      gentle: 'Welcome back. No need to rush—take the next action when you are ready.',
      direct: 'Back at your desk. Let us pick up where you left off.',
      concise: 'Welcome back.',
      playful: 'Look who is back! Ready for the next stretch? 🐾',
      quiet: 'Welcome back.'
    }
  },

  planning: {
    title: 'Setting today’s intentions.',
    mood: 'thoughtful',
    messages: {
      supportive: 'Choosing one clear primary mission makes the whole day feel more manageable.',
      gentle: 'Take your time with today’s plan. A small, clear intention is worth more than a huge list.',
      direct: 'Select one primary mission and keep your scope tight.',
      concise: 'Pick one primary mission.',
      playful: 'Every great expedition needs a compass! Pick today’s main quest. 🐾',
      quiet: 'Missions updated.'
    },
    choices: [
      { title: 'Start primary mission', action: 'start-short-focus', detail: '25-minute sprint on your primary outcome' },
      { title: 'Open workspaces', action: 'open-workspaces', targetPage: 'workspaces', detail: 'Launch tools for this mission' }
    ]
  },

  focus_start: {
    title: 'Focus mode, activated!',
    mood: 'focused',
    messages: {
      supportive: 'Focus session started. Settle in and work at your pace. I will keep watch quietly.',
      gentle: 'Session started. One breath, one step. You have got this.',
      direct: 'Focus timer running. Keep your attention on the task at hand.',
      concise: 'Focus timer running.',
      playful: 'Focus shields engaged! Time to get into the zone. 🐾',
      quiet: 'Focus running.'
    },
    choices: [
      { title: 'Take a break', action: 'take-break', detail: 'Pause focus and rest' },
      { title: 'Open focus room', action: 'open-focus', targetPage: 'focus', detail: 'View timer and session controls' }
    ]
  },

  focus_paused: {
    title: 'Session paused.',
    mood: 'resting',
    messages: {
      supportive: 'Session safely paused. Take whatever breath or reflection you need.',
      gentle: 'Paused. It is completely okay to pause whenever you need to adjust.',
      direct: 'Focus paused. Timer on hold.',
      concise: 'Paused.',
      playful: 'Paws paused! Hit resume whenever you are ready to continue. 🐾',
      quiet: 'Session paused.'
    },
    choices: [
      { title: 'Resume focus', action: 'resume-focus', detail: 'Continue your active session' },
      { title: 'Take a timed break', action: 'take-break', detail: 'Switch to a relaxing break' }
    ]
  },

  focus_complete: {
    title: 'Your planned time is up.',
    mood: 'celebrating',
    messages: {
      supportive: 'Your planned focus block is complete! Showing up and staying with it is what counts.',
      gentle: 'Focus time reached. Wonderful effort—take a moment to appreciate your focus.',
      direct: 'Focus time reached. Wrap up your thought and decide whether to extend or rest.',
      concise: 'Focus block complete.',
      playful: 'High paws! Focus sprint conquered! That effort was magnificent. 🐾',
      quiet: 'Focus time reached.'
    },
    choices: [
      { title: 'Take a break', action: 'take-break', detail: 'Start a 10-minute rest' },
      { title: 'Record reflection', action: 'open-focus', targetPage: 'focus', detail: 'Note what you accomplished' }
    ]
  },

  distraction: {
    title: 'A gentle nudge.',
    mood: 'concerned',
    messages: {
      supportive: 'You have been on this app for a while. Is this part of your current task, or would a reset help?',
      gentle: 'Gentle check-in: does this connect with what you wanted to do, or would a break be kinder?',
      direct: 'Distraction threshold reached. Resume your focus task, take a break, or mark this app intentional.',
      concise: 'Distraction detected. Reset, break, or mark intentional.',
      playful: 'Scout spotted some wandering attention! Want to jump back into the mission? 🐾',
      quiet: 'Is this part of your current task?'
    },
    choices: [
      { title: 'Back to work', action: 'resume-focus', detail: 'Resume focus session' },
      { title: 'Take a break', action: 'take-break', detail: 'Pause and rest for 10 minutes' },
      { title: 'Replan', action: 'open-missions', targetPage: 'missions', detail: 'Adjust your current task' }
    ]
  },

  recovery: {
    title: 'Good to have you back.',
    mood: 'encouraging',
    messages: {
      supportive: 'Welcome back. You can begin again without making up for lost time.',
      gentle: 'Welcome back. Every restart is a victory in itself.',
      direct: 'Focus resumed. Let us keep moving forward.',
      concise: 'Focus resumed.',
      playful: 'Welcome back to the trail! Let us take the next small step. 🐾',
      quiet: 'Welcome back.'
    }
  },

  break_start: {
    title: 'Rest is part of progress.',
    mood: 'resting',
    messages: {
      supportive: 'Rest is an essential part of sustainable work. Step away, stretch, and breathe.',
      gentle: 'Break started. Let your mind wander and give your eyes a rest.',
      direct: 'Break timer started. Step away from your computer.',
      concise: 'Break started.',
      playful: 'Break time! Stretch those paws and drink some water. 🐾',
      quiet: 'Break started.'
    },
    choices: [
      { title: 'Open focus room', action: 'open-focus', targetPage: 'focus', detail: 'View break countdown' }
    ]
  },

  break_complete: {
    title: 'Ready when you are.',
    mood: 'encouraging',
    messages: {
      supportive: 'Break time is complete. Take a moment and return at your own pace.',
      gentle: 'Your break has finished. Settle back in gently when you are ready.',
      direct: 'Break complete. Ready for the next focus block.',
      concise: 'Break complete.',
      playful: 'Batteries recharged! Ready for the next quest? 🐾',
      quiet: 'Break complete.'
    },
    choices: [
      { title: 'Start 25 min focus', action: 'start-short-focus', detail: 'Begin a new focus sprint' },
      { title: 'Review missions', action: 'open-missions', targetPage: 'missions', detail: 'Choose your next outcome' }
    ]
  },

  task_complete: {
    title: 'Task completed!',
    mood: 'celebrating',
    messages: {
      supportive: 'Task completed! Progress made today is real and worth acknowledging.',
      gentle: 'You finished a task. Celebrate this step before rushing into the next.',
      direct: 'Task marked complete. Solid execution.',
      concise: 'Task complete.',
      playful: 'Boom! Another task conquered! Scout gives an enthusiastic high paw! 🐾',
      quiet: 'Task complete.'
    },
    choices: [
      { title: 'Pick next task', action: 'open-missions', targetPage: 'missions', detail: 'Choose next mission' }
    ]
  },

  milestone: {
    title: 'A milestone achieved!',
    mood: 'celebrating',
    messages: {
      supportive: 'You achieved a milestone! Showing up consistently creates real change over time.',
      gentle: 'A meaningful milestone reached. Thank yourself for your steady dedication.',
      direct: 'Milestone unlocked. Solid progress recorded.',
      concise: 'Milestone unlocked.',
      playful: 'Achievement unlocked! Scout is so proud of your dedication! 🐾',
      quiet: 'Milestone achieved.'
    }
  },

  daily_wrapup: {
    title: 'Day complete.',
    mood: 'happy',
    messages: {
      supportive: 'That wraps up today’s work. Be proud of what you tackled today.',
      gentle: 'You have done enough for today. Rest well and recharge for tomorrow.',
      direct: 'Daily review complete. Power down and rest.',
      concise: 'Day complete. Rest well.',
      playful: 'Expedition complete for today! Time to curl up and rest. 🐾',
      quiet: 'Day complete.'
    },
    choices: [
      { title: 'View daily report', action: 'open-reports', targetPage: 'reports', detail: 'Check today’s progress report' },
      { title: 'Review memories', action: 'open-journal', targetPage: 'p1', detail: 'Open Scout journal & rituals' }
    ]
  },

  motivate: {
    title: 'A little encouragement.',
    mood: 'encouraging',
    messages: {
      supportive: 'You do not have to solve the whole project right now. One small, honest step is plenty.',
      gentle: 'Be kind to yourself today. Progress can be quiet and still be completely real.',
      direct: 'Pick the next concrete action and give it ten focused minutes. You have got this.',
      concise: 'One small action. You have got this.',
      playful: 'Scout believes in you! We will conquer this together, one paw at a time. 🐾',
      quiet: 'I am here. Take the next step at your pace.'
    },
    choices: [
      { title: 'Start short sprint', action: 'start-short-focus', detail: 'Just 25 minutes of focus' },
      { title: 'Make task smaller', action: 'open-missions', targetPage: 'missions', detail: 'Break task down' }
    ]
  },

  overwhelmed: {
    title: 'We can make this smaller.',
    mood: 'thoughtful',
    messages: {
      supportive: 'When everything feels like too much, we make the next step smaller. Just one tiny action.',
      gentle: 'Take a deep breath. You do not need to carry all of it right now. What is the smallest next thing?',
      direct: 'Cut the scope. Pick the single highest priority item and ignore the rest for now.',
      concise: 'Make it smaller. One step only.',
      playful: 'Too many boulders on the trail? Let us kick away the small pebbles first. 🐾',
      quiet: 'One tiny step is enough.'
    },
    choices: [
      { title: 'Take a 10m breather', action: 'take-break', detail: 'Give yourself time to decompress' },
      { title: 'Break down task', action: 'open-missions', targetPage: 'missions', detail: 'Choose a smaller subtask' }
    ]
  }
};

/**
 * Resolves a deterministic authored Scout dialogue entry from the validated content catalogue.
 * Pure and offline: no LLMs, no remote APIs, no emotion guessing.
 */
export function getScoutDialogue(
  eventKey: ScoutEventKey,
  style: CommunicationStyle = 'supportive',
  customTitle?: string,
  options?: { vars?: Record<string, string | number>; seed?: number; level?: number }
): { title: string; message: string; mood: ScoutMood; choices?: AuthoredDialogue['choices']; dialogueId?: string } {
  try {
    const selected = selectScoutDialogue({
      trigger: eventKey,
      style,
      level: options?.level,
      vars: options?.vars,
      seed: options?.seed,
      historyWindow: runtimeHistoryBuffer.getHistory()
    });

    runtimeHistoryBuffer.add(selected.dialogueId);

    return {
      title: customTitle || selected.title,
      message: selected.message,
      mood: (selected.expression as ScoutMood) || 'happy',
      choices: selected.choices as AuthoredDialogue['choices'],
      dialogueId: selected.dialogueId
    };
  } catch {
    const item = SCOUT_DIALOGUE_CATALOGUE[eventKey] ?? SCOUT_DIALOGUE_CATALOGUE.welcome;
    const message = item.messages[style] ?? item.messages.supportive ?? 'Scout is here with you.';
    return {
      title: customTitle || item.title,
      message,
      mood: item.mood,
      choices: item.choices
    };
  }
}

/**
 * Maps event kinds and explicit moods to visual asset filenames with fallback.
 */
export function resolveScoutExpression(
  kind: CompanionEvent['kind'],
  explicitMood?: ScoutMood
): ScoutMood {
  if (explicitMood) return explicitMood;
  switch (kind) {
    case 'distraction':
      return 'concerned';
    case 'complete':
    case 'milestone':
    case 'task_complete':
      return 'celebrating';
    case 'timer':
    case 'focus':
      return 'focused';
    case 'idle':
    case 'break':
      return 'resting';
    case 'productive':
    case 'recovery':
    case 'checkin':
      return 'encouraging';
    case 'planning':
      return 'thoughtful';
    case 'wrapup':
    case 'welcome':
    default:
      return 'happy';
  }
}
