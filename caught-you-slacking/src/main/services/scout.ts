import { z } from 'zod';
import { breadcrumbInputSchema, startFocusSchema, taskInputSchema } from '../../shared/validation.js';
import { SCOUT_MESSAGE_LIMIT, type ScoutReply } from '../../shared/scout.js';
import { MAX_INITIAL_FOCUS_MINUTES } from '../../shared/focus_limits.js';
import type { IpcServices } from '../ipc.js';
import type { ReportsService } from './reports.js';

type Services = Pick<IpcServices, 'productivity' | 'storage' | 'workspace' | 'companion' | 'focus' | 'breaks' | 'p1' | 'p2' | 'recovery'>;
const command = z.string().trim().min(1).max(SCOUT_MESSAGE_LIMIT);
const respond = (message: string, extra: Partial<ScoutReply> = {}): ScoutReply => ({ message, mood: 'happy', ...extra });
const normal = (text: string) => text.trim().toLowerCase().replaceAll('’', "'").replace(/[.!?]+$/, '');
const matchName = (text: string) => normal(text).replace(/^(?:my|the) /, '').replace(/ workspace$/, '');

const small = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

// Only parse the amount captured by a duration rule. Never rewrite the draft or its arguments.
function durationAmount(input: string): number | null {
  const value = input.trim().toLowerCase();
  if (/^\d+$/.test(value)) return Number(value);
  const parts = value.match(/^(?:([a-z]+) thousand(?: |$))?(?:([a-z]+) hundred(?: |$))?(.*)$/);
  if (!parts) return null;
  const thousands = parts[1] ? small.indexOf(parts[1]) : 0;
  const hundreds = parts[2] ? small.indexOf(parts[2]) : 0;
  if (parts[1] && (thousands < 1 || thousands > 10)) return null;
  if (parts[2] && (hundreds < 1 || hundreds > 9)) return null;
  const base = thousands * 1000 + hundreds * 100;
  if (!parts[3]) return base || null;
  const rest = base ? parts[3].replace(/^and /, '') : parts[3];
  const single = small.indexOf(rest);
  if (single > 0) return base + single;
  const pair = rest.match(/^([a-z]+)(?:[ -]([a-z]+))?$/);
  if (!pair) return null;
  const index = tens.indexOf(pair[1]!);
  const ones = pair[2] ? small.indexOf(pair[2]) : 0;
  if (index < 0 || (pair[2] && (ones < 1 || ones > 9))) return null;
  return base + (index + 2) * 10 + ones;
}

export class ScoutService {
  constructor(private services: Services, private reports: Pick<ReportsService, 'generateDailyReport'>, private refresh: () => void) {}

