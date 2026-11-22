# Threat Model: Phase 4 (P3) Cloud & Collaboration Architecture

**Document:** `docs/security/THREAT_MODEL_CLOUD.md`  
**Standard:** Microsoft STRIDE Threat Modeling Framework  
**Scope:** Phase 4 (P3) Cloud Infrastructure, Authentication, Realtime, Spaces, Sync, and Storage  
**Author:** Vikas Gupta, Lead Architect  
**Date:** 2026-11-21  

---

## 1. System Overview & Security Boundaries

Phase 4 introduces network capabilities to CaughtYouSlacking through Supabase (Auth, Postgres, Realtime, Functions, Storage) and Cloudinary (Media Hosting).

### Primary Trust Boundaries:
1. **Renderer Process $\longleftrightarrow$ Electron Main Process:** Untrusted UI layer communicating strictly across a narrow, typed `contextBridge` with Zod parameter validation.
2. **Local Machine OS $\longleftrightarrow$ Electron Main Process:** Windows deep links (`caughtyouslacking://auth/callback`) and DPAPI credential encryption (`safeStorage`).
3. **Electron Main Process $\longleftrightarrow$ Supabase Backend:** HTTPS/WSS communication authenticated via short-lived JWTs.
4. **Tenant A $\longleftrightarrow$ Tenant B (Cross-Space Boundary):** Enforced strictly at the PostgreSQL database layer via Row Level Security (RLS).
5. **Public Internet $\longleftrightarrow$ Client Pulse Links:** Unauthenticated visitors viewing token-gated project milestone summaries.

