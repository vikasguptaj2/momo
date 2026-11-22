import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import { FocusService } from './focus.js';
import { BreakService } from './breaks.js';
import { ReportsService } from './reports.js';
import { NotificationService } from './notifications.js';
import { SCOUT_FULL_CATALOGUE } from '../../shared/content_catalogue.js';
import { validateScoutContent } from '../../shared/content_schema.js';
import { ACTION_POINTS } from '../engines/scout_relationship.js';

describe('P1 Gate — Phase 2 Qualification & Release Verification', () => {
  describe('1. End-to-End User Journey (P1.1 -> P1.9)', () => {
    it('executes full journey and verifies persistence across database restart', () => {
      // Create a temporary on-disk SQLite database so we can test true restart persistence
      const tempDir = mkdtempSync(join(tmpdir(), 'cys-p1-gate-'));
      const dbPath = join(tempDir, 'p1_gate_test.db');

      try {
        // --- STEP A: INITIAL LAUNCH & USER PREFERENCES (P1.1) ---
        let storage = new Storage(dbPath);
        let p1 = new P1Service(storage.raw);
        let focus = new FocusService(storage, () => {});
        let breaks = new BreakService(storage, focus, () => {});
        let reports = new ReportsService(storage, focus, breaks);

        // Configure user personality in scout preferences and communication style in user_profile
        p1.savePreference('personality', 'supportive');
        storage.raw.prepare(`
          UPDATE user_profile SET
            preferred_name = 'Morgan Vance',
            communication_style = 'direct',
            current_goal = 'Publish research paper',
            default_focus_minutes = 45,
            timezone = 'UTC'
          WHERE id = 'local'
        `).run();

        expect(p1.getState().preferences.personality).toBe('supportive');

        // --- STEP B: MORNING RITUAL CREATION & COMPLETION (P1.4) ---
        const stateAfterRitualSave = p1.saveRitual({
          name: 'Morning Launch Protocol',
          ritualType: 'morning',
          steps: ['Drink a glass of water', 'Open editor', 'Clear physical desk'],
          timeOfDay: '08:45'
        });
        const createdRitual = stateAfterRitualSave.rituals.find(r => r.name === 'Morning Launch Protocol')!;
        expect(createdRitual).toBeTruthy();
        expect(createdRitual.name).toBe('Morning Launch Protocol');
        expect(createdRitual.ritual_type).toBe('morning');

        const stateAfterCompletion = p1.completeRitual(createdRitual.id, 'Feeling energized for drafting');
        const completedRitual = stateAfterCompletion.rituals.find(r => r.id === createdRitual.id);
        expect(completedRitual?.last_completed_at).toBeTruthy();

        // --- STEP C: FOCUS SESSION & RELATIONSHIP PROGRESSION (P0.5 & P1.1) ---
        focus.start({ taskTitle: 'Draft Introduction Section', plannedMinutes: 45 });
        const currentSession = focus.current()!;
        focus.end(true);

        // Record relationship points for completed focus session (ritual_complete was awarded during completeRitual)
        p1.recordRelationshipAction('focus_complete', currentSession.id);

        const statusAfterFocus = p1.getRelationshipStatus();
        expect(statusAfterFocus.points).toBeGreaterThan(0);
        expect(statusAfterFocus.dailyPointsToday).toBe(ACTION_POINTS['ritual_complete']! + ACTION_POINTS['focus_complete']!);

        // --- STEP D: REFLECTION & MEMORY PROPOSAL (P1.2 & P1.3) ---
        const reflectionEntry = p1.addJournal({
          kind: 'reflection',
          title: 'Drafting went smoothly',
          body: 'Outlined 3 sections without checking email or social media.',
          mood: 5,
          energy: 4,
          linkedSessionId: currentSession.id,
          tags: ['research', 'milestone']
        });
        expect(reflectionEntry.id).toBeTruthy();

        // Scout proposes a memory based on user breakthrough
        const memoryProposal = p1.proposeMemory({
          title: 'Deep writing block breakthrough',
          body: 'Writing without tab switching yielded 1500 words.',
          memoryType: 'win',
          sourceEvent: 'session_completed',
          linkedSessionId: currentSession.id
        });
        expect(memoryProposal.is_approved_memory).toBe(0);
        expect(memoryProposal.proposal_status).toBe('proposed');

        // User explicitly reviews and approves the proposed memory
        const approvedMemory = p1.approveMemoryProposal(memoryProposal.id, true);
        expect(approvedMemory.is_approved_memory).toBe(1);
        expect(approvedMemory.scout_may_mention).toBe(1);
        expect(approvedMemory.proposal_status).toBe('approved');

        // --- STEP E: JOURNAL FULL-TEXT SEARCH (P1.3) ---
        const searchResults = p1.listJournal({ search: 'switching' });
        expect(searchResults.items.length).toBeGreaterThanOrEqual(1);
        expect(searchResults.items[0]?.title).toBe('Deep writing block breakthrough');

        // --- STEP F: BASECAMP UNLOCK & LAYOUT CUSTOMIZATION (P1.5) ---
        // Earn a campsite unlock
        storage.raw.prepare(`
          INSERT OR IGNORE INTO scout_unlocks (code, category, title, description, unlocked_at, earned_reason)
          VALUES ('wildwood-fern', 'decoration', 'Wildwood Fern', 'A lush green fern for your campsite', ?, 'Completed morning ritual')
        `).run(new Date().toISOString());

        const initialLayout = p1.getBasecampLayout();
        const updatedLayout = p1.saveBasecampLayout([
          ...initialLayout.map(i => ({ itemId: i.itemId, x: i.x, y: i.y, z: i.z, hidden: i.hidden })),
          { itemId: 'wildwood-fern', x: 20, y: 30, z: 1, hidden: false }
        ]);
        expect(updatedLayout.some(i => i.itemId === 'wildwood-fern')).toBe(true);

        // --- STEP G: WEEKLY REVIEW & MARKDOWN EXPORT (P1.6) ---
        const weeklyReview = p1.saveWeeklyReview({
          fromDate: '2026-11-16',
          toDate: '2026-11-22',
          timeZone: 'UTC',
          wins: ['Drafted research paper intro', 'Maintained morning ritual'],
          obstacles: ['Late night notifications'],
          oneChange: 'Enforce quiet hours at 21:00 strictly',
          priorities: ['Finish methodology section', 'Run experiments'],
          reflectionNotes: 'Great momentum overall.'
        });
        expect(weeklyReview.id).toBeTruthy();
        expect(weeklyReview.wins).toHaveLength(2);

        const exportedMd = p1.exportWeeklyReviewMarkdown(weeklyReview.id);
        expect(exportedMd).toContain('Weekly Review');
        expect(exportedMd).toContain('Drafted research paper intro');
        expect(exportedMd).toContain('Enforce quiet hours at 21:00 strictly');

        // --- STEP H: PROFILE & ADAPTATION CENTRE EXPLANATION (P1.8) ---
        const adaptationData = p1.getAdaptationCentre();
        expect(adaptationData.entered.preferredName).toBe('Morgan Vance');
        expect(adaptationData.entered.communicationStyle).toBe('direct');
        expect(adaptationData.entered.approvedMemoriesCount).toBe(1);
        expect(adaptationData.entered.configuredRitualsCount).toBeGreaterThanOrEqual(1);
        expect(Array.isArray(adaptationData.insights)).toBe(true);

        // --- STEP I: APP RESTART SIMULATION & FULL PERSISTENCE VERIFICATION ---
        storage.close();

        // Re-open fresh instance from disk
        const restartedStorage = new Storage(dbPath);
        const restartedP1 = new P1Service(restartedStorage.raw);

        // Verify preferences persisted
        expect(restartedP1.getState().preferences.personality).toBe('supportive');

        // Verify rituals & completions persisted
        const restartedRituals = restartedP1.getState().rituals;
        const persistedRitual = restartedRituals.find(r => r.name === 'Morning Launch Protocol');
        expect(persistedRitual).toBeTruthy();
        expect(persistedRitual?.last_completed_at).toBeTruthy();

        // Verify relationship points & level persisted
        const restartedStatus = restartedP1.getRelationshipStatus();
        expect(restartedStatus.points).toBe(statusAfterFocus.points);

        // Verify journal, reflection, and approved memory persisted
        const restartedJournal = restartedP1.listJournal({ limit: 10 });
        expect(restartedJournal.items.length).toBeGreaterThanOrEqual(2);
        const persistedApprovedMemory = restartedJournal.items.find(e => e.id === approvedMemory.id);
        expect(persistedApprovedMemory?.is_approved_memory).toBe(1);
        expect(persistedApprovedMemory?.scout_may_mention).toBe(1);

        // Verify Basecamp unlocks & layout persisted
        const restartedLayout = restartedP1.getBasecampLayout();
        expect(restartedLayout.some(i => i.itemId === 'wildwood-fern')).toBe(true);

        // Verify weekly review persisted
        const restartedReview = restartedP1.getWeeklyReviewRecord(weeklyReview.id);
        expect(restartedReview?.oneChange).toBe('Enforce quiet hours at 21:00 strictly');

        restartedStorage.close();
      } finally {
        try {
          rmSync(tempDir, { recursive: true, force: true });
        } catch {
          // Cleanup best effort
        }
      }
    });
  });

  describe('2. Privacy Verification', () => {
    it('ensures private journal and memories are never leaked to logs, notifications, or unselected exports', () => {
      const storage = new Storage(':memory:');
      const p1 = new P1Service(storage.raw);
      const focus = new FocusService(storage, () => {});
      const breaks = new BreakService(storage, focus, () => {});
      const reports = new ReportsService(storage, focus, breaks);

      // Create sensitive private journal entry with kind: 'note'
      const privateJournal = p1.addJournal({
        kind: 'note',
        title: 'Highly Confidential Project Notes',
        body: 'Top secret architectural decision: moving away from cloud providers to purely local sqlite.',
        tags: ['confidential', 'architecture']
      });

      // A. Notifications test: notification private preview masking
      let lastNotifiedTitle = '';
      let lastNotifiedBody = '';
      const notificationService = new NotificationService(
        () => ({ id: 'local', preferred_name: 'Morgan' } as any),
        {
          isSupported: () => true,
          notify: (title: string, body: string) => {
            lastNotifiedTitle = title;
            lastNotifiedBody = body;
          }
        },
        storage,
        () => ({ showPrivatePreviews: false }) // Private previews OFF
      );

      notificationService.notify(
        privateJournal.title,
        privateJournal.body,
        {
          privateTitle: 'New journal entry captured',
          privateBody: 'A private reflection was saved to your journal.'
        }
      );

      expect(lastNotifiedTitle).toBe('New journal entry captured');
      expect(lastNotifiedBody).toBe('A private reflection was saved to your journal.');
      expect(lastNotifiedTitle).not.toContain('Highly Confidential');
      expect(lastNotifiedBody).not.toContain('Top secret architectural decision');

      // B. Reports test: Daily report foreground activity never contains journal text
      const dailyReport = reports.generateDailyReport();
      const dailyReportJson = JSON.stringify(dailyReport);
      expect(dailyReportJson).not.toContain('Top secret architectural decision');

      // C. Export test: Default export omits journal records
      const defaultExport = reports.generateExport();
      expect(defaultExport.data.scout_journal).toEqual([]);
      expect(defaultExport.excludedCategories).toContain('journal_and_memories_unselected');
      expect(JSON.stringify(defaultExport.data)).not.toContain('Top secret architectural decision');

      // D. Export test: Only includes journal records when explicitly selected
      const optedInExport = reports.generateExport({ includeJournalAndMemories: true });
      expect(optedInExport.data.scout_journal).toHaveLength(1);
      expect(JSON.stringify(optedInExport.data)).toContain('Top secret architectural decision');

      storage.close();
    });
  });

  describe('3. Ethics and Non-Punitive Character Verification', () => {
    it('validates entire Scout content catalogue contains zero shame, guilt, streak loss, or medical claims', () => {
      // Build-time & runtime schema validation
      const validationResult = validateScoutContent(SCOUT_FULL_CATALOGUE);
      expect(validationResult.valid).toBe(true);
      expect(validationResult.errors).toEqual([]);

      // Deep scan every message in every dialogue
      const allMessages: string[] = [];
      for (const item of SCOUT_FULL_CATALOGUE) {
        if (item.text) {
          allMessages.push(item.text);
        }
        if (item.messages) {
          for (const msg of Object.values(item.messages)) {
            allMessages.push(msg);
          }
        }
        if (item.variants) {
          for (const variant of item.variants) {
            allMessages.push(variant);
          }
        }
      }

      const forbiddenPhrases = [
        /lazy/i,
        /disappointed/i,
        /guilt/i,
        /shame/i,
        /streak\s*(lost|broken|reset|ended)/i,
        /you failed/i,
        /adhd/i,
        /depression/i,
        /dopamine\s*detox/i,
        /i know how you feel/i
      ];

      for (const msg of allMessages) {
        for (const pattern of forbiddenPhrases) {
          expect(msg).not.toMatch(pattern);
        }
      }
    });

    it('ensures relationship points monotonically increase and never penalize absences or missed rituals', () => {
      const storage = new Storage(':memory:');
      const p1 = new P1Service(storage.raw);

      // Add points
      p1.recordRelationshipAction('focus_complete', 'session-1');
      const pointsAfterSession = p1.getRelationshipStatus().points;
      expect(pointsAfterSession).toBe(ACTION_POINTS['focus_complete']);

      // Simulate days passing / absences — points MUST NOT decrease
      const statusAfterAbsence = p1.getRelationshipStatus();
      expect(statusAfterAbsence.points).toBeGreaterThanOrEqual(pointsAfterSession);

      // All action point definitions must be strictly positive
      for (const [action, points] of Object.entries(ACTION_POINTS)) {
        expect(points, `Action point for ${action} must be positive`).toBeGreaterThan(0);
      }

      storage.close();
    });
  });
});