  ask(value: unknown): ScoutReply {
    const parsed = command.safeParse(value);
    if (!parsed.success) return respond('Use between 1 and ' + SCOUT_MESSAGE_LIMIT + ' characters.');
    const raw = parsed.data.replace(/^(?:(?:hey )?scout[,!]?\s+|please\s+|can you\s+)+/i, '').trim();
    const text = normal(raw);
    const { productivity: records, workspace, p1, p2, focus, breaks, recovery, companion, storage } = this.services;
    const profile = records.getProfile();
    const plan = records.getDailyPlan();
    const pending = plan.items.filter(item => !['completed', 'cancelled', 'deferred'].includes(item.status));
    const primary = pending.find(item => item.kind === 'primary') ?? pending[0];
    const session = focus.current();
    const rest = breaks.current();
    const saved = (message: string, extra?: Partial<ScoutReply>) => {
      this.refresh();
      return respond(message, extra);
    };

    if (/^(?:hi|hello|hey|good (?:morning|evening|afternoon))$/.test(text)) {
      const name = profile.preferredName ? ', ' + profile.preferredName : '';
      return respond('Hi' + name + '. ' + (session ? 'How is “' + session.taskTitle + '” going?' : primary ? 'Ready for “' + primary.title + '”?' : 'What would make today a good day?'),
        { suggestions: session ? ['Take a break', 'I’m distracted'] : ['Start focus', 'Add a task'] });
    }
    if (/^(?:what (?:should|can) i (?:work on|do)(?: today| next)?|(?:my |today'?s )?priorities|what'?s next)$/.test(text)) {
      if (!primary) return respond(plan.items.length ? 'You have no open priorities left for today.' : 'Your list is open. Pick a task from Projects or tell me one thing you want to do.', { page: 'missions', suggestions: ['Add a task'] });
      const others = pending.filter(item => item !== primary).slice(0, 3);
      return respond('I’d start with “' + primary.title + '”. ' + (primary.kind === 'primary' ? 'You marked it as your main priority.' : 'It’s first on your open list.') +
        (others.length ? '\nThen ' + others.map(item => item.title).join(', ') + '.' : ''), { suggestions: ['Start focus', 'Open my project'] });
    }
    if (/^(?:add|create|capture)(?: a)? task$/.test(text)) return respond('What shall I add to today’s list?', { draft: 'Add a task ' });
    const task = raw.match(/^(?:add|create|capture)(?: a)? task(?: called| named)?(?:\s*:\s*|\s+)(.+)$/i);
    if (task) {
      const input = taskInputSchema.safeParse({ title: task[1] });
      if (!input.success) return respond('Choose a task title up to 160 characters.');
      if (plan.items.length >= 30) return respond('Your plan already has 30 tasks. Make room in Projects first.', { page: 'missions' });
      const created = storage.raw.transaction(() => {
        const item = records.createTask(input.data);
        records.saveDailyPlan({ date: plan.date, primaryTaskId: plan.primaryTaskId ?? item.id, taskIds: [...plan.items.map(i => i.taskId), item.id] });
        return item;
      })();
      void p2.triggerEventAutomations('task_created', { taskId: created.id });
      return saved('Added “' + created.title + '” to today’s priorities.', { mood: 'encouraging', page: 'missions' });
    }
    if (/^remember(?: this)?$/.test(text)) return respond('What would you like me to remember?', { draft: 'Remember ' });
    const memory = raw.match(/^remember(?: this| that)?(?:\s*:\s*|\s+)(.+)$/i);
    if (memory?.[1]) {
      const detail = memory[1].trim();
      if (detail.length > 120) return respond('Keep the memory to 120 characters, or write a longer journal entry.', { page: 'p1' });
      return respond('May I save “' + detail + '” in your journal and mention it when you ask?', { memory: detail, mood: 'curious' });
    }
    if (/^(?:what do you remember(?: about me)?|show (?:my )?memories)$/.test(text)) {
      const items = p1.listJournal({ onlyApprovedMemories: true, onlyMentionable: true, proposalStatus: 'approved', limit: 3 }).items;
      return respond(items.length ? 'You’ve let me remember these.\n' + items.map(item => '• ' + item.title).join('\n') : 'I have no memories you’ve approved for me to mention.', { page: 'p1' });
    }
    const reminder = raw.match(/^remind me in (\d{1,5}\s*|[a-z][a-z -]*? )(minutes?|mins?|hours?|hrs?)(?: to (.+))?[.!?]?$/i);
    if (reminder) {
      const amount = durationAmount(reminder[1]!);
      if (amount === null) return respond('Choose a single duration, such as ten minutes or two hours.');
      const minutes = amount * (/^h/i.test(reminder[2]!) ? 60 : 1);
      if (minutes < 1 || minutes > 10080) return respond('Pick a time between one minute and seven days from now.');
      const message = reminder[3]?.trim() || 'Time for your check-in.';
      if (message.length > 300) return respond('Keep the reminder to 300 characters.');
      p2.saveAutomation({ name: ('Reminder · ' + message).slice(0, 80), frequency: 'once', enabled: true, missedRunPolicy: 'run_once', timezone: profile.timezone,
        scheduledAt: new Date(Date.now() + minutes * 60000).toISOString(), action: { type: 'notify', message } });
      return saved('Reminder set for ' + minutes + (minutes === 1 ? ' minute' : ' minutes') + ' from now. Keep the app open in the tray.', { page: 'automation' });
    }
    if (/^(?:how long should i focus(?: for)?|suggest (?:a )?focus (?:length|duration|time))$/.test(text)) {
      const fallback = profile.defaultFocusMinutes;
      const setting = p1.getPreferences().adaptation_enabled;
      const recommendation = setting === false || setting === 'false' ? undefined :
        p1.getAdaptationCentre().suggestions.find(s => s.targetSetting === 'defaultFocusMinutes');
      const minutes = recommendation ? Number(recommendation.suggestedValue) : fallback;
      const message = recommendation
        ? 'Try ' + minutes + ' minutes. ' + recommendation.evidenceDescription + ' Your default is still ' + fallback + ' minutes.'
        : 'Your usual focus time is ' + fallback + ' minutes. You can try a shorter block for just this session.';
      return respond(message, { mood: 'thoughtful', suggestions: session || rest ? [] : [
        'Focus for ' + minutes + ' minutes', recommendation ? 'Set focus duration to ' + minutes : 'Focus for 5 minutes'
      ] });
    }
    if (/^(?:change|set) (?:my )?focus duration$/.test(text)) return respond('How many minutes?', { draft: 'Set focus duration to ' });
    const duration = text.match(/^(?:change|set) (?:my )?(?:default )?focus(?: duration| time)?(?: to)? ([a-z\d -]+?)(?: minutes?| mins?)?$/);
    if (duration) {
      const minutes = durationAmount(duration[1]!);
      if (minutes === null || minutes < 5 || minutes > MAX_INITIAL_FOCUS_MINUTES) return respond('Choose a default between 5 and ' + MAX_INITIAL_FOCUS_MINUTES + ' minutes.');
      records.saveProfile({ defaultFocusMinutes: minutes });
      return saved('Your next quick focus will be ' + minutes + ' minutes.', { page: 'profile' });
    }
    if (/^(?:i'?m distracted|i am distracted|help me refocus|i lost focus)$/.test(text)) {
      return respond(session ? 'Let’s find a small way back to “' + session.taskTitle + '”. We can pause or give it one more minute.' : 'Let’s give one thing a few quiet minutes.', {
        mood: 'concerned', suggestions: rest ? ['Resume work'] : session ? [session.status === 'running' ? 'Pause focus' : 'Resume work', 'Take a break'] : ['Focus for 5 minutes', 'What should I work on?']
      });
    }
    if (/^(?:save (?:a )?next step|next step)$/.test(text)) {
      return session ? respond('Where would you like to pick up?', { draft: 'Next step: ' }) : respond('Start a session first so I can attach a next step to it.');
    }
    const next = raw.match(/^(?:save (?:a )?)?next step(?: is)?(?:\s*:\s*|\s+)(.+)$/i);
    if (next) {
      if (!session) return respond('Start a session first so I can attach a next step to it.');
      const note = records.createBreadcrumb(breadcrumbInputSchema.parse({ taskId: session.taskId, sessionId: session.id, text: next[1] }));
      return saved('Next step for “' + session.taskTitle + '” saved. ' + note.text,
        { suggestions: [rest || session.status === 'paused' ? 'Resume work' : 'Pause focus'] });
    }
    if (/^(?:pause(?: focus| work)?|stop for now)$/.test(text)) {
      if (rest || session?.status !== 'running') return respond('There’s no running focus timer to pause.');
      recovery.respond('replan');
      void p2.triggerEventAutomations('focus_paused');
      return saved('Paused “' + session.taskTitle + '”. Want to leave a next step for later?', { page: 'focus', mood: 'resting', suggestions: ['Save a next step', 'Resume work'] });
    }
    if (/^(?:take a break|start (?:a )?break|break)$/.test(text)) {
      if (rest) return respond('A break is already open.', { page: 'focus' });
      const run = session?.workspaceRunId ? workspace.latestWork(session.workspaceRunId) : null;
      const minutes = run?.breakMinutes ?? profile.defaultBreakMinutes;
      recovery.respond('break', '', minutes);
      return saved('Take ' + minutes + (minutes === 1 ? ' minute' : ' minutes') + ' for yourself.' + (session ? ' Your focus timer is paused.' : ''),
        { mood: 'resting', suggestions: session ? ['Save a next step', 'Resume work'] : ['Resume work'] });
    }
    if (/^(?:resume(?: work| focus)?|continue(?: yesterday'?s| my| previous| last)? work|i'?m back)$/.test(text)) {
      if (rest) breaks.end(true);
      if (session) {
        if (session.status === 'paused') recovery.respond('restart');
        const note = (storage.raw.prepare('SELECT text FROM breadcrumbs WHERE session_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(session.id) as { text: string } | undefined)?.text
          ?? (session.taskId ? records.getLatestBreadcrumb(session.taskId)?.text : undefined);
        return saved('Your timer is running for “' + session.taskTitle + '”.' + (note ? ' Next up, ' + note : ''), { mood: 'focused', page: 'focus' });
      }
      const latest = workspace.latestWork();
      if (latest) return saved('Let’s pick up “' + latest.taskTitle + '”. ' + (latest.nextStep || 'Review the workspace before launching.'), { work: { runId: latest.runId } });
      const lastNote = records.listBreadcrumbs(null, 1)[0];
      return saved(lastNote ? 'You left a next step. ' + lastNote.text : 'There’s no saved workspace to resume yet.', { page: 'workspaces' });
    }
    const timer = text.match(/^(?:(?:start )?(?:a )?(?:quick )?focus(?: session| timer)?(?: (?:for )?(\d+ *|[a-z][a-z -]*? )(?:minutes?|mins?))?|start (?:a )?(\d+|[a-z][a-z -]*?)[ -]minute (?:focus|timer)(?: session)?)$/);
    if (timer) {
      if (session || rest) return respond('You already have a session open.', { page: 'focus', suggestions: ['Resume work'] });
      const amount = timer[1] ?? timer[2];
      const minutes = amount === undefined ? profile.defaultFocusMinutes : durationAmount(amount);
      const input = startFocusSchema.safeParse({ taskId: primary?.taskId ?? null, taskTitle: primary?.title ?? 'Quick focus', plannedMinutes: minutes });
      if (!input.success) return respond('Choose between 1 and ' + MAX_INITIAL_FOCUS_MINUTES + ' minutes.');
      companion.clearWorkspaceMode();
      const started = focus.start(input.data);
      void p2.triggerEventAutomations('focus_started', { sessionId: started.id, taskId: started.taskId });
      return saved('Started ' + minutes + ' minutes of focus on “' + started.taskTitle + '”.', { page: 'focus', mood: 'focused' });
    }
    const launch = /^(?:study workspace shuru karo|स्टडी वर्कस्पेस शुरू करो।?)$/.test(text)
      ? 'study workspace' : text.match(/^(?:start|open|prepare|launch) (.+)$/)?.[1];
    if (launch) {
      const name = matchName(launch);
      const presets = workspace.listPresets(false);
      const project = name === 'project' ? session?.taskId && records.getTask(session.taskId)?.projectId || primary?.projectId :
        launch.endsWith(' workspace') ? undefined : records.listProjects().find(p => normal(p.name) === name.replace(/ project$/, ''))?.id;
      const candidates = presets.filter(p => project ? p.projectId === project : name !== 'project' && (matchName(p.name) === name || p.kind?.replace('-', ' ') === name));
      const preset = candidates.length === 1 ? candidates[0] : undefined;
      if (!preset) return respond(candidates.length ? 'More than one workspace matches. Choose the one to prepare.' : 'I couldn’t match a saved workspace. Choose one or set it up first.', { page: 'workspaces' });
      return respond('Check the resources for “' + preset.name + '” before you launch.', { work: { presetId: preset.id, taskId: primary && (!preset.projectId || primary.projectId === preset.projectId) ? primary.taskId : undefined } });
    }
    if (/^(?:how did i (?:do|perform)(?: today)?|(?:my )?daily summary|i'?m done for today|i am done for today|wrap up)$/.test(text)) {
      const report = this.reports.generateDailyReport(undefined, profile.timezone);
      const summary = 'Today you logged ' + Math.floor(report.focusSeconds / 60) + ' minutes of focus and finished ' + report.completedMissions + ' of ' + report.plannedMissions + ' priorities.';
      return respond(summary + (session || rest ? ' A timer is still open. Finish it when you’re ready.' : ' What would you like to carry into tomorrow?'), { mood: report.completedMissions ? 'celebrating' : 'thoughtful', page: session || rest ? 'focus' : 'p1' });
    }
    return respond('I can help plan your day, set a timer or prepare a workspace. Try “Remind me in 20 minutes to stretch” or “Remember I like quiet mornings”.', { mood: 'curious', suggestions: ['What should I work on?', 'Add a task', 'Daily summary'] });
  }
}
