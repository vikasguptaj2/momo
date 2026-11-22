import { afterEach, describe, expect, it } from 'vitest';
import { Storage } from '../database/storage.js';
import { P1Service } from './p1.js';
import { ProductivityService } from './productivity.js';
import type { P1JournalInput } from '../../shared/types.js';

describe('P1.13 Local Memory and Journal Service', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    storage?.close();
    storage = undefined;
  });

  function createHarness() {
    storage = new Storage(':memory:');
    const p1 = new P1Service(storage.raw);
    const productivity = new ProductivityService(storage);
    return { storage, p1, productivity };
  }

  describe('Validation Bounds', () => {
    it('rejects entries with empty or whitespace-only titles', () => {
      const { p1 } = createHarness();

      expect(() => p1.addJournal({ kind: 'note', title: '' })).toThrow(
        'Title is required and must be 120 characters or fewer.'
      );
      expect(() => p1.addJournal({ kind: 'note', title: '    ' })).toThrow(
        'Title is required and must be 120 characters or fewer.'
      );
    });

    it('rejects titles longer than 120 characters', () => {
      const { p1 } = createHarness();
      const longTitle = 'a'.repeat(121);

      expect(() => p1.addJournal({ kind: 'note', title: longTitle })).toThrow(
        'Title is required and must be 120 characters or fewer.'
      );
    });

    it('accepts valid titles up to 120 characters', () => {
      const { p1 } = createHarness();
      const maxTitle = 'x'.repeat(120);

      const entry = p1.addJournal({ kind: 'note', title: maxTitle });
      expect(entry.title).toBe(maxTitle);
    });

    it('rejects bodies longer than 4000 characters', () => {
      const { p1 } = createHarness();
      const longBody = 'b'.repeat(4001);

      expect(() => p1.addJournal({ kind: 'reflection', title: 'Long reflection', body: longBody })).toThrow(
        'Body cannot exceed 4000 characters.'
      );
    });

    it('accepts bodies up to 4000 characters', () => {
      const { p1 } = createHarness();
      const maxBody = 'c'.repeat(4000);

      const entry = p1.addJournal({ kind: 'reflection', title: 'Deep thought', body: maxBody });
      expect(entry.body).toBe(maxBody);
    });

    it('rejects unsupported journal kinds', () => {
      const { p1 } = createHarness();

      expect(() => p1.addJournal({ kind: 'secret_leak' as unknown as 'note', title: 'Invalid' })).toThrow(
        'Invalid entry kind.'
      );
    });

    it('sanitizes and truncates tags to a maximum of 10 items of 30 chars each', () => {
      const { p1 } = createHarness();
      const rawTags = [
        'tag1',
        '   ',
        'super-long-tag-that-exceeds-thirty-characters-in-length',
        'tag2',
        'tag3',
        'tag4',
        'tag5',
        'tag6',
        'tag7',
        'tag8',
        'tag9',
        'tag10',
        'tag11-excess'
      ];

      const entry = p1.addJournal({ kind: 'note', title: 'Tagged note', tags: rawTags });
      const storedTags = JSON.parse(entry.tags_json) as string[];

      expect(storedTags.length).toBe(10);
      expect(storedTags[0]).toBe('tag1');
      expect(storedTags[1]).toBe('super-long-tag-that-exceeds-th'); // truncated to 30 chars
      expect(storedTags).not.toContain('   ');
      expect(storedTags).not.toContain('tag11-excess');
    });
  });

  describe('CRUD Operations & State Persistence', () => {
    it('creates and retrieves entries across all supported kinds', () => {
      const { p1 } = createHarness();
      const kinds: Array<P1JournalInput['kind']> = ['memory', 'note', 'reflection', 'achievement', 'conversation'];

      for (const kind of kinds) {
        const entry = p1.addJournal({ kind, title: `Entry for ${kind}`, body: `Context for ${kind}` });
        expect(entry.id).toBeDefined();
        expect(entry.kind).toBe(kind);
        expect(entry.title).toBe(`Entry for ${kind}`);
        expect(entry.created_at).toBeDefined();
      }

      const all = p1.listJournal();
      expect(all.totalCount).toBe(kinds.length);
    });

    it('updates an existing journal entry with bounded changes', () => {
      const { p1 } = createHarness();
      const created = p1.addJournal({ kind: 'note', title: 'Original title', body: 'Original body', tags: ['work'] });

      const updated = p1.updateJournal({
        id: created.id,
        title: 'Updated title',
        body: 'Updated body content',
        kind: 'reflection',
        tags: ['focus', 'priority']
      });

      expect(updated.id).toBe(created.id);
      expect(updated.title).toBe('Updated title');
      expect(updated.body).toBe('Updated body content');
      expect(updated.kind).toBe('reflection');
      expect(JSON.parse(updated.tags_json)).toEqual(['focus', 'priority']);
      expect(updated.updated_at).toBeDefined();
    });

    it('deletes an entry cleanly without side effects', () => {
      const { p1 } = createHarness();
      const entry1 = p1.addJournal({ kind: 'note', title: 'Note 1' });
      const entry2 = p1.addJournal({ kind: 'note', title: 'Note 2' });

      p1.deleteJournal(entry1.id);
      const remaining = p1.listJournal();

      expect(remaining.totalCount).toBe(1);
      expect(remaining.items[0]?.id).toBe(entry2.id);
    });
  });

  describe('Pinning & Sorting', () => {
    it('pins and unpins an entry correctly', () => {
      const { p1 } = createHarness();
      const entry = p1.addJournal({ kind: 'note', title: 'Important note' });
      expect(entry.pinned).toBe(0);

      p1.pinJournal(entry.id, true);
      let found = p1.listJournal().items.find(i => i.id === entry.id);
      expect(found?.pinned).toBe(1);

      p1.pinJournal(entry.id, false);
      found = p1.listJournal().items.find(i => i.id === entry.id);
      expect(found?.pinned).toBe(0);
    });

    it('sorts pinned items to the top when sortBy is pinned', () => {
      const { p1 } = createHarness();
      const e1 = p1.addJournal({ kind: 'note', title: 'First created' });
      const e2 = p1.addJournal({ kind: 'note', title: 'Second created' });
      const e3 = p1.addJournal({ kind: 'note', title: 'Third created' });

      // Pin the first one
      p1.pinJournal(e1.id, true);

      const list = p1.listJournal({ sortBy: 'pinned' });
      expect(list.items[0]?.id).toBe(e1.id);
    });

    it('sorts by newest and oldest correctly', () => {
      const { p1 } = createHarness();
      const e1 = p1.addJournal({ kind: 'note', title: 'First' });
      const e2 = p1.addJournal({ kind: 'note', title: 'Second' });

      p1['db'].prepare('UPDATE scout_journal SET created_at = ? WHERE id = ?').run('2026-01-01T10:00:00.000Z', e1.id);
      p1['db'].prepare('UPDATE scout_journal SET created_at = ? WHERE id = ?').run('2026-01-02T10:00:00.000Z', e2.id);

      const newestFirst = p1.listJournal({ sortBy: 'newest' });
      expect(newestFirst.items[0]?.id).toBe(e2.id);

      const oldestFirst = p1.listJournal({ sortBy: 'oldest' });
      expect(oldestFirst.items[0]?.id).toBe(e1.id);
    });
  });

  describe('Search & Filters', () => {
    it('searches by title and body case-insensitively', () => {
      const { p1 } = createHarness();
      p1.addJournal({ kind: 'note', title: 'Morning Coffee Protocol', body: 'Make espresso at 8am.' });
      p1.addJournal({ kind: 'reflection', title: 'Evening Wind-down', body: 'Read a book, no screens.' });

      const searchTitle = p1.listJournal({ search: 'coffee' });
      expect(searchTitle.totalCount).toBe(1);
      expect(searchTitle.items[0]?.title).toBe('Morning Coffee Protocol');

      const searchBody = p1.listJournal({ search: 'espresso' });
      expect(searchBody.totalCount).toBe(1);
      expect(searchBody.items[0]?.title).toBe('Morning Coffee Protocol');

      const searchCase = p1.listJournal({ search: 'WIND-DOWN' });
      expect(searchCase.totalCount).toBe(1);
      expect(searchCase.items[0]?.title).toBe('Evening Wind-down');
    });

    it('filters by kind', () => {
      const { p1 } = createHarness();
      p1.addJournal({ kind: 'note', title: 'Quick note' });
      p1.addJournal({ kind: 'reflection', title: 'Deep thought' });
      p1.addJournal({ kind: 'memory', title: 'Alex likes quiet mornings' });

      const reflections = p1.listJournal({ kind: 'reflection' });
      expect(reflections.totalCount).toBe(1);
      expect(reflections.items[0]?.title).toBe('Deep thought');
    });

    it('filters by tag', () => {
      const { p1 } = createHarness();
      p1.addJournal({ kind: 'note', title: 'Architecture spec', tags: ['coding', 'system'] });
      p1.addJournal({ kind: 'note', title: 'Grocery list', tags: ['personal'] });

      const codingNotes = p1.listJournal({ tag: 'coding' });
      expect(codingNotes.totalCount).toBe(1);
      expect(codingNotes.items[0]?.title).toBe('Architecture spec');
    });

    it('filters by date range', () => {
      const { p1 } = createHarness();
      const past = new Date('2026-01-01T10:00:00Z').toISOString();
      const entry = p1.addJournal({ kind: 'note', title: 'Past note' });

      // Overwrite created_at to simulate older date
      p1['db'].prepare('UPDATE scout_journal SET created_at = ? WHERE id = ?').run(past, entry.id);

      const recent = p1.addJournal({ kind: 'note', title: 'Recent note' });

      const fromQuery = p1.listJournal({ fromDate: '2026-06-01T00:00:00Z' });
      expect(fromQuery.totalCount).toBe(1);
      expect(fromQuery.items[0]?.title).toBe('Recent note');

      const toQuery = p1.listJournal({ toDate: '2026-02-01T00:00:00Z' });
      expect(toQuery.totalCount).toBe(1);
      expect(toQuery.items[0]?.title).toBe('Past note');
    });
  });

  describe('User-Approved Memory & Privacy Consent', () => {
    it('defaults kind="memory" to approved (1) and other kinds to private (0)', () => {
      const { p1 } = createHarness();

      const memory = p1.addJournal({ kind: 'memory', title: 'Likes earl grey tea' });
      const note = p1.addJournal({ kind: 'note', title: 'Private phone number' });
      const reflection = p1.addJournal({ kind: 'reflection', title: 'Felt tired today' });

      expect(memory.is_approved_memory).toBe(1);
      expect(note.is_approved_memory).toBe(0);
      expect(reflection.is_approved_memory).toBe(0);
    });

    it('allows user to explicitly approve a note or make a memory private', () => {
      const { p1 } = createHarness();

      const approvedNote = p1.addJournal({
        kind: 'note',
        title: 'Study strategy',
        isApprovedMemory: true
      });
      const privateMemory = p1.addJournal({
        kind: 'memory',
        title: 'Secret thought',
        isApprovedMemory: false
      });

      expect(approvedNote.is_approved_memory).toBe(1);
      expect(privateMemory.is_approved_memory).toBe(0);
    });

    it('strictly isolates Scout recall: getApprovedMemories() never includes unapproved notes', () => {
      const { p1 } = createHarness();

      p1.addJournal({ kind: 'memory', title: 'Approved memory 1' });
      p1.addJournal({ kind: 'memory', title: 'Approved memory 2' });
      p1.addJournal({ kind: 'note', title: 'Confidential project details' });
      p1.addJournal({ kind: 'reflection', title: 'Emotional reflection' });

      const memories = p1.getApprovedMemories();
      expect(memories.length).toBe(2);
      expect(memories.every(m => m.is_approved_memory === 1)).toBe(true);
      expect(memories.some(m => m.title === 'Confidential project details')).toBe(false);
    });

    it('toggles approved memory status on demand and revokes recall immediately', () => {
      const { p1 } = createHarness();

      const mem = p1.addJournal({ kind: 'memory', title: 'Favorite music genre' });
      expect(p1.getApprovedMemories().length).toBe(1);

      // User revokes approval
      p1.toggleApprovedMemory(mem.id, false);
      expect(p1.getApprovedMemories().length).toBe(0);

      // User grants approval back
      p1.toggleApprovedMemory(mem.id, true);
      expect(p1.getApprovedMemories().length).toBe(1);
    });
  });

  describe('Linked Record Resilience', () => {
    it('preserves journal entries even when linked task or session is deleted', () => {
      const { p1, productivity } = createHarness();

      // Create a task
      const task = productivity.createTask({ title: 'Important Refactor' });
      expect(task.id).toBeDefined();

      // Create journal entry linked to this task
      const entry = p1.addJournal({
        kind: 'note',
        title: 'Notes on refactor',
        body: 'Extracted modules cleanly',
        linkedTaskId: task.id
      });
      expect(entry.linked_task_id).toBe(task.id);

      // Delete the task from SQLite
      productivity.deleteTask(task.id);

      // The journal entry must remain completely intact and readable!
      const afterTaskDelete = p1.listJournal().items.find(i => i.id === entry.id);
      expect(afterTaskDelete).toBeDefined();
      expect(afterTaskDelete?.linked_task_id).toBe(task.id);
      expect(afterTaskDelete?.title).toBe('Notes on refactor');

      // The journal entry can still be updated and pinned safely
      const updated = p1.updateJournal({ id: entry.id, title: 'Preserved notes on deleted refactor' });
      expect(updated.title).toBe('Preserved notes on deleted refactor');
      expect(updated.linked_task_id).toBe(task.id);
    });
  });

  describe('Pagination', () => {
    it('paginates entries cleanly with totalCount, offset, and hasMore', () => {
      const { p1 } = createHarness();

      for (let i = 1; i <= 25; i++) {
        p1.addJournal({ kind: 'note', title: `Journal entry #${i.toString().padStart(2, '0')}` });
      }

      // Page 1: 10 items
      const page1 = p1.listJournal({ limit: 10, offset: 0 });
      expect(page1.items.length).toBe(10);
      expect(page1.totalCount).toBe(25);
      expect(page1.hasMore).toBe(true);

      // Page 2: 10 items
      const page2 = p1.listJournal({ limit: 10, offset: 10 });
      expect(page2.items.length).toBe(10);
      expect(page2.totalCount).toBe(25);
      expect(page2.hasMore).toBe(true);

      // Page 3: 5 items remaining
      const page3 = p1.listJournal({ limit: 10, offset: 20 });
      expect(page3.items.length).toBe(5);
      expect(page3.totalCount).toBe(25);
      expect(page3.hasMore).toBe(false);
    });
  });

  describe('SQL Injection & Escaping Resilience', () => {
    it('safely handles malicious SQL injections in search and filters without corruption', () => {
      const { p1 } = createHarness();
      p1.addJournal({ kind: 'note', title: 'Normal entry', body: 'Just regular content' });

      const maliciousQueries = [
        "' OR '1'='1",
        "'; DROP TABLE scout_journal; --",
        "UNION SELECT null, null, null, null, null, null, null, null, null, null, null, null, null--",
        "%",
        "_",
        "\" OR \"\"=\"",
        "admin'--"
      ];

      for (const query of maliciousQueries) {
        // Must not throw or corrupt the database
        const result = p1.listJournal({ search: query });
        expect(Array.isArray(result.items)).toBe(true);
      }

      // Ensure the table was not dropped or corrupted
      const remaining = p1.listJournal();
      expect(remaining.totalCount).toBe(1);
      expect(remaining.items[0]?.title).toBe('Normal entry');
    });
  });
});
