import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import {
  AUTHORED_RELATIONSHIP_MILESTONES,
  calculateRelationshipTier,
  ACTION_POINTS,
  DAILY_POINT_CAP,
  RELATIONSHIP_LEVELS,
  calculateLevelFromPoints,
  getStylePreview,
  getFriendshipExplainer
} from '../engines/scout_relationship.js';
import {
  AUTHORED_BASECAMP_ITEMS,
  DEFAULT_BASECAMP_EQUIPMENT,
  ADVENTURE_PATH_CAMPS,
  type BasecampUserCounts
} from '../engines/scout_basecamp.js';
import {
  computeWeeklyReviewMetrics,
  getTrailingWeekRange,
  validateWeeklyReviewInput,
  exportWeeklyReviewMarkdown
} from '../engines/weekly_review_engine.js';
import {
  computeEnteredData,
  computeMeasuredMetrics,
  computeDerivedInsights
} from '../engines/adaptation_engine.js';
import {
  isWithinQuietHours,
  getZonedDateString,
  getZonedTimeParts,
  parseClockToMinutes,
  isValidIanaTimezone
} from '../../shared/schedule.js';
import { basecampLayoutSaveSchema } from '../../shared/validation.js';
import type {
  AdaptationCentreData,
  AdaptationHistoryEntry,
  AdaptationSuggestion,
  AdventurePathCamp,
  BasecampItem,
  BasecampLayoutItem,
  BasecampLayoutItemInput,
  BasecampLocation,
  BasecampState,
  DerivedInsight,
  EnteredData,
  FocusSession,
  FriendshipExplainer,
  InsightType,
  MeasuredData,
  MemoryType,
  P1JournalEntry,
  P1JournalInput,
  P1JournalQueryOptions,
  P1JournalQueryResult,
  P1JournalUpdateInput,
  P1RelationshipMilestone,
  P1RelationshipStatus,
  P1Ritual,
  P1RitualCompletion,
  P1RitualInput,
  P1RitualType,
  P1State,
  P1UnlockRecord,
  ProposalStatus,
  QueuedCelebration,
  RelationshipEventRecord,
  SaveWeeklyReviewInput,
  ScoutPersonality,
  UnfinishedTaskSuggestion,
  UpdateWeeklyReviewInput,
  WeeklyReviewMetrics,
  WeeklyReviewOptions,
  WeeklyReviewRecord
} from '../../shared/types.js';

export const AUTHORED_JOURNAL_PROMPTS = [
  "What is the single most important task for today, and why?",
  "What went better than expected during your last focus session?",
  "What caused friction or distraction today, and how can we soften it tomorrow?",
  "Name one small victory or progress point from today.",
  "How is your energy level right now, and what kind of work fits best?",
  "What is something you learned this week that you want to remember?",
  "If you could only finish one thing before logging off, what would make you proud?",
  "What boundary helped protect your deep work today?"
];

export const AUTHORED_MEMORY_RECALL_TEMPLATES = [
  "Earlier you noted: '{title}'. Still on your radar?",
  "Last week you wanted to focus on '{title}'. Making progress?",
  "Remember when you captured this win: '{title}'? That was great work.",
  "You mentioned a goal: '{title}'. Ready for the next small step?",
  "Checking in on your note: '{title}'. Hope it's going smoothly."
];

