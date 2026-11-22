# CaughtYouSlacking — Phase 2 (P1) Prompts

## Scout Relationship, Memory and Motivation

**Phase goal:** Scout becomes a real companion: a personality that grows with the user, a private journal with memories the user approves, rituals, earned rewards, a weekly review, full accessibility, and a transparent adaptation centre. Everything is local and deterministic.

**Order:** P1 Kickoff → P1.1 → … → P1.9 → P1 Gate.

| ID | Feature | Depends on |
| --- | --- | --- |
| P1 Kickoff | Phase gap analysis | P0 Gate |
| P1.1 | Personality and relationship progression | P0.8 |
| P1.2 | Journal and user-approved memory | P0.9 |
| P1.3 | Rituals and scheduling | P0.4, P0.13 |
| P1.4 | Animation, gestures, sound, optional voice | P0.8 |
| P1.5 | Adventure, Basecamp and earned unlocks | P1.1 |
| P1.6 | Weekly review and next-week plan | P0.10 |
| P1.7 | App-wide accessibility | All UI |
| P1.8 | Profile and Adaptation Centre | P1.1–P1.6 |
| P1.9 | Scout content system and dialogue tooling | P1.1, P1.4 |
| P1 Gate | Phase qualification | All |

Phase-wide rules (add to every P1 prompt): no LLM or remote dialogue; no inferred emotions or diagnoses; no affection loss, guilt, streak pressure or loot boxes; all memory is user-approved; everything works offline.

---

## P1 Kickoff — Phase gap analysis (read-only)

```text
MODULE: P1 Kickoff — Phase 2 gap analysis. READ-ONLY.

Confirm docs/phases/P0_GATE.md shows P0 passed (if not, list blockers and stop).
For P1.1–P1.9 write docs/phases/P1_PLAN.md with: current status + code refs, gaps, risks (privacy of
journal/memory, accessibility, content quality), effort, order, characterization tests needed.
List every place Scout text is currently hard-coded (needed for P1.9) and every UI surface that lacks
keyboard/screen-reader support (needed for P1.7).
Do not change code. Summarize the top 10 gaps and wait.
```

---

## P1.1 — Personality and relationship progression

```text
MODULE: P1.1 — Scout personality and relationship progression
CONTEXT: companion service (P0.8), relationship/companion state tables if present.
GOAL: Scout feels like it knows the user a little better over time — without manipulation.

STEP 1 — VERIFY FIRST.

SCOPE
Personality
- Styles: supportive, concise, playful, cheeky (reuse enum); user can switch anytime; preview a sample.
- Line selection chooses from style-specific variants; fall back to neutral if missing.
Relationship
- Levels (e.g., New Friend → Trail Buddy → Campmate → Trusted Partner → Basecamp Legend; reuse
  existing names if present). Points come only from positive, real actions: completed focus sessions,
  reflections, finished missions, returning after a break, rituals completed.
- Points never decrease. No "Scout is sad you left". Missed days only change greeting tone to warm.
- Level-ups unlock content (dialogue branches, Basecamp items in P1.5) and show a one-time moment
  that never interrupts a running focus session (queued until session ends).
- Daily point caps to discourage grinding; transparent "How Scout's friendship grows" explainer.
- Milestones: first session, 10 sessions, first weekly review, 7 different days used (not streaks), etc.

DATA: relationship_state (level, points, updated_at), relationship_events (source, points, ref, at).
Points are derived from events (recomputable); idempotent per source event.
INTERFACES: companion:relationship:get, companion:style:set, domain-event subscribers.

ACCEPTANCE: points never decrease (property test), duplicate event idempotency, daily cap, level-up
queued during focus, style switch changes lines immediately, explainer reachable, recompute from events
equals stored totals.
```

---

## P1.2 — Journal and user-approved memory

```text
MODULE: P1.2 — Journal and Scout memory
CONTEXT: journal/memory tables if present; mood and reflections (P0.9).
GOAL: a private journal, and memories Scout can mention only because the user said yes.

STEP 1 — VERIFY FIRST.

SCOPE
Journal
- Entries: text (bounded), optional mood/energy link, tags, pinned flag, created/updated.
- Create, edit, delete (confirm), search (FTS), filter by tag/date/pinned, paginate (no full load).
- Prompts: optional daily/weekly journaling prompts from an authored list.
Memory
- Scout may PROPOSE a memory from explicit user input (e.g., goal set, reflection note, "remember
  this" action). The user approves, edits or rejects. Rejected proposals are not stored.
- Memory types: goal, preference, win, note. Each shows source and date.
- Memory centre: list, edit, delete, pin, "Scout may mention this" toggle.
- Scout uses only approved, mention-enabled memories in authored templates
  ("Last week you wanted to finish {goal}. One step today?").
Rules: journal/memory text never in logs, notifications (unless previews on), diagnostics or export
without explicit inclusion; never shared or synced (P3 contract: personal private tier).

ACCEPTANCE: CRUD, FTS sync, pagination with 2,000 entries, approval flow (approve/edit/reject),
mention toggle respected, deletion removes from search index, log redaction test.
```

