import type { WorkAPI } from './work.js';
export type AppCategory = 'productive' | 'distracting' | 'unclassified';
export type SessionStatus = 'running' | 'paused' | 'completed' | 'cancelled';
export type WorkspaceScoutMode = 'quiet' | 'encouraging' | 'playful';
export type WorkspaceLaunchStatus = 'ready' | 'missing' | 'not-configured' | 'launched' | 'failed' | 'skipped';
export type UserType = 'developer' | 'student' | 'freelancer' | 'writer-designer' | 'remote-worker' | 'custom';
export type CommunicationStyle = 'gentle' | 'direct' | 'playful' | 'quiet' | 'supportive' | 'concise';
export type InteractionFrequency = 'low' | 'normal' | 'high' | 'minimal' | 'balanced' | 'frequent';
export type WorkRhythm = 'pomodoro' | 'ultradian' | 'flow' | 'custom';
export type TaskStatus = 'todo' | 'in_progress' | 'blocked' | 'completed' | 'deferred' | 'cancelled';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type ProjectStatus = 'active' | 'on_hold' | 'completed' | 'archived';
export type MoodValue = 'motivated' | 'calm' | 'overwhelmed' | 'frustrated' | 'tired' | 'unmotivated' | 'distracted' | 'focused' | 'steady' | 'restless' | 'neutral';
export type RecoveryAction = 'restart' | 'break' | 'intentional' | 'dismiss' | 'snooze' | 'replan';
export type ReflectionOutcome = 'completed' | 'partial' | 'changed_plan' | 'interrupted' | 'other' | 'blocked' | 'no_progress';
export type RoutineStepKind = 'review_missions' | 'workspace' | 'focus' | 'break' | 'reflection' | 'notification';
export type RoutineRunStatus = 'running' | 'completed' | 'cancelled';
export type BreakKind = 'short' | 'long' | 'custom';
export type BreakStatus = 'running' | 'paused' | 'completed' | 'cancelled';

export interface ActivitySample { type: 'sample'; timestamp: string; processName: string; windowTitle: string; idleSeconds: number; }

export interface UserProfile {
  id: string;
  preferredName: string;
  userType: UserType;
  currentGoal: string;
  shortTermObjective: string;
  workingDays: number[];
  workStartTime: string;
  workEndTime: string;
  breakStartTime: string;
  breakEndTime: string;
  quietStartTime: string;
  quietEndTime: string;
  timezone: string;
  communicationStyle: CommunicationStyle;
  interactionFrequency: InteractionFrequency;
  defaultFocusMinutes: number;
  defaultBreakMinutes: number;
  preferredRhythm: WorkRhythm;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  color: string;
  createdAt: string;
  updatedAt: string;
  taskCount?: number;
  completedTaskCount?: number;
}

export interface TaskRecord {
  id: string;
  title: string;
  description?: string;
  projectId?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  estimatedMinutes?: number | null;
  dueAt?: string | null;
  parentTaskId?: string | null;
  sortOrder?: number;
  isArchived?: boolean;
  createdAt: string;
  updatedAt?: string;
  completedAt: string | null;
}

export interface TaskHistoryItem {
  id: string;
  taskId: string;
  changeType: string;
  oldValue: string | null;
  newValue: string | null;
  description: string;
  createdAt: string;
}

export interface TaskListOptions {
  projectId?: string | null;
  status?: TaskStatus | 'all';
  priority?: TaskPriority | 'all';
  dueDate?: 'all' | 'today' | 'overdue' | 'upcoming' | 'has_date' | 'no_date';
  isArchived?: boolean;
  search?: string;
  sortBy?: 'manual' | 'priority' | 'due_date' | 'updated' | 'created';
  sortOrder?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export interface DailyPlanItem {
  taskId: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  kind: 'primary' | 'mission';
  sortOrder: number;
  estimatedMinutes: number | null;
  projectId?: string | null;
  dueAt?: string | null;
  completedAt?: string | null;
}
export interface DailyPlan { date: string; primaryTaskId: string | null; items: DailyPlanItem[]; updatedAt: string | null; }

export interface MoodCheckin {
  id: string;
  mood: MoodValue;
  energy: number;
  motivation: number;
  supportStyle: string;
  note: string;
  createdAt: string;
  sessionId?: string | null;
  dailyPlanDate?: string | null;
  updatedAt?: string;
}

export interface SaveMoodCheckinInput {
  mood: MoodValue;
  energy: number;
  motivation: number;
  supportStyle: string;
  note?: string;
  sessionId?: string | null;
  dailyPlanDate?: string | null;
}

export interface UpdateMoodCheckinInput {
  id: string;
  mood?: MoodValue;
  energy?: number;
  motivation?: number;
  supportStyle?: string;
  note?: string;
  sessionId?: string | null;
  dailyPlanDate?: string | null;
}

export interface SessionReflection {
  id: string;
  sessionId: string;
  outcome: ReflectionOutcome;
  note: string;
  nextAction?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SaveReflectionInput {
  sessionId: string;
  outcome: ReflectionOutcome;
  note?: string;
  nextAction?: string;
  markTaskComplete?: boolean;
}

export interface UpdateReflectionInput {
  id: string;
  outcome?: ReflectionOutcome;
  note?: string;
  nextAction?: string;
  markTaskComplete?: boolean;
}

export interface RecoveryEvent {
  id: string;
  focusSessionId: string | null;
  appName: string;
  action: RecoveryAction;
  outcome: string;
  createdAt: string;
}

export interface RoutineStep { id: string; kind: RoutineStepKind; title: string; durationMinutes: number | null; workspacePresetId?: string | null; }
export interface RoutineRecord { id: string; name: string; description: string; steps: RoutineStep[]; isBuiltIn: boolean; createdAt: string; updatedAt: string; }
export interface RoutineRun { id: string; routineId: string; routineName: string; steps: RoutineStep[]; currentStepIndex: number; status: RoutineRunStatus; startedAt: string; completedAt: string | null; }
export interface WorkspaceRunHistoryItem { actualSeconds?: number; focusStatus?: SessionStatus; id: string; presetId: string | null; presetName: string; taskTitle: string; focusMinutes: number; status: 'preparing' | 'running' | 'completed' | 'cancelled' | 'failed'; launchResults: WorkspaceLaunchResult[]; configSnapshot: WorkspaceConfig | null; startedAt: string; completedAt: string | null; focusSessionId: string | null; }
export interface CreateRoutineInput { name: string; description?: string; steps: RoutineStep[]; }

export interface BreakSession {
  id: string;
  focusSessionId: string | null;
  kind: BreakKind;
  plannedMinutes: number;
  startedAt: string;
  resumedAt: string | null;
  endedAt: string | null;
  accumulatedSeconds: number;
  status: BreakStatus;
  reflectionNote?: string;
  outcome?: string;
}

export interface FocusSession {
  id: string;
  taskId: string | null;
  taskTitle: string;
  startedAt: string;
  resumedAt: string | null;
  endedAt: string | null;
  plannedMinutes: number;
  accumulatedSeconds: number;
  status: SessionStatus;
  workspaceRunId?: string | null;
}

export interface AppRule { appName: string; category: AppCategory; updatedAt: string; }
export interface ActivityItem { id: string; appName: string; windowTitle: string | null; category: AppCategory; startedAt: string; endedAt: string; durationSeconds: number; }
export interface MilestoneItem { code: string; title: string; description: string; target: number; progress: number; achievedAt: string | null; }

export interface DashboardData {
  tasks: TaskRecord[];
  activeSession: FocusSession | null;
  activeBreak: BreakSession | null;
  today: { totalActiveSeconds: number; productiveSeconds: number; distractingSeconds: number; unclassifiedSeconds: number; idleSeconds: number; focusSeconds: number; sessionCount: number };
  recentActivity: ActivityItem[];
  rules: AppRule[];
  milestones: MilestoneItem[];
  trackingEnabled: boolean;
  monitorStatus: 'stopped' | 'starting' | 'running' | 'unavailable' | 'error';
  profile: UserProfile;
  todayPlan: DailyPlan;
  projects: ProjectRecord[];
  lastMood: MoodCheckin | null;
  dashboardLayout?: import('./customization_presets.js').DashboardLayoutItem[];
}

export interface DailyReport {
  date: string;
  // Observed Application Foreground Time (not attention or productivity proof)
  totalActiveSeconds: number;
  idleSeconds: number; // Excluded from totalActiveSeconds
  productiveSeconds: number;
  distractingSeconds: number;
  unclassifiedSeconds: number;
  topApps: Array<{ appName: string; durationSeconds: number; category: AppCategory }>;

  // Focus sessions
  focusSeconds: number;
  focusPlannedSeconds: number;
  sessionCount: number;
  completedSessions: number;
  sessionsEndedEarly: number;

  // Daily missions
  plannedMissions: number;
  completedMissions: number;
  carriedForwardMissions: number;

  // Breaks
  breakSeconds: number;
  breakPlannedSeconds: number;
  completedBreaks: number;

  // Distraction & Recovery
  distractionCount: number;
  recoveryPrompts: number;
  successfulRecoveries: number;
  recoveryActions: {
    restart: number;
    break: number;
    intentional: number;
    dismiss: number;
    snooze: number;
    replan: number;
  };

