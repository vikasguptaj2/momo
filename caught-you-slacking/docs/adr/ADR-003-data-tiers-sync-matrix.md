# ADR-003: Data Tiers and Synchronization Matrix

**Status:** Proposed  
**Date:** 2026-11-21  
**Deciders:** Vikas Gupta, Lead Architect  
**Technical Scope:** Phase 4 (P3) Data Classification, Privacy Boundaries, and Role Visibility  

> **Current-policy note (2026-11-22):** Keep these classifications as privacy guidance, but ADR-010 supersedes the proposed opt-in/local-only sync launch model. Supabase is the cloud system of record and SQLite the offline working replica. Before syncing any category, define and disclose its eligibility; detailed monitoring and private journal/mood content must not be silently uploaded or shared.

---

## Context

A core value proposition of CaughtYouSlacking is: *"Work alongside people, not under watch."* Unlike typical workplace productivity tools, it must never function as surveillance software. 

To maintain this guarantee, every table and column in the application must be categorized into an explicit data classification tier. This categorization must be enforced in code and backed by automated tests.

---

## Decision

### 1. The Six Data Classification Tiers

| Tier | Name | Description | Cloud Storage | Who Can Access |
|:---|:---|:---|:---|:---|
| **L0** | Secrets | Refresh tokens, OAuth tokens, extension bridge tokens, data keys, encryption passphrases. | **Never leaves device.** Stored in Windows `safeStorage` (DPAPI) or memory. | Local main process only. |
| **L1** | Sensitive Local | Raw activity segments, window titles, browser domains, idle time, raw focus logs. | **Never leaves device.** (Only in optional client-side encrypted backup in R4). | User on this device only. |
| **L2** | Private-Synced | Personal projects, tasks, daily missions, routines, workspaces, personal settings. | Synced to cloud in R4 only if personal sync is opted in. | The authenticated user across their own linked devices. |
| **L2e** | Private-Encrypted | Personal journal entries, approved memories, ritual reflections, mood check-in notes. | Client-side encrypted (AES-256-GCM) before upload in R4. | The user only; server holds opaque ciphertext. |
| **L3** | Shared Space Data | Space projects, team tasks, subtasks, goals, study syllabus items, focus room timers. | Stored in Supabase Postgres under strict RLS. | Authorized members of that specific Space per role. |
| **L4** | Public-by-Link | Client Pulse progress summaries, milestone statuses, curated hours. | Stored in Postgres, served via Edge Function. | Anyone holding unguessable 128-bit token + passcode. |
| **L5** | Operational | Account email, registered device names, app version, aggregated error logs. | Stored in Postgres for authentication and security audits. | User and system operators (audit-logged). |

### 2. Role-Based Visibility Matrix for Shared Spaces (L3)

| Shared Field | Owner | Admin | Member | Guest (Client / Mentor) |
|:---|:---|:---|:---|:---|
| Space Metadata (Name, Icon, Presets) | Edit / Delete | Edit | View | View |
| Shared Tasks & Boards | Create / Edit / Delete | Create / Edit / Delete | Create / Edit / Delete (Own) | View / Comment Only |
| Member Presence State | View | View | View | View |
| Member Planned Focus Duration | View (if shared) | View (if shared) | View (if shared) | Hidden |
| Personal Task Title (Linked Mission) | **HIDDEN** | **HIDDEN** | **HIDDEN** | **HIDDEN** |
| Session Count on Space Tasks | View (if opted-in) | View (if opted-in) | View (if opted-in) | View (if opted-in) |
| App Names, Window Titles, Domains | **NEVER SHARED** | **NEVER SHARED** | **NEVER SHARED** | **NEVER SHARED** |
| Personal Journal, Mood, Memories | **NEVER SHARED** | **NEVER SHARED** | **NEVER SHARED** | **NEVER SHARED** |

### 3. Enforced Code Registry
A TypeScript classification registry will be created at `src/shared/contracts/data_classification.ts`. CI tests will inspect the Drizzle schema and fail if any table or column lacks an explicit classification tag, or if any L0/L1 field is marked as `shareable`.

---

## Consequences

### Positive
- Transparent, mathematically verified privacy: impossible for a team owner or manager to spy on an employee's application usage.
- Strict defense-in-depth: even if a developer makes an accidental UI change, server-side RLS and data contracts reject leaking L0/L1 data.

### Negative / Trade-offs
- Features that users sometimes casually request ("see what app my teammate is in") are explicitly and permanently rejected by design.