---

## P1.3 — Rituals and scheduling

```text
MODULE: P1.3 — Rituals (start-of-day, shutdown, weekly) and simple scheduling
CONTEXT: routines (P0.4), notifications (P0.13), Scout (P0.8).
GOAL: gentle, repeatable rituals that make starting and stopping work easy.

STEP 1 — VERIFY FIRST.

SCOPE
- Built-in rituals: Morning plan (pick primary mission, check energy), Shutdown (breadcrumbs, carry
  forward, short reflection), Weekly review entry point (P1.6), Study warm-up, Code warm-up.
- Custom rituals reuse routine steps; ritual = routine + schedule + Scout script.
- Scheduling: time of day + weekdays (respect timezone and DST via shared time utility); reminder
  through NotificationService; skip/snooze/run now.
- Missed rituals (app closed): show once on next launch as "available", never as "missed".
- Ritual completion records history; contributes relationship points (P1.1).
Rules: the app only runs schedules while it is running; say so in UI ("Runs while CaughtYouSlacking is
open"). Quiet hours suppress reminders.

ACCEPTANCE: schedule tests incl. DST, quiet hours suppression, missed-while-closed behaviour, skip/
snooze, completion history, no duplicate reminder after restart.
```

---

## P1.4 — Animation, gestures, sound and optional voice

```text
MODULE: P1.4 — Scout motion, interaction, sound and optional voice
CONTEXT: floating Scout window and expression assets.
GOAL: Scout feels alive while staying calm, light and accessible.

STEP 1 — VERIFY FIRST.

SCOPE
- Expression state machine with smooth transitions (idle, happy, thinking, focused, sleepy, proud,
  concerned, celebrating); idle micro-animations at low frequency.
- Gestures: click (open menu), double-click (quick action), drag (move), hover (small reaction),
  right-click (context menu). All also keyboard-reachable from the main window.
- Sound: optional, off by default, volume control, per-category toggles, respects OS mute and quiet
  hours.
- Voice (optional): local OS text-to-speech for Scout lines, off by default; reads exactly the shown
  text (truthful — never says something different from the screen).
- Respect prefers-reduced-motion and an in-app "reduce motion" toggle; pause animation when window
  hidden or on battery saver.
- Performance budget: floating window idle CPU <1%, memory documented.

ACCEPTANCE: state transitions, reduced motion disables non-essential animation, sound/voice default
off, quiet hours mute, CPU budget measured, gestures have keyboard equivalents.
```

---

## P1.5 — Adventure, Basecamp and earned unlocks

```text
MODULE: P1.5 — Adventure path and Basecamp
CONTEXT: relationship progression (P1.1).
GOAL: a cosy, visible reward for showing up — earned, never bought, never random.

STEP 1 — VERIFY FIRST.

SCOPE
- Adventure path: a map of camps/landmarks reached through relationship levels and milestones.
- Basecamp: Scout's camp the user decorates with unlocked items (tent, lantern, campfire, plants,
  seasonal decor). Place, move, hide items; layout saved.
- Unlock rules are fully visible ("Unlocks at Campmate" / "after 5 weekly reviews").
- No loot boxes, no random drops, no paid items, no timers that pressure users, no loss of items.
- Celebration moment on unlock (queued until focus ends; reduced-motion friendly).
- Prepare the item catalogue as data (id, name, art, unlock rule, layer) so P3 co-op Basecamp can reuse it.

DATA: basecamp_items_unlocked, basecamp_layout (item_id, x, y, z, hidden).
ACCEPTANCE: unlock rules deterministic from events, no removal of unlocked items, layout persistence,
catalogue validation (Zod), celebration queued during focus.
```

---

## P1.6 — Weekly review and next-week plan

```text
MODULE: P1.6 — Weekly review
CONTEXT: reports (P0.10), missions (P0.3), reflections and journal.
GOAL: a 5-minute weekly reflection that turns into next week's plan.

STEP 1 — VERIFY FIRST.

SCOPE
- Week summary (week-start preference): focus totals, missions completed/carried, breaks, recovery
  outcomes, top projects, mood/energy trend (self-reported only, if the user includes it).
- Guided steps: wins (pick or write), what got in the way (choices + note), one change for next week,
  choose up to 3 weekly goals, pre-pick primary missions for upcoming days (optional).
- Saves a weekly_review record; optional journal entry and memory proposal (P1.2 approval flow).
- Comparisons only to the user's own past weeks; neutral language; no grades.
- Export the review as Markdown.

ACCEPTANCE: week boundary tests (Sunday/Monday start, timezone), summary matches fixtures, guided
flow skippable per step, plan items created without duplicates, Markdown export.
```