  // Self-reported entries
  taskOutcomes: {
    completed: number;
    partial: number;
    blocked: number;
    noProgress: number;
    changedPlan?: number;
    interrupted?: number;
    other?: number;
  };
  checkins?: MoodCheckin[];
  reflections?: SessionReflection[];
}

export type HistoryDeletionCategory =
  | 'activity'
  | 'focus_sessions'
  | 'break_sessions'
  | 'distractions'
  | 'mood_and_reflections'
  | 'weekly_reviews'
  | 'workspace_runs'
  | 'routine_runs'
  | 'milestones'
  | 'companion_events'
  | 'daily_plans'
  | 'tasks'
  | 'projects'
  | 'app_rules'
  | 'workspace_presets'
  | 'profile';

export interface DeleteHistoryOptions {
  categories?: HistoryDeletionCategory[];
  dateRange?: { from?: string; to?: string };
  includePreservedEntities?: boolean;
}

export interface DataExportOptions {
  includeJournalAndMemories?: boolean;
}

export interface DataExportPayload {
  product: string;
  appVersion: string;
  formatVersion: string;
  schemaVersion: number;
  exportedAt: string;
  timezone: string;
  summary: {
    totalTasks: number;
    totalProjects: number;
    totalSessions: number;
    totalCheckins: number;
    totalActivitySegments: number;
  };
  includedTables: string[];
  excludedCategories: string[];
  privacyNotice: string;
  data: Record<string, unknown>;
}

export interface WorkspaceBrowserShortcut {
  id: string;
  label: string;
  url: string;
  category?: 'docs' | 'dashboard' | 'reference';
}

export type TerminalProfileKind = 'default' | 'pwsh' | 'cmd' | 'wt' | 'gitbash' | 'custom';

export interface WorkspaceConfig {
  resourcePath?: string;
  id?: string;
  name: string;
  kind?: 'coding' | 'study' | 'writing' | 'design' | 'deep-work' | 'freelance' | 'custom';
  projectId?: string | null;
  baseWorkspaceId?: string | null;
  variables?: Record<string, string>;
  isTemplate?: boolean;
  templateDescription?: string;
  intentionTemplate: string;
  focusMinutes: number;
  breakMinutes: number;
  longBreakMinutes: number;
  longBreakEvery: number;
  idePath: string;
  projectPath: string;
  terminalPath: string;
  terminalProfile?: TerminalProfileKind;
  docsUrl: string;
  launchArgs?: string;
  workingDirectory?: string;
  scoutMode: WorkspaceScoutMode;
  envVars?: Record<string, string>;
  browserShortcuts?: WorkspaceBrowserShortcut[];
  routineId?: string | null;
  websiteRuleIds?: string[];
}
export interface WorkspacePreset extends WorkspaceConfig { id: string; updatedAt: string; isArchived?: boolean; appRules?: AppRule[]; }
export interface WorkspacePreviewItem { id: string; label: string; detail: string; required: boolean; status: WorkspaceLaunchStatus; message?: string; }
export interface WorkspacePreview { ready: boolean; hasActiveSession: boolean; hasActiveBreak: boolean; trackingEnabled: boolean; focusMinutes: number; intention: string; scoutMode: WorkspaceScoutMode; items: WorkspacePreviewItem[]; blockingIssues: string[]; }
export interface WorkspaceLaunchResult { id: string; label: string; status: 'launched' | 'failed' | 'skipped'; message: string; }
export interface WorkspaceStartResult { started: boolean; runId: string; focusSession: FocusSession | null; launchResults: WorkspaceLaunchResult[]; message: string; }

export type WorkspaceHealthCheckMethod = 'process_spawn' | 'file_exists' | 'http_ping' | 'none';

export interface WorkspaceDependencyItem {
  id: string;
  label: string;
  target: string;
  type: 'executable' | 'folder' | 'workingDirectory' | 'url' | 'envVar';
  required: boolean;
  status: 'ready' | 'missing' | 'warning';
  message: string;
  suggestion?: string;
}

export interface WorkspaceDependencyReport {
  ready: boolean;
  canLaunchWithWarnings: boolean;
  items: WorkspaceDependencyItem[];
  missingRequiredCount: number;
  missingOptionalCount: number;
  blockingIssues: string[];
}

export interface WorkspaceAppLaunchResult {
  id: string;
  label: string;
  executablePath: string;
  status: 'launched' | 'failed' | 'skipped' | 'cancelled';
  required: boolean;
  durationMs: number;
  pid?: number;
  exitCode?: number;
  message: string;
}

export interface WorkspaceExportPackage {
  schemaVersion: 'cys.workspace.v2';
  exportedAt: string;
  preset: WorkspaceConfig;
  appRules: AppRule[];
  workspaceApps: P2WorkspaceAppInput[];
  websiteRules?: Array<{ domain: string; category: string; action: string }>;
  shareable?: boolean;
  machinePaths?: Record<string, string>;
}

export interface WorkspaceImportResult {
  preset: WorkspaceConfig;
  appRules: AppRule[];
  workspaceApps: P2WorkspaceAppInput[];
  websiteRules: Array<{ domain: string; category: string; action: string }>;
  pathsForReview: string[];
  secretsStrippedCount: number;
}

export interface WorkspaceDisplayLayout {
  id: number;
  bounds: { x: number; y: number; width: number; height: number };
  isPrimary: boolean;
  scaleFactor: number;
}

export interface WorkspaceStateSnapshot {
  runId: string;
  presetId: string;
  presetName: string;
  timestamp: string;
  displays: WorkspaceDisplayLayout[];
  apps: Array<{
    appId?: string;
    label: string;
    executablePath: string;
    processName: string;
    arguments: string[];
    workingDirectory?: string;
    targetDisplayIndex?: number;
    required?: boolean;
  }>;
  limitations: string[];
}

export interface WorkspaceRestoreRequest {
  snapshot: WorkspaceStateSnapshot;
  selectedAppIds?: string[];
  confirmRestore: boolean;
}

export interface WorkspaceRestoreResult {
  restored: boolean;
  restoredCount: number;
  failedCount: number;
  results: WorkspaceAppLaunchResult[];
  recoveryActions: string[];
  message: string;
}

export interface WorkspaceAnalyticsSummary {
  days: number;
  from: string;
  to: string;
  totalLaunches: number;
  successfulLaunches: number;
  partialFailureLaunches: number;
  failedLaunches: number;
  successRate: number;
  averageLaunchDurationMs: number;
  mostUsedWorkspaces: Array<{ presetId: string | null; presetName: string; runs: number; focusMinutes: number }>;
  frequentAppFailures: Array<{ appLabel: string; executablePath: string; failureCount: number }>;
}

export interface UserSettings {
  onboardingCompleted: boolean;
  trackingEnabled: boolean;
  captureWindowTitles: boolean;
  showCompanion: boolean;
  distractionThresholdSeconds: number;
  reminderCooldownSeconds: number;
  idleThresholdSeconds: number;
}

export type ScoutMood = 'idle' | 'focused' | 'curious' | 'happy' | 'concerned' | 'resting' | 'encouraging' | 'celebration' | 'celebrating' | 'thoughtful';

export interface CompanionEvent {
  kind: 'focus' | 'productive' | 'distraction' | 'idle' | 'complete' | 'timer' | 'break' | 'welcome' | 'checkin' | 'recovery' | 'planning' | 'milestone' | 'wrapup' | 'task_complete';
  message: string;
  createdAt: string;
  workspaceMode?: WorkspaceScoutMode;
  appName?: string;
  canRecover?: boolean;
  mood?: ScoutMood;
  title?: string;
  choices?: Array<{ title: string; action: string; targetPage?: string; detail?: string }>;
}

export interface CreateTaskInput {
  title: string;
  description?: string;
  projectId?: string | null;
  priority?: TaskPriority;
  estimatedMinutes?: number | null;
  dueAt?: string | null;
  parentTaskId?: string | null;
}
export interface UpdateTaskInput extends Partial<CreateTaskInput> { id: string; status?: TaskStatus; isArchived?: boolean; }
export interface CreateProjectInput { name: string; description?: string; color?: string; }
export interface UpdateProjectInput extends Partial<CreateProjectInput> { id: string; status?: ProjectStatus; }
export interface SaveDailyPlanInput { date: string; primaryTaskId?: string | null; taskIds: string[]; }
export interface RecoveryResponseInput { action: RecoveryAction; appName?: string; minutes?: number; outcome?: string; }
export interface StartFocusInput { taskId?: string | null; taskTitle: string; plannedMinutes: number; workspaceRunId?: string | null; }
export interface SaveRuleInput { appName: string; category: AppCategory; }

export interface BreadcrumbRecord {
  id: string;
  taskId: string | null;
  sessionId: string | null;
  text: string;
  createdAt: string;
}

export type NotificationCategory = 'scout' | 'focus' | 'break' | 'recovery' | 'routines' | 'workspace' | 'calendar' | 'browser' | 'system';

export interface NotificationRecord {
  id: string;
  title: string;
  body: string;
  category: NotificationCategory;
  dedupeKey: string | null;
  createdAt: string;
  isRead: boolean;
}

export interface BulkTaskActionInput {
  taskIds: string[];
  action: 'set_status' | 'set_priority' | 'set_project' | 'set_due_date' | 'archive' | 'restore' | 'delete';
  value?: unknown;
}

export interface BulkTaskActionResult {
  undoId: string;
  affectedCount: number;
  message: string;
}

export interface ReturnRampStatus {
  isEligible: boolean;
  daysAbsent: number;
  lastActiveAt: string | null;
}

export type ScoutPersonality = 'supportive' | 'curious' | 'playful' | 'cheeky' | 'concise';

export interface QueuedCelebration {
  type: 'level_up' | 'milestone' | 'unlock';
  title: string;
  description: string;
  tier?: number;
  itemCode?: string;
  unlockedAt: string;
}

export interface RelationshipEventRecord {
  id: string;
  source: string;
  points: number;
  ref: string | null;
  at: string;
}

export interface FriendshipExplainer {
  title: string;
  principles: string[];
  dailyCap: number;
  levelThresholds: Array<{
    level: number;
    title: string;
    minPoints: number;
    description: string;
  }>;
}

export interface P1RelationshipMilestone {
  code: string;
  tier: number;
  title: string;
  description: string;
  trigger_event: string;
  earned_at: string;
}

export interface P1RelationshipStatus {
  tier: number;
  tierTitle: string;
  tierDescription: string;
  points: number;
  dailyPointsToday: number;
  dailyPointCap: number;
  milestonesEarned: number;
  totalMilestones: number;
  nextTierMilestonesNeeded: number;
  nextTierPointsNeeded: number;
  progressPercent: number;
  progressionEnabled: boolean;
  queuedCelebration?: QueuedCelebration | null;
}

export type P1JournalKind = 'memory' | 'note' | 'reflection' | 'achievement' | 'conversation';
export type MemoryType = 'goal' | 'preference' | 'win' | 'note';
export type ProposalStatus = 'proposed' | 'approved' | 'rejected';

export interface P1JournalEntry {
  id: string;
  kind: P1JournalKind;
  memory_type?: MemoryType | null;
  title: string;
  body: string;
  tags_json: string;
  pinned: number;
  is_approved_memory: number;
  scout_may_mention: number;
  proposal_status: ProposalStatus;
  mood?: number | null;
  energy?: number | null;
  source_event?: string | null;
  linked_task_id?: string | null;
  linked_session_id?: string | null;
  linked_ritual_id?: string | null;
  linked_milestone_code?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface P1JournalInput {
  kind: P1JournalKind;
  memoryType?: MemoryType | null;
  title: string;
  body?: string;
  tags?: string[];
  isApprovedMemory?: boolean;
  scoutMayMention?: boolean;
  proposalStatus?: ProposalStatus;
  mood?: number | null;
  energy?: number | null;
  sourceEvent?: string | null;
  linkedTaskId?: string | null;
  linkedSessionId?: string | null;
  linkedRitualId?: string | null;
  linkedMilestoneCode?: string | null;
}

export interface P1JournalUpdateInput {
  id: string;
  title?: string;
  body?: string;
  kind?: P1JournalKind;
  memoryType?: MemoryType | null;
  tags?: string[];
  isApprovedMemory?: boolean;
  scoutMayMention?: boolean;
  proposalStatus?: ProposalStatus;
  pinned?: boolean;
  mood?: number | null;
  energy?: number | null;
  sourceEvent?: string | null;
  linkedTaskId?: string | null;
  linkedSessionId?: string | null;
  linkedRitualId?: string | null;
  linkedMilestoneCode?: string | null;
}

export interface P1JournalQueryOptions {
  search?: string;
  kind?: P1JournalKind | 'all';
  memoryType?: MemoryType | 'all';
  tag?: string;
  onlyApprovedMemories?: boolean;
  onlyMentionable?: boolean;
  proposalStatus?: ProposalStatus | 'all';
  pinnedOnly?: boolean;
  fromDate?: string;
  toDate?: string;
  sortBy?: 'newest' | 'oldest' | 'pinned';
  limit?: number;
  offset?: number;
}

export interface P1JournalQueryResult {
  items: P1JournalEntry[];
  totalCount: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export type P1RitualType = 'morning' | 'work' | 'break' | 'evening' | 'custom';

export interface P1Ritual {
  id: string;
  name: string;
  ritual_type: P1RitualType;
  enabled: number;
  time_of_day: string;
  days_of_week_json: string;
  steps_json: string;
  target_action?: string | null;
  routine_id?: string | null;
  sort_order: number;
  snoozed_until?: string | null;
  last_skipped_at?: string | null;
  last_completed_at: string | null;
  created_at: string;
  is_catchup?: boolean;
}

export interface P1RitualInput {
  id?: string;
  name: string;
  ritualType: P1RitualType;
  timeOfDay?: string;
  daysOfWeek?: number[];
  steps: string[];
  targetAction?: string | null;
  routineId?: string | null;
  enabled?: boolean;
}

export interface P1RitualCompletion {
  id: string;
  ritual_id: string;
  ritual_name?: string;
  ritual_type?: string;
  completed_at: string;
  occurrence_date: string;
  note: string;
}

export type BasecampItemCategory = 'environment' | 'accessory' | 'decoration' | 'memento';
export type BasecampItemLayer = 'background' | 'ground' | 'surface' | 'foreground';

export interface BasecampItem {
  code: string;
  category: BasecampItemCategory;
  title: string;
  description: string;
  locationName: string;
  icon: string;
  layer?: BasecampItemLayer;
  defaultX?: number;
  defaultY?: number;
  defaultZ?: number;
  unlockCondition: string;
  isUnlocked: boolean;
  isEquipped: boolean;
  unlockedAt: string | null;
  earnedReason?: string | null;
}

export interface BasecampLayoutItem {
  itemId: string;
  x: number;
  y: number;
  z: number;
  hidden: boolean;
  updatedAt?: string;
}

export interface BasecampLayoutItemInput {
  itemId: string;
  x: number;
  y: number;
  z?: number;
  hidden?: boolean;
}

export interface AdventurePathCamp {
  level: number;
  id: string;
  name: string;
  subtitle: string;
  description: string;
  icon: string;
  minPoints: number;
  isReached: boolean;
  isCurrent: boolean;
  unlockedItems: string[];
}

export interface P1UnlockRecord {
  code: string;
  category: string;
  title: string;
  description: string;
  unlocked_at: string;
  earned_reason?: string | null;
}

export interface BasecampLocation {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  icon: string;
  isUnlocked: boolean;
  isCurrent: boolean;
  unlockedAt: string | null;
  unlockCondition: string;
}

export interface WeeklyReviewOptions {
  date?: string;
  timezone?: string;
  includeMoodEnergy?: boolean;
  includeHighlights?: boolean;
  weekStart?: 'sunday' | 'monday' | 'trailing';
}

export interface DailyMissionSummary {
  date: string;
  planned: number;
  completed: number;
}

export interface ProjectProgressSummary {
  projectId: string;
  projectName: string;
  tasksCompleted: number;
  activeTasks: number;
}

export interface WeeklyReviewMetrics {
  fromDate: string;
  toDate: string;
  startIso: string;
  endIso: string;
  timeZone: string;

