import { z } from 'zod';
import { isValidIanaTimezone } from './schedule.js';
import { MAX_INITIAL_FOCUS_MINUTES } from './focus_limits.js';

export const taskInputSchema = z.object({
  title: z.string().trim().min(1).max(160), description: z.string().max(2000).optional(),
  projectId: z.string().uuid().nullable().optional(), priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  estimatedMinutes: z.number().int().min(1).max(10080).nullable().optional(),
  dueAt: z.string().refine(val => !val || !Number.isNaN(Date.parse(val)), { message: 'Invalid datetime format' }).nullable().optional(),
  parentTaskId: z.string().uuid().nullable().optional()
}).strict();
export const taskUpdateSchema = taskInputSchema.partial().extend({
  id: z.string().uuid(),
  status: z.enum(['todo', 'in_progress', 'blocked', 'completed', 'deferred', 'cancelled']).optional(),
  isArchived: z.boolean().optional()
}).strict();
export const taskListOptionsSchema = z.object({
  projectId: z.string().nullable().optional(),
  status: z.enum(['todo', 'in_progress', 'blocked', 'completed', 'deferred', 'cancelled', 'all']).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent', 'all']).optional(),
  dueDate: z.enum(['all', 'today', 'overdue', 'upcoming', 'has_date', 'no_date']).optional(),
  isArchived: z.boolean().optional(),
  search: z.string().max(200).optional(),
  sortBy: z.enum(['manual', 'priority', 'due_date', 'updated', 'created']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  limit: z.number().int().min(1).max(500).optional(),
  offset: z.number().int().min(0).optional()
}).strict().optional();
export const projectInputSchema = z.object({ name: z.string().trim().min(1).max(120), description: z.string().max(2000).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }).strict();
export const projectUpdateSchema = projectInputSchema.partial().extend({ id: z.string().uuid(), status: z.enum(['active', 'on_hold', 'completed', 'archived']).optional() }).strict();
export const projectDeleteOptionsSchema = z.object({ reassignToProjectId: z.string().uuid().nullable().optional() }).strict().optional();
export const dailyPlanSchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), primaryTaskId: z.union([z.string().uuid(), z.literal(''), z.null()]).optional(), taskIds: z.array(z.string().uuid()).max(30) }).strict();
export const profileSchema = z.object({
  preferredName: z.string().trim().min(1).max(60),
  userType: z.enum(['developer', 'student', 'freelancer', 'writer-designer', 'remote-worker', 'custom']),
  currentGoal: z.string().max(240),
  shortTermObjective: z.string().max(240).optional().default(''),
  workingDays: z.array(z.number().int().min(0).max(6)).min(1, 'At least one working day must be selected.').max(7),
  workStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  workEndTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  breakStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  breakEndTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  quietStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  quietEndTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timezone: z.string().min(1).max(80).refine(isValidIanaTimezone, { message: 'Must be a valid IANA timezone name.' }),
  communicationStyle: z.enum(['gentle', 'direct', 'playful', 'quiet', 'supportive', 'concise']),
  interactionFrequency: z.enum(['low', 'normal', 'high', 'minimal', 'balanced', 'frequent']),
  defaultFocusMinutes: z.number().int().min(5).max(MAX_INITIAL_FOCUS_MINUTES).optional().default(25),
  defaultBreakMinutes: z.number().int().min(1).max(60).optional().default(5),
  preferredRhythm: z.enum(['pomodoro', 'ultradian', 'flow', 'custom']).optional().default('pomodoro')
}).strict().refine(data => data.workStartTime !== data.workEndTime, {
  message: 'Work start time and work end time cannot be identical.',
  path: ['workEndTime']
}).refine(data => data.quietStartTime !== data.quietEndTime, {
  message: 'Quiet hours start time and end time cannot be identical.',
  path: ['quietEndTime']
}).refine(data => data.breakStartTime !== data.breakEndTime, {
  message: 'Break start time and break end time cannot be identical.',
  path: ['breakEndTime']
});
export const moodCheckinSchema = z.object({
  mood: z.enum(['motivated', 'calm', 'overwhelmed', 'frustrated', 'tired', 'unmotivated', 'distracted', 'focused', 'steady', 'restless', 'neutral']),
  energy: z.number().int().min(1).max(5),
  motivation: z.number().int().min(1).max(5),
  supportStyle: z.enum(['encouragement', 'quiet', 'practical_next_step', 'practical-next-step', 'break_reminder', 'break-reminder', 'gentle', 'direct', 'playful', 'supportive', 'concise']),
  note: z.string().max(1000).optional(),
  sessionId: z.string().uuid().nullable().optional(),
  dailyPlanDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()
}).strict();

