# ADR-009: Minors Policy, Data Protection Compliance, and User Rights

**Status:** Proposed  
**Date:** 2026-11-21  
**Deciders:** Vikas Gupta, Lead Architect  
**Technical Scope:** Phase 4 (P3) DPDP Compliance, GDPR, Minors Policy, and Data Portability  

---

## Context

Many users in CaughtYouSlacking's core demographic are students preparing for exams or building study habits. Many secondary school students are under 18 years of age.

Data protection frameworks globally impose stringent safeguards regarding children's data:
1. **India's Digital Personal Data Protection (DPDP) Act:** Defines a child as an individual under 18 years of age. Section 9 mandates **verifiable parental consent** before processing any child's personal data. It strictly prohibits tracking, behavioral monitoring, or targeted advertising directed at children (obligations taking effect by May 2027).
2. **European Union GDPR:** Article 8 sets the age of digital consent between 13 and 16 years, mandating parental authorization for information society services.
3. **United States COPPA:** Strict parental consent mandates for children under 13.

As a self-funded application built by a solo developer, engineering and maintaining an audited, legally compliant verifiable parental consent verification workflow (e.g., DigiLocker integration or identity token exchange) is out of scope for the initial P3 release.

---

## Decision

1. **Strict 18+ Age Verification at Account Creation:**
   - Account signup requires affirmative declaration of age band: *"I confirm I am 18 years of age or older."*
   - Users who do not meet the 18+ threshold are blocked from creating a cloud account.
   - The UI plainly informs under-18 users: *"CaughtYouSlacking accounts are currently limited to individuals 18 and older. You can continue using CaughtYouSlacking completely offline in Local Mode with full access to focus rooms, missions, routines, and Scout."*

2. **Full Local Mode Remains Open to Everyone:**
   - Minors may use the desktop app in Local Mode indefinitely.
   - In Local Mode, 100% of data resides in local SQLite; zero network packets are transmitted, ensuring zero legal exposure under DPDP child-data processing rules.

3. **Future Parental Consent Flow:**
   - Prior to opening cloud accounts to users under 18, an audited parental consent integration (utilizing authorized identity tokens under DPDP Rule 10) will be designed with qualified legal counsel.

4. **Right to Erasure & Account Deletion:**
   - A user may delete their account via Settings $\to$ Account $\to$ Danger Zone.
   - Account deletion invokes a server-side Edge Function (`account-delete`):
     - Soft-deletes user profile and revokes all active auth sessions immediately.
     - Enters a 30-day grace period during which the user may cancel deletion.
     - Hard-deletes all cloud rows, Space memberships, and Cloudinary media assets after 30 days.
     - Local SQLite database on the user's PC is left completely intact unless the user explicitly chooses "Also delete local database".

5. **Right to Data Portability & Export:**
   - Users can export their entire data record at any time in machine-readable JSON and tabular CSV format.
   - Space owners can export all shared Space contributions.
   - Account deletion or plan downgrade never locks or prevents access to data export.

6. **Data Retention Limits:**
   - Room transient events (reactions, check-in chips): retained for **30 days**.
   - Space activity stream events: retained for **180 days** (customizable 30–365 days).
   - Client Pulse access view logs: retained for **90 days**.
   - Audit log records: retained for **1 year**.

---

## Consequences

### Positive
- Total legal safety under Indian DPDP Act, EU GDPR, and US COPPA.
- Zero liability regarding children's personal data processing at launch.
- Ethical, respectful treatment of user data with robust export and deletion controls.

### Negative / Trade-offs
- Younger high school students cannot participate in cloud Focus Rooms or shared Spaces during Release 1–2 (they remain local-only).
