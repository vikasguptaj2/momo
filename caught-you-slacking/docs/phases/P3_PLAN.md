# Phase 4 (P3) Kickoff & Readiness Plan: Accounts, Teams & Sync

**Document:** `docs/phases/P3_PLAN.md`  
**Phase:** Phase 4 (P3) — Accounts, Authentication, Teams and Synchronization  
**Status:** READINESS AUDIT & BASELINE PLAN (READ-ONLY KICKOFF)  
**Date:** 2026-11-21  
**Target Platform:** Windows 10 (22H2+) / Windows 11, x64 only  
**Primary Architectures:** Electron + React + TypeScript + SQLite (better-sqlite3) + Drizzle ORM + Supabase + Cloudinary  

---

## 1. Executive Summary & Operating Contract

This document establishes the audit baseline and implementation plan for **Phase 4 (P3)** of CaughtYouSlacking.

### The P3 Global Contract Amendment
1. **Accounts are strictly OPTIONAL:** Local Mode remains 100% complete, private, and fully offline-capable forever. No feature shipped in P0–P2 requires an account or network connectivity.
2. **Strict Cloud Code Isolation:** All cloud-related logic resides exclusively in `src/main/cloud/**` (and typed payload schemas in `src/shared/contracts/**`). The React renderer never holds auth tokens, never imports `@supabase/supabase-js`, and never contacts Supabase directly. It communicates solely through typed Electron IPC exposing sanitized summaries (`SessionSummary`).
3. **Session & Capability Guards:** Every cloud IPC handler is strictly wrapped by `withSession()` authorization checks (verifying authenticated state, device validity, token freshness, and feature flag enablement).
4. **Zero Surveillance Guarantee:** The personal private tier (activity segments, window titles, browser domains, private journal, approved memories, mood/energy logs, reflection notes, and secrets) is **NEVER** uploaded, synced, or exposed to any team member, space owner, or server operator.
5. **Postgres Row Level Security (RLS) on Every Table:** Server-side authorization is non-negotiable. RLS tests (pgTAP) must verify isolation across tenants and space boundaries. Service role keys exist exclusively in secure Edge Functions.
6. **18+ Age Verification at Launch:** In compliance with DPDP and international data protection laws, cloud accounts are restricted to users 18 years and older at launch until a verifiable parental consent mechanism is audited.
7. **Realtime Topology & Rate Limits:** Private channels with topic-level authorization (`space:<id>`, `room:<id>`, `user:<id>`). Presence updates are strictly throttled and debounced to respect plan limits (5 calls per 30s per client).
8. **No Unmoderated Chat in v1:** Focus Rooms utilize bounded reactions and preset check-in phrases—no free-text chat in v1 to protect user well-being and minimize moderation vulnerability.
9. **Feature Flags & Kill Switches:** All cloud modules operate behind local and remote feature flags (`cloud.enabled`, `spaces.enabled`, `rooms.enabled`, `sync.enabled`), defaulting to OFF. When disabled, zero network calls occur.

---

## 2. Readiness Audit: P2.11 Hooks vs Codebase Reality

A thorough read-only audit of the existing codebase (`caught-you-slacking/src/**`) was conducted to evaluate readiness against the P2.11 prerequisites.

