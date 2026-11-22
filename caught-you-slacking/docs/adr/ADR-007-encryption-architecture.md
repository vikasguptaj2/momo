# ADR-007: Encryption Architecture & Key Management

**Status:** Proposed  
**Date:** 2026-11-21  
**Deciders:** Vikas Gupta, Lead Architect  
**Technical Scope:** Phase 4 (P3) In-Transit, At-Rest, and Client-Side End-to-End Encryption  

---

## Context

CaughtYouSlacking handles two distinct categories of data:
1. **Collaborative Team Data (Shared Spaces):** Tasks, milestones, project boards, and presence. The server must be capable of inspecting these fields to enforce PostgreSQL Row Level Security (RLS), evaluate invite permissions, index searchable boards, and generate client pulse views.
2. **Personal Private Tier (User Secrets & Introspective Records):** Personal journal reflections, approved Scout memories, mood/energy logs, and personal task notes. Users rightly expect that their deepest personal thoughts are protected against infrastructure compromise or curious server operators.

---

## Decision

We establish a two-layer encryption model:

### Layer 1: Standard Infrastructure Security (Team Data - Release 1 & 2)
- **In Transit:** Enforce TLS 1.3 for all HTTPS REST and WSS WebSocket communication between Electron main and Supabase/Cloudinary endpoints.
- **At Rest:** Supabase PostgreSQL databases and block volumes are encrypted at rest using AES-256.
- **On Device:** OAuth tokens, refresh tokens, and browser pairing secrets are encrypted at rest using Windows DPAPI via Electron's `safeStorage`.

### Layer 2: Client-Side End-to-End Encryption (Personal Private Tier - Release 4)
- **Scope:** Personal journal entries (`scout_journal`), memory notes, ritual reflection notes, mood logs (`mood_checkins`), and chosen personal task descriptions.
- **Cryptographic Primitives:**
  - **Data Key (DK):** A cryptographically secure 256-bit random symmetric key generated on the client device.
  - **Key-Encryption Key (KEK):** Derived from a user-chosen master recovery passphrase using **Argon2id** (memory cost: 64MB, iterations: 3, parallelism: 4) or represented as an exportable 24-word BIP-39 recovery mnemonic.
  - **Field Cipher:** Authenticated encryption using **AES-256-GCM** (or XChaCha20-Poly1305). Each encrypted payload includes a fresh 96-bit random nonce, with authenticated associated data (AAD) bound to the `entity_type + entity_id + field_name`.
- **Key Storage & Exchange:**
  - On the local PC, the decrypted Data Key is stored in the main process memory and persisted to disk encrypted via Windows `safeStorage`.
  - The server stores only the KEK-wrapped Data Key ciphertext. The server **never** receives the plaintext Data Key or recovery passphrase.
  - Linking a second personal device requires entering the 24-word recovery phrase or performing an ephemeral local device-to-device key exchange over loopback.
- **Lost Key Warning:**
  - The user is explicitly warned during setup: *"If you lose your recovery key and all signed-in devices, your encrypted personal journal and memories cannot be recovered by anyone, including the CaughtYouSlacking team."*

---

## Consequences

### Positive
- Zero-knowledge confidentiality for sensitive introspective data: even a full database compromise yields only opaque ciphertext for journal/mood tables.
- Compliance with the strictest global privacy expectations.
- Server-side capabilities (search, RLS, status transitions) remain functional for team data.

### Negative / Trade-offs
- Account password resets do not recover lost E2EE keys (data loss if user forgets passphrase/loses recovery key).
- Cryptographic verification adds implementation and testing complexity in Release 4.
