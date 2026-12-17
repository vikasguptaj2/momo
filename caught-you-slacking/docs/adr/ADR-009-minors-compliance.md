# ADR-009: All-Ages Account and Privacy Requirements

**Status:** Proposed — implementation and jurisdiction review required
**Date:** 2026-11-22
**Deciders:** Product owner and engineering
**Scope:** Account onboarding, privacy defaults, and social safeguards

## Context

CaughtYouSlacking is intended for students, creators, and workers, including people under 18. The product owner has clarified that the application should support **all ages**. Older development docs proposed 18+ accounts and local-only access for minors; those proposals are superseded.

Age-related privacy and consent requirements vary by jurisdiction, service design, data collected, and feature. This ADR does not make a legal determination and must not be used as evidence of compliance. Qualified counsel must review target markets and the actual consent, monitoring, retention, and social designs before those capabilities are launched.

## Decision

1. Design account onboarding for users of all ages. Do not block an account solely because the user is under 18.
2. Require verified email for email/password registration, or a verified provider identity for Google OAuth, before a new installation enters the application.
3. Preserve existing local data during first-account attachment. Keep authenticated users' local working data available offline and synchronize when online.
4. Keep detailed desktop and browser activity monitoring off until the user explicitly enables it. Explain collection and retention in clear language, allow pause/withdrawal, and avoid collecting more than needed.
5. Do not collect a full birth date by default. If age-aware consent is needed, collect the minimum age band or jurisdiction-specific signal established through privacy review.
6. Before enabling cloud or social features in a market, implement the legally reviewed consent and guardian-consent flow required there. The server must enforce consent state; renderer-only checks do not authorize processing.
7. Use privacy-protective defaults for social features: private discoverability by default, user-approved sharing, no unsolicited contact by default, and accessible block/report controls. Define age-appropriate safeguards before releasing Spaces, Focus Rooms, Buddy Pairs, or teams.
8. Account deletion must revoke cloud access promptly, delete cloud records/media according to the published retention policy, and explain local-copy options. Preserve local data unless the user chooses local deletion; provide a safe export path where feasible.
9. Treat legal review, consent implementation, retention schedule, deletion behavior, and age-appropriate social policy as release gates. Do not claim legal compliance until reviewed and verified.

## Consequences

### Positive
- Product direction includes the intended student audience without hard-coding an 18+ exclusion.
- Data collection, monitoring, social discovery, and consent can be made explicit, reviewable, and market-aware.
- The ADR does not promise unimplemented deletion, consent, or compliance behavior.

### Costs and open decisions
- Consent and guardian verification may require jurisdiction-specific design, provider services, and operational support.
- The product must define age bands, markets, guardian workflows, retention periods, and escalation procedures with qualified counsel before cloud/social launch.
- All-ages cloud support is a product goal; shipping remains gated on the controls required for the chosen markets.