export const moodCheckinUpdateSchema = z.object({
  id: z.string().uuid(),
  mood: z.enum(['motivated', 'calm', 'overwhelmed', 'frustrated', 'tired', 'unmotivated', 'distracted', 'focused', 'steady', 'restless', 'neutral']).optional(),
  energy: z.number().int().min(1).max(5).optional(),
  motivation: z.number().int().min(1).max(5).optional(),
  supportStyle: z.enum(['encouragement', 'quiet', 'practical_next_step', 'practical-next-step', 'break_reminder', 'break-reminder', 'gentle', 'direct', 'playful', 'supportive', 'concise']).optional(),
  note: z.string().max(1000).optional(),
  sessionId: z.string().uuid().nullable().optional(),
  dailyPlanDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()
}).strict();

export const reflectionSchema = z.object({
  sessionId: z.string().uuid(),
  outcome: z.enum(['completed', 'partial', 'changed_plan', 'interrupted', 'other', 'blocked', 'no_progress']),
  note: z.string().max(2000).optional(),
  nextAction: z.string().max(500).optional(),
  markTaskComplete: z.boolean().optional()
}).strict();

export const reflectionUpdateSchema = z.object({
  id: z.string().uuid(),
  outcome: z.enum(['completed', 'partial', 'changed_plan', 'interrupted', 'other', 'blocked', 'no_progress']).optional(),
  note: z.string().max(2000).optional(),
  nextAction: z.string().max(500).optional(),
  markTaskComplete: z.boolean().optional()
}).strict();
export const recoveryResponseSchema = z.object({ action: z.enum(['restart', 'break', 'intentional', 'dismiss', 'snooze', 'replan']), appName: z.string().max(120).optional(), minutes: z.number().int().min(1).max(60).optional() }).strict();
export const startFocusSchema = z.object({ taskId: z.string().uuid().nullable().optional(), taskTitle: z.string().trim().min(1).max(160), plannedMinutes: z.number().int().min(1).max(MAX_INITIAL_FOCUS_MINUTES), workspaceRunId: z.string().uuid().nullable().optional() }).strict();
export const ruleInputSchema = z.object({ appName: z.string().trim().min(1).max(100), category: z.enum(['productive', 'distracting', 'unclassified']) }).strict();
export const settingPatchSchema = z.object({ onboardingCompleted: z.boolean().optional(), trackingEnabled: z.boolean().optional(), captureWindowTitles: z.boolean().optional(), showCompanion: z.boolean().optional(), distractionThresholdSeconds: z.number().int().min(5).max(300).optional(), reminderCooldownSeconds: z.number().int().min(15).max(3600).optional(), idleThresholdSeconds: z.number().int().min(15).max(600).optional() }).strict();
export const deleteHistoryCategorySchema = z.enum([
  'activity',
  'focus_sessions',
  'break_sessions',
  'distractions',
  'mood_and_reflections',
  'weekly_reviews',
  'workspace_runs',
  'routine_runs',
  'milestones',
  'companion_events',
  'daily_plans',
  'tasks',
  'projects',
  'app_rules',
  'workspace_presets',
  'profile'
]);

export const deleteHistoryOptionsSchema = z.object({
  categories: z.array(deleteHistoryCategorySchema).optional(),
  dateRange: z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
  }).optional(),
  includePreservedEntities: z.boolean().optional()
}).strict().optional();

export const workspaceBrowserShortcutSchema = z.object({
  id: z.string().max(80),
  label: z.string().trim().min(1).max(100),
  url: z.string().trim().max(2048),
  category: z.enum(['docs', 'dashboard', 'reference']).optional()
}).strict();