  plannedMissions: number;
  completedMissions: number;
  carriedForwardMissions: number;
  dailyMissions: DailyMissionSummary[];

  totalSessions: number;
  completedSessions: number;
  pausedSessions: number;
  endedEarlySessions: number;
  accumulatedFocusSeconds: number;
  plannedFocusSeconds: number;

  tasksCompleted: number;
  tasksCreated: number;
  projectProgress: ProjectProgressSummary[];
  completedTaskList: Array<{
    id: string;
    title: string;
    projectName?: string | null;
    completedAt: string;
  }>;

  totalBreaks: number;
  completedBreaks: number;
  accumulatedBreakSeconds: number;
  distractionCount: number;
  recoveryPrompts: number;
  successfulReturns: number;
  recoveryActions: {
    restart: number;
    break: number;
    intentional: number;
    dismiss: number;
    snooze: number;
    replan: number;
  };

  ritualsCompleted: number;
  ritualsSkipped: number;
  completedRitualItems: Array<{
    ritualName: string;
    ritualType: string;
    completedAt: string;
    note?: string;
  }>;

  highlightsIncluded: boolean;
  journalHighlights: Array<{
    id: string;
    kind: string;
    title: string;
    bodySnippet: string;
    createdAt: string;
    isApprovedMemory: boolean;
  }>;
  reflections: Array<{
    id: string;
    outcome: string;
    note: string;
    createdAt: string;
  }>;

  moodEnergyIncluded: boolean;
  moodCheckinsCount: number;
  moodDistribution: Record<string, number>;
  averageEnergy: number | null;
  averageMotivation: number | null;
  checkinNotes: Array<{
    createdAt: string;
    mood: string;
    energy: number | null;
    note: string;
  }>;

  hasAdequatePreviousData: boolean;
  previousWeekWarning?: string | null;
  comparison?: {
    prevFromDate: string;
    prevToDate: string;
    prevFocusSeconds: number;
    prevCompletedSessions: number;
    prevCompletedMissions: number;
    prevRitualsCompleted: number;
    focusSecondsDelta: number;
    completedSessionsDelta: number;
    completedMissionsDelta: number;
    ritualsDelta: number;
  } | null;

