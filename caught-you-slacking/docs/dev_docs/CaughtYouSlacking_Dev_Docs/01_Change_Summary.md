# CaughtYouSlacking — What Changed vs Your Original Documents

Your four original files were **not edited**. They are unchanged. Everything below is in **new** files that build on them, override them in places, or add to them.

| Your original document | Status now | Replaced or extended by |
| --- | --- | --- |
| CaughtYouSlacking_Product_Overview.md | Still valid (product vision, personas, principles) | Extended by the P3 Master Plan |
| CaughtYouSlacking_Complete_Product_Implementation_Plan.md | **Partly overridden** (mandatory login, cloud-first P0–P2) | P3 Master Plan + Architecture document |
| CaughtYouSlacking-P3-Plan-Accounts-Sync-and-Teams.md | **Superseded** (ideas kept, structure changed) | P3 Master Plan |
| CaughtYouSlacking_Antigravity_Master_Prompt_Pack-1.md | **Superseded** (detail reused, IDs renumbered) | Prompt Pack v2 (files 00–04) |

New files: `CaughtYouSlacking_P3_Master_Plan.md`, `CaughtYouSlacking_Windows_Application_Architecture.md`, `prompts/00`–`04` and `prompts/CaughtYouSlacking_Prompt_Pack_v2_All.md`.

---

## 1. Product decisions that changed

| Topic | What your docs said | What the new docs say | Why |
| --- | --- | --- | --- |
| Login | Overview and old pack: optional. Implementation Plan: **mandatory, no guest mode** | **Optional.** Local Mode stays complete and free; an account unlocks Spaces, Rooms and Sync | You already shipped P0–P2 local-first; forcing login would break existing users and the privacy promise |
| Where data lives | Implementation Plan: cloud is the system of record; P0–P2 re-platformed onto sync first | **Local SQLite stays the source of truth.** Cloud added beside it; three data tiers (local-only, personal-private, shareable) | Re-platforming every working feature first is the riskiest move and delays anything users see |
| Activity data in the cloud | Implementation Plan: app/domain segments can sync after consent | **Never synced.** App names, window titles and domains never leave the PC or get shared | Core differentiator: "accountability without surveillance" |
| Groups, teams, partners, clients | Separate modules (partners, study groups, Team Spaces, client links) | **One "Space" primitive with presets:** Buddy Pair (2), Circle (12), Study Squad (15), Dev Team (25), Client Project, Custom | About a third less build effort, one consistent UX |
| Sync | Old P3 plan: team data "does not need the sync engine"; personal sync separate | **One Sync Core used twice:** team sync in R2 (server-authoritative), personal sync in R4 (local-first, HLC) | Same outbox, change log, cursors and conflict tooling, built once |
| Sync engine choice | Not decided | **Custom thin engine** on better-sqlite3/Drizzle, after a 3-day PowerSync spike (ADR-005) | Fits the existing DB; avoids lock-in unless the spike proves otherwise |
| Change ordering | Old P3 plan: "monotonically increasing cursor" | **Per-Space `change_seq` assigned under a row lock** | A plain `bigserial` cursor can skip rows committed out of order |
| Age policy | Not fixed | **Accounts 18+ at launch;** under-18 users use Local Mode until a verifiable parental-consent flow exists (India DPDP rules) | Legal risk |
| Room chat | Not specified | **No free-text chat in Focus Rooms v1;** fixed reactions only | Moderation cost and safety |
| Release plan | Old P3 plan: phases −1 to 7, four releases in a different grouping | **Four releases:** R1 Accounts + Focus Rooms · R2 Spaces + Team Sync · R3 Study/Dev/Freelancer packs + Web companion · R4 Personal sync, encryption, billing, signed updates | Each release is usable alone; validate before investing in the next |
| Auth providers | Google + email (Auth plan) | Email/password, email 6-digit code, **Google, GitHub, Microsoft**, TOTP MFA with aal2 step-up, device list and revoke, app lock (PIN / Windows Hello) | Developers want GitHub; students and companies use Microsoft |
| AI | Not in scope | Still **out of scope**; Scout stays deterministic and authored | Unchanged principle, now explicit |

## 2. New features added (not in your docs)

**P0 (Phase 1)**
- P0.12 **Just Start** (one click: workspace + 10-minute starter session), **Global Quick Capture** hotkey, **Work Breadcrumbs** ("where I stopped"), **Return Ramp** (guilt-free welcome back after days away).

