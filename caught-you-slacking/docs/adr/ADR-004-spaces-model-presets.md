# ADR-004: Unified Space Primitive with Type Presets

**Status:** Proposed  
**Date:** 2026-11-21  
**Deciders:** Vikas Gupta, Lead Architect  
**Technical Scope:** Phase 4 (P3) Spaces Architecture, Roles, and Presets  

---

## Context

Collaborative needs vary widely across CaughtYouSlacking's primary audiences:
- **Students:** Study groups, exam countdowns, syllabus checklists.
- **Developers:** Small engineering teams, task boards, heads-down status, GitHub issue linking.
- **Freelancers:** Client projects, milestone approvals, progress pulse pages.
- **General Users:** Accountability partners (buddies), habit circles.

Earlier design iterations envisioned separate database tables and specialized backend modules for each collaboration concept (e.g., `study_groups`, `team_spaces`, `buddy_pairs`, `client_projects`).

However, all of these collaboration types require the exact same core infrastructure: membership management, role-based authorization, invitations, activity streams, real-time presence, and deletion/export lifecycles. Duplicating these across 4–5 modules would create redundant code, disparate schemas, and inconsistent user experiences.

---

## Decision

1. **A Single Unified Space Primitive:**
   - Implement a single `spaces` table and a single `space_members` table in Supabase Postgres.
   - Spaces are private, invite-only collaborative containers capped at 25 members (small teams by design).
   - Module functionality within a Space is toggled via a `modules` JSONB column (`tasks`, `goals`, `plan`, `rooms`, `heads_down`, `pulse`, etc.).

2. **Standard Space Presets:**

| Preset Type | Target Audience | Member Cap | Default Modules Enabled | Distinctive Vocabulary |
|:---|:---|:---|:---|:---|
| **Buddy Pair** | 2 Friends / Partners | 2 | Goals, Check-ins, Rooms | "Buddy", "Goal", "Check-in" |
| **Circle** | Small Interest Groups | 12 | Goals, Rooms, Challenges | "Circle", "Challenge" |
| **Study Squad** | Students / Exam Cohorts | 15 | Plan (Syllabus), Exams, Rooms, Challenges, Resources | "Squad", "Topic", "Exam" |
| **Dev Team** | Small Software Teams | 25 | Tasks & Board, Heads-down, Digest, Templates, GitHub | "Team", "Task", "Cycle" |
| **Client Project** | Freelancer + Client | 1 Owner + Guests | Tasks, Milestones, Client Pulse, Hours Summary | "Client", "Milestone", "Deliverable" |
| **Custom** | General Organizations | 25 | Owner selects modules manually | Standard Generic Terms |

3. **Role Hierarchy:**
   - **Owner:** Full administrative authority, module toggles, ownership transfer, space deletion (requires MFA step-up).
   - **Admin:** Member management, invitation generation, task/milestone management.
   - **Member:** Create, update, and complete tasks, join rooms, participate in challenges.
   - **Guest:** Read-only access to specifically shared items; can comment or approve milestones if enabled.

4. **Preserving Data on Type Change:**
   - Switching a Space's preset type changes only UI defaults and enabled module flags; it **never** deletes existing records.

---

## Consequences

### Positive
- Reduces backend and sync code complexity by ~35%.
- One set of Postgres RLS policies (`app.is_space_member()`) governs all collaboration types.
- UI consistency: all collaborative surfaces share the same mental model and navigation conventions.

### Negative / Trade-offs
- The UI layer must dynamically adapt its terminology based on the active space's preset type.