  reflectionPrompts: string[];
}

export interface UnfinishedTaskSuggestion {
  id: string;
  title: string;
  priority?: string;
  status: string;
  dueAt?: string | null;
  projectName?: string | null;
  scheduledOnDailyPlan?: boolean;
}

export interface WeeklyReviewRecord {
  id: string;
  fromDate: string;
  toDate: string;
  timeZone: string;
  summary: WeeklyReviewMetrics;
  reflectionNotes: string;
  wins?: string[];
  obstacles?: string[];
  oneChange?: string;
  priorities: string[];
  carriedTasks: Array<{
    taskId: string;
    title?: string;
    newDueDate?: string | null;
    addToDailyPlanDate?: string | null;
  }>;
  includeMoodEnergy: boolean;
  includeHighlights: boolean;
  createdAt: string;
  updatedAt?: string | null;
}

export interface NextWeekPriorityMissionInput {
  title: string;
  targetDate?: string | null;
  priority?: TaskPriority;
  taskId?: string | null;
}

export interface SaveWeeklyReviewInput {
  id?: string;
  fromDate?: string;
  toDate?: string;
  timeZone?: string;
  reflectionNotes?: string;
  wins?: string[];
  obstacles?: string[];
  oneChange?: string;
  priorities?: string[];
  priorityMissions?: NextWeekPriorityMissionInput[];
  carriedTasks?: Array<{
    taskId: string;
    newDueDate?: string | null;
    addToDailyPlanDate?: string | null;
  }>;
  proposeMemory?: {
    title: string;
    body?: string;
    memoryType?: MemoryType;
    sourceEvent?: string;
  } | null;
  createJournalEntry?: boolean;
  includeMoodEnergy?: boolean;
  includeHighlights?: boolean;
}

export interface UpdateWeeklyReviewInput {
  id: string;
  reflectionNotes?: string;
  wins?: string[];
  obstacles?: string[];
  oneChange?: string;
  priorities?: string[];
  priorityMissions?: NextWeekPriorityMissionInput[];
  carriedTasks?: Array<{
    taskId: string;
    newDueDate?: string | null;
    addToDailyPlanDate?: string | null;
  }>;
  includeMoodEnergy?: boolean;
  includeHighlights?: boolean;
}

export interface BasecampState {
  currentEnvironment: string;
  currentAccessory: string | null;
  currentDecoration: string | null;
  items: BasecampItem[];
  locations: BasecampLocation[];
  layout: BasecampLayoutItem[];
  adventurePath: AdventurePathCamp[];
  unlockedCount: number;
  totalCount: number;
}

export type InsightType = 'timing' | 'duration' | 'breaks' | 'workspace';

export interface EnteredData {
  preferredName: string;
  userType: UserType;
  currentGoal: string;
  shortTermObjective: string;
  workSchedule: { start: string; end: string; timezone: string; workingDays: number[] };
  quietHours: { start: string; end: string };
  communicationStyle: CommunicationStyle;
  interactionFrequency: InteractionFrequency;
  defaultFocusMinutes: number;
  defaultBreakMinutes: number;
  preferredRhythm: WorkRhythm;
  approvedMemoriesCount: number;
  configuredRitualsCount: number;
}

export interface MeasuredData {
  totalSessions: number;
  completedSessions: number;
  averageFocusMinutes: number;
  medianFocusMinutes: number;
  morningCompletedSessions: number;
  afternoonCompletedSessions: number;
  totalBreaks: number;
  completedBreaks: number;
  breakCompletionRate: number;
  averageBreakMinutes: number;
  topWorkspace: { name: string; runs: number } | null;
  topProductiveApp: { appName: string; durationMinutes: number } | null;
  missionsPlanned: number;
  missionsCompleted: number;
}

export interface AdaptationSuggestion {
  id: string;
  insightId: string;
  title: string;
  description: string;
  targetSetting: 'defaultFocusMinutes' | 'defaultBreakMinutes' | 'preferredRhythm' | 'communicationStyle';
  currentValue: number | string;
  suggestedValue: number | string;
  evidenceDescription: string;
}

export interface DerivedInsight {
  id: string;
  type: InsightType;
  title: string;
  summary: string;
  rule: string;
  evidence: { metric: string; value: string | number; sampleSize: number; threshold: string };
  whyAmISeeingThis: string;
  hasSuggestion?: boolean;
  suggestion?: AdaptationSuggestion;
}

export interface AdaptationHistoryEntry {
  id: string;
  suggestionId: string;
  setting: string;
  oldValue: string | number;
  newValue: string | number;
  appliedAt: string;
  revertedAt?: string | null;
}

export interface AdaptationCentreData {
  entered: EnteredData;
  measured: MeasuredData;
  insights: DerivedInsight[];
  suggestions: AdaptationSuggestion[];
  adaptationEnabled: boolean;
  hiddenInsightIds: string[];
  disabledInsightTypes: string[];
  history: AdaptationHistoryEntry[];
}

export interface P1State {
  preferences: Record<string, unknown>;
  journal: P1JournalEntry[];
  rituals: P1Ritual[];
  unlocks: P1UnlockRecord[];
  completions: P1RitualCompletion[];
  weekly: { from: string; to: string; focusSessions: number; focusSeconds: number; completedSessions: number; missionsCompleted: number; missionsTouched: number; recoveryPrompts: number; successfulReturns: number; ritualsCompleted: number };
  relationship: P1RelationshipStatus;
  milestones: P1RelationshipMilestone[];
  basecamp?: BasecampState;
}
export interface P2State {
  automations: Array<Record<string, unknown>>;
  automationRuns: Array<Record<string, unknown>>;
  routineJobs?: P2RoutineJob[];
  missedAutomationsSummary?: P2MissedRunItem[];
  automationDisclaimer?: string;
  workspaceApps: Array<Record<string, unknown>>;
  websiteRules: Array<Record<string, unknown>>;
  websiteExceptions: Array<Record<string, unknown>>;
  browserEvents: Array<Record<string, unknown>>;
  browserSummary: { sessions: number; seconds: number; domains: number };
  browserPairingToken: string;
  protectionProfiles: Array<Record<string, unknown>>;
  protectionRules: Array<Record<string, unknown>>;
  protectionHistory?: ProtectionHistoryItem[];
  protectionState?: ProtectionStateView;
  calendarConnections: Array<Record<string, unknown>>;
  calendarEvents: Array<Record<string, unknown>>;
  customizationProfiles: Array<Record<string, unknown>>;
  activeCustomization: { id: string; name: string; config: Record<string, unknown> } | null;
  dashboardLayout?: import('./customization_presets.js').DashboardLayoutItem[];
  customizationUndoAvailable?: boolean;
  totals: { automations: number; websiteRules: number; browserEvents: number };
}

export interface BrowserEventInput {
  domain: string;
  durationSeconds: number;
  startedAt?: string;
  browserName?: string;
  browserProfileId?: string;
  idempotencyKey?: string;
  eventId?: string;
}

export interface BrowserEventBatchInput {
  events: BrowserEventInput[];
  browserName?: string;
  browserProfileId?: string;
}

export interface BrowserBridgeStatus {
  bound: boolean;
  port: number;
  host: string;
  paired: boolean;
  tokenPreview: string;
  trackingEnabled: boolean;
  lastReceivedAt: string | null;
  lastBrowser: string | null;
  totalEventsToday: number;
  portConflict: boolean;
  lastError: string | null;
}

export interface BrowserRulesResponse {
  rules: Array<{ domain: string; category: string; action: string; enabled: number; workspaceId?: string | null }>;
  blockedDomains: string[];
  allowedDomains: string[];
  exceptions: Array<{ domain: string; expiresAt: string }>;
  workspaceId: string | null;
  trackingEnabled: boolean;
}

export interface CalendarEventItem {
  id: string;
  provider: 'google' | 'microsoft';
  provider_event_id: string;
  calendar_id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: number;
  status: string;
  is_focus_block: number;
  task_id?: string | null;
  prep_minutes: number;
  cleanup_minutes: number;
  updated_at: string;
}

export interface CalendarSource {
  id: string;
  provider: 'google' | 'microsoft';
  calendar_id: string;
  name: string;
  is_primary: boolean;
  selected: boolean;
  updated_at: string;
}

export interface FocusBlockSuggestion {
  id: string;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  suggestedTaskId?: string | null;
  suggestedTaskTitle: string;
  reason: string;
}

export interface CalendarScheduleView {
  events: CalendarEventItem[];
  busyWindows: Array<{ start: string; end: string; title: string; isAllDay: boolean }>;
  availableSlots: Array<{ start: string; end: string; durationMinutes: number }>;
  focusSuggestions: FocusBlockSuggestion[];
  bufferMinutes: number;
}

export interface MeetingOverlapWarning {
  hasOverlap: boolean;
  conflictingMeeting?: {
    id: string;
    title: string;
    startAt: string;
    endAt: string;
    minutesUntilMeeting: number;
    safeFocusMinutes: number;
  };
  bufferMinutes: number;
  message?: string;
  warningMessage?: string;
  safeFocusMinutes?: number;
}

export interface TaskCalendarSyncItem {
  taskId: string;
  taskTitle: string;
  calendarEventId: string;
  eventTitle: string;
  eventStartAt: string;
  eventEndAt: string;
  taskDueAt?: string | null;
  hasTimeDrift: boolean;
  driftMinutes: number;
}
export type AccuracyClassification = 'accurate' | 'overestimated' | 'underestimated' | 'unestimated';

export interface TaskEstimateItem {
  taskId: string;
  title: string;
  projectName: string | null;
  status: string;
  priority: string;
  estimatedMinutes: number | null;
  actualMinutes: number;
  actualSeconds: number;
  varianceMinutes: number | null;
  accuracyRatio: number | null;
  accuracyClass: AccuracyClassification;
}

export interface EstimateAccuracySummary {
  totalTasks: number;
  estimatedTasksCount: number;
  accurateCount: number;
  overestimatedCount: number;
  underestimatedCount: number;
  unestimatedCount: number;
  accuracyPercentage: number;
  averageVarianceMinutes: number;
  items: TaskEstimateItem[];
}

export interface CategoryBreakdown {
  productiveSeconds: number;
  distractingSeconds: number;
  neutralSeconds: number;
  unclassifiedSeconds: number;
  totalObservedSeconds: number;
  productivePercentage: number;
  distractingPercentage: number;
  neutralPercentage: number;
  unclassifiedPercentage: number;
  caveat: string;
}

export interface DailyTrendPoint {
  date: string;
  focusSeconds: number;
  breakSeconds: number;
  tasksCompleted: number;
  sessionsCount: number;
  distractionsCount: number;
}

export interface PeriodComparisonItem {
  currentValue: number;
  previousValue: number;
  deltaPercentage: number | null;
  trendDirection: 'up' | 'down' | 'neutral';
}

export interface PeriodComparison {
  focusSeconds: PeriodComparisonItem;
  sessionsCount: PeriodComparisonItem;
  tasksCompleted: PeriodComparisonItem;
  breakSeconds: PeriodComparisonItem;
  distractionsCount: PeriodComparisonItem;
  hasPreviousData: boolean;
}

export interface RestRhythmAnalysis {
  totalBreaks: number;
  shortBreaks: number;
  longBreaks: number;
  totalBreakSeconds: number;
  totalBreakMinutes: number;
  averageBreakMinutes: number;
  workRestRatio: string;
  contextNote: string;
}

export interface DistractionAnalysis {
  totalDistractions: number;
  distractionsPerHour: number;
  topDistractingApps: Array<{ appName: string; count: number }>;
  recoveryActions: Record<string, number>;
}

export interface WorkspacePerformanceItem {
  presetId: string | null;
  presetName: string;
  totalRuns: number;
  completedRuns: number;
  failedRuns: number;
  cancelledRuns: number;
  successRate: number;
  totalFocusMinutes: number;
  averageFocusMinutes: number;
}

export interface ProjectTrendItem {
  id: string;
  name: string;
  status: string;
  color: string;
  totalTasks: number;
  completedTasks: number;
  activeTasks: number;
  completionRate: number;
  focusSeconds: number;
  focusMinutes: number;
}

export interface P2Analytics {
  days: number; from: string; to: string;
  focus: { sessions: number; seconds: number; completed: number };
  breaks: { sessions: number; seconds: number };
  tasks: { total: number; completed: number };
  apps: Array<{ app_name: string; category: string; seconds: number }>;
  websites: Array<{ domain: string; category: string; seconds: number }>;
  workspaces: Array<{ preset_name: string; runs: number; focus_minutes: number }>;
  taskTime: Array<{ id: string; title: string; status: string; estimated_minutes: number | null; project_name: string | null; actual_seconds: number }>;
  projects: Array<{ id: string; name: string; tasks: number; completed: number; focus_seconds: number }>;
  automation: { total: number; completed: number; failed: number };
  estimateAccuracy?: EstimateAccuracySummary;
  categoryBreakdown?: CategoryBreakdown;
  dailyTrend?: DailyTrendPoint[];
  comparison?: PeriodComparison;
  restRhythm?: RestRhythmAnalysis;
  distractionAnalysis?: DistractionAnalysis;
  workspacePerformance?: WorkspacePerformanceItem[];
  projectTrends?: ProjectTrendItem[];
  caveatText?: string;
}

export interface DatabaseBackupItem {
  id: string;
  fileName: string;
  filePath: string;
  sizeBytes: number;
  formattedSize: string;
  createdAt: string;
  schemaVersion: number;
  isVerified?: boolean;
  hasChecksumManifest?: boolean;
}

export interface BackupVerificationResult {
  valid: boolean;
  integrity: string;
  tablesCount: number;
  schemaVersion: number;
  migrationVersion?: number;
  sizeBytes: number;
  checksumVerified?: boolean;
  error?: string;
}

export interface StagedRestoreResult {
  staged: boolean;
  sourcePath: string;
  stagedPath: string;
  message: string;
  requiresRestart: boolean;
  confirmed?: boolean;
  requiresConfirmation?: boolean;
  recordCounts?: Record<string, number>;
  migrationVersion?: number;
  checksum?: string;
}

export interface DataExportPackage {
  formatVersion: '2.0.0';
  appVersion: '0.3.0';
  exportedAt: string;
  timezone: string;
  recordCounts: Record<string, number>;
  tables: Record<string, unknown[]>;
}

export interface DataImportPreviewItem {
  table: string;
  incomingCount: number;
  toInsert: number;
  toUpdate: number;
  identical: number;
  conflicts: number;
}

export interface DataImportPreviewResult {
  token?: string;
  valid: boolean;
  formatVersion: string;
  exportedAt: string;
  tables: DataImportPreviewItem[];
  totalRecords: number;
  totalNew: number;
  totalUpdates: number;
  totalConflicts: number;
  warnings: string[];
}

export interface DataImportExecutionResult {
  success: boolean;
  importedAt: string;
  recordsInserted: number;
  recordsUpdated: number;
  tablesAffected: string[];
  preImportBackupPath?: string;
}
export type P2Frequency = 'once' | 'daily' | 'weekdays' | 'weekly' | 'interval' | 'monthly';

export type P2TriggerType =
  | 'time'
  | 'app_launch'
  | 'workspace_started'
  | 'workspace_launch'
  | 'workspace_ended'
  | 'focus_started'
  | 'focus_paused'
  | 'focus_completed'
  | 'calendar_event_start'
  | 'idle_return'
  | 'task_created'
  | 'task_completed'
  | 'task_due'
  | 'manual';

export type P2MissedRunPolicy = 'skip' | 'ask' | 'run_once' | 'catch_up';

export type P2WorkflowAction =
  | { type: 'notify'; message: string }
  | { type: 'open_mission_board' }
  | { type: 'focus'; taskTitle: string; plannedMinutes: number }
  | { type: 'break'; plannedMinutes: number; kind?: 'short' | 'long' }
  | { type: 'workspace'; presetId: string }
  | { type: 'workspace_apps'; presetId: string }
  | { type: 'task_create'; taskTitle: string; priority?: TaskPriority; estimatedMinutes?: number }
  | { type: 'task_select'; taskId?: string; selectPrimary?: boolean };

export type P2ConditionLeaf =
  | { type: 'time_window'; afterTime?: string; beforeTime?: string; daysOfWeek?: number[] }
  | { type: 'weekday'; days: number[] }
  | { type: 'energy_level'; minEnergy?: number; maxEnergy?: number }
  | { type: 'active_project'; projectId: string }
  | { type: 'calendar_busy'; isBusy: boolean }
  | { type: 'tracking_state'; enabled: boolean }
  | { type: 'focus_state'; state: 'none' | 'running' | 'paused' | 'any' }
  | { type: 'active_workspace'; presetId?: string; isRunning?: boolean }
  | { type: 'task_state'; check: 'hasDueTasksToday' | 'hasUnfinishedMissions' | 'primaryTaskCompleted' };

export type P2Condition =
  | P2ConditionLeaf
  | { operator: 'and'; conditions: P2Condition[] }
  | { operator: 'or'; conditions: P2Condition[] }
  | { not: P2Condition };

export interface P2WorkflowStep {
  id: string;
  name: string;
  action: P2WorkflowAction;
  condition?: P2Condition;
  timeoutSeconds?: number;
  retryLimit?: number;
  retryBackoffSeconds?: number;
}

export interface P2StepTimelineItem {
  stepId: string;
  name: string;
  status: 'pending' | 'running' | 'completed' | 'skipped' | 'failed' | 'awaiting_confirmation';
  startedAt?: string;
  completedAt?: string;
  result?: string;
  error?: string;
  retryCount?: number;
  requiresConfirmation?: boolean;
}

export interface P2AutomationInput {
  id?: string;
  name: string;
  description?: string;
  enabled?: boolean;
  frequency?: P2Frequency;
  timeOfDay?: string;
  scheduledAt?: string;
  weekdays?: number[];
  intervalMinutes?: number;
  dayOfMonth?: number | null;
  timezone?: string;
  missedRunPolicy?: P2MissedRunPolicy;
  triggerType?: P2TriggerType;
  triggerConfig?: Record<string, unknown>;
  action?: P2WorkflowAction;
  steps?: P2WorkflowStep[];
  conditions?: P2Condition;
  permissionGranted?: boolean;
  runWithoutAsking?: boolean;
}

export interface P2RoutineJob {
  job_id: string;
  routine_id: string;
  scheduled_for: string;
  claimed_at: string | null;
  claim_token: string | null;
  status: 'pending' | 'claimed' | 'running' | 'completed' | 'failed' | 'cancelled' | 'skipped' | 'missed_while_closed' | 'awaiting_confirmation';
  attempts: number;
  result: string;
  error: string;
  idempotency_key: string;
  created_at: string;
  updated_at: string;
}

export interface P2MissedRunItem {
  jobId: string;
  routineId: string;
  routineName: string;
  scheduledFor: string;
  missedAt: string;
  policy: P2MissedRunPolicy;
  actions: P2WorkflowAction[];
}

export interface P2AutomationDryRunResult {
  routineId: string;
  routineName: string;
  wouldRun: boolean;
  conditionsMet: boolean;
  conditionDetails: Array<{
    conditionType: string;
    met: boolean;
    reason: string;
  }>;
  stepsPreview: Array<{
    stepId: string;
    name: string;
    actionType: string;
    summary: string;
    requiresConfirmation: boolean;
    willExecute: boolean;
    skipReason?: string;
  }>;
  nextScheduledRun: string | null;
  runtimeNotice: string;
}
export interface P2WorkspaceAppInput {
  id?: string;
  presetId: string;
  label: string;
  executablePath: string;
  arguments?: string[];
  workingDirectory?: string;
  launchOrder?: number;
  delaySeconds?: number;
  required?: boolean;
  healthCheck?: WorkspaceHealthCheckMethod;
  healthCheckTarget?: string;
  targetDisplayIndex?: number;
  enabled?: boolean;
  dependsOn?: string[];
  waitForProcessTimeoutSeconds?: number;
}
export interface P2WebsiteRuleInput { id?: string; domain: string; category: 'productive' | 'distracting' | 'neutral'; action: 'track' | 'block'; workspaceId?: string | null; enabled?: boolean; }
export interface ProtectionScheduleWindow {
  id?: string;
  daysOfWeek: number[]; // 0-6
  startTime: string; // '09:00'
  endTime: string; // '17:00'
  timezone?: string;
  enabled?: boolean;
}

export interface DnrRule {
  id: number;
  priority: number;
  action: {
    type: 'block' | 'redirect' | 'allow';
    redirect?: { extensionPath?: string; url?: string };
  };
  condition: {
    urlFilter: string;
    resourceTypes: Array<'main_frame' | 'sub_frame' | 'xmlhttprequest' | 'script' | 'image' | 'stylesheet' | 'other'>;
    domains?: string[];
    excludedDomains?: string[];
  };
}

export interface ProtectionProfileRecord {
  id: string;
  name: string;
  mode: 'warn' | 'block-websites' | 'strict';
  enabled: number | boolean;
  workspace_id?: string | null;
  focus_session_only?: number | boolean;
  strict_mode_enabled?: number | boolean;
  strict_mode_acknowledged_at?: string | null;
  scheduled_windows_json?: string;
  active_until?: string | null;
  paused_until?: string | null;
  emergency_override_until?: string | null;
  break_override_enabled?: number | boolean;
  activation_source?: 'manual' | 'workspace' | 'focus' | 'schedule';
  created_at: string;
  updated_at: string;
}

export interface ProtectionRuleRecord {
  id: string;
  profile_id: string;
  entity_type: 'application' | 'website';
  pattern: string;
  action: 'warn' | 'block' | 'allow';
  rule_type?: 'blocklist' | 'allowlist';
  reason?: string;
  created_at: string;
  updated_at?: string;
}

export interface AppEnforcementResult {
  appName: string;
  allowed: boolean;
  action: 'allow' | 'warn' | 'prompt' | 'block' | 'verification_failed';
  reason: string;
  ruleApplied?: string;
  safeHandlingNotice?: string;
}

export interface ProtectionHistoryItem {
  id: string;
  profileId: string | null;
  profileName: string;
  eventType: 'block' | 'warn' | 'exception_created' | 'exception_expired' | 'override_emergency' | 'override_break' | 'pause' | 'resume' | 'schedule_activated' | 'auto_expired' | 'verification_failed';
  targetType: 'website' | 'application' | 'system';
  targetName: string;
  actionTaken: 'blocked' | 'warned' | 'prompted' | 'allowed' | 'paused' | 'resumed' | 'overridden' | 'expired';
  ruleReason: string;
  details?: Record<string, unknown>;
  createdAt: string;
}

export interface ProtectionStateView {
  activeProfile: ProtectionProfileRecord | null;
  profiles: ProtectionProfileRecord[];
  rules: ProtectionRuleRecord[];
  isPaused: boolean;
  pausedUntil: string | null;
  isOverridden: boolean;
  overrideUntil: string | null;
  overrideReason?: string | null;
  breakOverrideActive: boolean;
  dnrRules: DnrRule[];
  blockedDomains: string[];
  allowedDomains: string[];
  exceptions: Array<{ domain: string; expiresAt: string; reason?: string }>;
  nextScheduledActivation: string | null;
  recentHistory: ProtectionHistoryItem[];
}

export interface P2ProtectionProfileInput {
  id?: string;
  name: string;
  mode: 'warn' | 'block-websites' | 'strict';
  enabled?: boolean;
  workspaceId?: string | null;
  focusSessionOnly?: boolean;
  strictModeEnabled?: boolean;
  strictModeAcknowledged?: boolean;
  scheduledWindows?: ProtectionScheduleWindow[];
  durationMinutes?: number;
  breakOverrideEnabled?: boolean;
}
export interface P2ProtectionRuleInput {
  id?: string;
  profileId: string;
  entityType: 'application' | 'website';
  pattern: string;
  action: 'warn' | 'block' | 'allow';
  reason?: string;
}
export type ThemeMode = 'system' | 'light' | 'dark' | 'high-contrast' | 'midnight' | 'warm' | 'forest' | 'lavender' | 'nord';
export type ScoutAppearance = 'classic' | 'fox' | 'owl' | 'robot';
export type ScoutIdleAnimation = 'gentle' | 'playful' | 'minimal' | 'off';
export type ScoutAnimationIntensity = 'full' | 'gentle' | 'none';
export type SoundLibraryChoice = 'chime' | 'wooden' | 'subtle' | 'digital' | 'mute';
export type NotificationStyle = 'banner' | 'in-app' | 'companion-only' | 'silent';
export type NotificationFrequency = 'all' | 'important-only' | 'minimal' | 'batched' | 'essential' | 'none';
export type TextScaleLevel = 'compact' | 'normal' | 'standard' | 'large' | 'extra-large';

export interface ScoutPosition {
  x: number;
  y: number;
  displayId?: number;
  relativeX?: number;
  relativeY?: number;
}

export interface CustomDurationPreset {
  id: string;
  name: string;
  focusMinutes: number;
  breakMinutes: number;
  isDefault?: boolean;
}

export interface P2CustomizationConfig {
  theme: ThemeMode;
  accentColor: string;
  dashboardLayout?: import('./customization_presets.js').DashboardLayoutItem[];
  rolePresetId?: string | null;
  workspaceSuggestion?: string | null;
  ritualSuggestions?: string[];
  basecampEnvironment?: string | null;

