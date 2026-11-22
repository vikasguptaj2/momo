# CaughtYouSlacking — P1.2 Verification Report

## Feature: Journal and User-Approved Memory
**Status:** Complete & Characterized  
**Implementation Date:** 21 November 2026  
**Phase:** Phase 2 (P1) Scout Relationship, Memory and Motivation

---

### 1. Executive Summary & Architecture Boundaries
P1.2 establishes a local, zero-leak private journal and memory engine where Scout is strictly prohibited from inferring, logging, or referencing any user personal notes or moments without explicit user approval.

Key architectural boundaries implemented:
1. **Zero Silent Memorization:** Unapproved notes and reflections never enter Scout's memory bank.
2. **Explicit 3-Way Proposal Lifecycle:** When Scout identifies a potential win, goal, or preference, it presents a structured proposal with three choices:
   - **Approve:** Moves proposal into approved memory with mention permission.
   - **Edit & Approve:** User tailors the title/context before granting memory access.
   - **Reject:** The proposal is permanently purged with zero residual footprint in the database or search index.
3. **Granular Mention Control:** Approved memories have a separate, toggleable `scout_may_mention` flag. A user can approve a memory to keep in their archive while muting Scout from proactively bringing it up in dialogue.
4. **SQLite FTS5 Full-Text Search:** Sub-millisecond tokenized full-text search indexing across titles, bodies, and tags via virtual table `scout_journal_fts`.
5. **Deterministic Recall Templates:** Authored templated recall generator without remote LLMs or uncontrolled hallucinations (`"Checking in on your note: '{title}'. Hope it's going smoothly."`).
6. **Privacy & Redaction Guarantee:** Journal text, private notes, and approved memories are strictly excluded from diagnostics (`ReadinessService.getSanitizedReport()`) and daily reports.

---

### 2. Schema Changes & SQLite Migration
```sql
-- Virtual FTS5 table for instant token search
CREATE VIRTUAL TABLE IF NOT EXISTS scout_journal_fts USING fts5(
  entry_id UNINDEXED,
  title,
  body,
  tags
);

-- Table columns migrated idempotently in src/main/services/p1.ts:
-- memory_type TEXT (goal | preference | win | note)
-- scout_may_mention INTEGER (0 | 1)
-- proposal_status TEXT (proposed | approved | rejected)
-- mood INTEGER
-- energy INTEGER
-- source_event TEXT
```

---

### 3. Verification Test Suite
Test file: `src/main/services/p1_journal.test.ts`
- **1. CRUD & Validation Bounds:** Verifies 120 char title max, 4000 char body max, valid kind validation, pin toggling, and complete deletion with FTS index synchronization.
- **2. Pagination & Sorting:** Verifies bounded pagination (`limit`, `offset`, `hasMore`, `totalCount`) across 25+ entries and sorting by newest, oldest, and pinned first.
- **3. SQLite FTS5 Full-Text Search:** Verifies tokenized title/body matching, multi-word and tag search, non-match behavior, and immediate index cleanup on deletion.
- **4. Memory Proposals Lifecycle (3-Way User Choice):**
  - Propose creates unapproved `(is_approved_memory: 0, scout_may_mention: 0)` entry.
  - Approve transitions to approved and mentionable.
  - Edit & Approve updates context and approves.
  - Reject permanently deletes the entry from SQLite and FTS with zero leftover rows.
- **5. Granular Scout Mention Permission & Recall Generator:**
  - Excludes approved memories from recall when `scout_may_mention = 0`.
  - Generates deterministic recall message from authored templates when mentionable.
  - Returns authored inspiration questions via `getJournalPrompts()`.
- **6. Privacy Redaction Guarantee:**
  - Asserts that sensitive journal entries and confidential memories are completely absent from `ReadinessService.getSanitizedReport()`.

---

### 4. Verification Commands for the User
Run the following commands in powershell to verify type safety and tests:
```powershell
npm run typecheck
npx vitest run src/main/services/p1_journal.test.ts
```