---

## P1.7 — App-wide accessibility

```text
MODULE: P1.7 — Accessibility (WCAG 2.2 AA target)
GOAL: everyone can use every feature with keyboard, screen reader, zoom and reduced motion.

STEP 1 — VERIFY FIRST: run axe (or equivalent) on every route; list failures.

SCOPE
- Full keyboard navigation, visible focus rings, logical tab order, skip links, no keyboard traps.
- Semantic roles and labels; live regions for timers (polite, throttled), notifications and toasts.
- Colour contrast ≥4.5:1 text, 3:1 UI; never colour-only meaning (productive/distracting also icons).
- Text scaling to 200% without loss; respects OS high contrast; reduced motion everywhere.
- Drag-and-drop always has keyboard alternatives (missions, Basecamp, board later).
- Accessible charts: table view or text summary.
- Add automated a11y checks to CI for key routes.

ACCEPTANCE: zero critical/serious axe violations on all routes; keyboard-only completion of the P0
journey; NVDA spot-check script documented; CI check passing.
```

---

## P1.8 — Profile and Adaptation Centre

```text
MODULE: P1.8 — Profile and Adaptation Centre
CONTEXT: profile (P0.1), reports, relationship, memory.
GOAL: show the user exactly what the app knows and why Scout behaves as it does.

STEP 1 — VERIFY FIRST.

SCOPE
Three clearly labelled sections:
- Entered: things the user typed (profile, goals, preferences).
- Measured: counts and totals from local records (e.g., average focus length, most-used workspace).
- Derived insights: simple deterministic rules over measured data (e.g., "You complete more sessions
  before noon" requires ≥10 sessions; shows the rule and the numbers).
Controls
- Each insight: "Why am I seeing this?", "Not useful" (hide), "Turn off this type".
- Adaptation suggestions (e.g., suggest 40-min default) require explicit accept; accepted changes are
  logged and reversible.
- Global "Adaptation off" switch.
Rules: local, deterministic, explainable; minimum sample sizes; no sensitive inferences (health,
mood disorders, productivity scores of a person).

ACCEPTANCE: every insight has rule + evidence; thresholds tested; hide/turn-off persistence; suggestions
never auto-applied; adaptation off disables all suggestions.
```

---

## P1.9 — Scout content system and dialogue tooling

```text
MODULE: P1.9 — Scout content catalogue and dialogue tooling
GOAL: move Scout text into a validated, testable content system that writers can extend safely.

STEP 1 — VERIFY FIRST: inventory hard-coded lines from P1 Kickoff.

SCOPE
- Content files (JSON/YAML) under content/scout/: lines and branching dialogues with ids, triggers,
  conditions (style, level, time of day, event), variants, expression, actions.
- Zod schema + build-time validation: unique ids, all referenced expressions/actions exist, no dead
  branches, length limits, placeholders valid ({name}, {goal}), banned-phrase list (shame, guilt,
  medical claims).
- Deterministic selector with no-repeat window and seedable randomness for tests.
- Dev-only preview tool (route or script) to browse and simulate dialogues by trigger.
- i18n-ready keys (strings separable for P2.10).
- Reserve line sets for P3 social moments (room joined, buddy check-in, team win) — authored but
  feature-flagged off.

ACCEPTANCE: all existing lines migrated; validator runs in CI and fails on bad content; selector tests
(no repeat, style fallback); preview tool works in dev only (absent in production build).
```

---

## P1 Gate — Phase qualification

```text
MODULE: P1 Gate — Phase 2 qualification. Fix only release-blocking issues.

Record evidence in docs/phases/P1_GATE.md:
1. Full automated suite + content validator + a11y checks.
2. Journey: style choice → morning ritual → focus → level progress → reflection → memory proposal
   approved → journal search → unlock Basecamp item → weekly review → Adaptation Centre explains an
   insight → restart (all persists).
3. Privacy: journal/memory text absent from logs, notifications (previews off), diagnostics; export
   includes them only when selected.
4. Ethics check: no line reduces affection, shames, references streak loss, or claims to know feelings.
5. Status table P1.1–P1.9.

P1 RELEASE GATE: journey passes; zero critical a11y issues; content validator green; no data loss;
privacy and ethics checks pass. Do not mark passed if any fail.
```