**P1 (Phase 2)**
- P1.8 **Profile & Adaptation Centre** (entered / measured / derived insights, "why am I seeing this").
- P1.9 **Scout content system** (dialogue in validated JSON files, CI checks, banned-phrase list, preview tool, line sets reserved for P3).

**P2 (Phase 3)**
- P2.11 **P3 readiness hooks**: domain event bus, UUIDv7 stable IDs, UTC timestamps, soft delete, data-classification registry, feature flags, empty `src/main/cloud/` — no network code.

**P3 (Phase 4)**, beyond your old P3.26–P3.31
- P3.00 ADRs + threat model before any cloud code.
- Sharing Center ("What can X see?") and blocks.
- Pull into my day (shared task → personal Mission Board).
- Focus Pact, buddy check-ins.
- Study Squad pack (syllabus plan, exam countdown, cooperative challenges, co-op Basecamp).
- Dev pack (heads-down status, team quiet hours, async digest, blocker flag, shareable workspace templates without paths, GitHub linking).
- Freelancer pack (Client Pulse share link with token hash/expiry/passcode, approvals, curated hours, invoice export).
- Web companion + PWA + email digests.
- Encryption design (Argon2id recovery key, AES-GCM / XChaCha20), BYO backup storage, restore drills.
- Provider-agnostic billing that never locks local data.

## 3. Prompt pack changes (old pack → v2)

| Change | Detail |
| --- | --- |
| Structure | Each phase now has a **Kickoff** (read-only gap analysis), **one prompt per feature**, and a **Gate** prompt |
| "Verify first" | Every feature prompt starts with STEP 1 — VERIFY FIRST, because your P0–P2 MVP already exists |
| Template | Every prompt has: MODULE, CONTEXT, GOAL, VERIFY FIRST, SCOPE, RULES, DATA, INTERFACES, UX STATES, ACCEPTANCE, OUT OF SCOPE |
| Renumbering | P1.12–P1.18 → P1.1–P1.7 · P2.18–P2.24 → P2.1–P2.7 · P3.26–P3.31 → P3.00–P3.18 (replaced) |
| Cross-cutting X tasks folded in | X.1 → P0.14 · X.2 → P0.13 · X.3 + X.4 → P2.9 · X.5 → P2.8 · X.6 → P2.10 · X.7 → P2 Gate |
| P3 rules | New **P3 Global Contract amendment** pasted into every P3 prompt (optional accounts, cloud code isolated, never upload activity/journal/mood, RLS + pgTAP, 18+, feature flags) |
| Target platform | New rule: **x64 only** (amd64 / x86_64), no 32-bit, no native ARM64 |

## 4. Architecture additions (new document)

Things the Implementation Plan did not define, now specified in the Windows Application Architecture:
- Process and window model (main, main window, floating Scout, Quick Capture, .NET monitor, utility process) with exact security settings.
- Four code layers with dependency rules; composition root; core code never imports cloud code.
- Typed IPC contract (`defineHandler`, Zod in/out, error codes, narrow preload).
- SQLite settings, file locations, table groups with data tiers, migration and backup/restore procedures, retention defaults.
- State machines for focus, break, workspace run, routine job, tracking, recovery, sync.
- Single durable scheduler (no duplicate runs; missed jobs shown, never silently re-run).
- Monitor protocol (versioned JSON lines, watchdog, Win32 APIs) and browser bridge security (pairing token, origin check, fail-open blocking).
- Startup/shutdown/sleep/crash sequences, performance budgets, CI/build/signing, x64 build settings, test setup and full folder layout.

## 5. Things kept exactly as in your docs

- Product identity, personas and Scout's supportive, non-shaming character.
- Stack: Electron, React + TypeScript, better-sqlite3 + Drizzle, .NET monitor, MV3 extension, Supabase, Cloudinary.
- Tracking opt-in, window titles a separate opt-in, domain-only browser data, no keystrokes/screenshots/clipboard.
- One prompt at a time, inspect before changing, test, commit, report skipped checks honestly.
- P0–P2 feature lists (only renumbered and extended).

## 6. Decisions still waiting for you

1. Confirm accounts stay **optional** (this overrides the Implementation Plan).
2. Confirm the **one Space primitive** design.
3. Approve the **sync engine** choice after the PowerSync spike (P3.00).
4. Confirm **18+ accounts** at launch.
