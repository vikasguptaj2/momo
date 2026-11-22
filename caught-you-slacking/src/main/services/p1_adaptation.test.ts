import { afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import {
  computeEnteredData,
  computeMeasuredMetrics,
  computeDerivedInsights,
  MIN_SAMPLES_TIMING,
  MIN_SAMPLES_DURATION,
  MIN_SAMPLES_BREAKS,
  MIN_SAMPLES_WORKSPACE
} from '../engines/adaptation_engine.js';
import type { UserProfile } from '../../shared/types.js';

describe('P1.8 — Profile and Adaptation Centre Service & Engine', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const p1 = new P1Service(storage.raw);
    return { storage, db: storage.raw, p1 };
  }

  describe('1. Entered Data Aggregation', () => {
    it('aggregates explicit profile configurations accurately', () => {
      const { p1, db } = createHarness();

      db.prepare(`
        UPDATE user_profile SET
          preferred_name = 'Alex Hunter',
          user_type = 'student',
          current_goal = 'Defend thesis',
          short_term_objective = 'Draft literature review',
          working_days_json = '[1,2,3,4]',
          work_start_time = '08:30',
          work_end_time = '17:30',
          quiet_start_time = '21:00',
          quiet_end_time = '07:00',
          timezone = 'America/New_York',
          communication_style = 'direct',
          interaction_frequency = 'low',
          default_focus_minutes = 50,
          default_break_minutes = 10,
          preferred_rhythm = 'ultradian'
        WHERE id = 'local'
      `).run();

      // Add 2 approved memories and 1 ritual
      p1.addJournal({
        kind: 'memory',
        title: 'Morning Routine',
        body: 'Pre-focus walk outside',
        isApprovedMemory: true
      });
      p1.addJournal({
        kind: 'memory',
        title: 'Project Setup',
        body: 'Repository initialized',
        isApprovedMemory: true
      });
      p1.saveRitual({
        name: 'Morning Setup',
        ritualType: 'morning',
        steps: ['Stretch', 'Review plan'],
        timeOfDay: '08:30'
      });

      const centre = p1.getAdaptationCentre();
      expect(centre.entered.preferredName).toBe('Alex Hunter');
      expect(centre.entered.userType).toBe('student');
      expect(centre.entered.currentGoal).toBe('Defend thesis');
      expect(centre.entered.shortTermObjective).toBe('Draft literature review');
      expect(centre.entered.workSchedule.start).toBe('08:30');
      expect(centre.entered.workSchedule.end).toBe('17:30');
      expect(centre.entered.workSchedule.timezone).toBe('America/New_York');
      expect(centre.entered.workSchedule.workingDays).toEqual([1, 2, 3, 4]);
      expect(centre.entered.quietHours.start).toBe('21:00');
      expect(centre.entered.quietHours.end).toBe('07:00');
      expect(centre.entered.communicationStyle).toBe('direct');
      expect(centre.entered.interactionFrequency).toBe('low');
      expect(centre.entered.defaultFocusMinutes).toBe(50);
      expect(centre.entered.defaultBreakMinutes).toBe(10);
      expect(centre.entered.preferredRhythm).toBe('ultradian');
      expect(centre.entered.approvedMemoriesCount).toBe(2);
      expect(centre.entered.configuredRitualsCount).toBe(5);
    });
  });

  describe('2. Measured Metrics Calculation', () => {
    it('computes arithmetic mean, median, morning vs afternoon counts, and break stats', () => {
      const { p1, db } = createHarness();

      db.prepare("UPDATE user_profile SET timezone = 'UTC' WHERE id = 'local'").run();

      // Seed 12 completed sessions: 8 morning (09:00 UTC), 4 afternoon (14:00 UTC)
      // Durations: 8 of 25m (1500s), 4 of 45m (2700s)
      const insertSession = db.prepare(`
        INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, accumulated_seconds, status)
        VALUES (?, ?, ?, ?, ?, 'completed')
      `);

      for (let i = 0; i < 8; i++) {
        insertSession.run(randomUUID(), `Morning Task ${i}`, `2026-11-20T09:00:00.000Z`, 25, 1500);
      }
      for (let i = 0; i < 4; i++) {
        insertSession.run(randomUUID(), `Afternoon Task ${i}`, `2026-11-20T14:00:00.000Z`, 45, 2700);
      }

      // Seed break sessions: 7 completed 5m breaks (300s), 3 cancelled breaks (60s)
      const insertBreak = db.prepare(`
        INSERT INTO break_sessions (id, planned_minutes, started_at, accumulated_seconds, status)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (let i = 0; i < 7; i++) {
        insertBreak.run(randomUUID(), 5, '2026-11-20T10:00:00.000Z', 300, 'completed');
      }
      for (let i = 0; i < 3; i++) {
        insertBreak.run(randomUUID(), 5, '2026-11-20T11:00:00.000Z', 60, 'abandoned');
      }

      // Seed workspace runs: 6 runs for "Deep Dev"
      const insertWs = db.prepare(`
        INSERT INTO workspace_runs (id, preset_name, task_title, focus_minutes, status, launch_results_json, started_at)
        VALUES (?, ?, ?, ?, 'active', '[]', '2026-11-20T09:00:00.000Z')
      `);
      for (let i = 0; i < 6; i++) {
        insertWs.run(randomUUID(), 'Deep Dev', 'Coding', 25);
      }

      const centre = p1.getAdaptationCentre();
      expect(centre.measured.totalSessions).toBe(12);
      expect(centre.measured.completedSessions).toBe(12);
      expect(centre.measured.morningCompletedSessions).toBe(8);
      expect(centre.measured.afternoonCompletedSessions).toBe(4);
      // (8 * 25 + 4 * 45) / 12 = (200 + 180) / 12 = 380 / 12 = 31.67 -> 32
      expect(centre.measured.averageFocusMinutes).toBe(32);
      // Median in sorted array: [25, 25, 25, 25, 25, 25, 25, 25, 45, 45, 45, 45] -> 25
      expect(centre.measured.medianFocusMinutes).toBe(25);
      expect(centre.measured.totalBreaks).toBe(10);
      expect(centre.measured.completedBreaks).toBe(7);
      expect(centre.measured.breakCompletionRate).toBe(70);
      expect(centre.measured.averageBreakMinutes).toBe(5);
      expect(centre.measured.topWorkspace).toEqual({ name: 'Deep Dev', runs: 6 });
    });
  });

  describe('3. Deterministic Rules & Minimum Sample Sizes', () => {
    it('timing peak rule enforces minimum sample size of 10 completed sessions', () => {
      const { db } = createHarness();
      const entered = computeEnteredData(db);

      // Sub-threshold: 9 morning sessions (< MIN_SAMPLES_TIMING = 10)
      const measuredUnder = {
        totalSessions: 9,
        completedSessions: 9,
        averageFocusMinutes: 25,
        medianFocusMinutes: 25,
        morningCompletedSessions: 9,
        afternoonCompletedSessions: 0,
        totalBreaks: 0,
        completedBreaks: 0,
        breakCompletionRate: 0,
        averageBreakMinutes: 0,
        topWorkspace: null,
        topProductiveApp: null,
        missionsPlanned: 0,
        missionsCompleted: 0
      };

      const resultUnder = computeDerivedInsights(measuredUnder, entered, {
        hiddenInsights: [],
        disabledTypes: [],
        adaptationEnabled: true
      });
      expect(resultUnder.insights.some(i => i.id === 'timing-peak')).toBe(false);

      // Qualified: 10 completed sessions with 8 morning (80% >= 65%)
      const measuredQualified = {
        ...measuredUnder,
        totalSessions: 10,
        completedSessions: 10,
        morningCompletedSessions: 8,
        afternoonCompletedSessions: 2
      };

      const resultQualified = computeDerivedInsights(measuredQualified, entered, {
        hiddenInsights: [],
        disabledTypes: [],
        adaptationEnabled: true
      });
      const timingInsight = resultQualified.insights.find(i => i.id === 'timing-peak');
      expect(timingInsight).toBeDefined();
      expect(timingInsight?.title).toBe('Morning Momentum');
      expect(timingInsight?.evidence.sampleSize).toBe(10);
      expect(timingInsight?.evidence.threshold).toBe('≥65% before 12:00 PM');
      expect(timingInsight?.whyAmISeeingThis).toContain('65% morning peak threshold');
    });

    it('timing peak identifies Afternoon Deep Flow when afternoon sessions reach ≥65%', () => {
      const { db } = createHarness();
      const entered = computeEnteredData(db);

      const measured = {
        totalSessions: 12,
        completedSessions: 12,
        averageFocusMinutes: 30,
        medianFocusMinutes: 30,
        morningCompletedSessions: 2,
        afternoonCompletedSessions: 10, // 10/12 = 83.3% >= 65%
        totalBreaks: 0,
        completedBreaks: 0,
        breakCompletionRate: 0,
        averageBreakMinutes: 0,
        topWorkspace: null,
        topProductiveApp: null,
        missionsPlanned: 0,
        missionsCompleted: 0
      };

      const result = computeDerivedInsights(measured, entered, {
        hiddenInsights: [],
        disabledTypes: [],
        adaptationEnabled: true
      });
      const timingInsight = result.insights.find(i => i.id === 'timing-peak');
      expect(timingInsight?.title).toBe('Afternoon Deep Flow');
      expect(timingInsight?.summary).toContain('afternoon');
    });

    it('duration sweetspot requires ≥8 sessions and |avg - default| ≥ 10m to trigger suggestion', () => {
      const { db } = createHarness();
      const entered = computeEnteredData(db); // default is 25m

      // Sub-threshold: 7 sessions (< MIN_SAMPLES_DURATION = 8) with average 45m
      const measuredUnder = {
        totalSessions: 7,
        completedSessions: 7,
        averageFocusMinutes: 45,
        medianFocusMinutes: 45,
        morningCompletedSessions: 4,
        afternoonCompletedSessions: 3,
        totalBreaks: 0,
        completedBreaks: 0,
        breakCompletionRate: 0,
        averageBreakMinutes: 0,
        topWorkspace: null,
        topProductiveApp: null,
        missionsPlanned: 0,
        missionsCompleted: 0
      };

      const resultUnder = computeDerivedInsights(measuredUnder, entered, {
        hiddenInsights: [],
        disabledTypes: [],
        adaptationEnabled: true
      });
      expect(resultUnder.insights.some(i => i.id === 'focus-duration-sweetspot')).toBe(false);

      // Qualified: 8 sessions with average 42m (diff 17m >= 10m from default 25m)
      const measuredQualified = {
        ...measuredUnder,
        totalSessions: 8,
        completedSessions: 8,
        averageFocusMinutes: 42,
        medianFocusMinutes: 40
      };

      const resultQualified = computeDerivedInsights(measuredQualified, entered, {
        hiddenInsights: [],
        disabledTypes: [],
        adaptationEnabled: true
      });

      const insight = resultQualified.insights.find(i => i.id === 'focus-duration-sweetspot');
      expect(insight).toBeDefined();
      expect(insight?.hasSuggestion).toBe(true);
      expect(insight?.suggestion).toBeDefined();
      // 42 rounded to nearest 5 is 40
      expect(insight?.suggestion?.suggestedValue).toBe(40);
      expect(insight?.suggestion?.targetSetting).toBe('defaultFocusMinutes');
      expect(resultQualified.suggestions.length).toBe(1);
    });

    it('break completion rhythm identifies steady rest vs suggests shorter pause', () => {
      const { db } = createHarness();
      const entered = computeEnteredData(db); // defaultBreakMinutes: 5

      // Sub-threshold (< MIN_SAMPLES_BREAKS = 8)
      const measuredUnder = {
        totalSessions: 0,
        completedSessions: 0,
        averageFocusMinutes: 0,
        medianFocusMinutes: 0,
        morningCompletedSessions: 0,
        afternoonCompletedSessions: 0,
        totalBreaks: 7,
        completedBreaks: 7,
        breakCompletionRate: 100,
        averageBreakMinutes: 5,
        topWorkspace: null,
        topProductiveApp: null,
        missionsPlanned: 0,
        missionsCompleted: 0
      };
      expect(computeDerivedInsights(measuredUnder, entered, { hiddenInsights: [], disabledTypes: [], adaptationEnabled: true }).insights).toHaveLength(0);

      // High completion (≥80%) -> Steady Rest Boundaries
      const measuredHigh = { ...measuredUnder, totalBreaks: 10, completedBreaks: 9, breakCompletionRate: 90 };
      const resHigh = computeDerivedInsights(measuredHigh, entered, { hiddenInsights: [], disabledTypes: [], adaptationEnabled: true });
      const steadyInsight = resHigh.insights.find(i => i.id === 'break-completion-rhythm');
      expect(steadyInsight?.title).toBe('Steady Rest Boundaries');
      expect(resHigh.suggestions).toHaveLength(0);

      // Low completion (<50%) with default break 15m (> 5m) -> Suggests 5m pause
      const entered15 = { ...entered, defaultBreakMinutes: 15 };
      const measuredLow = { ...measuredUnder, totalBreaks: 10, completedBreaks: 3, breakCompletionRate: 30 };
      const resLow = computeDerivedInsights(measuredLow, entered15, { hiddenInsights: [], disabledTypes: [], adaptationEnabled: true });
      const paceInsight = resLow.insights.find(i => i.id === 'break-completion-rhythm');
      expect(paceInsight?.title).toBe('Gentle Break Pace Opportunity');
      expect(paceInsight?.hasSuggestion).toBe(true);
      expect(paceInsight?.suggestion?.suggestedValue).toBe(5);
      expect(resLow.suggestions).toHaveLength(1);
    });

    it('workspace affinity requires ≥5 launches of top workspace', () => {
      const { db } = createHarness();
      const entered = computeEnteredData(db);

      const baseMeasured = {
        totalSessions: 0,
        completedSessions: 0,
        averageFocusMinutes: 0,
        medianFocusMinutes: 0,
        morningCompletedSessions: 0,
        afternoonCompletedSessions: 0,
        totalBreaks: 0,
        completedBreaks: 0,
        breakCompletionRate: 0,
        averageBreakMinutes: 0,
        topWorkspace: { name: 'Writing Sanctum', runs: 4 }, // < 5
        topProductiveApp: null,
        missionsPlanned: 0,
        missionsCompleted: 0
      };
      expect(computeDerivedInsights(baseMeasured, entered, { hiddenInsights: [], disabledTypes: [], adaptationEnabled: true }).insights).toHaveLength(0);

      const measured5 = { ...baseMeasured, topWorkspace: { name: 'Writing Sanctum', runs: 5 } };
      const res5 = computeDerivedInsights(measured5, entered, { hiddenInsights: [], disabledTypes: [], adaptationEnabled: true });
      const wsInsight = res5.insights.find(i => i.id === 'workspace-affinity');
      expect(wsInsight).toBeDefined();
      expect(wsInsight?.title).toBe('Primary Anchor: Writing Sanctum');
    });
  });

  describe('4. User Controls: Hiding, Disabling Types, and Global Switch', () => {
    it('supports hiding specific insights and restoring them', () => {
      const { p1, db } = createHarness();

      // Seed 10 completed morning sessions to generate 'timing-peak'
      const insertSession = db.prepare(`
        INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, accumulated_seconds, status)
        VALUES (?, 'Task', '2026-11-20T09:00:00.000Z', 25, 1500, 'completed')
      `);
      for (let i = 0; i < 10; i++) insertSession.run(randomUUID());

      const initial = p1.getAdaptationCentre();
      expect(initial.insights.some(i => i.id === 'timing-peak')).toBe(true);

      // Hide insight
      const afterHide = p1.hideInsight('timing-peak');
      expect(afterHide.hiddenInsightIds).toContain('timing-peak');
      expect(afterHide.insights.some(i => i.id === 'timing-peak')).toBe(false);

      // Restore specific insight
      const afterRestore = p1.restoreInsight('timing-peak');
      expect(afterRestore.hiddenInsightIds).not.toContain('timing-peak');
      expect(afterRestore.insights.some(i => i.id === 'timing-peak')).toBe(true);

      // Hide again and restore all
      p1.hideInsight('timing-peak');
      const afterRestoreAll = p1.restoreAllHiddenInsights();
      expect(afterRestoreAll.hiddenInsightIds).toEqual([]);
      expect(afterRestoreAll.insights.some(i => i.id === 'timing-peak')).toBe(true);
    });

    it('supports turning off entire insight categories', () => {
      const { p1, db } = createHarness();

      const insertSession = db.prepare(`
        INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, accumulated_seconds, status)
        VALUES (?, 'Task', '2026-11-20T09:00:00.000Z', 25, 1500, 'completed')
      `);
      for (let i = 0; i < 10; i++) insertSession.run(randomUUID());

      // Turn off 'timing' category
      const afterDisable = p1.disableInsightType('timing');
      expect(afterDisable.disabledInsightTypes).toContain('timing');
      expect(afterDisable.insights.some(i => i.type === 'timing')).toBe(false);

      // Re-enable 'timing' category
      const afterEnable = p1.enableInsightType('timing');
      expect(afterEnable.disabledInsightTypes).not.toContain('timing');
      expect(afterEnable.insights.some(i => i.type === 'timing')).toBe(true);
    });

    it('global adaptation off switch silences all adaptation suggestions', () => {
      const { p1, db } = createHarness();

      // Seed 8 completed sessions with 45m duration (default is 25m -> suggestion to change to 45m)
      const insertSession = db.prepare(`
        INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, accumulated_seconds, status)
        VALUES (?, 'Long Task', '2026-11-20T09:00:00.000Z', 45, 2700, 'completed')
      `);
      for (let i = 0; i < 8; i++) insertSession.run(randomUUID());

      const before = p1.getAdaptationCentre();
      expect(before.adaptationEnabled).toBe(true);
      expect(before.suggestions.length).toBeGreaterThan(0);
      const durationInsight = before.insights.find(i => i.id === 'focus-duration-sweetspot');
      expect(durationInsight?.hasSuggestion).toBe(true);
      expect(durationInsight?.suggestion).toBeDefined();

      // Turn adaptation OFF
      const afterOff = p1.setAdaptationEnabled(false);
      expect(afterOff.adaptationEnabled).toBe(false);
      expect(afterOff.suggestions).toEqual([]);
      const durationInsightOff = afterOff.insights.find(i => i.id === 'focus-duration-sweetspot');
      expect(durationInsightOff?.hasSuggestion).toBe(false);
      expect(durationInsightOff?.suggestion).toBeUndefined();

      // Re-enable
      const afterOn = p1.setAdaptationEnabled(true);
      expect(afterOn.adaptationEnabled).toBe(true);
      expect(afterOn.suggestions.length).toBeGreaterThan(0);
    });
  });

  describe('5. Explicit Suggestion Acceptance and 100% Reversibility', () => {
    it('accepts a suggestion, updates user_profile, records in history, and cleanly reverts', () => {
      const { p1, db } = createHarness();

      // Seed 8 sessions with 50m duration to generate 50m suggestion
      const insertSession = db.prepare(`
        INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, accumulated_seconds, status)
        VALUES (?, 'Deep Work', '2026-11-20T09:00:00.000Z', 50, 3000, 'completed')
      `);
      for (let i = 0; i < 8; i++) insertSession.run(randomUUID());

      const initialCentre = p1.getAdaptationCentre();
      expect(initialCentre.entered.defaultFocusMinutes).toBe(25);
      expect(initialCentre.suggestions).toHaveLength(1);

      const targetSuggestion = initialCentre.suggestions[0]!;
      expect(targetSuggestion.targetSetting).toBe('defaultFocusMinutes');
      expect(targetSuggestion.suggestedValue).toBe(50);

      // 1. Explicit Accept
      const afterAccept = p1.acceptSuggestion(targetSuggestion.id);
      expect(afterAccept.entered.defaultFocusMinutes).toBe(50);

      // Verify user_profile row in DB directly
      const profileRow = db.prepare('SELECT default_focus_minutes FROM user_profile LIMIT 1').get() as { default_focus_minutes: number };
      expect(profileRow.default_focus_minutes).toBe(50);

      // Verify history table row
      expect(afterAccept.history).toHaveLength(1);
      const historyEntry = afterAccept.history[0]!;
      expect(historyEntry.setting).toBe('defaultFocusMinutes');
      expect(historyEntry.oldValue).toBe('25');
      expect(historyEntry.newValue).toBe('50');
      expect(historyEntry.revertedAt).toBeNull();

      // 2. Revert the applied change
      const afterRevert = p1.revertSuggestion(historyEntry.id);
      expect(afterRevert.entered.defaultFocusMinutes).toBe(25);

      const revertedProfileRow = db.prepare('SELECT default_focus_minutes FROM user_profile LIMIT 1').get() as { default_focus_minutes: number };
      expect(revertedProfileRow.default_focus_minutes).toBe(25);

      expect(afterRevert.history).toHaveLength(1);
      expect(afterRevert.history[0]!.revertedAt).not.toBeNull();

      // 3. Second revert attempt fails safely
      expect(() => p1.revertSuggestion(historyEntry.id)).toThrow('This adaptation change was already reverted.');
    });

    it('rejects acceptSuggestion when adaptation is globally disabled', () => {
      const { p1, db } = createHarness();

      const insertSession = db.prepare(`
        INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, accumulated_seconds, status)
        VALUES (?, 'Task', '2026-11-20T09:00:00.000Z', 50, 3000, 'completed')
      `);
      for (let i = 0; i < 8; i++) insertSession.run(randomUUID());

      p1.setAdaptationEnabled(false);
      expect(() => p1.acceptSuggestion('suggest-focus-duration-50')).toThrow(
        'Adaptation suggestions are currently turned off.'
      );
    });
  });

  describe('6. Zero Sensitive Inferences Guarantee', () => {
    it('insights only reference timestamps, durations, and counts; zero health/psychiatric inferences', () => {
      const { p1, db } = createHarness();

      // Seed arbitrary mixture of data
      const insertSession = db.prepare(`
        INSERT INTO focus_sessions (id, task_title, started_at, planned_minutes, accumulated_seconds, status)
        VALUES (?, 'Work', '2026-11-20T09:00:00.000Z', 45, 2700, 'completed')
      `);
      for (let i = 0; i < 10; i++) insertSession.run(randomUUID());

      const centre = p1.getAdaptationCentre();
      const allText = JSON.stringify(centre.insights).toLowerCase();

      // Must never contain sensitive psychological or medical keywords
      const sensitiveKeywords = [
        'adhd', 'disorder', 'depression', 'anxiety', 'psych', 'mental health',
        'lazy', 'slacking', 'bad', 'grade', 'score', 'failing', 'diagnosis', 'medical'
      ];

      for (const kw of sensitiveKeywords) {
        expect(allText).not.toContain(kw);
      }

      // Every insight has rule, evidence, and whyAmISeeingThis
      for (const insight of centre.insights) {
        expect(insight.rule).toBeTruthy();
        expect(insight.evidence).toBeDefined();
        expect(insight.evidence.metric).toBeTruthy();
        expect(insight.evidence.sampleSize).toBeGreaterThan(0);
        expect(insight.whyAmISeeingThis).toBeTruthy();
      }
    });
  });
});
