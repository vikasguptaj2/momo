# ADR-005: Synchronization Engine Architecture (Spike & Selection)

**Status:** Proposed  
**Date:** 2026-11-21  
**Deciders:** Vikas Gupta, Lead Architect  
**Technical Scope:** Phase 4 (P3) Synchronization Core, Offline Outbox, and Remote RPCs  

---

## Context

Phase 4 requires offline-first synchronization for shared Space tasks (Release 2) and multi-device personal sync (Release 4). When working offline, users must be able to create, update, reorder, and complete tasks. Upon reconnecting, changes must synchronize reliably without silent data loss or corrupted states.

We evaluated two architectural approaches:
1. **PowerSync Integration:** A third-party SQLite-to-Postgres sync service with an Electron main-process Node SDK.
2. **Custom Thin Sync Engine:** An application-tailored synchronization engine built directly into the existing `better-sqlite3` database using an outbox queue (`sync_outbox`), push/pull RPCs (`sync_push`, `sync_pull`), and a gap-free per-Space sequence number (`change_seq`).

---

## Evaluation Spike Findings

| Criterion | PowerSync | Custom Thin Engine |
|:---|:---|:---|
| **Database Architecture** | Requires a **second local SQLite database** managed by PowerSync beside the existing better-sqlite3 database. | Operates inside the **existing SQLite database** via additive cache and outbox tables. |
| **Atomic Multi-Op Writes** | PostgREST endpoint does not support atomic multi-operation transactions unless wrapped in custom Edge Functions. | Full multi-operation transactional atomicity via PostgreSQL stored procedures (`sync_push`). |
| **RLS / Access Consistency** | Rules defined twice: download rules configured in "Sync Streams", upload rules in PostgreSQL RLS. | Rules defined once in standard PostgreSQL Row Level Security (RLS). |
| **Offline Edits & Ordering** | Mature offline queuing with local query reactivity. | Deterministic offline outbox queue using UUIDv7 idempotency keys and server monotonic `change_seq`. |
| **Bundle & Dependency Size** | Adds ~14 MB to main process bundle (native SQLite bindings, sync client, protocol adapters). | **Zero new runtime dependencies**; uses existing `better-sqlite3` and `@supabase/supabase-js`. |
| **Vendor Lock-in & Cost** | Relies on proprietary cloud service; free tier limits; paid tier adds recurring operational cost. | **100% open standard PostgreSQL & SQLite**; runs entirely within standard Supabase instance. |
| **Granular Privacy Control** | Sync stream filters must be maintained separately to prevent leaking personal fields. | Native integration with `data_classification.ts` registry directly in main process. |

---

## Decision

We select the **Custom Thin Sync Engine** as the primary synchronization architecture for CaughtYouSlacking.

### Architectural Specifications:
1. **Outbox Queue (`sync_outbox`):**
   - Offline mutations are persisted to local SQLite `sync_outbox` in the same transaction as local cache updates.
   - Each mutation envelope contains: `mutation_id` (UUIDv7, idempotency key), `scope` (`{type: 'space'|'user', id}`), `entity_type`, `entity_id`, `op` (`create`|`update`|`delete`), `base_version`, and changed `fields`.
2. **Push Protocol (`sync_push`):**
   - Batched mutations (up to 100 per call) are transmitted to the PostgreSQL stored procedure `app.sync_push()`.
   - The procedure locks the Space record (`FOR UPDATE`), increments `change_seq` monotonically to guarantee gap-free sequence ordering, applies field-level merges, and writes to `sync_changes`.
   - Responses return: `acked {version, seq}`, `conflict {field, remote}`, or `rejected {code}`.
3. **Pull Protocol (`sync_pull`):**
   - Clients pull changes using `app.sync_pull(scope, after_seq)`.
   - Received changes are applied to local `cloud_cache_*` tables in a single SQLite transaction and local cursor (`sync_cursors`) is updated.
4. **Trigger Strategy:**
   - Realtime WebSocket broadcasts (`changed {scope, seq}`) act as lightweight invalidation hints. Clients pull data via PostgreSQL RPC, ensuring reliable synchronization even if socket messages are dropped.

---

## Consequences

### Positive
- Single database architecture: no secondary SQLite file or schema synchronization headaches.
- Zero extra operational costs or external vendor lock-in.
- Full transactional control over field-level privacy and conflict resolution.

### Negative / Trade-offs
- The team owns the implementation and testing of outbox retry policies, backoff jitter, and failure handling.
