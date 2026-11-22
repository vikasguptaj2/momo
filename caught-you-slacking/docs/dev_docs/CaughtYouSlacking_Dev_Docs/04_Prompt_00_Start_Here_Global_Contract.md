# CaughtYouSlacking — Antigravity Prompt Pack v2

## 00 · Start Here: How to Use, Global Contract and Audit Prompt

**Prepared for:** Vikas Gupta · 20 November 2026
**Covers:** P0 (Phase 1), P1 (Phase 2), P2 (Phase 3), P3 (Phase 4)
**Replaces:** the P0–P3 prompts in the earlier Antigravity Master Prompt Pack. Feature IDs are renumbered per phase (P0.0–P0.14, P1.1–P1.9, P2.1–P2.11, P3.00–P3.18). A mapping to the old IDs is in Section 5.

---

## 1. Files in this pack

| File | Phase | What it contains |
| --- | --- | --- |
| `00_Start_Here_Global_Contract.md` | All | How to use, Global Contract, prompt template, Prompt 00 audit |
| `01_P0_Core_Daily_Loop_Prompts.md` | Phase 1 — P0 | Kickoff, 15 feature prompts, phase gate |
| `02_P1_Scout_Relationship_Prompts.md` | Phase 2 — P1 | Kickoff, 9 feature prompts, phase gate |
| `03_P2_Advanced_Productivity_Prompts.md` | Phase 3 — P2 | Kickoff, 11 feature prompts, phase gate |
| `04_P3_Accounts_Teams_Sync_Prompts.md` | Phase 4 — P3 | Kickoff, 19 feature prompts, release gates |

## 2. How to use this pack

1. Open the **existing** `caught-you-slacking` repository in Antigravity. Never start a new project.
2. Paste the **Global Contract** (Section 3) once as project instructions. If Antigravity does not retain it, paste it before every prompt.
3. Run **Prompt 00** (Section 6) once. It produces `docs/IMPLEMENTATION_AUDIT.md`, which every later prompt reads.
4. For each phase, run in this order:
   - the **Phase Kickoff** prompt (read-only gap analysis for that phase),
   - each **feature prompt**, one at a time, in numeric order,
   - the **Phase Gate** prompt (qualification and sign-off).
5. After each prompt: review the diff, run the tests yourself, then commit (`git commit -m "P0.5 focus engine hardening"`). Do not paste the next prompt until the current one is accepted.
6. Because your MVP already implements P0–P2, every feature prompt begins with **"Step 1 — Verify first."** If a feature is already complete, Antigravity must prove it with code references and tests, then only close real gaps. It must never rebuild a working feature.
7. If Antigravity reports "blocked by external setup" (OAuth app, certificate, Supabase project, Windows machine), do that setup yourself and re-run only the blocked checks.

## 3. Global Contract (paste as project instructions)