  scoutScale: number; // 70 to 160
  showScout: boolean;
  scoutPosition?: ScoutPosition | null;
  scoutAppearance?: ScoutAppearance | string;
  scoutAccessory?: string | null;
  scoutIdleAnimation?: ScoutIdleAnimation;
  scoutAnimationIntensity?: ScoutAnimationIntensity;
  scoutSoundLibrary?: SoundLibraryChoice;
  soundLibrary?: SoundLibraryChoice;
  soundEnabled: boolean;
  soundCategoryVolumes?: {
    focus?: number;
    break?: number;
    distraction?: number;
    milestone?: number;
  };
  voiceEnabled: boolean;
  voiceConsented: boolean;

  notificationStyle: NotificationStyle;
  notificationFrequency: NotificationFrequency;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  osNotifications?: boolean;
  notificationCategories?: {
    sessionEvents?: boolean;
    breakEvents?: boolean;
    distractionAlerts?: boolean;
    milestoneAlerts?: boolean;
  };

  focusMinutes: number; // 5 to 240
  breakMinutes: number; // 1 to 90
  customDurations: CustomDurationPreset[];
  durationPresets?: CustomDurationPreset[];

  textScale: TextScaleLevel | number;
  highContrast: boolean;
  reducedMotion: boolean;
}

export interface P2CustomizationProfile {
  id: string;
  name: string;
  config: P2CustomizationConfig;
  createdAt: string;
  updatedAt: string;
}

export interface P2CustomizationInput {
  id?: string;
  name?: string;
  theme?: ThemeMode | string;
  accentColor?: string;
  dashboardLayout?: import('./customization_presets.js').DashboardLayoutItem[];
  rolePresetId?: string | null;
  workspaceSuggestion?: string | null;
  ritualSuggestions?: string[];
  basecampEnvironment?: string | null;