```text
 [ Web / Malicious URL / OS ]
           │
           │ (1) Protocol Handler: caughtyouslacking://auth/callback
           ▼
┌─────────────────────────────────────────────────────────────┐
│ Electron Main Process (Privileged Security Core)            │
│  - Deep Link Sanitizer & State Nonce Verifier               │
│  - Windows DPAPI safeStorage Token Vault                    │
│  - Supabase Client with flowType: 'pkce'                    │
│  - withSession() / withAal2() IPC Guards                    │
│  - Outbox Sync Engine & Rate Throttler                      │
└───────┬─────────────────────────────────────────────▲───────┘
        │                                             │
        │ (2) IPC Invoke (Sanitized Summary)          │ (3) contextBridge
        ▼                                             │
┌─────────────────────────────────────────────────────┴───────┐
│ Electron Renderer Process (Sandboxed React UI)              │
│  - nodeIntegration: false, contextIsolation: true          │
│  - Zero Supabase tokens, Zero direct network access         │
└─────────────────────────────────────────────────────────────┘
        │
        │ HTTPS / WSS (JWT Authenticated)
        ▼
┌─────────────────────────────────────────────────────────────┐
│ Supabase Cloud Infrastructure                               │
│  ├── Supabase Auth (PKCE, TOTP MFA, Device Revocation)      │
│  ├── PostgreSQL + RLS (Default Deny, Helper Functions)      │
│  ├── Realtime Server (Private Topics, Presence Throttling)  │
│  ├── Edge Functions (Deno, Service Role, Rate Limiting)     │
│  └── Cloud Storage (Encrypted SQLite Snapshots)             │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. STRIDE Threat Analysis Matrix

| Threat ID | Surface | STRIDE Category | Threat Scenario | Impact | Technical Mitigations | Verification Test |
|:---|:---|:---|:---|:---|:---|:---|
| **THR-01** | Deep Links | **Spoofing / Tampering** | Malicious Windows app invokes `caughtyouslacking://auth/callback` with a forged or replayed OAuth authorization code. | High | - Cryptographic random `state` nonce stored in memory (5-minute TTL).<br>- Strict PKCE `code_verifier` exchange.<br>- Single-use token enforcement; mismatched or replayed state is rejected immediately. | Automated deep-link fuzzing test injecting replayed/altered `state` parameters. |
| **THR-02** | Deep Links | **Elevation of Privilege** | Second-instance argument injection on Windows launches arbitrary CLI flags via deep link activation. | High | - `app.requestSingleInstanceLock()` checks `commandLine` on `'second-instance'`.<br>- Regex validation enforces strictly `^caughtyouslacking://auth/callback\?` format.<br>- All other command-line flags are discarded. | Characterization test simulating secondary instance launch with injected CLI switches. |
| **THR-03** | Auth Tokens | **Information Disclosure** | Compromised React renderer dependency (XSS) attempts to steal Supabase access/refresh tokens. | Critical | - Supabase client resides **exclusively** in Electron main process.<br>- Refresh tokens stored encrypted via Windows DPAPI `safeStorage`.<br>- Preload API exposes only sanitized `SessionSummary` (`userId`, `displayName`, `avatarUrl`, `aal`). | Inspection of renderer heap memory and `window.cys` properties confirms zero token presence. |
| **THR-04** | Auth Tokens | **Elevation of Privilege** | Sensitive administrative actions (delete Space, transfer ownership, delete account) performed by compromised session. | High | - Enforce Supabase `aal2` (TOTP MFA) step-up for high-risk operations.<br>- Restrictive RLS policies check `(auth.jwt()->>'aal') = 'aal2'`.<br>- Confirmation password/PIN required on local machine. | Unit test attempting to call `delete_space()` with standard `aal1` JWT (must fail 403). |
| **THR-05** | Postgres RLS | **Information Disclosure** | Member of Space A crafts a direct query or RPC call attempting to read Space B's tasks or discussions. | Critical | - `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` on every public table.<br>- Default policy is strict `DENY`.<br>- `app.is_space_member(space_id)` security-definer helper checks active membership.<br>- Direct table writes revoked; mutations routed through security-checked RPCs. | pgTAP test suite asserting that User A receives zero rows when querying Space B entities. |
| **THR-06** | Realtime | **Information Disclosure** | Removed member retains open WebSocket connection and continues eavesdropping on Space messages. | Medium | - Topics authorized via RLS on `realtime.messages`.<br>- Realtime transmits lightweight change hints only (`changed {seq}`), never sensitive data.<br>- Server broadcasts `member_removed` event causing honest clients to detach; client catches up via RLS-checked Postgres RPC. | Integration test confirming that revoking a member blocks subsequent `sync_pull` calls immediately. |
| **THR-07** | Realtime | **Denial of Service** | Hostile client floods Focus Room with rapid timer updates or presence frames, consuming quotas. | High | - Timers computed locally from `started_at` server timestamp; zero periodic timer ticks sent over socket.<br>- Client presence debounced to $\le$ 1 event per 5 seconds.<br>- Room capacity hard-capped at 8 participants in v1. | Stress test asserting client throttler caps presence emissions to 1 per 5s under loop stimulation. |
| **THR-08** | Edge Functions | **Elevation of Privilege** | Attacker extracts Supabase `service_role` key from client application bundle. | Critical | - Client bundle scanned in CI for secrets.<br>- `service_role` secret injected exclusively into Supabase Edge Function environment variables, never packaged in desktop binary. | Secret-scanner CI check scanning all compiled output files in `out/`. |
| **THR-09** | Space Invites | **Information Disclosure / Tampering** | Attacker brute-forces 8-character invitation codes to gain unauthorized entry to private Spaces. | High | - Invite tokens generated with 128 bits of cryptographic entropy.<br>- Stored only as SHA-256 hashes in database (`token_hash`).<br>- Rate limits enforced on invite redemption attempts (max 5 failures per IP/account per hour).<br>- Configurable expiration timestamps and maximum usage limits. | Simulation script attempting rapid code guesses (verified blocked by rate limiter). |
| **THR-10** | Client Pulse | **Information Disclosure** | Client Pulse public link exposes internal Space tasks, developer comments, or personal activity. | High | - Edge Function `pulse-read` queries only whitelisted columns from `client_shares.fields`.<br>- Raw focus session logs, window titles, and app names are physically excluded from the Pulse query.<br>- Tokens stored hashed; optional passphrase protection supported. | Payload snapshot test asserting Pulse JSON response contains zero L0/L1/L2 data fields. |
| **THR-11** | Cloud Storage | **Information Disclosure** | Cloud database breach or rogue operator reads stored personal backups. | High | - Backups uploaded to Supabase Storage are encrypted on the client device prior to transmission (Release 4).<br>- Key derived via Argon2id from user passphrase; server stores opaque ciphertext only. | Inspection of uploaded backup blobs confirms high-entropy ciphertext with zero plaintext headers. |
| **THR-12** | IPC Boundary | **Tampering / Privilege Escalation** | Compromised renderer calls internal cloud IPC handlers with fabricated arguments. | High | - All cloud IPC channels wrapped by `withSession()` authorization guard.<br>- Parameters validated using strict Zod schemas (`shared/contracts/`).<br>- Unknown or extra parameters stripped. | IPC fuzzing test invoking cloud handlers with malformed and spoofed user IDs (must be rejected). |

---

## 3. Threat Mitigation Summary & Action Items

1. **Client Isolation:** The Electron main process acts as an impregnable API gateway. The renderer has zero knowledge of Supabase tokens or API keys.
2. **Database Hardening:** Every table created in `supabase/migrations/` must be paired with pgTAP RLS unit tests verifying cross-tenant isolation before merging.
3. **No Surveillance Integrity:** System architecture makes it physically impossible for any role to request activity segment records from another user, as no SQL query, RPC, or table exists to support this operation.
4. **Rate Limits & DoS Prevention:** Enforce presence debouncing and monotonic timer computation locally to safeguard Supabase quotas.