export const workspaceConfigSchema = z.object({
  id: z.string().max(80).optional(),
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['coding', 'study', 'writing', 'design', 'deep-work', 'freelance', 'custom']).optional(),
  projectId: z.string().max(80).nullable().optional(),
  baseWorkspaceId: z.string().max(80).nullable().optional(),
  variables: z.record(z.string().min(1).max(80), z.string().max(1024)).optional(),
  isTemplate: z.boolean().optional(),
  templateDescription: z.string().max(500).optional(),
  isArchived: z.boolean().optional(),
  intentionTemplate: z.string().trim().min(1).max(160),
  focusMinutes: z.number().int().min(5).max(MAX_INITIAL_FOCUS_MINUTES),
  breakMinutes: z.number().int().min(1).max(60),
  longBreakMinutes: z.number().int().min(1).max(60),
  longBreakEvery: z.number().int().min(2).max(8),
  idePath: z.string().max(2048),
  projectPath: z.string().max(2048),
  resourcePath: z.string().max(2048).optional(),
  terminalPath: z.string().max(2048),
  terminalProfile: z.enum(['default', 'pwsh', 'cmd', 'wt', 'gitbash', 'custom']).optional(),
  docsUrl: z.string().max(2048),
  launchArgs: z.string().max(2048).optional(),
  workingDirectory: z.string().max(2048).optional(),
  scoutMode: z.enum(['quiet', 'encouraging', 'playful']),
  envVars: z.record(z.string().min(1).max(80), z.string().max(1024)).optional(),
  browserShortcuts: z.array(workspaceBrowserShortcutSchema).max(20).optional(),
  routineId: z.string().max(80).nullable().optional(),
  websiteRuleIds: z.array(z.string().max(80)).optional()
}).strict();

export const workspaceAppGroupItemSchema = z.object({
  id: z.string().max(80).optional(),
  presetId: z.string().max(80),
  label: z.string().trim().min(1).max(100),
  executablePath: z.string().max(1024),
  arguments: z.array(z.string().max(500)).max(20).optional(),
  workingDirectory: z.string().max(1024).optional(),
  launchOrder: z.number().int().min(0).max(99).optional(),
  delaySeconds: z.number().int().min(0).max(60).optional(),
  required: z.boolean().optional(),
  healthCheck: z.enum(['process_spawn', 'file_exists', 'http_ping', 'none']).optional(),
  healthCheckTarget: z.string().max(1024).optional(),
  targetDisplayIndex: z.number().int().min(0).max(10).optional(),
  enabled: z.boolean().optional(),
  dependsOn: z.array(z.string().max(80)).max(20).optional(),
  waitForProcessTimeoutSeconds: z.number().int().min(1).max(300).optional()
}).strict();

export const workspaceExportPackageSchema = z.object({
  schemaVersion: z.literal('cys.workspace.v2'),
  exportedAt: z.string(),
  preset: workspaceConfigSchema,
  appRules: z.array(z.object({
    appName: z.string().min(1).max(255),
    category: z.enum(['productive', 'distracting', 'unclassified']),
    updatedAt: z.string().optional()
  })),
  workspaceApps: z.array(workspaceAppGroupItemSchema),
  websiteRules: z.array(z.object({
    domain: z.string().max(253),
    category: z.string().max(50),
    action: z.string().max(50)
  })).optional(),
  shareable: z.boolean().optional(),
  machinePaths: z.record(z.string(), z.string()).optional()
}).strict();

export const workspaceRestoreRequestSchema = z.object({
  snapshot: z.object({
    runId: z.string(),
    presetId: z.string(),
    presetName: z.string(),
    timestamp: z.string(),
    displays: z.array(z.object({
      id: z.number(),
      bounds: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
      isPrimary: z.boolean(),
      scaleFactor: z.number()
    })),
    apps: z.array(z.object({
      appId: z.string().optional(),
      label: z.string(),
      executablePath: z.string(),
      processName: z.string(),
      arguments: z.array(z.string()),
      workingDirectory: z.string().optional(),
      targetDisplayIndex: z.number().optional(),
      required: z.boolean().optional()
    })),
    limitations: z.array(z.string())
  }),
  selectedAppIds: z.array(z.string()).optional(),
  confirmRestore: z.boolean()
}).strict();