  scoutScale?: number;
  showScout?: boolean;
  scoutPosition?: ScoutPosition | null;
  scoutAppearance?: ScoutAppearance | string;
  scoutAccessory?: string | null;
  scoutIdleAnimation?: ScoutIdleAnimation;
  scoutAnimationIntensity?: ScoutAnimationIntensity;
  scoutSoundLibrary?: SoundLibraryChoice;
  soundLibrary?: SoundLibraryChoice;
  soundEnabled?: boolean;
  soundCategoryVolumes?: {
    focus?: number;
    break?: number;
    distraction?: number;
    milestone?: number;
  };
  focusVolume?: number;
  breakVolume?: number;
  distractionVolume?: number;
  milestoneVolume?: number;
  voiceEnabled?: boolean;
  voiceConsented?: boolean;

  notificationStyle?: NotificationStyle;
  notificationFrequency?: NotificationFrequency;
  quietHoursEnabled?: boolean;
  quietHoursStart?: string;
  quietHoursEnd?: string;
  osNotifications?: boolean;
  notificationCategories?: {
    sessionEvents?: boolean;
    breakEvents?: boolean;
    distractionAlerts?: boolean;
    milestoneAlerts?: boolean;
  };

  focusMinutes?: number;
  breakMinutes?: number;
  customDurations?: CustomDurationPreset[];
  durationPresets?: CustomDurationPreset[];

