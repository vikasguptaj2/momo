# P0.6 Activity Awareness & App Classification Verification

**Document:** `docs/phases/P0_6_VERIFICATION.md`  
**Standard:** Phase 1 (P0) Contract & Prompt Pack v2  
**Implementation Date:** 2026-11-21  
**Status:** Implemented & Verified  

---

## 1. Scope & Verification Summary

| Area | Requirement | Implementation Reference | Verification State |
|:---|:---|:---|:---|
| **Explicit Consent Defaults** | Tracking is OFF by default; window titles are a separate opt-in OFF by default | `src/main/database/storage.ts:seedSettings`, `src/main/services/settings.ts` | Verified by `activity.test.ts` |
| **Window Title Protection** | When window title capture is off, `window_title` in `activity_segments` is stored as `null` | `src/main/services/activity.ts:sample` | Verified by `activity.test.ts` |
| **Segmenting & Context Transitions** | Segments open/close on app change, focus start/switch/end, workspace change, and idle boundary | `src/main/services/activity.ts:sample` | Verified by `activity.test.ts` |
| **Idle Exclusion** | Idle time beyond threshold recorded in `idle_segments` and excluded from active duration | `src/main/services/activity.ts:flushIdle` | Verified by `activity.test.ts` |
| **Application Classification** | Classified as `productive`, `distracting`, or `unclassified`; unknown apps stay `unclassified` | `src/main/engines/classification.ts` | Verified by `activity.test.ts` |
| **Workspace Rule Overrides** | Workspace app rules take precedence over global rules strictly during an active workspace run | `src/main/services/activity.ts:sample` | Verified by `activity.test.ts` & `p0_workspaces_routines.test.ts` |
| **Pause & Stop Cleanliness** | Disabling tracking or resetting activity service immediately closes open active segment | `src/main/services/activity.ts:reset` | Verified by `activity.test.ts` |
| **Duplicate Sample Idempotency** | Duplicate samples at identical timestamps are dropped to prevent double counting | `src/main/services/activity.ts:sample` | Verified by `activity.test.ts` |

---

## 2. Characterization Test Results

The test suite `src/main/services/activity.test.ts` covers:
1. **Poll Interval Attribution**: Credits elapsed time between samples to the application active at the previous poll before switching to the newly observed foreground process.
2. **Idle Threshold Gating**: Idle time is tracked only after crossing the configured threshold (`idleThresholdSeconds`) and stored in `idle_segments`.
3. **Window Title Consent Gating**: Asserts that `window_title` is strictly `null` in SQLite when `captureWindowTitles: false`, and preserved only when explicitly opted-in.
4. **Off-by-Default Sampling**: Confirms all samples are discarded when `trackingEnabled: false`.
5. **Clean Segment Closure on Reset**: Confirms that stopping or pausing tracking immediately flushes and finalizes the active segment.
6. **No Speculative Auto-Classification**: Confirms that unrecognized process names default to `unclassified` rather than guessing category.
7. **Focus Session Attribution**: Verifies that segments cleanly split on focus session start, switch, or end, attributing `focus_session_id`.
8. **Workspace Scope Precedence**: Confirms workspace-scoped rules take precedence over global rules during active workspace focus sessions and revert when the session ends.
9. **Monotonic Deduplication**: Drops duplicate samples with identical timestamps.