export const routineInputSchema = z.object({ name: z.string().trim().min(1).max(100), description: z.string().max(1000).optional(), steps: z.array(z.object({ id: z.string().min(1).max(80), kind: z.enum(['review_missions', 'workspace', 'focus', 'break', 'reflection', 'notification']), title: z.string().trim().min(1).max(120), durationMinutes: z.number().int().min(1).max(240).nullable(), workspacePresetId: z.string().max(80).nullable().optional() }).strict()).min(1).max(12) }).strict();

export const focusExtendSchema = z.number().int().min(5).max(60);

export const breakStartSchema = z.object({ plannedMinutes: z.number().int().min(1).max(60), kind: z.enum(['short', 'long', 'custom']).optional() }).strict();

export const breakEndSchema = z.object({
  completed: z.boolean(),
  reflection: z.object({
    note: z.string().max(1000).optional(),
    outcome: z.string().max(80).optional()
  }).optional()
}).strict();

export const breadcrumbInputSchema = z.object({
  taskId: z.string().uuid().nullable().optional(),
  sessionId: z.string().uuid().nullable().optional(),
  text: z.string().trim().min(1).max(1000)
}).strict();

export const bulkTaskActionSchema = z.object({
  taskIds: z.array(z.string().uuid()).min(1).max(200),
  action: z.enum(['set_status', 'set_priority', 'set_project', 'set_due_date', 'archive', 'restore', 'delete']),
  value: z.any().optional()
}).strict();

export const breakReflectionSchema = z.object({
  breakId: z.string().uuid(),
  note: z.string().max(1000).optional(),
  outcome: z.string().max(80).optional()
}).strict();

export const p2FrequencySchema = z.enum(['once', 'daily', 'weekdays', 'weekly', 'interval', 'monthly']);
export const p2TriggerTypeSchema = z.enum([
  'time',
  'app_launch',
  'workspace_started',
  'workspace_launch',
  'workspace_ended',
  'focus_started',
  'focus_paused',
  'focus_completed',
  'calendar_event_start',
  'idle_return',
  'task_created',
  'task_completed',
  'task_due',
  'manual'
]);
export const p2MissedRunPolicySchema = z.enum(['skip', 'ask', 'run_once', 'catch_up']);

export const p2WorkflowActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('notify'), message: z.string().trim().min(1).max(300) }).strict(),
  z.object({ type: z.literal('open_mission_board') }).strict(),
  z.object({ type: z.literal('focus'), taskTitle: z.string().trim().min(1).max(160), plannedMinutes: z.number().int().min(5).max(MAX_INITIAL_FOCUS_MINUTES) }).strict(),
  z.object({ type: z.literal('break'), plannedMinutes: z.number().int().min(1).max(60), kind: z.enum(['short', 'long']).optional() }).strict(),
  z.object({ type: z.literal('workspace'), presetId: z.string().trim().min(1).max(100) }).strict(),
  z.object({ type: z.literal('workspace_apps'), presetId: z.string().trim().min(1).max(100) }).strict(),
  z.object({
    type: z.literal('task_create'),
    taskTitle: z.string().trim().min(1).max(160),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
    estimatedMinutes: z.number().int().min(1).max(10080).optional()
  }).strict(),
  z.object({
    type: z.literal('task_select'),
    taskId: z.string().uuid().optional(),
    selectPrimary: z.boolean().optional()
  }).strict()
]);

export const p2ConditionLeafSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('time_window'),
    afterTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    beforeTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).optional()
  }).strict(),
  z.object({
    type: z.literal('weekday'),
    days: z.array(z.number().int().min(0).max(6)).min(1)
  }).strict(),
  z.object({
    type: z.literal('energy_level'),
    minEnergy: z.number().int().min(1).max(5).optional(),
    maxEnergy: z.number().int().min(1).max(5).optional()
  }).strict(),
  z.object({
    type: z.literal('active_project'),
    projectId: z.string().min(1).max(120)
  }).strict(),
  z.object({
    type: z.literal('calendar_busy'),
    isBusy: z.boolean()
  }).strict(),
  z.object({
    type: z.literal('tracking_state'),
    enabled: z.boolean()
  }).strict(),
  z.object({
    type: z.literal('focus_state'),
    state: z.enum(['none', 'running', 'paused', 'any'])
  }).strict(),
  z.object({
    type: z.literal('active_workspace'),
    presetId: z.string().max(100).optional(),
    isRunning: z.boolean().optional()
  }).strict(),
  z.object({
    type: z.literal('task_state'),
    check: z.enum(['hasDueTasksToday', 'hasUnfinishedMissions', 'primaryTaskCompleted'])
  }).strict()
]);