```text
You are extending the existing CaughtYouSlacking repository IN PLACE. This is not a greenfield rewrite.

PRODUCT
CaughtYouSlacking is a Windows-first, local-first personal productivity and accountability companion.
Scout is a supportive deterministic companion — never a supervisor, judge, therapist or surveillance agent.
Core loop: Plan a mission → Prepare a workspace → Work with Scout → Recover from interruptions →
Complete meaningful work → Reflect → Review progress. Audiences: students, developers, freelancers,
and general users. P3 adds OPTIONAL accounts, Spaces (teams/squads/buddies/client projects),
Focus Rooms and sync — "work alongside people, not under watch".

STACK TO PRESERVE
- Electron + electron-vite; React + TypeScript renderer; Electron main owns privileged work.
- Narrow typed contextBridge/preload API is the only renderer→main boundary. Never expose ipcRenderer.
- SQLite via better-sqlite3 + existing Drizzle schema; Zod validation at every IPC boundary.
- Existing C#/.NET Windows foreground/idle monitor (newline-delimited JSON).
- Existing Chrome/Edge MV3 extension + loopback-only bridge.
- Existing Google/Microsoft calendar OAuth (PKCE) with tokens in Electron safeStorage.
- Vitest for tests; electron-builder NSIS for Windows x64 packaging.

TARGET ARCHITECTURE
- x64 only (amd64 / x86_64) on Windows 10 22H2+ and Windows 11. No 32-bit x86, no native ARM64.
- Electron --arch=x64; native modules (better-sqlite3) rebuilt for win32-x64; .NET monitor published
  with -r win-x64 and <PlatformTarget>x64</PlatformTarget>; electron-builder win target nsis arch [x64].
- CI fails if any shipped .exe/.node is not x64 (PE machine 0x8664). Startup guard checks process.arch.
- P3 only: Supabase (Auth, Postgres+RLS, Realtime, Edge Functions, Storage) and Cloudinary for images.
  All cloud code lives in src/main/cloud/** and supabase/**. P0–P2 services never import Supabase.

DO NOT
- Replace Electron, SQLite, Drizzle, React or the .NET monitor.
- Rewrite pages, navigation, CSS or schema because you prefer another design.
- Remove routes, features, settings, migrations, Scout assets or user data.
- Drop, reset, recreate or destructively reseed any database.
- Build a duplicate of a capability an existing service already owns.
- Mass-rename tables, IPC channels or stored identifiers.

PRIVACY AND TRUST (NON-NEGOTIABLE)
- Activity tracking OFF by default; window-title capture is a separate opt-in, OFF by default.
- Browser awareness is domain-only and separately opt-in.
- Never collect keystrokes, screenshots, clipboard, camera, microphone, full URLs or page content.
- P0–P2 make no network calls except existing calendar provider APIs and the loopback bridge.
  No telemetry, no AI/LLM, no cloud upload in P0–P2.
- Mood is self-reported only. Foreground time is observed app time, never proof of attention or output.
- No punishment for missed days, breaks or inactivity. No streak shame. Never reward raw screen time.
- P3: accounts are optional; Local Mode stays complete. Sharing is off by default, per field, per
  person/Space, instantly revocable. App names, window titles, domains, journal and mood are NEVER
  shareable. No role (owner/admin/operator) can view a person's personal activity.
- Never silently enable startup, background monitoring, strict blocking, sync, telemetry or notifications.

ENGINEERING RULES
- Read existing code first; reuse services, types, validators, IPC patterns, components and styles.
- Business logic in main-process services, not React components.
- shell:false for every process launch; validate paths, args and working directories.
- Parameterized SQL; transactions for multi-table writes; indexes/constraints where justified.
- Migrations are forward-only, additive, idempotent and tested from an existing P0/P1/P2 database copy.
- Handle restart, crash, sleep/resume, DST, timezone changes, clock changes, duplicate ticks,
  partial failures and network outages where relevant. Make retried operations idempotent.
- Every UI control performs a real action. No dead buttons, fake data, demo metrics or hidden TODOs.
- Provide loading, empty, validation, permission-denied, offline, error, success and destructive-confirm states.
- Tests: unit + integration + UI-level for meaningful behaviour, including migration, privacy, failure
  and regression cases. P3 adds pgTAP RLS tests for every table and role.
- Update docs: feature status, module registry, architecture, database, privacy, release notes.
- Never claim a test, build, Windows check, OAuth flow, extension enforcement or installer passed
  unless you actually ran it and saw it pass. List skipped checks with reasons.

STATUS VOCABULARY (use exactly)
Implemented and verified · Implemented, runtime-unverified · Partial · Missing · Blocked by external setup

DEFINITION OF DONE
Data model/migration + validated service logic + IPC/preload contract + renderer UI + privacy/permission
behaviour + error handling + tests + docs + acceptance criteria are ALL connected. A screen or a table alone
is not completion.

WORK METHOD FOR EVERY PROMPT
1. Verify: inspect current implementation; list exact gaps with file/symbol references.
2. Plan: short plan + files likely to change. If a requirement conflicts with these rules or needs an
   unapproved external service, STOP and write an ADR in docs/decisions/ with options.
3. Implement the smallest coherent vertical slice.
4. Test: npm run typecheck, npm test, relevant suites, npm run build; native/Windows checks if available.
5. Fix regressions you introduced.
6. Report: changed files, behaviour, tests run + results, skipped checks, limitations, next dependency.
7. Stop. Do not start the next module.
```

## 4. Standard feature-prompt template

Every feature prompt in this pack follows this shape, so you can also write new ones yourself:

