# ADR-006: Conflict Handling, Resolution Rules, and Clocks

**Status:** Proposed  
**Date:** 2026-11-21  
**Deciders:** Vikas Gupta, Lead Architect  
**Technical Scope:** Phase 4 (P3) Conflict Resolution, Ordering, and Clock Architecture  

---

## Context

When multiple members of a Space collaborate offline or simultaneously, concurrent mutations inevitably occur. For example:
- Member A marks a task as "Done" on a flight; Member B changes its priority to "High" in the office.
- Member A edits a task description offline; Member B rewrites the same description online.
- Member A completes a task; Member B deletes it.

The synchronization engine must define deterministic, transparent conflict resolution rules that prevent silent overwriting of human thought while keeping collaborative friction minimal.

---

## Decision

### 1. Conflict Resolution Policy by Field Type

| Field Category | Target Fields | Resolution Strategy | User Experience |
|:---|:---|:---|:---|
| **Scalar Metadata** | `status`, `priority`, `due_at`, `assignees`, `project_id` | **Field-Level Last-Write-Wins (LWW)** governed by server transaction arrival order. | Non-blocking. The losing change is logged to the Space activity stream: *"Arjun updated status to Done; Priya's earlier change was replaced."* |
| **Board Ordering** | `sort_key` (fractional indexing strings) | **Fractional Indexing** (e.g., `'a0'`, `'a1'`, `'a0.5'`). Ties broken deterministically by entity UUID. | Completely transparent; no reordering conflicts or array shifting. |
| **Short Text** | `title`, goal names | If base versions differ and both clients modified the title → **Conflict Card**. | Compact banner prompting the user to pick "Keep mine", "Keep theirs", or "Edit combined". |
| **Long Text / Notes** | `description`, task comments | **Version Preservation (Never Auto-Merged)**. If both modified concurrently, both versions are saved to `sync_conflicts`. | Side-by-side diff card showing both versions with an inline merge editor. No text is ever silently discarded. |
| **Delete vs. Edit** | Any entity | **Delete Wins**. The concurrent edit is saved locally into a recoverable "Deleted Item Draft" for 30 days. | Notification: *"This task was deleted by Priya. Your unsaved changes are saved in drafts. Restore task?"* |
| **Revoked Member** | Any entity | **Immediate Rejection**. Queued offline mutations from removed members return `403 Forbidden`. | Clear notification: *"You are no longer a member of Orion. Your changes could not be synced."* Local space cache purged. |

### 2. Clocks and Sequence Ordering
1. **Team Data (Release 2): Server Monotonic Sequence**
   - The PostgreSQL `sync_push` RPC increments a strictly monotonic `change_seq` per Space under an explicit table lock (`SELECT ... FOR UPDATE`).
   - Server arrival order establishes the definitive causal sequence. Local client wall clocks are never trusted for team data ordering.
2. **Personal Multi-Device Sync (Release 4): Hybrid Logical Clocks (HLC)**
   - For multi-device personal sync where no single master device exists, clients use a **Hybrid Logical Clock (HLC)**:
     $$\text{HLC} = \max(\text{wall\_time}, \text{last\_seen\_hlc}) + \text{counter} + \text{device\_id}$$
   - HLC tolerates reasonable local clock skew while guaranteeing monotonic causal ordering across a user's laptops and desktops.

---

## Consequences

### Positive
- Zero silent data loss on creative and descriptive content.
- Low friction: 95% of day-to-day task movements (status, priority, reordering) merge seamlessly without interrupting the user.
- Deterministic behavior: clients converge to identical states upon synchronizing.

### Negative / Trade-offs
- The application must provide dedicated UI components for conflict review cards and drafts.