export function calculateConditionDepth(condition: unknown, currentDepth = 1): number {
  if (!condition || typeof condition !== 'object') return 0;
  const cond = condition as Record<string, unknown>;
  if ('operator' in cond && Array.isArray(cond.conditions)) {
    let max = currentDepth;
    for (const child of cond.conditions) {
      max = Math.max(max, calculateConditionDepth(child, currentDepth + 1));
    }
    return max;
  }
  if ('not' in cond && cond.not) {
    return calculateConditionDepth(cond.not, currentDepth + 1);
  }
  return currentDepth;
}

export function validateConditionDepth(condition: unknown, maxDepth = 2): boolean {
  if (!condition) return true;
  return calculateConditionDepth(condition, 1) <= maxDepth;
}

export type P2ConditionSchemaType = z.infer<typeof p2ConditionLeafSchema> | {
  operator: 'and' | 'or';
  conditions: P2ConditionSchemaType[];
} | {
  not: P2ConditionSchemaType;
};

export const p2ConditionSchema: z.ZodType<any> = z.lazy(() =>
  z.union([
    p2ConditionLeafSchema,
    z.object({
      operator: z.enum(['and', 'or']),
      conditions: z.array(p2ConditionSchema).min(1).max(10)
    }).strict(),
    z.object({
      not: p2ConditionSchema
    }).strict()
  ]).refine(cond => validateConditionDepth(cond, 2), {
    message: 'Condition builder nesting depth cannot exceed 2.'
  })
);

export const p2WorkflowStepSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(100),
  action: p2WorkflowActionSchema,
  condition: p2ConditionSchema.optional(),
  timeoutSeconds: z.number().int().min(1).max(3600).optional(),
  retryLimit: z.number().int().min(0).max(3).optional(),
  retryBackoffSeconds: z.number().int().min(1).max(60).optional()
}).strict();

export const p2AutomationInputSchema = z.object({
  id: z.string().max(80).optional(),
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).optional(),
  enabled: z.boolean().optional(),
  frequency: p2FrequencySchema.optional(),
  timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  scheduledAt: z.string().optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  intervalMinutes: z.number().int().min(15).max(10080).optional(),
  dayOfMonth: z.number().int().min(1).max(31).nullable().optional(),
  timezone: z.string().min(1).max(80).optional(),
  missedRunPolicy: p2MissedRunPolicySchema.optional(),
  triggerType: p2TriggerTypeSchema.optional(),
  triggerConfig: z.record(z.string(), z.unknown()).optional(),
  action: p2WorkflowActionSchema.optional(),
  steps: z.array(p2WorkflowStepSchema).max(20).optional(),
  conditions: p2ConditionSchema.optional(),
  permissionGranted: z.boolean().optional(),
  runWithoutAsking: z.boolean().optional()
}).strict();

export const browserEventSchema = z.object({
  domain: z.string().trim().min(1).max(253),
  durationSeconds: z.number().int().min(1).max(3600),
  startedAt: z.string().optional(),
  browserName: z.string().max(50).optional(),
  browserProfileId: z.string().max(80).optional(),
  idempotencyKey: z.string().max(128).optional(),
  eventId: z.string().max(128).optional()
}).strict();

export const browserEventBatchSchema = z.object({
  events: z.array(browserEventSchema).min(1).max(200),
  browserName: z.string().max(50).optional(),
  browserProfileId: z.string().max(80).optional()
}).strict();

export const websiteExceptionInputSchema = z.object({
  domain: z.string().trim().min(1).max(253),
  minutes: z.number().int().min(1).max(120).default(15)
}).strict();

