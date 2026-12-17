# ADR-001: Optional Accounts, Local Mode Completeness, and Age Gate

**Status:** Superseded by [ADR-010](ADR-010-authenticated-offline-account-model.md)
**Date:** 2026-11-21  
**Deciders:** Vikas Gupta, Lead Architect  
**Technical Scope:** Phase 4 (P3) Identity, Authentication, and Local Data Attachment  

> Historical proposal only. The account and age decisions below were superseded by the user's direct clarifications on 2026-11-22. Use ADR-010 for current product requirements.

---

## Context

CaughtYouSlacking has shipped Phase 1 (P0) with a completely local, private, offline-first productivity loop. P1 and P2 expand on this with local Scout memories, ritual trackers, and automation engines without touching any external network. 

Phase 4 (P3) introduces collaborative features: shared Spaces, synchronized team task boards, body-doubling Focus Rooms, and multi-device personal sync. 

A fundamental tension exists between two product paradigms:
1. **Mandatory Cloud Migration:** Forcing users to register an account and re-platforming local data onto the cloud as the primary system of record.
2. **Optional Cloud Extensions:** Keeping Local Mode 100% complete, private, and indefinitely usable without network access, while treating accounts as an optional capability layer.

Furthermore, compliance requirements under India's Digital Personal Data Protection (DPDP) Act impose strict verifiable parental consent mandates for minors under 18 years of age.

---

## Decision

1. **Accounts are Strictly Optional:**
   - The application starts in Local Mode by default.
   - Every single feature from P0, P1, and P2 will continue to function indefinitely with zero network access and without an account.
   - No features will be artificial degraded, locked, or nagged to compel account creation.
   - An account is only required when the user explicitly chooses to join/create a Space, enter a collaborative Focus Room, or enable multi-device sync.

2. **Safe Local Data Attachment Flow:**
   - When an existing Local Mode user signs in or creates an account, existing local data is **NOT** automatically uploaded to the cloud.
   - An interactive wizard explains the distinction: *"Attaching this device to your account links your profile so you can collaborate. Your private history, app activity, journal, and personal tasks remain local on this device."*
   - The system creates a local SQLite `account_binding` record and an automatic local backup snapshot before enabling cloud features.
   - Users are offered the option to "Start fresh profile" instead of attaching existing data.

3. **18+ Age Gate at Launch:**
   - Cloud account creation requires an affirmative confirmation that the user is 18 years of age or older.
   - Under-18 users (including school students) are directed to Local Mode, which provides the full productivity loop with complete privacy and zero data collection.
   - Cloud accounts for minors will remain disabled until an audited, legally compliant parental consent mechanism (e.g., DigiLocker integration) is engineered in a future release.

---

## Alternatives Considered

- **Mandatory Login on App Launch:** Rejected. Violates the core privacy promise, breaks offline trust, and puts existing P0–P2 users at risk of data disruption.
- **Immediate Cloud Re-platforming:** Rejected. Migrating all SQLite data to Postgres would introduce massive architectural risk, touch every existing working service, and invalidate local-first guarantees.

---

## Consequences

### Positive
- Zero disruption to existing local users.
- Immune to server outages: if Supabase is unreachable, local work continues seamlessly.
- DPDP compliance risk for processing minors' data is mitigated at launch.
- Clear mental model for users: local by default, shared only by explicit choice.

### Negative / Trade-offs
- The codebase must maintain dual paths (local-only workflows vs. cloud-connected workflows).
- UI must gracefully handle both signed-in and signed-out states across every navigation view.
