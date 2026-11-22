# CaughtYouSlacking — Development Docs: Order of Use

Target: Windows 10 22H2+ / Windows 11, **x64 only** (amd64 / x86_64).

Use the files in number order. Files 01–03 are read once; files 04–08 are used in Antigravity, one prompt at a time.

| # | File | What it is | When you use it | What you do with it |
| --- | --- | --- | --- | --- |
| 00 | `00_README_Order_Of_Use.md` | This guide | First | Read |
| 01 | `01_Change_Summary.md` | What changed vs your original docs, and 4 decisions you must confirm | Before anything else | Read; confirm the 4 decisions (optional login, one Space design, sync engine, 18+) |
| 02 | `02_P3_Master_Plan.md` | Product plan for accounts, teams, sync (P3) | Read now for the big picture; use in detail when you reach P3 | Read; copy into your repo as `docs/P3_MASTER_PLAN.md` |
| 03 | `03_Windows_Application_Architecture.md` | Technical blueprint of the whole Windows app (x64) | Before running any prompt | Copy into your repo as `docs/ARCHITECTURE.md` so Antigravity can read it |
| 04 | `04_Prompt_00_Start_Here_Global_Contract.md` | Global Contract (rules) + Prompt 00 audit | Start of development | Paste the Global Contract in Antigravity, then run Prompt 00 (read-only audit of your code) |
| 05 | `05_Prompts_Phase1_P0_Core_Daily_Loop.md` | Phase 1: P0 Kickoff, P0.0–P0.14, P0 Gate | After Prompt 00 | Run each prompt in order; commit after each; pass the P0 Gate |
| 06 | `06_Prompts_Phase2_P1_Scout_Relationship.md` | Phase 2: P1 Kickoff, P1.1–P1.9, P1 Gate | After P0 Gate passes | Same method |
| 07 | `07_Prompts_Phase3_P2_Advanced_Productivity.md` | Phase 3: P2 Kickoff, P2.1–P2.11, P2 Gate | After P1 Gate passes | Same method; P2.11 prepares for P3 |
| 08 | `08_Prompts_Phase4_P3_Accounts_Teams_Sync.md` | Phase 4: P3 amendment, Kickoff, P3.00–P3.18, Release gates R1–R4 | After P2 Gate passes | Paste the P3 amendment with the Global Contract; run P3.00 (decisions) first |
| 09 | `09_Optional_All_Prompts_In_One_File.md` | Files 04–08 joined into one file | Only if you prefer one file | Use **either** 04–08 **or** 09, not both |
| — | `Reference_Original_Docs/` | Your four original documents, unchanged | Only for looking things up | Do not run the old prompts; they are replaced by 04–08 |

## Development flow

```text
Read 01 → confirm 4 decisions
Read 02 (overview) and 03 (architecture) → copy 02 + 03 into repo docs/
        │
        ▼
04  Global Contract + Prompt 00 audit (read-only)
        │
        ▼
05  P0 Kickoff → P0.0 … P0.14 → P0 Gate   (Phase 1)
        │
        ▼
06  P1 Kickoff → P1.1 … P1.9  → P1 Gate   (Phase 2)
        │
        ▼
07  P2 Kickoff → P2.1 … P2.11 → P2 Gate   (Phase 3, local release)
        │
        ▼
08  P3 Kickoff → P3.00 → P3.01
    R1: P3.02–P3.06 → Gate R1   (accounts, Focus Rooms)
    R2: P3.07–P3.10 → Gate R2   (Spaces, team sync)
    R3: P3.11–P3.14 → Gate R3   (role packs, web)
    R4: P3.15–P3.18 → Gate R4   (personal sync, encryption, billing, updates)
```

## Rules for every prompt

1. One prompt per Antigravity run. Do not combine prompts.
2. Always include the Global Contract (from file 04). For P3 prompts, also include the P3 amendment (top of file 08).
3. Let the "STEP 1 — VERIFY FIRST" part finish; Antigravity checks your existing code before changing it.
4. Run tests, then commit after each prompt.
5. Do not start the next phase until its Gate prompt passes.
6. If Antigravity reports "blocked by external setup" (Windows machine, OAuth app, Supabase project, certificate), do that setup and re-run only the blocked checks.