export const calendarProviderSchema = z.enum(['google', 'microsoft']);

export const calendarConfigureSchema = z.object({
  provider: calendarProviderSchema,
  clientId: z.string().trim().min(1).max(250),
  tenantId: z.string().trim().min(1).max(120).optional().default('common')
}).strict();

export const createCalendarFocusBlockSchema = z.object({
  provider: calendarProviderSchema,
  startAt: z.string().refine(val => !Number.isNaN(Date.parse(val)), { message: 'Invalid datetime format' }),
  minutes: z.number().int().min(5).max(240),
  title: z.string().trim().min(1).max(300).optional().default('CaughtYouSlacking focus block'),
  taskId: z.string().uuid().nullable().optional(),
  bufferMinutes: z.number().int().min(0).max(60).optional().default(5),
  calendarId: z.string().max(250).optional().default('primary')
}).strict();

export const meetingOverlapCheckSchema = z.object({
  plannedMinutes: z.number().int().min(1).max(MAX_INITIAL_FOCUS_MINUTES),
  startAt: z.string().refine(val => !Number.isNaN(Date.parse(val)), { message: 'Invalid datetime format' }).optional(),
  bufferMinutes: z.number().int().min(0).max(60).optional().default(5)
}).strict();

export const calendarScheduleQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  days: z.number().int().min(1).max(30).optional().default(7),
  bufferMinutes: z.number().int().min(0).max(60).optional().default(5)
}).strict().optional();

export const protectionScheduleWindowSchema = z.object({
  id: z.string().optional(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1, 'Select at least one day.'),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timezone: z.string().optional().default('UTC'),
  enabled: z.boolean().optional().default(true)
}).strict();

export const protectionProfileInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(80),
  mode: z.enum(['warn', 'block-websites', 'strict']),
  enabled: z.boolean().optional(),
  workspaceId: z.string().nullable().optional(),
  focusSessionOnly: z.boolean().optional(),
  strictModeEnabled: z.boolean().optional(),
  strictModeAcknowledged: z.boolean().optional(),
  scheduledWindows: z.array(protectionScheduleWindowSchema).optional(),
  durationMinutes: z.number().int().min(1).max(1440).optional(),
  breakOverrideEnabled: z.boolean().optional()
}).strict();

export const protectionRuleInputSchema = z.object({
  id: z.string().optional(),
  profileId: z.string().min(1),
  entityType: z.enum(['application', 'website']),
  pattern: z.string().trim().min(1).max(253),
  action: z.enum(['warn', 'block', 'allow']),
  reason: z.string().max(300).optional()
}).strict();

export const protectionOverrideInputSchema = z.object({
  type: z.enum(['emergency', 'break']),
  reason: z.string().trim().min(1).max(300),
  acknowledged: z.boolean(),
  minutes: z.number().int().min(1).max(180).optional()
}).strict();

export const protectionPauseInputSchema = z.object({
  minutes: z.number().int().min(1).max(120),
  reason: z.string().max(200).optional()
}).strict();

export const basecampItemDefSchema = z.object({
  code: z.string().min(1).max(64),
  category: z.enum(['environment', 'accessory', 'decoration', 'memento']),
  title: z.string().min(1).max(120),
  description: z.string().max(1000),
  locationName: z.string().min(1).max(100),
  icon: z.string().min(1),
  layer: z.enum(['background', 'ground', 'surface', 'foreground']).optional().default('surface'),
  defaultX: z.number().min(0).max(100).optional().default(50),
  defaultY: z.number().min(0).max(100).optional().default(50),
  defaultZ: z.number().int().min(0).max(100).optional().default(0),
  tierRequired: z.number().int().min(1).max(5).optional(),
  isDefault: z.boolean(),
  unlockConditionDescription: z.string().min(1).max(300),
  condition: z.function().optional()
}).passthrough();

export const basecampLayoutItemSchema = z.object({
  itemId: z.string().min(1).max(64),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  z: z.number().int().min(0).max(100).optional().default(0),
  hidden: z.boolean().optional().default(false)
}).strict();

export const basecampLayoutSaveSchema = z.array(basecampLayoutItemSchema).max(100);