  textScale?: TextScaleLevel | number;
  highContrast?: boolean;
  reducedMotion?: boolean;
}

export interface CustomizationPreviewDiff {
  category: 'appearance' | 'scout' | 'durations' | 'notifications' | 'accessibility' | 'layout' | 'workflow';
  key: string;
  label: string;
  currentValue: unknown;
  targetValue: unknown;
}

export interface CustomizationPreview {
  id: string;
  name: string;
  targetProfileId: string;
  targetProfileName: string;
  currentConfig: P2CustomizationConfig;
  targetConfig: P2CustomizationConfig;
  changes: CustomizationPreviewDiff[];
  diffs: CustomizationPreviewDiff[];
  summary: { totalChanges: number };
  platformNotes: string[];
  unsupportedReasons: string[];
  hasUnsupportedOptions: boolean;
}

export interface CustomizationExportPackage {
  formatVersion: '1.0.0';
  app?: string;
  appVersion: '0.3.0';
  exportedAt: string;
  profile: {
    name: string;
    config: P2CustomizationConfig;
  };
}

export interface EffectiveCustomizationResolution {
  effective: P2CustomizationConfig;
  source: 'workspace' | 'profile' | 'default';
  activeProfileId: string | null;
  activeProfileName: string | null;
  workspacePresetId: string | null;
  sources: Record<string, 'workspace' | 'profile' | 'default'>;
  unsupportedOptions: string[];
}

export interface ScoutPlacementStatus {
  position: ScoutPosition | null;
  isClamped: boolean;
  clamped: boolean;
  displayId: number | null;
  displays: Array<{ id: number; bounds: { x: number; y: number; width: number; height: number }; isPrimary: boolean }>;
  warningNote?: string;
  warning?: string;
}

export interface CysApi extends WorkAPI {
  account(request: import('./account.js').AccountRequest): Promise<import('./account.js').AccountStatus>;
  cloud(command: import('./cloud.js').CloudCommand): Promise<import('./cloud.js').CloudStatus>;
  remember(text: string): Promise<void>;
  scout(input: string): Promise<import('./scout.js').ScoutReply>;
  scoutPanel(expanded: boolean): Promise<void>;
  scoutPreferences(): Promise<Record<string, unknown>>;
  voice<R extends import('./scout.js').VoiceRequest>(request: R): Promise<import('./scout.js').VoiceResult<R>>;
  onVoiceCancelled(callback: (id: string) => void): () => void;
  onWorkRequest(callback: (request: import('./work.js').WorkRequest) => void): () => void;
  p1GetState(): Promise<P1State>;
  p1SavePreference(key: string, value: unknown): Promise<P1State>;
  p1AddJournal(input: P1JournalInput): Promise<P1JournalEntry>;
  p1UpdateJournal(input: P1JournalUpdateInput): Promise<P1JournalEntry>;
  p1ListJournal(options?: P1JournalQueryOptions): Promise<P1JournalQueryResult>;
  p1DeleteJournal(id: string): Promise<P1State>;
  p1PinJournal(id: string, pinned: boolean): Promise<P1State>;
  p1ToggleApprovedMemory(id: string, approved: boolean): Promise<P1State>;
  p1ToggleMentionable(id: string, mentionable: boolean): Promise<P1State>;
  p1ProposeMemory(input: { title: string; body?: string; memoryType: MemoryType; sourceEvent: string; mood?: number; energy?: number; linkedTaskId?: string; linkedSessionId?: string }): Promise<P1JournalEntry>;
  p1ApproveMemoryProposal(id: string, scoutMayMention?: boolean): Promise<P1JournalEntry>;
  p1EditAndApproveMemoryProposal(id: string, updates: { title?: string; body?: string; memoryType?: MemoryType; scoutMayMention?: boolean }): Promise<P1JournalEntry>;
  p1RejectMemoryProposal(id: string): Promise<void>;
  p1ListPendingMemoryProposals(): Promise<P1JournalEntry[]>;
  p1GetMemoryRecallPrompt(seed?: number): Promise<{ hasRecall: boolean; message?: string; memory?: P1JournalEntry; template?: string }>;
  p1GetJournalPrompts(): Promise<string[]>;
  p1SaveRitual(input: P1RitualInput): Promise<P1State>;
  p1DeleteRitual(id: string): Promise<P1State>;
  p1DuplicateRitual(id: string): Promise<P1State>;
  p1ToggleRitual(id: string, enabled: boolean): Promise<P1State>;
  p1ReorderRituals(ids: string[]): Promise<P1State>;
  p1SnoozeRitual(id: string, minutes?: number): Promise<P1State>;
  p1SkipRitual(id: string, reason?: string): Promise<P1State>;
  p1CompleteRitual(id: string, note?: string): Promise<P1State>;
  p1GetDueRituals(): Promise<P1Ritual[]>;
  p1GetRitualHistory(limit?: number): Promise<P1RitualCompletion[]>;
  p1GetRoutineTemplates(): Promise<Array<{ id: string; name: string; description: string; steps: string[] }>>;
  p1CheckDueRituals(): Promise<{ due: P1Ritual[]; notified: P1Ritual[] }>;
  p1Unlock(code: string): Promise<P1State>;
  p1Equip(category: 'environment' | 'accessory' | 'decoration', code: string | null): Promise<P1State>;
  p1ResetBasecamp(): Promise<P1State>;
  p1EvaluateUnlocks(triggerEvent?: string): Promise<P1UnlockRecord[]>;
  p1GetBasecampLayout(): Promise<BasecampLayoutItem[]>;
  p1SaveBasecampLayout(items: BasecampLayoutItemInput[]): Promise<BasecampLayoutItem[]>;
  p1UpdateBasecampItemPosition(itemId: string, x: number, y: number, z?: number, hidden?: boolean): Promise<BasecampLayoutItem>;
  p1ResetBasecampLayout(): Promise<BasecampLayoutItem[]>;
  p1WeeklyReview(): Promise<P1State['weekly']>;
  p1GetWeeklyReviewData(options?: WeeklyReviewOptions): Promise<{ metrics: WeeklyReviewMetrics; suggestedUnfinishedTasks: UnfinishedTaskSuggestion[] }>;
  p1SaveWeeklyReview(input: SaveWeeklyReviewInput): Promise<WeeklyReviewRecord>;
  p1GetWeeklyReviewRecord(id: string): Promise<WeeklyReviewRecord | null>;
  p1ListWeeklyReviews(): Promise<WeeklyReviewRecord[]>;
  p1UpdateWeeklyReview(input: UpdateWeeklyReviewInput): Promise<WeeklyReviewRecord>;
  p1DeleteWeeklyReview(id: string): Promise<void>;
  p1ExportWeeklyReviewMarkdown(id: string): Promise<string>;
  p1EvaluateMilestones(triggerEvent?: string): Promise<P1RelationshipMilestone[]>;
  p1GetMilestones(): Promise<P1RelationshipMilestone[]>;
  p1GetRelationship(): Promise<P1RelationshipStatus>;
  p1SetStyle(style: ScoutPersonality): Promise<{ style: ScoutPersonality; preview: { sampleGreeting: string; sampleReaction: string }; status: P1RelationshipStatus }>;
  p1GetStylePreview(style: ScoutPersonality): Promise<{ sampleGreeting: string; sampleReaction: string }>;
  p1RecordRelationshipAction(action: { source: string; ref?: string | null; points?: number }): Promise<{ awarded: number; currentPoints: number; currentLevel: number; leveledUp: boolean; queued: boolean; reason?: string }>;
  p1RecomputePoints(): Promise<{ totalPoints: number; level: number; eventCount: number }>;
  p1GetFriendshipExplainer(): Promise<FriendshipExplainer>;
  p1PollQueuedCelebration(): Promise<QueuedCelebration | null>;
  p2GetState(): Promise<P2State>;
  p2SaveAutomation(input: P2AutomationInput): Promise<unknown>;
  p2DeleteAutomation(id: string): Promise<void>;
  p2ToggleAutomation(id: string, enabled: boolean): Promise<void>;
  p2TriggerAutomation(id: string): Promise<unknown>;
  p2PauseAutomation(id: string): Promise<void>;
  p2ResumeAutomation(id: string): Promise<void>;
  p2CancelAutomation(id: string): Promise<void>;
  p2DuplicateAutomation(id: string): Promise<unknown>;
  p2PreviewNextRuns(id: string, count?: number): Promise<string[]>;
  p2TestAutomation(id: string): Promise<P2AutomationDryRunResult>;
  p2GetMissedRunsSummary(): Promise<P2MissedRunItem[]>;
  p2ResolveMissedRun(jobId: string, action: 'run_now' | 'skip'): Promise<{ resolved: boolean; message: string }>;
  p2ConfirmAutomationStep(runId: string, approved: boolean): Promise<unknown>;
  p2SaveWorkspaceApp(input: P2WorkspaceAppInput): Promise<unknown>;
  p2DeleteWorkspaceApp(id: string): Promise<void>;
  p2LaunchWorkspaceApps(presetId: string): Promise<Array<{ id: string; label: string; status: string; message: string }>>;
  p2SaveWebsiteRule(input: P2WebsiteRuleInput): Promise<unknown>;
  p2DeleteWebsiteRule(id: string): Promise<void>;
  p2CreateWebsiteException(domain: string, minutes: number): Promise<unknown>;
  p2RotateBrowserToken(): Promise<string>;
  p2UnpairBrowser(): Promise<{ success: boolean; message: string; newToken: string }>;
  p2GetBrowserBridgeStatus(): Promise<BrowserBridgeStatus>;
  p2SaveProtectionProfile(input: P2ProtectionProfileInput): Promise<unknown>;
  p2ToggleProtectionProfile(id: string, enabled: boolean): Promise<void>;
  p2DeleteProtectionProfile(id: string): Promise<void>;
  p2ActivateProtectionProfile(id: string, durationMinutes?: number): Promise<unknown>;
  p2PauseProtection(minutes: number, reason?: string): Promise<unknown>;
  p2ResumeProtection(): Promise<unknown>;
  p2EmergencyOverride(reason: string, acknowledged: boolean, durationMinutes?: number): Promise<unknown>;
  p2GetProtectionState(): Promise<ProtectionStateView>;
  p2GetProtectionHistory(options?: { profileId?: string; eventType?: string; limit?: number }): Promise<ProtectionHistoryItem[]>;
  p2EvaluateAppEnforcement(appName: string, windowTitle?: string, isProcessVerified?: boolean): Promise<AppEnforcementResult>;
  p2SaveProtectionRule(input: P2ProtectionRuleInput): Promise<unknown>;
  p2DeleteProtectionRule(id: string): Promise<void>;
  p2ConfigureCalendar(provider: 'google' | 'microsoft', clientId: string, tenantId?: string): Promise<unknown>;
  p2ConnectCalendar(provider: 'google' | 'microsoft'): Promise<boolean>;
  p2SyncCalendar(provider: 'google' | 'microsoft'): Promise<{ provider: string; synced: number }>;
  p2DisconnectCalendar(provider: 'google' | 'microsoft'): Promise<void>;
  p2ListCalendarSources(provider: 'google' | 'microsoft'): Promise<CalendarSource[]>;
  p2ToggleCalendarSource(provider: 'google' | 'microsoft', calendarId: string, selected: boolean): Promise<CalendarSource[]>;
  p2GetCalendarSchedule(options?: { date?: string; days?: number; bufferMinutes?: number }): Promise<CalendarScheduleView>;
  p2GetFocusSuggestions(daysAhead?: number, bufferMinutes?: number): Promise<FocusBlockSuggestion[]>;
  p2CheckMeetingOverlap(plannedMinutes: number, startAt?: string, bufferMinutes?: number): Promise<MeetingOverlapWarning>;
  p2CreateCalendarFocusBlock(provider: 'google' | 'microsoft', startAt: string, minutes: number, title?: string, taskId?: string | null, bufferMinutes?: number): Promise<unknown>;
  p2DeleteCalendarFocusBlock(provider: 'google' | 'microsoft', eventId: string): Promise<void>;
  p2LinkTaskToCalendar(taskId: string, calendarEventId: string): Promise<void>;
  p2ImportTasksFromCalendar(eventIds: string[]): Promise<TaskRecord[]>;
  p2GetTaskCalendarSyncPreview(): Promise<TaskCalendarSyncItem[]>;
  p2SaveCustomization(input: P2CustomizationInput): Promise<P2CustomizationProfile>;
  p2ApplyCustomization(id: string): Promise<P2CustomizationProfile>;
  p2PreviewRoleCustomizationPreset(id: string): Promise<{ preset: import('./customization_presets.js').RoleCustomizationPreset; preview: CustomizationPreview }>;
  p2ApplyRoleCustomizationPreset(id: string): Promise<P2CustomizationProfile>;
  p2UndoCustomizationPreset(): Promise<P2CustomizationProfile | null>;
  p2GetDashboardLayout(): Promise<import('./customization_presets.js').DashboardLayoutItem[]>;
  p2SaveDashboardLayout(layout: import('./customization_presets.js').DashboardLayoutItem[]): Promise<import('./customization_presets.js').DashboardLayoutItem[]>;
  p2DeleteCustomization(id: string): Promise<void>;
  p2RenameCustomization(id: string, name: string): Promise<P2CustomizationProfile>;
  p2DuplicateCustomization(id: string): Promise<P2CustomizationProfile>;
  p2PreviewCustomization(idOrInput: string | P2CustomizationInput): Promise<CustomizationPreview>;
  p2ExportCustomization(id?: string): Promise<string | null>;
  p2ImportCustomization(jsonOrFilePath?: string): Promise<P2CustomizationProfile>;
  p2GetEffectiveCustomization(workspacePresetId?: string | null): Promise<EffectiveCustomizationResolution>;
  p2SaveScoutPosition(position: ScoutPosition): Promise<void>;
  p2GetScoutPlacement(): Promise<ScoutPlacementStatus>;
  p2PickWorkspaceApplication(): Promise<string | null>;
  p2GetAnalytics(options?: number | { days?: number; startDate?: string; endDate?: string }): Promise<P2Analytics>;
  p2ExportAnalyticsCsv(options?: number | { days?: number; dataset?: string; startDate?: string; endDate?: string }): Promise<string | null>;
  p2ExportAnalyticsPdf(options?: { days?: number; startDate?: string; endDate?: string }): Promise<string | null>;
  p2ExportAllData(): Promise<string | null>;
  p2PreviewDataImport(filePathOrJson: string): Promise<DataImportPreviewResult>;
  p2ExecuteDataImport(filePathOrJson: string, mode?: 'merge' | 'replace'): Promise<DataImportExecutionResult>;
  p2ListDatabaseBackups(): Promise<DatabaseBackupItem[]>;
  p2CreateDatabaseBackup(customPath?: string): Promise<string | null>;
  p2VerifyBackup(filePath: string): Promise<BackupVerificationResult>;
  p2StageDatabaseRestore(filePath?: string): Promise<StagedRestoreResult>;
  p2ConfirmStagedRestore(): Promise<StagedRestoreResult>;
  p2CancelStagedRestore(): Promise<boolean>;
  getDashboard(): Promise<DashboardData & { settings: UserSettings }>;
  getWorkspaceConfig(id?: string): Promise<WorkspaceConfig>;
  listWorkspacePresets(includeArchived?: boolean): Promise<WorkspacePreset[]>;
  createWorkspacePreset(kind: NonNullable<WorkspaceConfig['kind']>): Promise<WorkspacePreset>;
  duplicateWorkspacePreset(id: string): Promise<WorkspacePreset>;
  resetWorkspacePreset(id: string): Promise<WorkspacePreset>;
  archiveWorkspacePreset(id: string): Promise<WorkspacePreset>;
  restoreWorkspacePreset(id: string): Promise<WorkspacePreset>;
  renameWorkspacePreset(id: string, name: string): Promise<WorkspacePreset>;
  deleteWorkspacePreset(id: string): Promise<void>;
  saveWorkspaceConfig(input: WorkspaceConfig): Promise<WorkspaceConfig>;
  saveWorkspaceAppRule(input: { presetId: string; appName: string; category: AppCategory }): Promise<void>;
  deleteWorkspaceAppRule(input: { presetId: string; appName: string }): Promise<void>;
  getWorkspaceAppRules(presetId: string): Promise<AppRule[]>;
  pickWorkspaceExecutable(): Promise<string | null>;
  pickWorkspaceFolder(): Promise<string | null>;
  previewWorkspace(input: WorkspaceConfig): Promise<WorkspacePreview>;
  exportWorkspacePreset(id: string, options?: { shareable?: boolean }): Promise<WorkspaceExportPackage>;
  importWorkspacePreset(pkg: unknown): Promise<WorkspacePreset & { pathsForReview?: string[]; secretsStrippedCount?: number }>;
  createWorkspaceProfile?(baseWorkspaceId: string, name: string, overrides?: Partial<WorkspaceConfig>): Promise<WorkspacePreset>;
  getWorkspaceEffectiveConfig?(id: string): Promise<WorkspaceConfig>;
  getWorkspaceDependencyReport(idOrConfig: string | WorkspaceConfig): Promise<WorkspaceDependencyReport>;
  captureWorkspaceRunState(runId: string): Promise<WorkspaceStateSnapshot>;
  restoreWorkspaceRunState(request: WorkspaceRestoreRequest): Promise<WorkspaceRestoreResult>;
  getWorkspaceAnalytics(days?: number): Promise<WorkspaceAnalyticsSummary>;
  cancelWorkspaceRun(runId: string): Promise<boolean>;
  listWorkspaceRuns(limit?: number): Promise<WorkspaceRunHistoryItem[]>;
  tasksList(options?: TaskListOptions): Promise<TaskRecord[]>;
  createTask(input: CreateTaskInput): Promise<TaskRecord>;
  updateTask(input: UpdateTaskInput): Promise<TaskRecord>;
  deleteTask(taskId: string): Promise<void>;
  completeTask(taskId: string): Promise<void>;
  reopenTask(taskId: string): Promise<TaskRecord>;
  archiveTask(taskId: string): Promise<TaskRecord>;
  restoreTask(taskId: string): Promise<TaskRecord>;
  getTaskHistory(taskId: string): Promise<TaskHistoryItem[]>;
  listProjects(includeArchived?: boolean): Promise<ProjectRecord[]>;
  createProject(input: CreateProjectInput): Promise<ProjectRecord>;
  updateProject(input: UpdateProjectInput): Promise<ProjectRecord>;
  archiveProject(projectId: string): Promise<ProjectRecord>;
  restoreProject(projectId: string): Promise<ProjectRecord>;
  deleteProject(projectId: string, options?: { reassignToProjectId?: string | null }): Promise<void>;
  getDailyPlan(date?: string): Promise<DailyPlan>;
  saveDailyPlan(input: SaveDailyPlanInput): Promise<DailyPlan>;
  carryForwardDailyPlan(fromDate: string, toDate?: string): Promise<DailyPlan>;
  getProfile(): Promise<UserProfile>;
  saveProfile(input: Partial<UserProfile>): Promise<UserProfile>;
  resetProfile(): Promise<UserProfile>;
  createMoodCheckin(input: SaveMoodCheckinInput): Promise<MoodCheckin>;
  updateMoodCheckin(input: UpdateMoodCheckinInput): Promise<MoodCheckin>;
  deleteMoodCheckin(id: string): Promise<void>;
  getMoodHistory(limit?: number): Promise<MoodCheckin[]>;
  saveSessionReflection(input: SaveReflectionInput): Promise<SessionReflection>;
  updateSessionReflection(input: UpdateReflectionInput): Promise<SessionReflection>;
  deleteSessionReflection(id: string): Promise<void>;
  getSessionReflection(sessionId: string): Promise<SessionReflection | null>;
  listSessionReflections(limit?: number): Promise<SessionReflection[]>;
  recordRecovery(input: RecoveryResponseInput): Promise<RecoveryEvent>;
  getRecoverySummary(date?: string): Promise<{ prompts: number; returned: number; breaks: number; dismissed: number; replanned?: number; snoozed?: number; intentional?: number }>;
  getRecoveryHistory(limit?: number): Promise<RecoveryEvent[]>;
  startFocus(input: StartFocusInput): Promise<FocusSession>;
  startBreak(input: { plannedMinutes: number; kind?: BreakKind }): Promise<BreakSession>;
  pauseBreak(): Promise<BreakSession>;
  resumeBreak(): Promise<BreakSession>;
  endBreak(completed: boolean, reflection?: { note?: string; outcome?: string }): Promise<BreakSession>;
  saveBreakReflection?(breakId: string, input: { note?: string; outcome?: string }): Promise<BreakSession>;
  pauseFocus(): Promise<FocusSession>;
  resumeFocus(): Promise<FocusSession>;
  endFocus(completed: boolean): Promise<FocusSession>;
  extendFocus(minutes: number): Promise<FocusSession>;
  setTracking(enabled: boolean): Promise<boolean>;
  saveRule(input: SaveRuleInput): Promise<AppRule>;
  deleteRule(appName: string): Promise<void>;
  getReport(date?: string, timezone?: string): Promise<DailyReport>;
  getSettings(): Promise<UserSettings>;
  updateSettings(patch: Partial<UserSettings>): Promise<UserSettings>;
  completeSetup(draft: OnboardingDraft | null): Promise<{ settings: UserSettings; taskId?: string }>;
  deleteHistory(options?: DeleteHistoryOptions): Promise<{ deletedCategories: string[]; rowCounts: Record<string, number> }>;
  exportData(): Promise<string | null>;
  routinesList(): Promise<RoutineRecord[]>;
  createRoutine(input: CreateRoutineInput): Promise<RoutineRecord>;
  deleteRoutine(id: string): Promise<void>;
  startRoutine(id: string): Promise<RoutineRun>;
  getActiveRoutine(): Promise<RoutineRun | null>;
  completeRoutineStep(): Promise<RoutineRun | null>;
  cancelRoutine(): Promise<void>;
  routinesHistory(limit?: number): Promise<RoutineRun[]>;
  openCompanion(): Promise<void>;
  closeCompanion(): Promise<void>;
  muteCompanion(minutes?: number): Promise<void>;
  unmuteCompanion(): Promise<void>;
  getCompanionState(): Promise<{ isOpen: boolean; isMuted: boolean; mutedUntil: number | null; scale: number; workspaceMode: WorkspaceScoutMode; latestEvent: CompanionEvent }>;
  companionAction(action: 'start-short-focus' | 'take-break' | 'resume-focus' | 'celebrate' | 'motivate' | 'open-dashboard' | 'open-missions' | 'open-workspaces' | 'open-focus' | 'open-journal' | 'open-reports' | 'mute-1h' | 'unmute', targetPage?: string): Promise<void>;
  companionGesture?(gesture: string): Promise<void>;
  onCompanionGesture?(callback: (gesture: string) => void): () => void;
  navigateApp(page: string): Promise<void>;
  onNavigate(callback: (page: string) => void): () => void;
  getSystemReadiness(): Promise<SystemReadiness>;
  getSanitizedDiagnostics(): Promise<string>;
  getPerformanceDiagnostics(): Promise<PerformanceDiagnosticsSnapshot>;
  exportDiagnosticBundle(): Promise<string | null>;
  markDiagnosticsInteractive(): Promise<void>;
  getAppHealth?(): Promise<SystemReadiness>;
  getDiagnosticsPreview?(): Promise<string>;
  copyDiagnosticsReport?(): Promise<string>;
  getMonitorHealth(): Promise<MonitorHealth>;
  getMonitorStatus?(): Promise<DashboardData['monitorStatus']>;
  getMonitorLastSample(): Promise<ActivitySample | null>;
  onDashboardUpdated(callback: () => void): () => void;
  onCompanionEvent(callback: (event: CompanionEvent) => void): () => void;
  onMonitorStatus(callback: (status: DashboardData['monitorStatus']) => void): () => void;
  quickCaptureTask(text: string, projectId?: string | null): Promise<TaskRecord>;
  searchTasksFts(query: string, limit?: number): Promise<TaskRecord[]>;
  applyBulkTaskAction(input: BulkTaskActionInput): Promise<BulkTaskActionResult>;
  undoBulkTaskAction(undoId: string): Promise<{ restoredCount: number; message: string }>;
  createBreadcrumb(input: { taskId?: string | null; sessionId?: string | null; text: string }): Promise<BreadcrumbRecord>;
  listBreadcrumbs(taskId?: string, limit?: number): Promise<BreadcrumbRecord[]>;
  getLatestBreadcrumb(taskId: string): Promise<BreadcrumbRecord | null>;
  checkReturnRamp(thresholdDays?: number): Promise<ReturnRampStatus>;
  recordLastActiveAt(timestamp?: string): Promise<void>;
  listNotificationHistory(limit?: number, category?: NotificationCategory): Promise<NotificationRecord[]>;
  clearNotificationHistory(category?: NotificationCategory): Promise<void>;
  markNotificationRead(id?: string): Promise<void>;
  p1GetAdaptationCentre(): Promise<AdaptationCentreData>;
  p1HideInsight(insightId: string): Promise<AdaptationCentreData>;
  p1RestoreInsight(insightId: string): Promise<AdaptationCentreData>;
  p1RestoreAllHiddenInsights(): Promise<AdaptationCentreData>;
  p1DisableInsightType(type: string): Promise<AdaptationCentreData>;
  p1EnableInsightType(type: string): Promise<AdaptationCentreData>;
  p1SetAdaptationEnabled(enabled: boolean): Promise<AdaptationCentreData>;
  p1AcceptSuggestion(suggestionId: string): Promise<AdaptationCentreData>;
  p1RevertSuggestion(historyId: string): Promise<AdaptationCentreData>;
}

export interface MonitorHealth {
  status: 'stopped' | 'starting' | 'running' | 'unavailable' | 'error';
  isHealthy: boolean;
  lastSample: ActivitySample | null;
  lastSampleAt: string | null;
  lastError: string | null;
  totalSamples: number;
  malformedLines: number;
  crashCount: number;
  isCapturingTitles: boolean;
}

export interface SystemReadiness {
  os: {
    platform: string;
    release: string;
    isWindows: boolean;
    isSupportedWindows: boolean;
  };
  database: {
    initialized: boolean;
    path: string;
    schemaVersion: number;
    integrity: string;
    tablesCount: number;
  };
  monitor: {
    status: 'stopped' | 'starting' | 'running' | 'unavailable' | 'error';
    helperAvailable: boolean;
    helperPath: string;
    lastError: string | null;
  };
  browserBridge: {
    port: number;
    bound: boolean;
    paired: boolean;
    portConflict?: boolean;
    lastReceivedAt?: string | null;
    lastError?: string | null;
  };
  calendar: {
    connectedProviders: string[];
  };
  lifecycle: {
    isSingleInstance: boolean;
    trackingEnabled: boolean;
    captureWindowTitles: boolean;
  };
}

export interface PerformanceDiagnosticsSnapshot {
  generatedAt: string;
  appVersion: string;
  runtime: { node: string; electron: string; platform: string; architecture: string; uptimeSeconds: number };
  startup: { mainModuleToWindowReadyMs: number | null; mainModuleToInteractiveMs: number | null; interactiveBudgetMs: 2500; withinInteractiveBudget: boolean | null; phases: Record<string, number> };
  processes: { mainMemoryMb: number; appWorkingSetMb: number; sampledCpuPercent: number | null; sampledCpuByProcessType: Record<string, number>; sampleCount: number; sampleWindowSeconds: number };
  database: { sizeBytes: number; integrity: string; schemaVersion: number; tablesCount: number; queryPerformance: { sampleCount: number; totalQueries: number; over50Ms: number; maxMs: number; maxQueryLabel: string | null; p95Ms: number } };
  monitorStatus: string;
  extensionStatus: string;
  calendarProviders: string[];
  scheduler: Record<string, boolean>;
  recentErrors: Array<{ at: string; source: string; kind: string; detail: 'redacted' }>;
}

export const ONBOARDING_STORAGE_STEP_KEY = 'cys_onboarding_step';
export const ONBOARDING_STORAGE_DRAFT_KEY = 'cys_onboarding_draft';

export interface OnboardingDraft {
  step: number;
  preferredName: string;
  userType: UserType;
  goal: string;
  communicationStyle: CommunicationStyle;
  taskTitle: string;
  taskMinutes: number;
  workspacePreset: string;
  enableTracking: boolean;
  captureWindowTitles: boolean;
}

export interface OnboardingCompletionOptions {
  enableTracking: boolean;
  captureWindowTitles: boolean;
  firstTask?: { id?: string; title: string };
  startFocus?: boolean;
  focusMinutes?: number;
}

declare global { interface Window { cys: CysApi } }