| P2.11 Hook Prerequisite | Target Specification | Current Codebase Status | Gap Assessment & Action Plan |
|:---|:---|:---|:---|
| **P2 Release Baseline** | P0–P2 suites passing, zero regression, baseline recorded. | **P0 100% Qualified (528 tests passing).** P1/P2 engines implemented in main process (`p1.ts`, `p2.ts`, `protection_engine.ts`, `workflow_engine.ts`, `calendar_engine.ts`, `readiness.ts`). | P0 Gate is fully verified (`docs/phases/P0_GATE.md`). P2.11 hooks need formal scaffolding in P3 Foundation before cloud code begins. |
| **Domain Event Bus** | Typed, ordered event bus in main process (`src/main/events/event_bus.ts`) for system events. | **GAP.** Ad-hoc callbacks exist (`companion.emit`, `focusService.setBreakService`, `broadcast()`), but no centralized typed event bus. | Scaffolding required in P3.01: Create `src/main/events/event_bus.ts` with typed events (`task.created`, `task.updated`, `focus.started`, `mission.completed`). Outbox will subscribe to this bus. |
| **Stable IDs (UUIDs)** | All syncable entities use UUIDs rather than auto-increment integers. | **ALIGNED.** `projects`, `tasks`, `workspace_presets`, `routines` use `text('id').primaryKey()` populated with UUIDs. | Tables already use text UUIDs. Will adopt timestamp-sortable UUIDv7 for mutations and new sync records to guarantee deterministic ordering. |
| **Soft Deletes (`deleted_at`)** | Syncable tables include `updated_at` (UTC ISO/ms) and `deleted_at` (nullable text) for tombstones. | **PARTIAL GAP.** `tasks` and `projects` have `updated_at`. `tasks` has `is_archived` integer, but lacks `deleted_at`. `projects`, `workspace_presets`, `routines` lack `deleted_at`. | Additive migration required in P3.01: Add `deleted_at TEXT NULL` to `projects`, `tasks`, `workspace_presets`, and `routines`. Tombstones must be retained for 30 days to sync deletions. |
| **Data Classification Registry** | In-code registry classifying every table/column as `local_only`, `personal_private`, or `shareable`. | **GAP.** No formalized classification registry in `src/shared/`. | Create `src/shared/contracts/data_classification.ts` in P3.01 with unit tests verifying that personal data (activity, window titles, domains, mood, journal) can never be tagged as `shareable`. |
| **Local Feature Flags** | Local feature flag service defaulting all cloud capabilities to OFF. | **GAP.** `src/main/services/feature_flags.ts` does not yet exist. | Implement `src/main/services/feature_flags.ts` in P3.01 with keys: `cloud.enabled`, `cloud.auth`, `cloud.rooms`, `cloud.spaces`, `cloud.sync`. Default: all `false`. Zero network requests when `cloud.enabled = false`. |
| **Cloud Module Directory** | Dedicated `src/main/cloud/` directory with strict encapsulation and `README.md`. | **GAP.** Directory does not exist yet. | Scaffold `src/main/cloud/` with architectural boundaries and documentation in P3.01. |

---

## 3. Decisions Still Open (From P3.00)

Before executing cloud code in P3.01+, the following Architecture Decision Records (ADRs) must be authored and accepted:

1. **ADR-001: Optional Accounts, Complete Local Mode, and 18+ Age Gate**
   - *Question:* How do we enforce that accounts remain strictly optional while ensuring zero data lock-in?
   - *Decision Target:* Local Mode remains default; signing in creates an `account_binding` record that attaches local profile metadata without uploading existing data. 18+ verification prompt displayed at signup.
2. **ADR-002: Backend Architecture & Environments (Supabase + Cloudinary)**
   - *Question:* How are development, staging, and production environments isolated?
   - *Decision Target:* Supabase project (`https://odvrowdqlsqhwzcprvhk.supabase.co`) with forward-only SQL migrations in `supabase/migrations/`, local Supabase CLI for development/tests, and Cloudinary for avatar/space media.
3. **ADR-003: Data Tiers and Sync Matrix**
   - *Question:* Which tables and columns belong to `local_only`, `personal_private`, and `shareable`?
   - *Decision Target:* Activity segments, window titles, domains, journal, reflections, mood check-ins are strictly `local_only` (or client-side encrypted in R4). Only Space tasks, milestones, goals, and presence states are `shareable`.
4. **ADR-004: Unified Space Primitive with Type Presets**
   - *Question:* Should Buddy Pairs, Circles, Study Squads, Dev Teams, and Client Projects be separate modules?
   - *Decision Target:* A single `spaces` table with JSONB module toggles and preset templates (Buddy Pair: cap 2; Circle: cap 12; Study Squad: cap 15; Dev Team: cap 25; Client Project: 1 owner + guests).
5. **ADR-005: Sync Engine Spike (Custom Thin Engine vs PowerSync)**
   - *Question:* Build a custom thin outbox engine or embed PowerSync?
   - *Decision Target:* Spike results dictate a **Custom Thin Engine** (`sync_outbox` + `sync_push`/`sync_pull` RPCs + per-Space `change_seq`). Eliminates dual-database overhead in Electron and guarantees strict RLS alignment without third-party licensing risks.