function parseJournalTags(tagsJson: string): string[] {
  try {
    const parsed = JSON.parse(tagsJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export class P1Service {
  constructor(private db: Database.Database) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS scout_journal (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        memory_type TEXT,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        tags_json TEXT NOT NULL DEFAULT '[]',
        pinned INTEGER NOT NULL DEFAULT 0,
        is_approved_memory INTEGER NOT NULL DEFAULT 0,
        scout_may_mention INTEGER NOT NULL DEFAULT 0,
        proposal_status TEXT NOT NULL DEFAULT 'approved',
        mood INTEGER,
        energy INTEGER,
        source_event TEXT,
        linked_task_id TEXT,
        linked_session_id TEXT,
        linked_ritual_id TEXT,
        linked_milestone_code TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_scout_journal_created ON scout_journal(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_scout_journal_kind ON scout_journal(kind);
      CREATE INDEX IF NOT EXISTS idx_scout_journal_approved ON scout_journal(is_approved_memory);
      CREATE INDEX IF NOT EXISTS idx_scout_journal_mention ON scout_journal(scout_may_mention);
      CREATE INDEX IF NOT EXISTS idx_scout_journal_proposal ON scout_journal(proposal_status);

      CREATE VIRTUAL TABLE IF NOT EXISTS scout_journal_fts USING fts5(
        entry_id UNINDEXED,
        title,
        body,
        tags
      );

      CREATE TABLE IF NOT EXISTS scout_rituals (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        ritual_type TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        time_of_day TEXT NOT NULL DEFAULT '',
        days_of_week_json TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
        steps_json TEXT NOT NULL DEFAULT '[]',
        target_action TEXT,
        routine_id TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        snoozed_until TEXT,
        last_skipped_at TEXT,
        last_completed_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_scout_rituals_order ON scout_rituals(sort_order ASC);

      CREATE TABLE IF NOT EXISTS scout_ritual_completions (
        id TEXT PRIMARY KEY,
        ritual_id TEXT NOT NULL,
        completed_at TEXT NOT NULL,
        occurrence_date TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS idx_scout_completions_occurrence ON scout_ritual_completions(ritual_id, occurrence_date);

      CREATE TABLE IF NOT EXISTS scout_unlocks (
        code TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        unlocked_at TEXT NOT NULL,
        earned_reason TEXT
      );

      CREATE TABLE IF NOT EXISTS scout_preferences (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scout_relationship_milestones (
        code TEXT PRIMARY KEY,
        tier INTEGER NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        trigger_event TEXT NOT NULL,
        earned_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_scout_milestones_earned ON scout_relationship_milestones(earned_at DESC);

      CREATE TABLE IF NOT EXISTS weekly_reviews (
        id TEXT PRIMARY KEY,
        from_date TEXT NOT NULL,
        to_date TEXT NOT NULL,
        timezone TEXT NOT NULL,
        summary_json TEXT NOT NULL,
        reflection_notes TEXT NOT NULL DEFAULT '',
        priorities_json TEXT NOT NULL DEFAULT '[]',
        carried_tasks_json TEXT NOT NULL DEFAULT '[]',
        wins_json TEXT NOT NULL DEFAULT '[]',
        obstacles_json TEXT NOT NULL DEFAULT '[]',
        one_change TEXT NOT NULL DEFAULT '',
        include_mood_energy INTEGER NOT NULL DEFAULT 0,
        include_highlights INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_weekly_reviews_dates ON weekly_reviews(from_date, to_date);
      CREATE INDEX IF NOT EXISTS idx_weekly_reviews_created ON weekly_reviews(created_at DESC);

      CREATE TABLE IF NOT EXISTS relationship_state (
        id TEXT PRIMARY KEY DEFAULT 'current',
        level INTEGER NOT NULL DEFAULT 1,
        points INTEGER NOT NULL DEFAULT 0,
        daily_points_today INTEGER NOT NULL DEFAULT 0,
        last_point_date TEXT NOT NULL DEFAULT '',
        queued_celebration_json TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS relationship_events (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        points INTEGER NOT NULL,
        ref TEXT,
        at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_relationship_events_at ON relationship_events(at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_relationship_events_source_ref ON relationship_events(source, ref) WHERE ref IS NOT NULL;

      CREATE TABLE IF NOT EXISTS basecamp_layout (
        item_id TEXT PRIMARY KEY,
        x REAL NOT NULL,
        y REAL NOT NULL,
        z INTEGER NOT NULL DEFAULT 0,
        hidden INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS adaptation_history (
        id TEXT PRIMARY KEY,
        suggestion_id TEXT NOT NULL,
        setting TEXT NOT NULL,
        old_value TEXT NOT NULL,
        new_value TEXT NOT NULL,
        applied_at TEXT NOT NULL,
        reverted_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_adaptation_history_applied ON adaptation_history(applied_at DESC);

      CREATE VIEW IF NOT EXISTS basecamp_items_unlocked AS
      SELECT code AS item_id, category, title, description, unlocked_at, earned_reason
      FROM scout_unlocks;
    `);

    // Ensure initial relationship state row exists
    db.prepare(`
      INSERT OR IGNORE INTO relationship_state (id, level, points, daily_points_today, last_point_date, queued_celebration_json, updated_at)
      VALUES ('current', 1, 0, 0, '', NULL, ?)
    `).run(new Date().toISOString());

    // In-flight migration checks for existing databases
    const tableInfo = db.pragma("table_info('scout_journal')") as Array<{ name: string }>;
    const colNames = new Set(tableInfo.map(c => c.name));
    if (!colNames.has('updated_at')) db.exec('ALTER TABLE scout_journal ADD COLUMN updated_at TEXT;');
    if (!colNames.has('is_approved_memory')) db.exec('ALTER TABLE scout_journal ADD COLUMN is_approved_memory INTEGER NOT NULL DEFAULT 0;');
    if (!colNames.has('scout_may_mention')) db.exec('ALTER TABLE scout_journal ADD COLUMN scout_may_mention INTEGER NOT NULL DEFAULT 0;');
    if (!colNames.has('proposal_status')) db.exec("ALTER TABLE scout_journal ADD COLUMN proposal_status TEXT NOT NULL DEFAULT 'approved';");
    if (!colNames.has('memory_type')) db.exec('ALTER TABLE scout_journal ADD COLUMN memory_type TEXT;');
    if (!colNames.has('mood')) db.exec('ALTER TABLE scout_journal ADD COLUMN mood INTEGER;');
    if (!colNames.has('energy')) db.exec('ALTER TABLE scout_journal ADD COLUMN energy INTEGER;');
    if (!colNames.has('source_event')) db.exec('ALTER TABLE scout_journal ADD COLUMN source_event TEXT;');
    if (!colNames.has('linked_task_id')) db.exec('ALTER TABLE scout_journal ADD COLUMN linked_task_id TEXT;');
    if (!colNames.has('linked_session_id')) db.exec('ALTER TABLE scout_journal ADD COLUMN linked_session_id TEXT;');
    if (!colNames.has('linked_ritual_id')) db.exec('ALTER TABLE scout_journal ADD COLUMN linked_ritual_id TEXT;');
    if (!colNames.has('linked_milestone_code')) db.exec('ALTER TABLE scout_journal ADD COLUMN linked_milestone_code TEXT;');

    try {
      db.exec(`
        INSERT INTO scout_journal_fts (entry_id, title, body, tags)
        SELECT id, title, body, tags_json FROM scout_journal
        WHERE id NOT IN (SELECT entry_id FROM scout_journal_fts);
      `);
    } catch {}

    const ritualTableInfo = db.pragma("table_info('scout_rituals')") as Array<{ name: string }>;
    const ritualCols = new Set(ritualTableInfo.map(c => c.name));
    if (!ritualCols.has('days_of_week_json')) db.exec("ALTER TABLE scout_rituals ADD COLUMN days_of_week_json TEXT NOT NULL DEFAULT '[1,2,3,4,5]';");
    if (!ritualCols.has('sort_order')) db.exec("ALTER TABLE scout_rituals ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;");
    if (!ritualCols.has('snoozed_until')) db.exec("ALTER TABLE scout_rituals ADD COLUMN snoozed_until TEXT;");
    if (!ritualCols.has('last_skipped_at')) db.exec("ALTER TABLE scout_rituals ADD COLUMN last_skipped_at TEXT;");
    if (!ritualCols.has('target_action')) db.exec("ALTER TABLE scout_rituals ADD COLUMN target_action TEXT;");
    if (!ritualCols.has('routine_id')) db.exec("ALTER TABLE scout_rituals ADD COLUMN routine_id TEXT;");

    const completionTableInfo = db.pragma("table_info('scout_ritual_completions')") as Array<{ name: string }>;
    const completionCols = new Set(completionTableInfo.map(c => c.name));
    if (!completionCols.has('occurrence_date')) db.exec("ALTER TABLE scout_ritual_completions ADD COLUMN occurrence_date TEXT NOT NULL DEFAULT '';");

    const unlockTableInfo = db.pragma("table_info('scout_unlocks')") as Array<{ name: string }>;
    const unlockCols = new Set(unlockTableInfo.map(c => c.name));
    if (!unlockCols.has('earned_reason')) db.exec("ALTER TABLE scout_unlocks ADD COLUMN earned_reason TEXT;");

    const weeklyReviewsInfo = db.pragma("table_info('weekly_reviews')") as Array<{ name: string }>;
    const wrColNames = new Set(weeklyReviewsInfo.map(c => c.name));
    if (!wrColNames.has('wins_json')) db.exec("ALTER TABLE weekly_reviews ADD COLUMN wins_json TEXT NOT NULL DEFAULT '[]';");
    if (!wrColNames.has('obstacles_json')) db.exec("ALTER TABLE weekly_reviews ADD COLUMN obstacles_json TEXT NOT NULL DEFAULT '[]';");
    if (!wrColNames.has('one_change')) db.exec("ALTER TABLE weekly_reviews ADD COLUMN one_change TEXT NOT NULL DEFAULT '';");

    const insert = db.prepare('INSERT OR IGNORE INTO scout_preferences(key,value) VALUES(?,?)');
    const defaultPrefs: Record<string, unknown> = {
      personality: 'supportive',
      interactionFrequency: 'normal',
      progressionEnabled: true,
      voiceEnabled: false,
      reducedMotion: false,
      highContrast: false,
      textScale: 100,
      soundEnabled: false,
      soundVolume: 70,
      soundCategoryFocus: true,
      soundCategoryBreak: true,
      soundCategoryMilestone: true,
      soundCategoryInteraction: true,
      soundCategoryNudge: true,
      idleAnimation: 'subtle',
      expressionStyle: 'expressive',
      currentEnvironment: DEFAULT_BASECAMP_EQUIPMENT.environment,
      currentAccessory: DEFAULT_BASECAMP_EQUIPMENT.accessory,
      currentDecoration: DEFAULT_BASECAMP_EQUIPMENT.decoration
    };

    for (const [k, v] of Object.entries(defaultPrefs)) {
      insert.run(k, JSON.stringify(v));
    }

    const seed = db.prepare('INSERT OR IGNORE INTO scout_unlocks(code,category,title,description,unlocked_at,earned_reason) VALUES(?,?,?,?,?,?)');
    for (const item of AUTHORED_BASECAMP_ITEMS.filter(i => i.isDefault)) {
      seed.run(item.code, item.category, item.title, item.description, new Date().toISOString(), item.unlockConditionDescription);
    }

    const ritualCount = db.prepare('SELECT COUNT(*) n FROM scout_rituals').get() as { n: number };
    if (!ritualCount.n) {
      const add = db.prepare(`
        INSERT INTO scout_rituals (
          id, name, ritual_type, enabled, time_of_day, days_of_week_json, steps_json, target_action, sort_order, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const now = new Date().toISOString();
      const weekdaysJson = JSON.stringify([1, 2, 3, 4, 5]);

      add.run(
        randomUUID(),
        'Morning intention',
        'morning',
        1,
        '08:30',
        weekdaysJson,
        JSON.stringify(['Choose one meaningful outcome', 'Name the first small action', 'Set a realistic focus block']),
        'choose_mission',
        0,
        now
      );
      add.run(
        randomUUID(),
        'Workday check-in',
        'work',
        1,
        '09:00',
        weekdaysJson,
        JSON.stringify(['How is your energy right now?', 'Clear away obvious clutter and tabs', 'Commit to starting the first step']),
        'start_focus',
        1,
        now
      );
      add.run(
        randomUUID(),
        'Break reset',
        'break',
        1,
        '12:30',
        weekdaysJson,
        JSON.stringify(['Step away from screens', 'Hydrate and take three slow breaths', 'Decide if the next block needs a smaller scope']),
        'break_reset',
        2,
        now
      );
      add.run(
        randomUUID(),
        'Evening reflection',
        'evening',
        1,
        '18:00',
        weekdaysJson,
        JSON.stringify(['What moved forward today?', 'What can safely wait until tomorrow?', 'Give yourself credit for showing up']),
        'evening_review',
        3,
        now
      );
    }
  }

  private row<T>(sql: string, ...args: unknown[]): T[] {
    return this.db.prepare(sql).all(...args) as T[];
  }

  private focusProvider?: () => FocusSession | null;

  setFocusProvider(provider: () => FocusSession | null) {
    this.focusProvider = provider;
  }

  getPreferences(): Record<string, unknown> {
    return Object.fromEntries(
      this.row<{ key: string; value: string }>('SELECT key,value FROM scout_preferences').map(x => [x.key, JSON.parse(x.value)])
    );
  }

  getState(): P1State {
    const prefs = this.getPreferences();
    const milestones = this.getMilestones();
    const progressionEnabled = Boolean(prefs.progressionEnabled ?? true);
    const relationship = this.getRelationshipStatus(milestones.length, progressionEnabled);

    const unlocks = this.getUnlocks();
    const basecamp = this.getBasecampState();

    return {
      preferences: prefs,
      journal: this.row<P1JournalEntry>('SELECT * FROM scout_journal ORDER BY pinned DESC, created_at DESC LIMIT 100'),
      rituals: this.row<P1Ritual>('SELECT * FROM scout_rituals ORDER BY sort_order ASC, created_at ASC'),
      unlocks,
      completions: this.getRitualHistory(30),
      weekly: this.getWeeklyReview(),
      relationship,
      milestones,
      basecamp
    };
  }

  getRelationshipStatus(milestonesEarnedCount?: number, progressionEnabledOverride?: boolean): P1RelationshipStatus {
    const row = this.db.prepare('SELECT * FROM relationship_state WHERE id = ?').get('current') as {
      id: string;
      level: number;
      points: number;
      daily_points_today: number;
      last_point_date: string;
      queued_celebration_json: string | null;
      updated_at: string;
    } | undefined;

    const tz = this.getUserTimezone();
    const today = getZonedDateString(new Date(), tz);
    let dailyPointsToday = row?.daily_points_today ?? 0;
    if (row && row.last_point_date !== today) {
      dailyPointsToday = 0;
      this.db.prepare('UPDATE relationship_state SET daily_points_today = 0, last_point_date = ? WHERE id = ?').run(today, 'current');
    }

    const points = row?.points ?? 0;
    let queuedCelebration: QueuedCelebration | null = null;
    if (row?.queued_celebration_json) {
      try {
        queuedCelebration = JSON.parse(row.queued_celebration_json) as QueuedCelebration;
      } catch {
        queuedCelebration = null;
      }
    }
    const milestones = milestonesEarnedCount ?? this.getMilestones().length;

    let progressionEnabled = progressionEnabledOverride;
    if (progressionEnabled === undefined) {
      const prefRow = this.db.prepare("SELECT value FROM scout_preferences WHERE key = 'progressionEnabled'").get() as { value: string } | undefined;
      progressionEnabled = prefRow ? Boolean(JSON.parse(prefRow.value)) : true;
    }

    return calculateRelationshipTier(milestones, progressionEnabled, points, dailyPointsToday, queuedCelebration);
  }

  recordRelationshipAction(
    source: string,
    ref?: string | null,
    customPoints?: number
  ): {
    awarded: number;
    currentPoints: number;
    currentLevel: number;
    leveledUp: boolean;
    queued: boolean;
    reason?: string;
  } {
    const tz = this.getUserTimezone();
    const now = new Date();
    const today = getZonedDateString(now, tz);
    const nowIso = now.toISOString();

    const stateRow = this.db.prepare('SELECT * FROM relationship_state WHERE id = ?').get('current') as {
      id: string;
      level: number;
      points: number;
      daily_points_today: number;
      last_point_date: string;
      queued_celebration_json: string | null;
      updated_at: string;
    } | undefined;

    let points = stateRow?.points ?? 0;
    let dailyPointsToday = stateRow?.daily_points_today ?? 0;
    const oldLevel = stateRow?.level ?? calculateLevelFromPoints(points);

    // Reset daily points if local day changed
    if (stateRow?.last_point_date !== today) {
      dailyPointsToday = 0;
    }

    // Check duplicate event idempotency if ref is supplied
    if (ref) {
      const existing = this.db.prepare('SELECT id FROM relationship_events WHERE source = ? AND ref = ?').get(source, ref);
      if (existing) {
        return {
          awarded: 0,
          currentPoints: points,
          currentLevel: oldLevel,
          leveledUp: false,
          queued: false,
          reason: 'duplicate_event'
        };
      }
    }

    const basePoints = typeof customPoints === 'number' ? Math.max(0, customPoints) : (ACTION_POINTS[source] ?? 10);
    const remainingDailyAllowance = Math.max(0, DAILY_POINT_CAP - dailyPointsToday);
    const awarded = Math.min(basePoints, remainingDailyAllowance);

    const eventId = randomUUID();
    this.db.prepare(`
      INSERT INTO relationship_events (id, source, points, ref, at)
      VALUES (?, ?, ?, ?, ?)
    `).run(eventId, source, awarded, ref ?? null, nowIso);

    points += awarded;
    dailyPointsToday += awarded;
    const newLevel = calculateLevelFromPoints(points);
    const leveledUp = newLevel > oldLevel;

    let queued = false;
    let queuedCelebrationJson = stateRow?.queued_celebration_json ?? null;

    if (leveledUp) {
      const activeFocus = this.focusProvider?.();
      const isFocusRunning = activeFocus?.status === 'running';
      const levelMeta = RELATIONSHIP_LEVELS[newLevel] ?? RELATIONSHIP_LEVELS[1]!;

      const celebration: QueuedCelebration = {
        type: 'level_up',
        title: `Scout Friendship Level ${newLevel}: ${levelMeta.title}!`,
        description: `Your bond with Scout has deepened to Level ${newLevel}. ${levelMeta.description}`,
        tier: newLevel,
        unlockedAt: nowIso
      };

      if (isFocusRunning) {
        queued = true;
        queuedCelebrationJson = JSON.stringify(celebration);
      } else {
        queuedCelebrationJson = JSON.stringify(celebration);
      }
    }

    this.db.prepare(`
      INSERT INTO relationship_state (id, level, points, daily_points_today, last_point_date, queued_celebration_json, updated_at)
      VALUES ('current', ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        level = excluded.level,
        points = excluded.points,
        daily_points_today = excluded.daily_points_today,
        last_point_date = excluded.last_point_date,
        queued_celebration_json = excluded.queued_celebration_json,
        updated_at = excluded.updated_at
    `).run(newLevel, points, dailyPointsToday, today, queuedCelebrationJson, nowIso);

    return {
      awarded,
      currentPoints: points,
      currentLevel: newLevel,
      leveledUp,
      queued,
      reason: awarded === 0 && basePoints > 0 ? 'daily_cap_reached' : undefined
    };
  }

  pollQueuedCelebration(): QueuedCelebration | null {
    // If focus session is currently running, NEVER interrupt!
    const activeFocus = this.focusProvider?.();
    if (activeFocus?.status === 'running') {
      return null;
    }

    const row = this.db.prepare('SELECT queued_celebration_json FROM relationship_state WHERE id = ?').get('current') as {
      queued_celebration_json: string | null;
    } | undefined;

    if (!row?.queued_celebration_json) {
      return null;
    }

    try {
      const celebration = JSON.parse(row.queued_celebration_json) as QueuedCelebration;
      this.db.prepare('UPDATE relationship_state SET queued_celebration_json = NULL, updated_at = ? WHERE id = ?')
        .run(new Date().toISOString(), 'current');
      return celebration;
    } catch {
      this.db.prepare('UPDATE relationship_state SET queued_celebration_json = NULL WHERE id = ?').run('current');
      return null;
    }
  }

  recomputePointsFromEvents(): { totalPoints: number; level: number; eventCount: number } {
    const row = this.db.prepare('SELECT COALESCE(SUM(points), 0) as total, COUNT(*) as cnt FROM relationship_events').get() as {
      total: number;
      cnt: number;
    };
    const totalPoints = Math.max(0, row.total);
    const level = calculateLevelFromPoints(totalPoints);

    this.db.prepare(`
      UPDATE relationship_state
      SET points = ?, level = ?, updated_at = ?
      WHERE id = 'current'
    `).run(totalPoints, level, new Date().toISOString());

    return {
      totalPoints,
      level,
      eventCount: row.cnt
    };
  }

  setStyle(style: ScoutPersonality): {
    style: ScoutPersonality;
    preview: { sampleGreeting: string; sampleReaction: string };
    status: P1RelationshipStatus;
  } {
    this.savePreference('personality', style);
    const preview = getStylePreview(style);
    const status = this.getRelationshipStatus();
    return { style, preview, status };
  }

  getStylePreview(style: ScoutPersonality): { sampleGreeting: string; sampleReaction: string } {
    return getStylePreview(style);
  }

  getFriendshipExplainer(): FriendshipExplainer {
    return getFriendshipExplainer();
  }

  getMilestones(): P1RelationshipMilestone[] {
    return this.row<P1RelationshipMilestone>('SELECT * FROM scout_relationship_milestones ORDER BY earned_at DESC');
  }

  savePreference(key: string, value: unknown): P1State {
    this.writePreference(key, value);
    return this.getState();
  }

  // A startup write uses the same validation but needs no journal snapshot.
  writePreference(key: string, value: unknown): void {
    const allowed = [
      'personality',
      'interactionFrequency',
      'voiceName', 'voiceRate', 'microphone', 'recognizerId',
      'progressionEnabled',
      'voiceEnabled',
      'reducedMotion',
      'highContrast',
      'textScale',
      'soundEnabled',
      'soundVolume',
      'soundCategoryFocus',
      'soundCategoryBreak',
      'soundCategoryMilestone',
      'soundCategoryInteraction',
      'soundCategoryNudge',
      'idleAnimation',
      'expressionStyle',
      'currentEnvironment',
      'currentAccessory',
      'currentDecoration',
      'week_start',
      'adaptation_hidden_insights',
      'adaptation_disabled_types',
      'adaptation_enabled'
    ];

    if (!allowed.includes(key)) {
      throw new Error('Unsupported Scout preference.');
    }
    if (key === 'week_start' && !['sunday', 'monday', 'trailing'].includes(String(value))) {
      throw new Error("week_start must be 'sunday', 'monday', or 'trailing'.");
    }
    if (key === 'personality' && !['supportive', 'curious', 'playful', 'cheeky', 'concise'].includes(String(value))) {
      throw new Error('Invalid personality.');
    }
    if (key === 'interactionFrequency' && !['low', 'normal', 'high'].includes(String(value))) {
      throw new Error('Invalid interaction frequency.');
    }
    if (key === 'textScale' && (typeof value !== 'number' || !Number.isInteger(value) || value < 80 || value > 140)) {
      throw new Error('Text scale must be between 80 and 140.');
    }
    if ((key === 'voiceName' || key === 'microphone' || key === 'recognizerId') && (typeof value !== 'string' || value.length > 200 || /[\r\n\0]/.test(value))) {
      throw new Error('Invalid voice device.');
    }
    if (key === 'voiceRate' && (typeof value !== 'number' || !Number.isInteger(value) || value < -5 || value > 5)) {
      throw new Error('Choose a speech rate between -5 and 5.');
    }
    const booleanKeys = [
      'progressionEnabled',
      'voiceEnabled',
      'reducedMotion',
      'highContrast',
      'soundEnabled',
      'soundCategoryFocus',
      'soundCategoryBreak',
      'soundCategoryMilestone',
      'soundCategoryInteraction',
      'soundCategoryNudge'
    ];
    if (booleanKeys.includes(key) && typeof value !== 'boolean') {
      throw new Error(`${key} preference must be a boolean.`);
    }
    if (key === 'soundVolume' && (typeof value !== 'number' || value < 0 || value > 100)) {
      throw new Error('Sound volume must be between 0 and 100.');
    }
    if (key === 'idleAnimation' && !['subtle', 'playful', 'none'].includes(String(value))) {
      throw new Error('Invalid idle animation preference.');
    }
    if (key === 'expressionStyle' && !['expressive', 'calm', 'minimal'].includes(String(value))) {
      throw new Error('Invalid expression style preference.');
    }
    if (key === 'currentEnvironment' && (typeof value !== 'string' || !value.trim())) {
      throw new Error('Invalid environment code.');
    }
    if ((key === 'currentAccessory' || key === 'currentDecoration') && value !== null && typeof value !== 'string') {
      throw new Error(`Invalid ${key} value.`);
    }

    this.db.prepare('INSERT INTO scout_preferences(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(key, JSON.stringify(value));
  }

  /**
   * Deterministically evaluates relationship milestone qualification based on user-chosen actions.
   */
  evaluateRelationshipMilestones(triggerEvent?: string): P1RelationshipMilestone[] {
    const state = this.getState();
    if (!state.preferences.progressionEnabled) {
      return [];
    }

    const counts = {
      focusSessions: (this.db.prepare("SELECT COUNT(*) n FROM focus_sessions WHERE status='completed'").get() as { n: number } | undefined)?.n ?? 0,
      tasks: (this.db.prepare("SELECT COUNT(*) n FROM tasks WHERE status='completed'").get() as { n: number } | undefined)?.n ?? 0,
      rituals: (this.db.prepare("SELECT COUNT(*) n FROM scout_ritual_completions").get() as { n: number } | undefined)?.n ?? 0,
      reflections: (this.db.prepare("SELECT COUNT(*) n FROM session_reflections").get() as { n: number } | undefined)?.n ?? 0,
      recoveries: (this.db.prepare("SELECT COUNT(*) n FROM recovery_events WHERE outcome IN ('restarted','break')").get() as { n: number } | undefined)?.n ?? 0,
      breaks: (this.db.prepare("SELECT COUNT(*) n FROM break_sessions WHERE status='completed'").get() as { n: number } | undefined)?.n ?? 0,
      weeklyReviews: (this.db.prepare("SELECT COUNT(*) n FROM weekly_reviews").get() as { n: number } | undefined)?.n ?? 0
    };

    const newlyEarned: P1RelationshipMilestone[] = [];
    const insertMilestone = this.db.prepare(
      'INSERT OR IGNORE INTO scout_relationship_milestones (code, tier, title, description, trigger_event, earned_at) VALUES (?, ?, ?, ?, ?, ?)'
    );

    const tx = this.db.transaction(() => {
      for (const def of AUTHORED_RELATIONSHIP_MILESTONES) {
        if (def.condition(counts)) {
          const now = new Date().toISOString();
          const result = insertMilestone.run(
            def.code,
            def.tier,
            def.title,
            def.description,
            triggerEvent ?? def.triggerEvent,
            now
          );

          if (result.changes > 0) {
            newlyEarned.push({
              code: def.code,
              tier: def.tier,
              title: def.title,
              description: def.description,
              trigger_event: triggerEvent ?? def.triggerEvent,
              earned_at: now
            });
            this.addJournal({
              kind: 'achievement',
              title: `Milestone Unlocked: ${def.title}`,
              body: def.description,
              linkedMilestoneCode: def.code
            });
          }
        }
      }
    });

    tx();
    return newlyEarned;
  }

  /**
   * Adds a new local journal or user-approved memory entry.
   * Enforces strict validation bounds and privacy isolation.
   */
  addJournal(input: P1JournalInput): P1JournalEntry {
    const kinds = ['reflection', 'memory', 'achievement', 'note', 'conversation'];
    if (!kinds.includes(input.kind)) {
      throw new Error('Invalid entry kind.');
    }
    const title = input.title?.trim();
    if (!title || title.length > 120) {
      throw new Error('Title is required and must be 120 characters or fewer.');
    }
    const body = (input.body ?? '').trim();
    if (body.length > 4000) {
      throw new Error('Body cannot exceed 4000 characters.');
    }

    const tags = Array.isArray(input.tags)
      ? input.tags.map(t => String(t).trim().slice(0, 30)).filter(Boolean).slice(0, 10)
      : [];

    const proposalStatus: ProposalStatus = input.proposalStatus ?? 'approved';
    const isProposed = proposalStatus === 'proposed';

    // Privacy rule: Proposals are never approved memories or mentionable until explicitly approved by user
    const isApproved = isProposed
      ? 0
      : (input.kind === 'memory' ? (input.isApprovedMemory !== false ? 1 : 0) : (input.isApprovedMemory ? 1 : 0));

    const scoutMayMention = isProposed
      ? 0
      : (input.scoutMayMention !== undefined ? (input.scoutMayMention ? 1 : 0) : (isApproved ? 1 : 0));

    const id = randomUUID();
    const now = new Date().toISOString();

    this.db.prepare(`
      INSERT INTO scout_journal (
        id, kind, memory_type, title, body, tags_json, pinned, is_approved_memory,
        scout_may_mention, proposal_status, mood, energy, source_event,
        linked_task_id, linked_session_id, linked_ritual_id, linked_milestone_code,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.kind,
      input.memoryType ?? null,
      title,
      body,
      JSON.stringify(tags),
      isApproved,
      scoutMayMention,
      proposalStatus,
      input.mood ?? null,
      input.energy ?? null,
      input.sourceEvent ?? null,
      input.linkedTaskId ?? null,
      input.linkedSessionId ?? null,
      input.linkedRitualId ?? null,
      input.linkedMilestoneCode ?? null,
      now,
      now
    );

    // Sync FTS
    try {
      this.db.prepare('INSERT INTO scout_journal_fts (entry_id, title, body, tags) VALUES (?, ?, ?, ?)')
        .run(id, title, body, tags.join(' '));
    } catch {
      // FTS table sync fallback
    }

    const created = this.row<P1JournalEntry>('SELECT * FROM scout_journal WHERE id = ?', id)[0];
    if (!created) throw new Error('Could not create journal entry.');
    return created;
  }

  /**
   * Updates an existing journal or approved memory entry.
   */
  updateJournal(input: P1JournalUpdateInput): P1JournalEntry {
    if (!input.id) throw new Error('Entry ID is required.');
    const existing = this.row<P1JournalEntry>('SELECT * FROM scout_journal WHERE id = ?', input.id)[0];
    if (!existing) throw new Error('Journal entry not found.');

    const kinds = ['reflection', 'memory', 'achievement', 'note', 'conversation'];
    const kind = input.kind ? input.kind : existing.kind;
    if (!kinds.includes(kind)) {
      throw new Error('Invalid entry kind.');
    }

    let title = existing.title;
    if (input.title !== undefined) {
      title = input.title.trim();
      if (!title || title.length > 120) {
        throw new Error('Title must be between 1 and 120 characters.');
      }
    }

    let body = existing.body;
    if (input.body !== undefined) {
      body = input.body.trim();
      if (body.length > 4000) {
        throw new Error('Body cannot exceed 4000 characters.');
      }
    }

    let tags = parseJournalTags(existing.tags_json);
    let tagsJson = existing.tags_json;
    if (input.tags !== undefined) {
      tags = Array.isArray(input.tags)
        ? input.tags.map(t => String(t).trim().slice(0, 30)).filter(Boolean).slice(0, 10)
        : [];
      tagsJson = JSON.stringify(tags);
    }

    const memoryType = input.memoryType !== undefined ? input.memoryType : existing.memory_type;
    const pinned = input.pinned !== undefined ? (input.pinned ? 1 : 0) : existing.pinned;
    const isApproved = input.isApprovedMemory !== undefined ? (input.isApprovedMemory ? 1 : 0) : existing.is_approved_memory;
    const scoutMayMention = input.scoutMayMention !== undefined ? (input.scoutMayMention ? 1 : 0) : existing.scout_may_mention;
    const proposalStatus = input.proposalStatus !== undefined ? input.proposalStatus : existing.proposal_status;

    const mood = input.mood !== undefined ? input.mood : existing.mood;
    const energy = input.energy !== undefined ? input.energy : existing.energy;
    const sourceEvent = input.sourceEvent !== undefined ? input.sourceEvent : existing.source_event;

    const linkedTaskId = input.linkedTaskId !== undefined ? input.linkedTaskId : existing.linked_task_id;
    const linkedSessionId = input.linkedSessionId !== undefined ? input.linkedSessionId : existing.linked_session_id;
    const linkedRitualId = input.linkedRitualId !== undefined ? input.linkedRitualId : existing.linked_ritual_id;
    const linkedMilestoneCode = input.linkedMilestoneCode !== undefined ? input.linkedMilestoneCode : existing.linked_milestone_code;

    const now = new Date().toISOString();

    this.db.prepare(`
      UPDATE scout_journal SET
        kind = ?, memory_type = ?, title = ?, body = ?, tags_json = ?, pinned = ?,
        is_approved_memory = ?, scout_may_mention = ?, proposal_status = ?,
        mood = ?, energy = ?, source_event = ?,
        linked_task_id = ?, linked_session_id = ?, linked_ritual_id = ?, linked_milestone_code = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      kind,
      memoryType ?? null,
      title,
      body,
      tagsJson,
      pinned,
      isApproved,
      scoutMayMention,
      proposalStatus,
      mood ?? null,
      energy ?? null,
      sourceEvent ?? null,
      linkedTaskId ?? null,
      linkedSessionId ?? null,
      linkedRitualId ?? null,
      linkedMilestoneCode ?? null,
      now,
      input.id
    );

    // Sync FTS
    try {
      this.db.prepare('DELETE FROM scout_journal_fts WHERE entry_id = ?').run(input.id);
      this.db.prepare('INSERT INTO scout_journal_fts (entry_id, title, body, tags) VALUES (?, ?, ?, ?)')
        .run(input.id, title, body, tags.join(' '));
    } catch {
      // FTS fallback
    }

    const updated = this.row<P1JournalEntry>('SELECT * FROM scout_journal WHERE id = ?', input.id)[0];
    if (!updated) throw new Error('Could not update journal entry.');
    return updated;
  }

  /**
   * Lists journal entries with full pagination, search, kind filtering, tag filtering, and approved memory filtering.
   */
  listJournal(options: P1JournalQueryOptions = {}): P1JournalQueryResult {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (options.search && options.search.trim()) {
      const trimmed = options.search.trim();
      const sanitized = trimmed.replace(/["'*^(){}[\]:+\-~]/g, ' ').trim();
      let ftsSuccess = false;
      if (sanitized) {
        try {
          const ftsQuery = sanitized.split(/\s+/).filter(Boolean).map(term => `"${term}"*`).join(' ');
          const ftsRows = this.db.prepare('SELECT entry_id FROM scout_journal_fts WHERE scout_journal_fts MATCH ?').all(ftsQuery) as Array<{ entry_id: string }>;
          const ids = ftsRows.map(r => r.entry_id);
          if (ids.length === 0) {
            return {
              items: [],
              totalCount: 0,
              limit: Math.max(1, Math.min(100, options.limit ?? 20)),
              offset: Math.max(0, options.offset ?? 0),
              hasMore: false
            };
          }
          const placeholders = ids.map(() => '?').join(',');
          conditions.push(`id IN (${placeholders})`);
          params.push(...ids);
          ftsSuccess = true;
        } catch {
          ftsSuccess = false;
        }
      }
      if (!ftsSuccess) {
        const term = `%${trimmed}%`;
        conditions.push('(title LIKE ? OR body LIKE ?)');
        params.push(term, term);
      }
    }

    if (options.kind && options.kind !== 'all') {
      conditions.push('kind = ?');
      params.push(options.kind);
    }

    if (options.memoryType && options.memoryType !== 'all') {
      conditions.push('memory_type = ?');
      params.push(options.memoryType);
    }

    if (options.proposalStatus && options.proposalStatus !== 'all') {
      conditions.push('proposal_status = ?');
      params.push(options.proposalStatus);
    }

    if (options.tag && options.tag.trim()) {
      const tagTerm = `%${options.tag.trim()}%`;
      conditions.push('tags_json LIKE ?');
      params.push(tagTerm);
    }

    if (options.onlyApprovedMemories) {
      conditions.push('is_approved_memory = 1');
    }

    if (options.onlyMentionable) {
      conditions.push('scout_may_mention = 1');
    }

    if (options.pinnedOnly) {
      conditions.push('pinned = 1');
    }

    if (options.fromDate) {
      conditions.push('created_at >= ?');
      params.push(options.fromDate);
    }

    if (options.toDate) {
      conditions.push('created_at <= ?');
      params.push(options.toDate);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    let orderClause = 'ORDER BY pinned DESC, created_at DESC, rowid DESC';
    if (options.sortBy === 'newest') {
      orderClause = 'ORDER BY created_at DESC, rowid DESC';
    } else if (options.sortBy === 'oldest') {
      orderClause = 'ORDER BY created_at ASC, rowid ASC';
    } else if (options.sortBy === 'pinned') {
      orderClause = 'ORDER BY pinned DESC, created_at DESC, rowid DESC';
    }

    const countSql = `SELECT COUNT(*) total FROM scout_journal ${whereClause}`;
    const totalCount = (this.db.prepare(countSql).get(...params) as { total: number } | undefined)?.total ?? 0;

    const limit = Math.max(1, Math.min(100, options.limit ?? 20));
    const offset = Math.max(0, options.offset ?? 0);

    const querySql = `SELECT * FROM scout_journal ${whereClause} ${orderClause} LIMIT ? OFFSET ?`;
    const items = this.row<P1JournalEntry>(querySql, ...params, limit, offset);

    return {
      items,
      totalCount,
      limit,
      offset,
      hasMore: offset + items.length < totalCount
    };
  }

  /**
   * Returns user-approved memories only. Scout refers strictly to these.
   */
  getApprovedMemories(limit = 20): P1JournalEntry[] {
    return this.row<P1JournalEntry>(
      'SELECT * FROM scout_journal WHERE is_approved_memory = 1 ORDER BY pinned DESC, created_at DESC LIMIT ?',
      Math.max(1, Math.min(100, limit))
    );
  }

  /**
   * Toggles whether an entry is explicitly authorized as a memory Scout can refer to.
   */
  toggleApprovedMemory(id: string, approved: boolean): P1State {
    this.db.prepare('UPDATE scout_journal SET is_approved_memory = ?, updated_at = ? WHERE id = ?')
      .run(approved ? 1 : 0, new Date().toISOString(), id);
    return this.getState();
  }

  deleteJournal(id: string) {
    this.db.prepare('DELETE FROM scout_journal WHERE id = ?').run(id);
    try {
      this.db.prepare('DELETE FROM scout_journal_fts WHERE entry_id = ?').run(id);
    } catch {}
    return this.getState();
  }

  pinJournal(id: string, pinned: boolean) {
    this.db.prepare('UPDATE scout_journal SET pinned = ?, updated_at = ? WHERE id = ?')
      .run(pinned ? 1 : 0, new Date().toISOString(), id);
    return this.getState();
  }

  /**
   * Proposes a new memory (e.g. from session reflection or goal setting).
   * It is created with proposal_status = 'proposed', is_approved_memory = 0, scout_may_mention = 0.
   */
  proposeMemory(input: {
    title: string;
    body?: string;
    memoryType: MemoryType;
    sourceEvent: string;
    mood?: number;
    energy?: number;
    linkedTaskId?: string;
    linkedSessionId?: string;
  }): P1JournalEntry {
    return this.addJournal({
      kind: 'memory',
      memoryType: input.memoryType,
      title: input.title,
      body: input.body,
      proposalStatus: 'proposed',
      sourceEvent: input.sourceEvent,
      mood: input.mood,
      energy: input.energy,
      linkedTaskId: input.linkedTaskId,
      linkedSessionId: input.linkedSessionId,
      isApprovedMemory: false,
      scoutMayMention: false
    });
  }

  /**
   * Approves a pending memory proposal.
   */
  approveMemoryProposal(id: string, scoutMayMention = true): P1JournalEntry {
    return this.updateJournal({
      id,
      proposalStatus: 'approved',
      isApprovedMemory: true,
      scoutMayMention
    });
  }

  /**
   * Edits and approves a pending memory proposal.
   */
  editAndApproveMemoryProposal(id: string, updates: {
    title?: string;
    body?: string;
    memoryType?: MemoryType;
    scoutMayMention?: boolean;
  }): P1JournalEntry {
    return this.updateJournal({
      id,
      title: updates.title,
      body: updates.body,
      memoryType: updates.memoryType,
      proposalStatus: 'approved',
      isApprovedMemory: true,
      scoutMayMention: updates.scoutMayMention !== false
    });
  }

  /**
   * Rejects and permanently deletes a pending proposal with zero residual footprint.
   */
  rejectMemoryProposal(id: string): void {
    this.db.prepare("DELETE FROM scout_journal WHERE id = ? AND proposal_status = 'proposed'").run(id);
    try {
      this.db.prepare('DELETE FROM scout_journal_fts WHERE entry_id = ?').run(id);
    } catch {}
  }

  /**
   * Lists all pending memory proposals awaiting user approval.
   */
  listPendingMemoryProposals(): P1JournalEntry[] {
    return this.row<P1JournalEntry>("SELECT * FROM scout_journal WHERE proposal_status = 'proposed' ORDER BY created_at DESC");
  }

  /**
   * Granular toggle: whether Scout is permitted to proactively mention this approved memory.
   */
  toggleMentionable(id: string, mentionable: boolean): P1State {
    this.db.prepare('UPDATE scout_journal SET scout_may_mention = ?, updated_at = ? WHERE id = ?')
      .run(mentionable ? 1 : 0, new Date().toISOString(), id);
    return this.getState();
  }

  /**
   * Generates a deterministic templated recall prompt based on an approved, mentionable memory.
   */
  getMemoryRecallPrompt(seed?: number): {
    hasRecall: boolean;
    message?: string;
    memory?: P1JournalEntry;
    template?: string;
  } {
    const memories = this.row<P1JournalEntry>(`
      SELECT * FROM scout_journal
      WHERE is_approved_memory = 1 AND scout_may_mention = 1 AND proposal_status = 'approved'
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 20
    `);

    if (memories.length === 0) {
      return { hasRecall: false };
    }

    const s = seed !== undefined ? Math.abs(seed) : Math.floor(Date.now() / (1000 * 60 * 60)); // stable hourly or user seed
    const memory = memories[s % memories.length]!;
    const template = AUTHORED_MEMORY_RECALL_TEMPLATES[s % AUTHORED_MEMORY_RECALL_TEMPLATES.length]!;
    const message = template.replace('{title}', memory.title);

    return {
      hasRecall: true,
      message,
      memory,
      template
    };
  }

  /**
   * Returns authored journal prompts / inspiration questions.
   */
  getJournalPrompts(): string[] {
    return [...AUTHORED_JOURNAL_PROMPTS];
  }

  private getUserTimezone(): string {
    try {
      const row = this.db.prepare('SELECT timezone FROM user_profile LIMIT 1').get() as { timezone?: string } | undefined;
      return row?.timezone && isValidIanaTimezone(row.timezone) ? row.timezone : 'UTC';
    } catch {
      return 'UTC';
    }
  }

  saveRitual(input: P1RitualInput): P1State {
    const name = input.name?.trim();
    if (!name || name.length > 80) {
      throw new Error('Ritual name must be between 1 and 80 characters.');
    }
    const allowedTypes = ['morning', 'work', 'break', 'evening', 'custom'];
    if (!allowedTypes.includes(input.ritualType)) {
      throw new Error('Invalid ritual type.');
    }
    const timeOfDay = (input.timeOfDay ?? '').trim();
    if (timeOfDay && !/^([01]\d|2[0-3]):[0-5]\d$/.test(timeOfDay)) {
      throw new Error('Invalid time of day format (expected HH:mm).');
    }

    const daysOfWeek = Array.isArray(input.daysOfWeek)
      ? Array.from(new Set(input.daysOfWeek.filter(d => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6)))
      : [1, 2, 3, 4, 5];

    let steps = Array.isArray(input.steps)
      ? input.steps.map(s => String(s).trim()).filter(Boolean)
      : [];

    const routineId = (input.routineId ?? '').trim().slice(0, 80) || null;

    // Optional routine integration: auto-populate steps from routine template if steps not explicitly provided
    if (steps.length === 0 && routineId) {
      try {
        const rRow = this.db.prepare('SELECT steps_json FROM routines WHERE id = ?').get(routineId) as { steps_json: string } | undefined;
        if (rRow) {
          const parsed = JSON.parse(rRow.steps_json);
          if (Array.isArray(parsed)) {
            steps = parsed.map((s: any) => s.title || s.name || String(s)).filter(Boolean);
          }
        }
      } catch {}
    }

    if (steps.length < 1 || steps.length > 10 || steps.some(s => s.length > 200)) {
      throw new Error('Rituals must contain between 1 and 10 steps (max 200 chars each).');
    }

    const targetAction = (input.targetAction ?? '').trim().slice(0, 50) || null;
    const enabled = input.enabled === false ? 0 : 1;
    const id = input.id ?? randomUUID();
    const existing = this.row<P1Ritual>('SELECT * FROM scout_rituals WHERE id = ?', id)[0];
    const sortOrder = existing ? existing.sort_order : (((this.db.prepare('SELECT MAX(sort_order) m FROM scout_rituals').get() as { m: number } | undefined)?.m ?? -1) + 1);
    const now = new Date().toISOString();

    this.db.prepare(`
      INSERT INTO scout_rituals (
        id, name, ritual_type, enabled, time_of_day, days_of_week_json, steps_json, target_action, routine_id, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        ritual_type = excluded.ritual_type,
        enabled = excluded.enabled,
        time_of_day = excluded.time_of_day,
        days_of_week_json = excluded.days_of_week_json,
        steps_json = excluded.steps_json,
        target_action = excluded.target_action,
        routine_id = excluded.routine_id
    `).run(
      id,
      name,
      input.ritualType,
      enabled,
      timeOfDay,
      JSON.stringify(daysOfWeek),
      JSON.stringify(steps),
      targetAction,
      routineId,
      sortOrder,
      now
    );

    return this.getState();
  }

  /** Adds a role starter once. Subsequent role applications preserve any user edits to this ritual. */
  ensureRoleStarterRitual(roleId: string, roleName: string, steps: string[]): void {
    const safeRoleId = roleId.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    if (!safeRoleId || !Array.isArray(steps) || steps.length < 1 || steps.length > 10 || steps.some(step => typeof step !== 'string' || !step.trim() || step.length > 200)) {
      throw new Error('Role ritual starter is invalid.');
    }
    const id = `cys-role-${safeRoleId}-ritual`;
    if (this.db.prepare('SELECT 1 AS found FROM scout_rituals WHERE id=?').get(id)) return;
    this.saveRitual({ id, name: `${roleName} starter ritual`, ritualType: 'work', steps, daysOfWeek: [1, 2, 3, 4, 5], enabled: true });
  }

  deleteRitual(id: string): P1State {
    this.db.prepare('DELETE FROM scout_rituals WHERE id = ?').run(id);
    return this.getState();
  }

  duplicateRitual(id: string): P1State {
    const original = this.row<P1Ritual>('SELECT * FROM scout_rituals WHERE id = ?', id)[0];
    if (!original) throw new Error('Ritual not found.');
    const newId = randomUUID();
    const now = new Date().toISOString();
    const maxOrder = (((this.db.prepare('SELECT MAX(sort_order) m FROM scout_rituals').get() as { m: number } | undefined)?.m ?? -1) + 1);

    this.db.prepare(`
      INSERT INTO scout_rituals (
        id, name, ritual_type, enabled, time_of_day, days_of_week_json, steps_json, target_action, routine_id, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newId,
      `${original.name} (Copy)`.slice(0, 80),
      original.ritual_type,
      original.enabled,
      original.time_of_day,
      original.days_of_week_json,
      original.steps_json,
      original.target_action,
      original.routine_id ?? null,
      maxOrder,
      now
    );

    return this.getState();
  }

  toggleRitual(id: string, enabled: boolean): P1State {
    this.db.prepare('UPDATE scout_rituals SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
    return this.getState();
  }

  reorderRituals(ids: string[]): P1State {
    const tx = this.db.transaction(() => {
      const stmt = this.db.prepare('UPDATE scout_rituals SET sort_order = ? WHERE id = ?');
      ids.forEach((id, index) => {
        stmt.run(index, id);
      });
    });
    tx();
    return this.getState();
  }

  snoozeRitual(id: string, minutes = 15, now: Date = new Date()): P1State {
    const ritual = this.row<P1Ritual>('SELECT * FROM scout_rituals WHERE id = ?', id)[0];
    if (!ritual) throw new Error('Ritual not found.');
    const clampedMinutes = Math.max(1, Math.min(180, minutes));
    const snoozedUntil = new Date(now.getTime() + clampedMinutes * 60000).toISOString();
    this.db.prepare('UPDATE scout_rituals SET snoozed_until = ? WHERE id = ?').run(snoozedUntil, id);
    return this.getState();
  }

  skipRitual(id: string, _reason = '', now: Date = new Date()): P1State {
    const ritual = this.row<P1Ritual>('SELECT * FROM scout_rituals WHERE id = ?', id)[0];
    if (!ritual) throw new Error('Ritual not found.');
    const nowIso = now.toISOString();
    this.db.prepare('UPDATE scout_rituals SET last_skipped_at = ?, snoozed_until = NULL WHERE id = ?').run(nowIso, id);
    return this.getState();
  }

  completeRitual(id: string, note = '', completedAt: Date = new Date()): P1State {
    const ritual = this.row<P1Ritual>('SELECT * FROM scout_rituals WHERE id = ?', id)[0];
    if (!ritual) throw new Error('Ritual not found.');
    if (ritual.enabled !== 1) {
      throw new Error('Cannot complete a disabled ritual.');
    }

    const tz = this.getUserTimezone();
    const now = completedAt;
    const occurrenceDate = getZonedDateString(now, tz);

    const existing = this.db.prepare(
      'SELECT id FROM scout_ritual_completions WHERE ritual_id = ? AND occurrence_date = ?'
    ).get(id, occurrenceDate);
    if (existing) {
      throw new Error('Ritual already completed for today.');
    }

    const nowIso = now.toISOString();
    this.db.prepare(`
      INSERT INTO scout_ritual_completions (id, ritual_id, completed_at, occurrence_date, note)
      VALUES (?, ?, ?, ?, ?)
    `).run(randomUUID(), id, nowIso, occurrenceDate, note.trim().slice(0, 500));

    this.db.prepare('UPDATE scout_rituals SET last_completed_at = ?, snoozed_until = NULL WHERE id = ?')
      .run(nowIso, id);

    this.addJournal({
      kind: 'achievement',
      title: `Completed ${ritual.name}`,
      body: note.trim() || 'A daily ritual completed.',
      linkedRitualId: id
    });
    // Award relationship points idempotently using (ritual_complete, id:occurrenceDate)
    this.recordRelationshipAction('ritual_complete', `${id}:${occurrenceDate}`);
    this.evaluateRelationshipMilestones('ritual_complete');
    this.evaluateUnlocks('ritual_complete');
    return this.getState();
  }

  getDueRituals(now: Date = new Date()): P1Ritual[] {
    const profile = this.db.prepare('SELECT timezone, quiet_start_time, quiet_end_time FROM user_profile LIMIT 1').get() as {
      timezone?: string;
      quiet_start_time?: string;
      quiet_end_time?: string;
    } | undefined;
    const tz = profile?.timezone && isValidIanaTimezone(profile.timezone) ? profile.timezone : 'UTC';
    const quietStart = profile?.quiet_start_time || '22:00';
    const quietEnd = profile?.quiet_end_time || '08:00';

    if (isWithinQuietHours(now, quietStart, quietEnd, tz)) {
      return [];
    }

    const zoned = getZonedTimeParts(now, tz);
    const occurrenceDate = getZonedDateString(now, tz);
    const rituals = this.row<P1Ritual>('SELECT * FROM scout_rituals WHERE enabled = 1 ORDER BY sort_order ASC');
    const due: P1Ritual[] = [];

    for (const ritual of rituals) {
      const days: number[] = JSON.parse(ritual.days_of_week_json || '[]');
      if (days.length > 0 && !days.includes(zoned.weekday)) {
        continue;
      }
      if (ritual.snoozed_until && new Date(ritual.snoozed_until) > now) {
        continue;
      }
      if (ritual.last_skipped_at && getZonedDateString(new Date(ritual.last_skipped_at), tz) === occurrenceDate) {
        continue;
      }
      if (ritual.last_completed_at) {
        const lastCompDate = getZonedDateString(new Date(ritual.last_completed_at), tz);
        if (lastCompDate === occurrenceDate || new Date(ritual.last_completed_at).getTime() >= now.getTime()) {
          continue;
        }
      }
      const completed = this.db.prepare(
        'SELECT id FROM scout_ritual_completions WHERE ritual_id = ? AND occurrence_date = ?'
      ).get(ritual.id, occurrenceDate);
      if (completed) {
        continue;
      }
      let isCatchup = false;
      if (ritual.time_of_day) {
        const scheduledMinutes = parseClockToMinutes(ritual.time_of_day);
        if (zoned.minuteOfDay < scheduledMinutes) {
          continue;
        }
        // App-closed catchup: scheduled time was earlier today, ritual remains available gently
        if (zoned.minuteOfDay >= scheduledMinutes + 30) {
          isCatchup = true;
        }
      }
      due.push({
        ...ritual,
        is_catchup: isCatchup
      });
    }
    return due;
  }

  /**
   * Background dispatcher for due rituals with notification callback.
   */
  checkAndDispatchDueRituals(
    now: Date = new Date(),
    notifier?: (ritual: P1Ritual, occurrenceDate: string) => boolean
  ): { due: P1Ritual[]; notified: P1Ritual[] } {
    const due = this.getDueRituals(now);
    if (due.length === 0) return { due: [], notified: [] };

    const tz = this.getUserTimezone();
    const occurrenceDate = getZonedDateString(now, tz);
    const notified: P1Ritual[] = [];

    for (const ritual of due) {
      if (notifier) {
        const wasNotified = notifier(ritual, occurrenceDate);
        if (wasNotified) {
          notified.push(ritual);
        }
      }
    }

    return { due, notified };
  }

  /**
   * Returns available routine templates for optional ritual linkage.
   */
  getRoutineTemplates(): Array<{ id: string; name: string; description: string; steps: string[] }> {
    try {
      const rows = this.db.prepare('SELECT id, name, description, steps_json FROM routines ORDER BY is_built_in DESC, name ASC').all() as Array<{
        id: string;
        name: string;
        description: string;
        steps_json: string;
      }>;
      return rows.map(r => {
        let steps: string[] = [];
        try {
          const parsed = JSON.parse(r.steps_json);
          if (Array.isArray(parsed)) {
            steps = parsed.map((s: any) => s.title || s.name || String(s)).filter(Boolean);
          }
        } catch {}
        return {
          id: r.id,
          name: r.name,
          description: r.description,
          steps
        };
      });
    } catch {
      return [];
    }
  }

  getRitualHistory(limit = 50): P1RitualCompletion[] {
    return this.row<P1RitualCompletion>(`
      SELECT
        c.id,
        c.ritual_id,
        COALESCE(r.name, 'Custom Ritual') as ritual_name,
        COALESCE(r.ritual_type, 'custom') as ritual_type,
        c.completed_at,
        c.occurrence_date,
        c.note
      FROM scout_ritual_completions c
      LEFT JOIN scout_rituals r ON c.ritual_id = r.id
      ORDER BY c.completed_at DESC
      LIMIT ?
    `, Math.max(1, Math.min(100, limit)));
  }

  getUnlocks(): P1UnlockRecord[] {
    return this.row<P1UnlockRecord>('SELECT * FROM scout_unlocks ORDER BY unlocked_at DESC');
  }

  getBasecampLayout(): BasecampLayoutItem[] {
    const rows = this.row<{
      item_id: string;
      x: number;
      y: number;
      z: number;
      hidden: number;
      updated_at: string;
    }>('SELECT item_id, x, y, z, hidden, updated_at FROM basecamp_layout');

    const layoutMap = new Map(rows.map(r => [r.item_id, {
      itemId: r.item_id,
      x: r.x,
      y: r.y,
      z: r.z,
      hidden: Boolean(r.hidden),
      updatedAt: r.updated_at
    }]));

    const unlocks = this.getUnlocks();
    const unlockedCodes = new Set(unlocks.map(u => u.code));

    const result: BasecampLayoutItem[] = [];
    for (const def of AUTHORED_BASECAMP_ITEMS) {
      if (def.isDefault || unlockedCodes.has(def.code)) {
        const custom = layoutMap.get(def.code);
        if (custom) {
          result.push(custom);
        } else {
          result.push({
            itemId: def.code,
            x: def.defaultX ?? 50,
            y: def.defaultY ?? 50,
            z: def.defaultZ ?? 0,
            hidden: false
          });
        }
      }
    }
    return result;
  }

  saveBasecampLayout(items: BasecampLayoutItemInput[]): BasecampLayoutItem[] {
    const validated = basecampLayoutSaveSchema.parse(items);
    const now = new Date().toISOString();

    const upsert = this.db.prepare(`
      INSERT INTO basecamp_layout (item_id, x, y, z, hidden, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(item_id) DO UPDATE SET
        x = excluded.x,
        y = excluded.y,
        z = excluded.z,
        hidden = excluded.hidden,
        updated_at = excluded.updated_at
    `);

    const tx = this.db.transaction(() => {
      for (const item of validated) {
        const clampedX = Math.max(0, Math.min(100, item.x));
        const clampedY = Math.max(0, Math.min(100, item.y));
        const z = Math.max(0, Math.min(100, item.z ?? 0));
        const hidden = item.hidden ? 1 : 0;
        upsert.run(item.itemId, clampedX, clampedY, z, hidden, now);
      }
    });

    tx();
    return this.getBasecampLayout();
  }

  updateBasecampItemPosition(itemId: string, x: number, y: number, z = 0, hidden = false): BasecampLayoutItem {
    const clampedX = Math.max(0, Math.min(100, x));
    const clampedY = Math.max(0, Math.min(100, y));
    const clampedZ = Math.max(0, Math.min(100, z));
    const now = new Date().toISOString();

    this.db.prepare(`
      INSERT INTO basecamp_layout (item_id, x, y, z, hidden, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(item_id) DO UPDATE SET
        x = excluded.x,
        y = excluded.y,
        z = excluded.z,
        hidden = excluded.hidden,
        updated_at = excluded.updated_at
    `).run(itemId, clampedX, clampedY, clampedZ, hidden ? 1 : 0, now);

    return {
      itemId,
      x: clampedX,
      y: clampedY,
      z: clampedZ,
      hidden,
      updatedAt: now
    };
  }

  resetBasecampLayout(): BasecampLayoutItem[] {
    this.db.prepare('DELETE FROM basecamp_layout').run();
    return this.getBasecampLayout();
  }

  getBasecampState(): BasecampState {
    const prefs = Object.fromEntries(
      this.row<{ key: string; value: string }>('SELECT key,value FROM scout_preferences').map(x => [x.key, JSON.parse(x.value)])
    );

    const currentEnvironment = String(prefs.currentEnvironment || DEFAULT_BASECAMP_EQUIPMENT.environment);
    const currentAccessory = prefs.currentAccessory !== undefined ? (prefs.currentAccessory ? String(prefs.currentAccessory) : null) : DEFAULT_BASECAMP_EQUIPMENT.accessory;
    const currentDecoration = prefs.currentDecoration !== undefined ? (prefs.currentDecoration ? String(prefs.currentDecoration) : null) : DEFAULT_BASECAMP_EQUIPMENT.decoration;

    const unlocks = this.getUnlocks();
    const unlockMap = new Map(unlocks.map(u => [u.code, u]));

    const items: BasecampItem[] = AUTHORED_BASECAMP_ITEMS.map(def => {
      const unlockedRecord = unlockMap.get(def.code);
      const isUnlocked = Boolean(unlockedRecord || def.isDefault);
      let isEquipped = false;
      if (def.category === 'environment') {
        isEquipped = currentEnvironment === def.code;
      } else if (def.category === 'accessory') {
        isEquipped = currentAccessory === def.code;
      } else if (def.category === 'decoration') {
        isEquipped = currentDecoration === def.code;
      }

      return {
        code: def.code,
        category: def.category,
        title: def.title,
        description: def.description,
        locationName: def.locationName,
        icon: def.icon,
        layer: def.layer,
        defaultX: def.defaultX,
        defaultY: def.defaultY,
        defaultZ: def.defaultZ,
        unlockCondition: def.unlockConditionDescription,
        isUnlocked,
        isEquipped,
        unlockedAt: unlockedRecord?.unlocked_at || null,
        earnedReason: unlockedRecord?.earned_reason || (def.isDefault ? def.unlockConditionDescription : null)
      };
    });

    const locations: BasecampLocation[] = items
      .filter(i => i.category === 'environment')
      .map(i => ({
        id: i.code,
        title: i.title,
        subtitle: i.locationName,
        description: i.description,
        icon: i.icon,
        isUnlocked: i.isUnlocked,
        isCurrent: i.isEquipped,
        unlockedAt: i.unlockedAt,
        unlockCondition: i.unlockCondition
      }));

    const relationship = this.getRelationshipStatus();
    const currentPoints = relationship.points;
    const currentTier = relationship.tier;

    const adventurePath: AdventurePathCamp[] = ADVENTURE_PATH_CAMPS.map(c => ({
      level: c.level,
      id: c.id,
      name: c.name,
      subtitle: c.subtitle,
      description: c.description,
      icon: c.icon,
      minPoints: c.minPoints,
      isReached: currentPoints >= c.minPoints,
      isCurrent: currentTier === c.level,
      unlockedItems: [...c.unlockedItems]
    }));

    const layout = this.getBasecampLayout();

    return {
      currentEnvironment,
      currentAccessory,
      currentDecoration,
      items,
      locations,
      layout,
      adventurePath,
      unlockedCount: items.filter(i => i.isUnlocked).length,
      totalCount: items.length
    };
  }

  evaluateUnlocks(triggerEvent?: string): P1UnlockRecord[] {
    const counts: BasecampUserCounts = {
      focusSessions: (this.db.prepare("SELECT COUNT(*) n FROM focus_sessions WHERE status='completed'").get() as { n: number })?.n ?? 0,
      tasks: (this.db.prepare("SELECT COUNT(*) n FROM tasks WHERE status='completed'").get() as { n: number })?.n ?? 0,
      rituals: (this.db.prepare("SELECT COUNT(*) n FROM scout_ritual_completions").get() as { n: number })?.n ?? 0,
      morningRituals: (this.db.prepare("SELECT COUNT(*) n FROM scout_ritual_completions c JOIN scout_rituals r ON c.ritual_id = r.id WHERE r.ritual_type = 'morning'").get() as { n: number })?.n ?? 0,
      reflections: (this.db.prepare("SELECT COUNT(*) n FROM session_reflections").get() as { n: number })?.n ?? 0,
      recoveries: (this.db.prepare("SELECT COUNT(*) n FROM recovery_events WHERE outcome IN ('restarted','break')").get() as { n: number })?.n ?? 0,
      breaks: (this.db.prepare("SELECT COUNT(*) n FROM break_sessions WHERE status='completed'").get() as { n: number })?.n ?? 0,
      journalEntries: (this.db.prepare("SELECT COUNT(*) n FROM scout_journal WHERE kind != 'achievement'").get() as { n: number })?.n ?? 0,
      weeklyReviews: ((this.db.prepare("SELECT COUNT(*) n FROM weekly_reviews").get() as { n: number })?.n ?? 0) + ((this.db.prepare("SELECT COUNT(*) n FROM scout_journal WHERE kind = 'achievement' AND (linked_milestone_code = 'first_weekly_review' OR title LIKE '%Weekly%')").get() as { n: number })?.n ?? 0)
    };

    const existingCodes = new Set(this.row<{ code: string }>('SELECT code FROM scout_unlocks').map(r => r.code));
    const newlyUnlocked: P1UnlockRecord[] = [];

    const insertUnlock = this.db.prepare(`
      INSERT OR IGNORE INTO scout_unlocks (code, category, title, description, unlocked_at, earned_reason)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const tx = this.db.transaction(() => {
      for (const item of AUTHORED_BASECAMP_ITEMS) {
        if (existingCodes.has(item.code)) {
          continue;
        }

        if (item.condition(counts)) {
          const now = new Date().toISOString();
          const reason = item.unlockConditionDescription;
          const result = insertUnlock.run(
            item.code,
            item.category,
            item.title,
            item.description,
            now,
            reason
          );

          if (result.changes > 0) {
            existingCodes.add(item.code);
            newlyUnlocked.push({
              code: item.code,
              category: item.category,
              title: item.title,
              description: item.description,
              unlocked_at: now,
              earned_reason: reason
            });

            this.addJournal({
              kind: 'achievement',
              title: `Basecamp Unlocked: ${item.title}`,
              body: `${item.unlockConditionDescription}. ${item.description}`
            });

            const celebration: QueuedCelebration = {
              type: 'unlock',
              title: `Unlocked: ${item.title}!`,
              description: `${item.unlockConditionDescription}. Now ready in your Basecamp!`,
              itemCode: item.code,
              unlockedAt: now
            };

            this.db.prepare(`
              UPDATE relationship_state
              SET queued_celebration_json = ?, updated_at = ?
              WHERE id = 'current'
            `).run(JSON.stringify(celebration), now);
          }
        }
      }
    });

    tx();
    return newlyUnlocked;
  }

  equip(category: 'environment' | 'accessory' | 'decoration', code: string | null): P1State {
    if (code !== null) {
      const isUnlocked = this.db.prepare('SELECT 1 FROM scout_unlocks WHERE code = ?').get(code);
      if (!isUnlocked) {
        throw new Error(`Cannot equip '${code}': item is locked or unearned.`);
      }
      const item = AUTHORED_BASECAMP_ITEMS.find(i => i.code === code);
      if (!item || item.category !== category) {
        throw new Error(`Item '${code}' is not a valid ${category}.`);
      }
    }

    if (category === 'environment') {
      if (!code) {
        this.savePreference('currentEnvironment', DEFAULT_BASECAMP_EQUIPMENT.environment);
      } else {
        this.savePreference('currentEnvironment', code);
      }
    } else if (category === 'accessory') {
      this.savePreference('currentAccessory', code);
    } else if (category === 'decoration') {
      this.savePreference('currentDecoration', code);
    }

    return this.getState();
  }

  resetBasecamp(): P1State {
    this.savePreference('currentEnvironment', DEFAULT_BASECAMP_EQUIPMENT.environment);
    this.savePreference('currentAccessory', DEFAULT_BASECAMP_EQUIPMENT.accessory);
    this.savePreference('currentDecoration', DEFAULT_BASECAMP_EQUIPMENT.decoration);
    return this.getState();
  }

  unlock(code: string) {
    const item = AUTHORED_BASECAMP_ITEMS.find(i => i.code === code);
    if (!item) {
      throw new Error(`Unknown basecamp item: ${code}`);
    }

    const isUnlocked = this.db.prepare('SELECT 1 FROM scout_unlocks WHERE code = ?').get(code);
    if (!isUnlocked) {
      const counts: BasecampUserCounts = {
        focusSessions: (this.db.prepare("SELECT COUNT(*) n FROM focus_sessions WHERE status='completed'").get() as { n: number })?.n ?? 0,
        tasks: (this.db.prepare("SELECT COUNT(*) n FROM tasks WHERE status='completed'").get() as { n: number })?.n ?? 0,
        rituals: (this.db.prepare("SELECT COUNT(*) n FROM scout_ritual_completions").get() as { n: number })?.n ?? 0,
        morningRituals: (this.db.prepare("SELECT COUNT(*) n FROM scout_ritual_completions c JOIN scout_rituals r ON c.ritual_id = r.id WHERE r.ritual_type = 'morning'").get() as { n: number })?.n ?? 0,
        reflections: (this.db.prepare("SELECT COUNT(*) n FROM session_reflections").get() as { n: number })?.n ?? 0,
        recoveries: (this.db.prepare("SELECT COUNT(*) n FROM recovery_events WHERE outcome IN ('restarted','break')").get() as { n: number })?.n ?? 0,
        breaks: (this.db.prepare("SELECT COUNT(*) n FROM break_sessions WHERE status='completed'").get() as { n: number })?.n ?? 0,
        journalEntries: (this.db.prepare("SELECT COUNT(*) n FROM scout_journal WHERE kind != 'achievement'").get() as { n: number })?.n ?? 0,
        weeklyReviews: ((this.db.prepare("SELECT COUNT(*) n FROM weekly_reviews").get() as { n: number })?.n ?? 0) + ((this.db.prepare("SELECT COUNT(*) n FROM scout_journal WHERE kind = 'achievement' AND (linked_milestone_code = 'first_weekly_review' OR title LIKE '%Weekly%')").get() as { n: number })?.n ?? 0)
      };

      if (!item.isDefault && !item.condition(counts)) {
        throw new Error(`Cannot equip locked item: ${item.unlockConditionDescription}`);
      }

      this.db.prepare(`
        INSERT OR IGNORE INTO scout_unlocks (code, category, title, description, unlocked_at, earned_reason)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(item.code, item.category, item.title, item.description, new Date().toISOString(), item.unlockConditionDescription);
    }

    if (item.category === 'environment' || item.category === 'accessory' || item.category === 'decoration') {
      return this.equip(item.category, code);
    }

    return this.getState();
  }

  getWeeklyReview() {
    const res = this.getWeeklyReviewData();
    return {
      from: res.metrics.startIso,
      to: res.metrics.endIso,
      focusSessions: res.metrics.totalSessions,
      focusSeconds: res.metrics.accumulatedFocusSeconds,
      completedSessions: res.metrics.completedSessions,
      missionsCompleted: res.metrics.completedMissions,
      missionsTouched: res.metrics.plannedMissions,
      recoveryPrompts: res.metrics.recoveryPrompts,
      successfulReturns: res.metrics.successfulReturns,
      ritualsCompleted: res.metrics.ritualsCompleted
    };
  }

  getWeeklyReviewData(options?: WeeklyReviewOptions): { metrics: WeeklyReviewMetrics; suggestedUnfinishedTasks: UnfinishedTaskSuggestion[] } {
    let weekStart = options?.weekStart;
    if (!weekStart) {
      try {
        const pref = this.db.prepare("SELECT value FROM scout_preferences WHERE key = 'week_start'").get() as { value: string } | undefined;
        if (pref?.value) {
          const parsed = JSON.parse(pref.value);
          if (parsed === 'sunday' || parsed === 'monday' || parsed === 'trailing') {
            weekStart = parsed;
          }
        }
      } catch {
        // fallback
      }
    }
    return computeWeeklyReviewMetrics(this.db, { ...options, weekStart });
  }

  saveWeeklyReview(input: SaveWeeklyReviewInput): WeeklyReviewRecord {
    const validation = validateWeeklyReviewInput(input);
    if (!validation.valid) {
      throw new Error(`Invalid weekly review: ${validation.errors.join(' ')}`);
    }

    const { metrics } = computeWeeklyReviewMetrics(this.db, {
      date: input.toDate,
      timezone: input.timeZone,
      includeMoodEnergy: input.includeMoodEnergy,
      includeHighlights: input.includeHighlights
    });

    const id = input.id ?? randomUUID();
    const now = new Date().toISOString();
    const priorities = Array.isArray(input.priorities) ? input.priorities.map(p => p.trim()).filter(Boolean) : [];
    const carriedTasks = Array.isArray(input.carriedTasks) ? input.carriedTasks : [];
    const priorityMissions = Array.isArray(input.priorityMissions) ? input.priorityMissions : [];

    const tx = this.db.transaction(() => {
      // 1. Process priority missions (direct pre-allocation bridge into tasks & daily_plan_items)
      for (const pm of priorityMissions) {
        const title = pm.title.trim();
        if (!title) continue;
        if (!priorities.includes(title)) {
          priorities.push(title);
        }

        let taskId = pm.taskId;
        if (taskId) {
          const existing = this.db.prepare('SELECT id FROM tasks WHERE id = ?').get(taskId);
          if (!existing) taskId = undefined;
        }

        if (!taskId) {
          taskId = randomUUID();
          this.db.prepare(`
            INSERT INTO tasks (id, title, priority, status, due_at, created_at, updated_at)
            VALUES (?, ?, ?, 'todo', ?, ?, ?)
          `).run(taskId, title, pm.priority || 'medium', pm.targetDate || null, now, now);

          this.db.prepare(`
            INSERT INTO task_history (id, task_id, change_type, old_value, new_value, description, created_at)
            VALUES (?, ?, 'created', null, 'todo', 'Created from weekly review priority', ?)
          `).run(randomUUID(), taskId, now);
        } else if (pm.targetDate) {
          this.db.prepare('UPDATE tasks SET due_at = ?, updated_at = ? WHERE id = ?').run(pm.targetDate, now, taskId);
        }

        if (pm.targetDate) {
          this.db.prepare(`
            INSERT OR IGNORE INTO daily_plan_items (task_id, date, kind, sort_order, created_at)
            VALUES (?, ?, 'task', 0, ?)
          `).run(taskId, pm.targetDate, now);
        }
      }

      // 2. Process explicitly carried tasks
      const carriedDetails: Array<{ taskId: string; title: string; newDueDate?: string | null; addToDailyPlanDate?: string | null }> = [];
      for (const item of carriedTasks) {
        const task = this.db.prepare('SELECT id, title, due_at FROM tasks WHERE id = ?').get(item.taskId) as { id: string; title: string; due_at: string | null } | undefined;
        if (task) {
          if (item.newDueDate) {
            this.db.prepare('UPDATE tasks SET due_at = ?, updated_at = ? WHERE id = ?').run(item.newDueDate, now, task.id);
            this.db.prepare(`
              INSERT INTO task_history (id, task_id, change_type, old_value, new_value, description, created_at)
              VALUES (?, ?, 'due_date', ?, ?, 'Rescheduled from weekly review', ?)
            `).run(randomUUID(), task.id, task.due_at, item.newDueDate, now);
          }
          if (item.addToDailyPlanDate) {
            this.db.prepare(`
              INSERT OR IGNORE INTO daily_plan_items (task_id, date, kind, sort_order, created_at)
              VALUES (?, ?, 'task', 0, ?)
            `).run(task.id, item.addToDailyPlanDate, now);
          }
          carriedDetails.push({
            taskId: task.id,
            title: task.title,
            newDueDate: item.newDueDate ?? null,
            addToDailyPlanDate: item.addToDailyPlanDate ?? null
          });
        }
      }

      // 3. Insert or replace weekly review record
      const wins = Array.isArray(input.wins) ? input.wins.map(w => w.trim()).filter(Boolean) : [];
      const obstacles = Array.isArray(input.obstacles) ? input.obstacles.map(o => o.trim()).filter(Boolean) : [];
      const oneChange = input.oneChange?.trim() || '';

      this.db.prepare(`
        INSERT INTO weekly_reviews (
          id, from_date, to_date, timezone, summary_json, reflection_notes,
          priorities_json, carried_tasks_json, wins_json, obstacles_json, one_change,
          include_mood_energy, include_highlights, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          reflection_notes = excluded.reflection_notes,
          priorities_json = excluded.priorities_json,
          carried_tasks_json = excluded.carried_tasks_json,
          wins_json = excluded.wins_json,
          obstacles_json = excluded.obstacles_json,
          one_change = excluded.one_change,
          include_mood_energy = excluded.include_mood_energy,
          include_highlights = excluded.include_highlights,
          updated_at = excluded.updated_at
      `).run(
        id,
        metrics.fromDate,
        metrics.toDate,
        metrics.timeZone,
        JSON.stringify(metrics),
        input.reflectionNotes?.trim() ?? '',
        JSON.stringify(priorities),
        JSON.stringify(carriedDetails),
        JSON.stringify(wins),
        JSON.stringify(obstacles),
        oneChange,
        input.includeMoodEnergy ? 1 : 0,
        input.includeHighlights !== false ? 1 : 0,
        now,
        now
      );

      // 4. Memory proposal flow (P1.2 integration)
      if (input.proposeMemory && input.proposeMemory.title && input.proposeMemory.title.trim()) {
        this.proposeMemory({
          title: input.proposeMemory.title.trim(),
          body: input.proposeMemory.body?.trim(),
          memoryType: input.proposeMemory.memoryType || 'win',
          sourceEvent: input.proposeMemory.sourceEvent || 'weekly_review'
        });
      }

      // 5. Record reflection in journal
      if (input.createJournalEntry !== false) {
        this.addJournal({
          kind: 'reflection',
          title: `Weekly Review: ${metrics.fromDate} to ${metrics.toDate}`,
          body: input.reflectionNotes?.trim()
            ? input.reflectionNotes.trim()
            : `Completed 7-day reflection. Priorities: ${priorities.join(', ') || 'Steady focus'}.`,
          linkedMilestoneCode: 'first_weekly_review'
        });
      }
    });

    tx();

    // 6. Evaluate milestone progression & Basecamp rewards
    this.evaluateRelationshipMilestones('weekly_review_complete');
    this.evaluateUnlocks('weekly_review_complete');

    const saved = this.getWeeklyReviewRecord(id);
    if (!saved) throw new Error('Failed to retrieve saved weekly review.');
    return saved;
  }

  getWeeklyReviewRecord(id: string): WeeklyReviewRecord | null {
    const row = this.db.prepare('SELECT * FROM weekly_reviews WHERE id = ?').get(id) as {
      id: string;
      from_date: string;
      to_date: string;
      timezone: string;
      summary_json: string;
      reflection_notes: string;
      priorities_json: string;
      carried_tasks_json: string;
      wins_json?: string | null;
      obstacles_json?: string | null;
      one_change?: string | null;
      include_mood_energy: number;
      include_highlights: number;
      created_at: string;
      updated_at: string | null;
    } | undefined;

    if (!row) return null;

    let summary: WeeklyReviewMetrics;
    try {
      summary = JSON.parse(row.summary_json);
    } catch {
      summary = computeWeeklyReviewMetrics(this.db, { date: row.to_date, timezone: row.timezone }).metrics;
    }

    let priorities: string[] = [];
    try { priorities = JSON.parse(row.priorities_json); } catch { /* fallback */ }

    let carriedTasks: WeeklyReviewRecord['carriedTasks'] = [];
    try { carriedTasks = JSON.parse(row.carried_tasks_json); } catch { /* fallback */ }

    let wins: string[] = [];
    try { if (row.wins_json) wins = JSON.parse(row.wins_json); } catch {}

    let obstacles: string[] = [];
    try { if (row.obstacles_json) obstacles = JSON.parse(row.obstacles_json); } catch {}

    return {
      id: row.id,
      fromDate: row.from_date,
      toDate: row.to_date,
      timeZone: row.timezone,
      summary,
      reflectionNotes: row.reflection_notes,
      wins,
      obstacles,
      oneChange: row.one_change || undefined,
      priorities,
      carriedTasks,
      includeMoodEnergy: row.include_mood_energy === 1,
      includeHighlights: row.include_highlights === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  listWeeklyReviews(): WeeklyReviewRecord[] {
    const rows = this.db.prepare('SELECT * FROM weekly_reviews ORDER BY created_at DESC LIMIT 50').all() as Array<{
      id: string;
      from_date: string;
      to_date: string;
      timezone: string;
      summary_json: string;
      reflection_notes: string;
      priorities_json: string;
      carried_tasks_json: string;
      wins_json?: string | null;
      obstacles_json?: string | null;
      one_change?: string | null;
      include_mood_energy: number;
      include_highlights: number;
      created_at: string;
      updated_at: string | null;
    }>;

    return rows.map(row => {
      let summary: WeeklyReviewMetrics;
      try {
        summary = JSON.parse(row.summary_json);
      } catch {
        summary = computeWeeklyReviewMetrics(this.db, { date: row.to_date, timezone: row.timezone }).metrics;
      }
      let priorities: string[] = [];
      try { priorities = JSON.parse(row.priorities_json); } catch { /* fallback */ }
      let carriedTasks: WeeklyReviewRecord['carriedTasks'] = [];
      try { carriedTasks = JSON.parse(row.carried_tasks_json); } catch { /* fallback */ }
      let wins: string[] = [];
      try { if (row.wins_json) wins = JSON.parse(row.wins_json); } catch {}
      let obstacles: string[] = [];
      try { if (row.obstacles_json) obstacles = JSON.parse(row.obstacles_json); } catch {}

      return {
        id: row.id,
        fromDate: row.from_date,
        toDate: row.to_date,
        timeZone: row.timezone,
        summary,
        reflectionNotes: row.reflection_notes,
        wins,
        obstacles,
        oneChange: row.one_change || undefined,
        priorities,
        carriedTasks,
        includeMoodEnergy: row.include_mood_energy === 1,
        includeHighlights: row.include_highlights === 1,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      };
    });
  }

  updateWeeklyReview(input: UpdateWeeklyReviewInput): WeeklyReviewRecord {
    const existing = this.getWeeklyReviewRecord(input.id);
    if (!existing) {
      throw new Error(`Weekly review not found: ${input.id}`);
    }

    const validation = validateWeeklyReviewInput(input);
    if (!validation.valid) {
      throw new Error(`Invalid weekly review: ${validation.errors.join(' ')}`);
    }

    const now = new Date().toISOString();
    const priorities = input.priorities !== undefined
      ? input.priorities.map(p => p.trim()).filter(Boolean)
      : existing.priorities;
    const reflectionNotes = input.reflectionNotes !== undefined
      ? input.reflectionNotes.trim()
      : existing.reflectionNotes;
    const wins = input.wins !== undefined
      ? input.wins.map(w => w.trim()).filter(Boolean)
      : (existing.wins || []);
    const obstacles = input.obstacles !== undefined
      ? input.obstacles.map(o => o.trim()).filter(Boolean)
      : (existing.obstacles || []);
    const oneChange = input.oneChange !== undefined
      ? input.oneChange.trim()
      : (existing.oneChange || '');
    const includeMoodEnergy = input.includeMoodEnergy !== undefined
      ? (input.includeMoodEnergy ? 1 : 0)
      : (existing.includeMoodEnergy ? 1 : 0);
    const includeHighlights = input.includeHighlights !== undefined
      ? (input.includeHighlights ? 1 : 0)
      : (existing.includeHighlights ? 1 : 0);

    let carriedDetails = existing.carriedTasks;
    if (input.carriedTasks !== undefined) {
      carriedDetails = [];
      for (const item of input.carriedTasks) {
        const task = this.db.prepare('SELECT id, title, due_at FROM tasks WHERE id = ?').get(item.taskId) as { id: string; title: string; due_at: string | null } | undefined;
        if (task) {
          if (item.newDueDate) {
            this.db.prepare('UPDATE tasks SET due_at = ?, updated_at = ? WHERE id = ?').run(item.newDueDate, now, task.id);
            this.db.prepare(`
              INSERT INTO task_history (id, task_id, change_type, old_value, new_value, description, created_at)
              VALUES (?, ?, 'due_date', ?, ?, 'Rescheduled from weekly review update', ?)
            `).run(randomUUID(), task.id, task.due_at, item.newDueDate, now);
          }
          if (item.addToDailyPlanDate) {
            this.db.prepare(`
              INSERT OR IGNORE INTO daily_plan_items (task_id, date, kind, sort_order, created_at)
              VALUES (?, ?, 'task', 0, ?)
            `).run(task.id, item.addToDailyPlanDate, now);
          }
          carriedDetails.push({
            taskId: task.id,
            title: task.title,
            newDueDate: item.newDueDate ?? null,
            addToDailyPlanDate: item.addToDailyPlanDate ?? null
          });
        }
      }
    }

    this.db.prepare(`
      UPDATE weekly_reviews
      SET reflection_notes = ?,
          priorities_json = ?,
          carried_tasks_json = ?,
          wins_json = ?,
          obstacles_json = ?,
          one_change = ?,
          include_mood_energy = ?,
          include_highlights = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      reflectionNotes,
      JSON.stringify(priorities),
      JSON.stringify(carriedDetails),
      JSON.stringify(wins),
      JSON.stringify(obstacles),
      oneChange,
      includeMoodEnergy,
      includeHighlights,
      now,
      input.id
    );

    const updated = this.getWeeklyReviewRecord(input.id);
    if (!updated) throw new Error('Failed to retrieve updated review.');
    return updated;
  }

  deleteWeeklyReview(id: string): void {
    this.db.prepare('DELETE FROM weekly_reviews WHERE id = ?').run(id);
  }

  exportWeeklyReviewMarkdown(id: string): string {
    const review = this.getWeeklyReviewRecord(id);
    if (!review) throw new Error(`Weekly review not found: ${id}`);
    return exportWeeklyReviewMarkdown(review);
  }

  // --- P1.8 Profile and Adaptation Centre ---

  getAdaptationCentre(): AdaptationCentreData {
    const preferences = this.getState().preferences;
    const adaptationEnabled = preferences.adaptation_enabled !== false && preferences.adaptation_enabled !== 'false';

    let hiddenInsightIds: string[] = [];
    try {
      if (typeof preferences.adaptation_hidden_insights === 'string') {
        hiddenInsightIds = JSON.parse(preferences.adaptation_hidden_insights);
      } else if (Array.isArray(preferences.adaptation_hidden_insights)) {
        hiddenInsightIds = preferences.adaptation_hidden_insights as string[];
      }
    } catch {
      hiddenInsightIds = [];
    }

    let disabledInsightTypes: string[] = [];
    try {
      if (typeof preferences.adaptation_disabled_types === 'string') {
        disabledInsightTypes = JSON.parse(preferences.adaptation_disabled_types);
      } else if (Array.isArray(preferences.adaptation_disabled_types)) {
        disabledInsightTypes = preferences.adaptation_disabled_types as string[];
      }
    } catch {
      disabledInsightTypes = [];
    }

    const entered = computeEnteredData(this.db);
    const measured = computeMeasuredMetrics(this.db, entered.workSchedule.timezone);
    const { insights, suggestions } = computeDerivedInsights(measured, entered, {
      hiddenInsights: hiddenInsightIds,
      disabledTypes: disabledInsightTypes,
      adaptationEnabled
    });

    const historyRows = this.db.prepare(`
      SELECT id, suggestion_id as suggestionId, setting, old_value as oldValue, new_value as newValue, applied_at as appliedAt, reverted_at as revertedAt
      FROM adaptation_history
      ORDER BY applied_at DESC
    `).all() as AdaptationHistoryEntry[];

    return {
      entered,
      measured,
      insights,
      suggestions,
      adaptationEnabled,
      hiddenInsightIds,
      disabledInsightTypes,
      history: historyRows
    };
  }

  hideInsight(insightId: string): AdaptationCentreData {
    const centre = this.getAdaptationCentre();
    const current = new Set(centre.hiddenInsightIds);
    current.add(insightId);
    this.savePreference('adaptation_hidden_insights', JSON.stringify(Array.from(current)));
    return this.getAdaptationCentre();
  }

  restoreInsight(insightId: string): AdaptationCentreData {
    const centre = this.getAdaptationCentre();
    const current = new Set(centre.hiddenInsightIds);
    current.delete(insightId);
    this.savePreference('adaptation_hidden_insights', JSON.stringify(Array.from(current)));
    return this.getAdaptationCentre();
  }

  restoreAllHiddenInsights(): AdaptationCentreData {
    this.savePreference('adaptation_hidden_insights', '[]');
    return this.getAdaptationCentre();
  }

  disableInsightType(type: string): AdaptationCentreData {
    const centre = this.getAdaptationCentre();
    const current = new Set(centre.disabledInsightTypes);
    current.add(type);
    this.savePreference('adaptation_disabled_types', JSON.stringify(Array.from(current)));
    return this.getAdaptationCentre();
  }

  enableInsightType(type: string): AdaptationCentreData {
    const centre = this.getAdaptationCentre();
    const current = new Set(centre.disabledInsightTypes);
    current.delete(type);
    this.savePreference('adaptation_disabled_types', JSON.stringify(Array.from(current)));
    return this.getAdaptationCentre();
  }

  setAdaptationEnabled(enabled: boolean): AdaptationCentreData {
    this.savePreference('adaptation_enabled', Boolean(enabled));
    return this.getAdaptationCentre();
  }

  acceptSuggestion(suggestionId: string): AdaptationCentreData {
    const centre = this.getAdaptationCentre();
    if (!centre.adaptationEnabled) {
      throw new Error('Adaptation suggestions are currently turned off.');
    }
    const suggestion = centre.suggestions.find(s => s.id === suggestionId);
    if (!suggestion) {
      throw new Error(`Adaptation suggestion not found: ${suggestionId}`);
    }

    const columnMap: Record<string, string> = {
      defaultFocusMinutes: 'default_focus_minutes',
      defaultBreakMinutes: 'default_break_minutes',
      preferredRhythm: 'preferred_rhythm',
      communicationStyle: 'communication_style'
    };

    const dbColumn = columnMap[suggestion.targetSetting];
    if (!dbColumn) {
      throw new Error(`Unsupported target setting: ${suggestion.targetSetting}`);
    }

    const now = new Date().toISOString();
    const historyId = randomUUID();

    // 1. Update user_profile
    this.db.prepare(`UPDATE user_profile SET ${dbColumn} = ?, updated_at = ?`).run(suggestion.suggestedValue, now);

    // 2. Log in adaptation_history
    this.db.prepare(`
      INSERT INTO adaptation_history (id, suggestion_id, setting, old_value, new_value, applied_at, reverted_at)
      VALUES (?, ?, ?, ?, ?, ?, NULL)
    `).run(
      historyId,
      suggestion.id,
      suggestion.targetSetting,
      String(suggestion.currentValue),
      String(suggestion.suggestedValue),
      now
    );

    return this.getAdaptationCentre();
  }

  revertSuggestion(historyId: string): AdaptationCentreData {
    const row = this.db.prepare(
      'SELECT * FROM adaptation_history WHERE id = ?'
    ).get(historyId) as { id: string; setting: string; old_value: string; reverted_at: string | null } | undefined;

    if (!row) {
      throw new Error(`Adaptation history entry not found: ${historyId}`);
    }
    if (row.reverted_at) {
      throw new Error('This adaptation change was already reverted.');
    }

    const columnMap: Record<string, string> = {
      defaultFocusMinutes: 'default_focus_minutes',
      defaultBreakMinutes: 'default_break_minutes',
      preferredRhythm: 'preferred_rhythm',
      communicationStyle: 'communication_style'
    };

    const dbColumn = columnMap[row.setting];
    if (!dbColumn) {
      throw new Error(`Unsupported target setting: ${row.setting}`);
    }

    const now = new Date().toISOString();
    const restoredValue = isNaN(Number(row.old_value)) ? row.old_value : Number(row.old_value);

    // 1. Restore previous value in user_profile
    this.db.prepare(`UPDATE user_profile SET ${dbColumn} = ?, updated_at = ?`).run(restoredValue, now);

    // 2. Mark reverted in adaptation_history
    this.db.prepare('UPDATE adaptation_history SET reverted_at = ? WHERE id = ?').run(now, historyId);

    return this.getAdaptationCentre();
  }
}
