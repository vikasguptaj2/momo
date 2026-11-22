# ADR-008: Realtime Channel Topology, Presence Throttling, and Rate Guardrails

**Status:** Proposed  
**Date:** 2026-11-21  
**Deciders:** Vikas Gupta, Lead Architect  
**Technical Scope:** Phase 4 (P3) Supabase Realtime Channels, Presence Protocol, and Rate Limits  

---

## Context

Phase 4 features collaborative Focus Rooms (Release 1) and live team boards (Release 2). These require real-time presence indicators (available, focusing, on break, away) and state updates (timer started, timer paused, reaction triggered).

However, Supabase Realtime imposes published operational rate limits:
- **Free Tier:** 200 concurrent connections, 100 messages/sec aggregate, 20 presence messages/sec, max 5 presence calls per client per 30 seconds.
- **Pro Tier:** 500 concurrent connections, 500 messages/sec aggregate, 50 presence messages/sec.

If multiple clients broadcast presence every second or if timers tick across the WebSocket, quotas will be quickly exhausted, causing message drops, high billings, or connection terminations.

---

## Decision

1. **Multiplexed Single-Connection Model:**
   - The desktop application maintains **exactly one** WebSocket connection to Supabase Realtime in the Electron main process.
   - All active topics (`space:<id>`, `room:<id>`, `user:<id>`) are multiplexed over this single socket connection. The renderer process connects only via local Electron IPC.

2. **Channel Topology & Security:**
   - Public Realtime access is disabled in Supabase.
   - All channels are **Private Channels** requiring authenticated JWTs and validated by RLS policies on `realtime.messages`:

| Topic Format | Extension | Payloads Broadcast | Authorization Check |
|:---|:---|:---|:---|
| `space:<space_id>` | Broadcast + Presence | `changed {scope, seq}`, `member_removed`, `consent_revoked`, presence state | User must be an active member of `<space_id>`. |
| `room:<room_id>` | Broadcast + Presence | `timer_started`, `timer_paused`, `reaction`, `checkin_phrase`, presence state | User must be an active participant in `<room_id>`. |
| `user:<user_id>` | Broadcast | New invites, direct mentions, device revocations | Authenticated user ID must match topic `<user_id>`. |

3. **Monotonic Server-Time Timers (Zero Periodic Ticks):**
   - Focus Room timers do **NOT** broadcast periodic "tick" messages every second over the socket.
   - Instead, the host records a single `timer_started` event containing `started_at` (server timestamp) and `duration_seconds`.
   - Each client independently calculates remaining time locally using the server time offset:
     $$\text{Remaining} = \text{Duration} - (\text{CurrentServerTime} - \text{StartedAt})$$
   - Client clocks synchronize to server time during initial connection using a 3-sample median offset calculation (`app.server_now()`).

4. **Presence Throttling & Debouncing:**
   - Client presence updates are debounced: a client may emit presence state only on real state transitions (`available` $\to$ `focusing` $\to$ `break` $\to$ `away`), throttled to **at most 1 presence update per 5 seconds**.
   - Window focus/blur changes within the app do not trigger presence spam.

5. **Payload Policy: Hints Only for Data:**
   - Realtime messages never transmit large data payloads. They transmit lightweight change notifications: `changed { scope: 'space', id: '...', seq: 42 }`.
   - Clients pull the actual changed rows over the Postgres `sync_pull` RPC. This guarantees that if a client reconnects after dropping a socket frame, it catches up completely from the last acknowledged sequence number.

---

## Consequences

### Positive
- Minimizes WebSocket bandwidth and message volume by >95%.
- Stays comfortably within Supabase Free/Pro rate limits even with multiple concurrent rooms.
- Resilient to network jitter: dropped WebSocket frames do not corrupt data or miss sync events.

### Negative / Trade-offs
- UI updates require a tiny RPC roundtrip (~50-100ms) to fetch full data upon receiving a change notification.