6. **ADR-006: Field-Level Last-Write-Wins (LWW) and Conflict Resolution**
   - *Question:* How are concurrent edits resolved across offline clients?
   - *Decision Target:* Scalar metadata (status, priority, due date) resolves via field-level LWW with server arrival order. Free-text fields (descriptions) preserve both versions with user-facing conflict resolution cards.
7. **ADR-007: Encryption Architecture**
   - *Question:* When and how is encryption applied?
   - *Decision Target:* TLS in transit + AES-256 at rest for team data. Optional end-to-end encryption (E2EE) using Argon2id-derived recovery keys and AES-GCM/XChaCha20-Poly1305 for personal private data in Release 4.
8. **ADR-008: Supabase Realtime Topology & Throttling**
   - *Question:* How do we avoid hitting connection and message rate limits?
   - *Decision Target:* A single multiplexed WebSocket per desktop client. Private authorized channels (`space:<id>`, `room:<id>`, `user:<id>`). Client presence updates debounced to ≤1 event per 5 seconds. Realtime acts as an invalidation signal; data is fetched via Postgres RPCs.
9. **ADR-009: Minors Policy & Data Privacy Compliance (DPDP & GDPR)**
   - *Question:* What are the legal constraints around student users and minors?
   - *Decision Target:* Formal 18+ declaration required during account registration. Under-18 users are directed to 100% offline Local Mode until an audited parental consent flow is engineered.

---

## 4. Comprehensive Risk Register

| Risk ID | Category | Threat / Vulnerability | Impact | Mitigation Strategy |
|:---|:---|:---|:---|:---|
| **RSK-01** | Security / Auth | **Windows Protocol Handler Hijack (`caughtyouslacking://`)**<br>Malicious local applications could attempt to register or intercept the custom URI scheme callback. | High | - Validate random `state` nonce and `code_verifier` with strict 5-minute expiration.<br>- Reject any callback whose state does not match memory.<br>- Use `app.setAsDefaultProtocolClient` with sanitized arguments.<br>- Support RFC 8252 loopback server as fallback. |
| **RSK-02** | Security / Auth | **Second-Instance Argv Injection on Windows**<br>When deep links launch a second instance, unvalidated CLI flags could be injected into Electron. | High | - In `app.on('second-instance')`, rigorously parse and sanitize `commandLine` arguments.<br>- Validate that the URL matches exact regex `^caughtyouslacking://auth/callback\?` before processing.<br>- Discard all non-URL arguments. |
| **RSK-03** | Privacy / Security | **Postgres Row Level Security (RLS) Leaks**<br>Misconfigured SQL policies could expose tasks or members across unrelated spaces. | Critical | - Every table has `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`.<br>- Default policy is strict DENY.<br>- Multi-tenant isolation verified with pgTAP tests before every migration.<br>- Write mutations go through security-definer RPCs that explicitly re-verify `is_space_member()`. |
| **RSK-04** | Security / Process | **Renderer Token Leakage**<br>Compromised UI dependencies (XSS) could steal Supabase access/refresh tokens. | Critical | - Supabase client resides exclusively in Electron main process.<br>- Tokens stored in encrypted OS safeStorage (Windows DPAPI).<br>- ContextBridge only exposes sanitized `SessionSummary` (`userId`, `displayName`, `avatarUrl`, `aal`). |
| **RSK-05** | Reliability / Sync | **Offline Sync Storms & Clock Skew**<br>A client reconnecting after weeks offline could flood the database or overwrite newer changes due to false local clock times. | Medium | - Mutations queued in SQLite `sync_outbox` sent in bounded batches (max 100).<br>- Server maintains monotonic `change_seq` per Space; server arrival order determines sequence.<br>- Monotonic UUIDv7 ensures unique idempotency keys (`mutation_id`). |
| **RSK-06** | Financial / Scale | **Supabase Realtime Quota Exhaustion**<br>Active Focus Rooms sending timer ticks every second could exceed message quotas (100 msgs/sec free, 500 msgs/sec pro). | High | - Timer state is computed locally from `started_at` server timestamp.<br>- Zero periodic timer ticks sent over WebSocket.<br>- Broadcasts sent only on state transitions (`started`, `paused`, `completed`, `reaction`). |
| **RSK-07** | Safety / Trust | **Harassment via Unmonitored Focus Rooms**<br>Hostile users could harass others in study/focus rooms. | High | - Strictly invite-only rooms (no public discovery in v1).<br>- No free-text chat: only 4 bounded emoji reactions and preset check-in chips.<br>- Instant one-click Kick/Block and Report tools.<br>- Blocks instantly hide presence and revoke access across all rooms. |
| **RSK-08** | Regulatory | **DPDP Non-Compliance Regarding Minors**<br>India's Digital Personal Data Protection Act requires verifiable parental consent for processing data of minors. | Critical | - Cloud account signup requires affirmative declaration of 18+ age.<br>- Minors continue to have unrestricted access to full offline Local Mode.<br>- No student data collected in cloud without future parental consent flow. |

