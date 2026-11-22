import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { Storage } from '../database/storage.js';
import { P1Service, AUTHORED_JOURNAL_PROMPTS, AUTHORED_MEMORY_RECALL_TEMPLATES } from './p1.js';
import { ReadinessService } from './readiness.js';

describe('P1.2 Journal and User-Approved Memory', () => {
  let storage: Storage;
  let db: Database.Database;
  let p1: P1Service;

  beforeEach(() => {
    storage = new Storage(':memory:');
    db = storage.raw;
    p1 = new P1Service(db);
  });

  afterEach(() => {
    storage.close();
  });

  describe('1. CRUD & Validation Bounds', () => {
    it('creates a new memory entry with valid bounds', () => {
      const entry = p1.addJournal({
        kind: 'memory',
        memoryType: 'win',
        title: 'Finished SQLite FTS5 migration',
        body: 'Implemented full-text search indexing on local database.',
        tags: ['productivity', 'milestone'],
        isApprovedMemory: true,
        scoutMayMention: true
      });

      expect(entry.id).toBeDefined();
      expect(entry.kind).toBe('memory');
      expect(entry.memory_type).toBe('win');
      expect(entry.title).toBe('Finished SQLite FTS5 migration');
      expect(entry.body).toContain('Implemented full-text search');
      expect(entry.is_approved_memory).toBe(1);
      expect(entry.scout_may_mention).toBe(1);
      expect(entry.proposal_status).toBe('approved');
      expect(JSON.parse(entry.tags_json)).toEqual(['productivity', 'milestone']);
    });

    it('rejects empty or overly long titles', () => {
      expect(() => {
        p1.addJournal({
          kind: 'note',
          title: '   '
        });
      }).toThrow('Title is required and must be 120 characters or fewer.');

      expect(() => {
        p1.addJournal({
          kind: 'note',
          title: 'A'.repeat(121)
        });
      }).toThrow('Title is required and must be 120 characters or fewer.');
    });

    it('rejects bodies exceeding 4000 characters', () => {
      expect(() => {
        p1.addJournal({
          kind: 'note',
          title: 'Valid title',
          body: 'B'.repeat(4001)
        });
      }).toThrow('Body cannot exceed 4000 characters.');
    });

    it('updates an entry and toggles pin status', () => {
      const created = p1.addJournal({
        kind: 'note',
        title: 'Initial note title',
        body: 'Initial body'
      });

      const updated = p1.updateJournal({
        id: created.id,
        title: 'Updated note title',
        body: 'Updated body text',
        pinned: true
      });

      expect(updated.title).toBe('Updated note title');
      expect(updated.body).toBe('Updated body text');
      expect(updated.pinned).toBe(1);

      p1.pinJournal(created.id, false);
      const unpinned = p1.listJournal({ pinnedOnly: true });
      expect(unpinned.items.find(i => i.id === created.id)).toBeUndefined();
    });

    it('deletes an entry permanently from journal and FTS table', () => {
      const created = p1.addJournal({
        kind: 'reflection',
        title: 'To be deleted reflection',
        body: 'Ephemeral reflection details'
      });

      expect(p1.listJournal().totalCount).toBe(1);

      p1.deleteJournal(created.id);
      expect(p1.listJournal().totalCount).toBe(0);

      // Verify FTS table also has no residual data
      const ftsRow = db.prepare('SELECT * FROM scout_journal_fts WHERE entry_id = ?').get(created.id);
      expect(ftsRow).toBeUndefined();
    });
  });

  describe('2. Pagination & Sorting', () => {
    it('supports limit and offset pagination correctly', () => {
      for (let i = 1; i <= 25; i++) {
        p1.addJournal({
          kind: 'note',
          title: `Note #${String(i).padStart(2, '0')}`,
          body: `Content for note ${i}`
        });
      }

      const page1 = p1.listJournal({ limit: 10, offset: 0, sortBy: 'newest' });
      expect(page1.totalCount).toBe(25);
      expect(page1.items.length).toBe(10);
      expect(page1.hasMore).toBe(true);
      expect(page1.items[0]?.title).toBe('Note #25');

      const page2 = p1.listJournal({ limit: 10, offset: 10, sortBy: 'newest' });
      expect(page2.items.length).toBe(10);
      expect(page2.hasMore).toBe(true);
      expect(page2.items[0]?.title).toBe('Note #15');

      const page3 = p1.listJournal({ limit: 10, offset: 20, sortBy: 'newest' });
      expect(page3.items.length).toBe(5);
      expect(page3.hasMore).toBe(false);
      expect(page3.items[4]?.title).toBe('Note #01');
    });

    it('supports sorting by oldest, newest, and pinned', () => {
      const n1 = p1.addJournal({ kind: 'note', title: 'First note' });
      const n2 = p1.addJournal({ kind: 'note', title: 'Second note' });
      p1.pinJournal(n1.id, true);

      const pinnedFirst = p1.listJournal({ sortBy: 'pinned' });
      expect(pinnedFirst.items[0]?.id).toBe(n1.id);

      const oldestFirst = p1.listJournal({ sortBy: 'oldest' });
      expect(oldestFirst.items[0]?.id).toBe(n1.id);

      const newestFirst = p1.listJournal({ sortBy: 'newest' });
      expect(newestFirst.items[0]?.id).toBe(n2.id);
    });
  });

  describe('3. SQLite FTS5 Full-Text Search', () => {
    it('finds entries by full-text tokens in title and body', () => {
      p1.addJournal({
        kind: 'memory',
        title: 'Architecting the loopback bridge',
        body: 'Connected native Windows monitor via localhost TCP port.'
      });

      p1.addJournal({
        kind: 'note',
        title: 'Garden vegetables planting plan',
        body: 'Tomato seeds and basil seedlings.'
      });

      const search1 = p1.listJournal({ search: 'loopback' });
      expect(search1.totalCount).toBe(1);
      expect(search1.items[0]?.title).toBe('Architecting the loopback bridge');

      const search2 = p1.listJournal({ search: 'basil' });
      expect(search2.totalCount).toBe(1);
      expect(search2.items[0]?.title).toBe('Garden vegetables planting plan');

      const search3 = p1.listJournal({ search: 'nonexistentkeyword' });
      expect(search3.totalCount).toBe(0);
      expect(search3.items).toHaveLength(0);
    });

    it('searches across tags indexed in FTS', () => {
      p1.addJournal({
        kind: 'reflection',
        title: 'End of day reflection',
        body: 'Wrapped up major tasks.',
        tags: ['focus-boost', 'deepwork']
      });

      const result = p1.listJournal({ search: 'deepwork' });
      expect(result.totalCount).toBe(1);
      expect(result.items[0]?.title).toBe('End of day reflection');
    });

    it('removes deleted records from FTS index results', () => {
      const entry = p1.addJournal({
        kind: 'note',
        title: 'Quantum computing notes',
        body: 'Superposition and entanglement principles.'
      });

      expect(p1.listJournal({ search: 'superposition' }).totalCount).toBe(1);

      p1.deleteJournal(entry.id);
      expect(p1.listJournal({ search: 'superposition' }).totalCount).toBe(0);
    });
  });

  describe('4. Memory Proposals Lifecycle (3-way User Choice)', () => {
    it('creates proposals as unapproved and unmentionable by default', () => {
      const proposal = p1.proposeMemory({
        title: 'User prefers 50-minute deep work cycles',
        body: 'Observed during Friday afternoon session.',
        memoryType: 'preference',
        sourceEvent: 'session_reflection',
        mood: 4,
        energy: 5
      });

      expect(proposal.proposal_status).toBe('proposed');
      expect(proposal.is_approved_memory).toBe(0);
      expect(proposal.scout_may_mention).toBe(0);

      // Verify pending proposals listing
      const pending = p1.listPendingMemoryProposals();
      expect(pending.length).toBe(1);
      expect(pending[0]?.id).toBe(proposal.id);

      // Approved list ignores unapproved proposals
      const approvedOnly = p1.listJournal({ proposalStatus: 'approved' });
      expect(approvedOnly.items.find(i => i.id === proposal.id)).toBeUndefined();
    });

    it('approves a memory proposal explicitly', () => {
      const proposal = p1.proposeMemory({
        title: 'Shipped P1.2 user-approved memory engine',
        memoryType: 'win',
        sourceEvent: 'milestone'
      });

      const approved = p1.approveMemoryProposal(proposal.id, true);
      expect(approved.proposal_status).toBe('approved');
      expect(approved.is_approved_memory).toBe(1);
      expect(approved.scout_may_mention).toBe(1);

      // No longer pending
      expect(p1.listPendingMemoryProposals()).toHaveLength(0);
    });

    it('edits and approves a memory proposal', () => {
      const proposal = p1.proposeMemory({
        title: 'Draft: user liked calm breaks',
        memoryType: 'preference',
        sourceEvent: 'break_reflection'
      });

      const edited = p1.editAndApproveMemoryProposal(proposal.id, {
        title: 'I prefer audio-guided 5 minute breathwork breaks',
        body: 'Helps reset context smoothly.',
        memoryType: 'preference',
        scoutMayMention: true
      });

      expect(edited.title).toBe('I prefer audio-guided 5 minute breathwork breaks');
      expect(edited.body).toBe('Helps reset context smoothly.');
      expect(edited.proposal_status).toBe('approved');
      expect(edited.is_approved_memory).toBe(1);
      expect(edited.scout_may_mention).toBe(1);
      expect(p1.listPendingMemoryProposals()).toHaveLength(0);
    });

    it('rejects a memory proposal with permanent deletion and zero residual data', () => {
      const proposal = p1.proposeMemory({
        title: 'Rejected proposal that user does not want remembered',
        body: 'Sensitive personal note that was not approved.',
        memoryType: 'note',
        sourceEvent: 'recovery'
      });

      expect(p1.listPendingMemoryProposals()).toHaveLength(1);

      p1.rejectMemoryProposal(proposal.id);

      // Verified completely deleted from database
      expect(p1.listPendingMemoryProposals()).toHaveLength(0);
      const row = db.prepare('SELECT * FROM scout_journal WHERE id = ?').get(proposal.id);
      expect(row).toBeUndefined();

      // Verified deleted from FTS
      const ftsRow = db.prepare('SELECT * FROM scout_journal_fts WHERE entry_id = ?').get(proposal.id);
      expect(ftsRow).toBeUndefined();
    });
  });

  describe('5. Granular Scout Mention Permission & Recall Generator', () => {
    it('excludes approved memories from recall when mentionable toggle is turned off', () => {
      const memory = p1.addJournal({
        kind: 'memory',
        title: 'Secret personal goal: learn Rust',
        isApprovedMemory: true,
        scoutMayMention: false
      });

      // Even though isApprovedMemory is true, scoutMayMention is 0
      const recall = p1.getMemoryRecallPrompt(42);
      expect(recall.hasRecall).toBe(false);

      // Toggle mentionable on
      p1.toggleMentionable(memory.id, true);
      const activeRecall = p1.getMemoryRecallPrompt(42);
      expect(activeRecall.hasRecall).toBe(true);
      expect(activeRecall.message).toContain('Secret personal goal: learn Rust');
      expect(activeRecall.memory?.id).toBe(memory.id);

      // Toggle mentionable off again
      p1.toggleMentionable(memory.id, false);
      const mutedRecall = p1.getMemoryRecallPrompt(42);
      expect(mutedRecall.hasRecall).toBe(false);
    });

    it('generates deterministic recall message from authored templates', () => {
      p1.addJournal({
        kind: 'memory',
        title: 'Complete Phase 2 qualification',
        isApprovedMemory: true,
        scoutMayMention: true
      });

      const recall1 = p1.getMemoryRecallPrompt(100);
      const recall2 = p1.getMemoryRecallPrompt(100);

      expect(recall1.hasRecall).toBe(true);
      expect(recall1.message).toBe(recall2.message);
      expect(recall1.message).toContain('Complete Phase 2 qualification');
    });

    it('returns authored journal prompts / sparks', () => {
      const prompts = p1.getJournalPrompts();
      expect(prompts.length).toBeGreaterThan(0);
      expect(prompts).toEqual(AUTHORED_JOURNAL_PROMPTS);
    });
  });

  describe('6. Privacy Redaction Guarantee', () => {
    it('ensures private journal entries and memories never leak into diagnostic report', () => {
      // Add sensitive journal entries and memories
      const privateTitle = 'CONFIDENTIAL_HEALTH_NOTE_98231';
      const privateBody = 'DOCTOR_APPOINTMENT_SCHEDULE_SENSITIVE';

      p1.addJournal({
        kind: 'note',
        title: privateTitle,
        body: privateBody
      });

      p1.addJournal({
        kind: 'memory',
        title: 'PRIVATE_FINANCIAL_TARGET_500000',
        body: 'BANK_ACCOUNT_DETAIL_SECRET',
        isApprovedMemory: true,
        scoutMayMention: true
      });

      // Construct readiness service
      const storageMock = {
        filePath: 'test.sqlite',
        raw: db
      } as any;

      const settingsMock = {
        get: () => ({ trackingEnabled: false, captureWindowTitles: false })
      } as any;

      const monitorMock = {
        getStatus: () => 'stopped',
        getLastError: () => null
      } as any;

      const p2Mock = {
        getPairingToken: () => '',
        getState: () => ({ calendarConnections: [] })
      } as any;

      const readiness = new ReadinessService(storageMock, settingsMock, monitorMock, p2Mock);
      const sanitizedReport = readiness.getSanitizedReport();

      // Assert zero contamination
      expect(sanitizedReport).not.toContain(privateTitle);
      expect(sanitizedReport).not.toContain(privateBody);
      expect(sanitizedReport).not.toContain('PRIVATE_FINANCIAL_TARGET');
      expect(sanitizedReport).not.toContain('BANK_ACCOUNT_DETAIL_SECRET');
      expect(sanitizedReport).toContain('Privacy Notice');
    });
  });
});