```text
MODULE: <ID> — <Name>
CONTEXT: what already exists and which docs/files to read.
GOAL: one sentence.
STEP 1 — VERIFY FIRST: inspect, write a gap list into docs/IMPLEMENTATION_AUDIT.md (section for this ID).
          If complete, prove it (code refs + passing tests) and stop after closing small gaps.
SCOPE: detailed feature bullets.
RULES: privacy, safety and product rules specific to this module.
DATA: migrations (local and/or Supabase).
INTERFACES: service, IPC, preload, renderer.
UX STATES: loading/empty/error/offline/permission states required.
ACCEPTANCE: testable criteria.
OUT OF SCOPE: what not to build now.
REPORT BACK: per Global Contract.
```

## 5. ID mapping (old pack → this pack)

| This pack | Old pack | Name |
| --- | --- | --- |
| P0.0–P0.11 | P0.0–P0.11 | Same names |
| P0.12 | (Complete Plan "Additional P0 improvements") | Just Start, Quick Capture, Breadcrumbs, Return Ramp |
| P0.13 | X.2 | Notification center |
| P0.14 | X.1 | Global search, command palette, bulk actions |
| P1.1–P1.7 | P1.12–P1.18 | Relationship, Journal, Rituals, Animation, Basecamp, Weekly review, Accessibility |
| P1.8 | (Complete Plan P1.8) | Profile & Adaptation Centre (local, deterministic) |
| P1.9 | — | Scout content system and dialogue tooling |
| P2.1–P2.7 | P2.18–P2.24 (roadmap 19–25) | Automation, Workspaces, Browser, Calendar, Protection, Analytics/backup, Customization |
| P2.8 | X.5 | Diagnostics, performance, supportability |
| P2.9 | X.3 + X.4 | Security hardening + privacy dashboard and data lifecycle |
| P2.10 | X.6 | Internationalization and time correctness |
| P2.11 | — | P3 readiness hooks (domain events, stable IDs, no network) |
| P2 Gate | X.7 | Release qualification |
| P3.00–P3.18 | P3.26–P3.31 (replaced) | See P3 Master Plan Section 19 |

## 6. Prompt 00 — Repository audit and baseline (run once, read-only)

```text
MODULE: 00 — Repository audit and baseline. READ-ONLY. Do not change source files.

Inspect the whole repository, not just README files. Read at minimum:
- package.json, electron-vite/electron-builder/tsconfig/vitest configs;
- every doc in docs/ (roadmap, P0/P1/P2 implementation notes, architecture, database, privacy, testing,
  module registry, delivery notes);
- src/main (index, ipc, every service), src/preload, src/shared (types, validation);
- Drizzle schema, storage layer and every migration;
- renderer App, every page, companion components and styles;
- native WindowsMonitor project; browser-extension manifest/background/popup/options; installer config;
- the attached product docs: Product Overview, Complete Implementation Plan, P3 Master Plan.

Produce docs/IMPLEMENTATION_AUDIT.md containing:
A. Architecture map: processes, windows, services, IPC channels, data flows (monitor → services → SQLite
   → IPC → UI → Scout), bridge and calendar flows.
B. Feature matrix for every ID in this pack (P0.0–P0.14, P1.1–P1.9, P2.1–P2.11, P3.00–P3.18). For each
   feature: status (status vocabulary), code references (file + symbol/table/IPC channel), end-to-end
   wiring check (schema → service → IPC → preload → renderer → test), privacy implications, existing
   tests and whether they ran, remaining gaps, external dependencies.
C. Build/test baseline: run npm ci (only if lockfile exists and no version edits needed), typecheck,
   test, build. Record exact commands, outputs and failures. Do not edit lockfiles to force success.
D. Migration and data-loss risks (list each migration, idempotency, tested-from-old-schema yes/no).
E. Security and privacy risks (Electron window settings, IPC validation, process launch, bridge,
   tokens, logs).
F. External setup list (OAuth apps, extension install, .NET publish, code signing, Supabase, Cloudinary).
G. Dependency-ordered backlog mapping each gap to a prompt ID in this pack.
H. "Do not rebuild" list: features complete and verified.

Finish with a 10-line summary and wait for the next prompt.
```