---

## 5. Four-Release Roadmap & Milestones

```mermaid
flowchart TD
    subgraph Foundation["P3 Foundation (Architecture & Infrastructure)"]
        F1["P3 Kickoff: Readiness Audit (Read-Only)"] --> F2["P3.00: 9 ADRs + Cloud Threat Model"]
        F2 --> F3["P3.01: Supabase Setup, Base Schema, CI, Cloud Skeleton"]
    end

    subgraph R1["Release 1: Accounts & Focus Together"]
        R1A["P3.02: Auth Part 1 (Email, Google, GitHub, PKCE, Deep Links)"] --> R1B["P3.03: Auth Part 2 (Microsoft, MFA, Devices, App Lock)"]
        R1B --> R1C["P3.04: Profiles, Local Data Attachment & Cloudinary"]
        R1C --> R1D["P3.05: Connections & Sharing Center"]
        R1D --> R1E["P3.06: Focus Rooms (Body-Doubling, Shared Timers)"]
        R1E --> R1Gate["Gate R1: Release Qualification"]
    end

    subgraph R2["Release 2: Spaces & Team Sync"]
        R2A["P3.07: Spaces Core & Member Roles"] --> R2B["P3.08: Sync Core (Outbox, RPCs, Cursors)"]
        R2B --> R2C["P3.09: Team Tasks, Board & Conflict Resolution"]
        R2C --> R2D["P3.10: Linked Missions, Buddies & Check-ins"]
        R2D --> R2Gate["Gate R2: Release Qualification"]
    end

    subgraph R3["Release 3: Persona Packs & Web Companion"]
        R3A["P3.11: Study Squad Pack (Plan, Exams, Co-op)"] --> R3B["P3.12: Dev Pack (Heads-down, Standup Digest, GitHub)"]
        R3B --> R3C["P3.13: Freelancer Pack (Client Pulse, Hours Export)"]
        R3C --> R3D["P3.14: Web Companion (PWA, Spaces, Rooms)"]
        R3D --> R3Gate["Gate R3: Release Qualification"]
    end

    subgraph R4["Release 4: Personal Sync & Scale"]
        R4A["P3.15: Personal Multi-Device Sync & Leases"] --> R4B["P3.16: Client-Side Encryption & Cloud Backup"]
        R4B --> R4C["P3.17: Trust, Safety & Entitlements"]
        R4C --> R4D["P3.18: Signed Updates & Windows Production Packaging"]
        R4D --> R4Gate["Gate R4: Final Release Qualification"]
    end

    Foundation --> R1
    R1Gate --> R2
    R2Gate --> R3
    R3Gate --> R4
```

---

## 6. Verification and Readiness Sign-Off

- **Code Inspection Complete:** Verified that zero existing P0/P1/P2 logic was broken or modified.
- **Master Plan Preserved:** All 18 modules mapped into 4 distinct, staged release milestones.
- **Next Immediate Action:** Await user confirmation of this Kickoff Plan, then proceed to **P3.00 (ADRs and Threat Model)**.
