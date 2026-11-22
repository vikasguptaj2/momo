import type { FocusService } from './focus.js';
import type { ProductivityService } from './productivity.js';
import type { CompanionService } from './companion.js';
import type { RecoveryAction, RecoveryEvent } from '../../shared/types.js';
import type { BreakService } from './breaks.js';

export class RecoveryService {
  constructor(
    private productivity: ProductivityService,
    private focus: FocusService,
    private companion: CompanionService,
    private onRefresh: () => void,
    private snoozeDistractions: (minutes: number) => void,
    private ignoreAppUntilSwitch: (appName: string) => void,
    private breaks: BreakService
  ) {}

  respond(action: RecoveryAction, appName = '', minutes?: number): RecoveryEvent {
    if (action === 'break' && this.breaks.current()) {
      throw new Error('A break is already active. Finish it before starting another.');
    }

    const session = this.focus.current();
    let outcome = 'dismissed';

    if (action === 'restart') {
      if (this.breaks.current()) {
        this.breaks.end(false);
      }
      if (session?.status === 'paused') {
        this.focus.resume();
        outcome = 'resumed_existing_session';
        this.companion.emit('recovery', 'Welcome back. I have resumed your active focus session.');
      } else if (session?.status === 'running') {
        outcome = 'continued_active_session';
        this.companion.emit('recovery', 'Your focus session is active. Let us keep taking the next step together.');
      } else {
        this.focus.start({ taskTitle: 'Recovered Focus', plannedMinutes: 25 });
        outcome = 'started_new_session';
        this.companion.emit('recovery', 'Started a fresh 25-minute focus session. Ready when you are.');
      }
    } else if (action === 'break') {
      const breakMinutes = minutes && minutes > 0 ? minutes : 10;
      this.breaks.start(breakMinutes, 'short');
      outcome = 'started_break';
      this.companion.emit('recovery', `Taking a ${breakMinutes}-minute break. Step away, stretch, and breathe.`);
    } else if (action === 'replan') {
      if (session?.status === 'running') {
        this.focus.pause();
      }
      outcome = 'paused_to_replan';
      this.companion.emit('recovery', 'Paused your session so you can adjust your plan. Take your time to choose your next step.');
    } else if (action === 'intentional') {
      if (appName) {
        this.ignoreAppUntilSwitch(appName);
      }
      outcome = 'marked_intentional';
      this.companion.emit('recovery', `Got it. Marked ${appName || 'this app'} as intentional for now. I will stay out of the way.`);
    } else if (action === 'snooze') {
      const snoozeMinutes = minutes && minutes > 0 ? minutes : 10;
      this.snoozeDistractions(snoozeMinutes);
      outcome = 'snoozed';
      this.companion.emit('recovery', `I will pause distraction reminders for ${snoozeMinutes} quiet minutes.`);
    } else {
      outcome = 'dismissed';
      this.companion.emit('recovery', 'No pressure at all. I am here whenever you are ready.');
    }

    const event = this.productivity.recordRecovery({ action, appName, outcome }, session?.id ?? null);
    this.onRefresh();
    return event;
  }
}
