# Feature 10 — Local release readiness

The owner accepted Feature 10, Phases 10.1–10.4, on 2027-01-01, including all final
corrections and the ready-to-use synthetic acceptance scenarios. Publication to main and
main-to-production PR preparation are authorized. PR merging and production deployment
require separate owner approval. No production deployment is authorized by this document.

## Included and retained behavior

Personal challenges/templates, automatic authoritative tracking, manual simple/measurable
tracking, challenge celebrations, durable Streak Freeze grants/inventory/protection, Classic
and consent-based High Stakes competition rewards, deferred penalty accounting and final
competition/history presentation. Rewards never rewrite research or gross XP receipts.
Net available XP is separate from earned XP and retained player progression. Existing
roadmap, task, Focus, goal, achievement, import and account protections remain applicable.

New High Stakes uses `competition-rewards-v2` and always includes the one-Freeze last-place
penalty. Existing agreements retain their captured version/risk; legacy competitions gain
no retroactive rewards. Actual Focus excludes breaks/manual time. Protected-only days are
not active-day challenge/competition credit. Deferred debt remains oldest-first and cannot
be erased by research-only restore. Bounded settlement is not complete until every member
has been processed. Background execution depends on the existing service being awake.

## Compatibility, storage and backup

Feature 10 adds `personal_challenges` research records and `personal_challenge_credits`
operational eligibility, grant, inventory, protection, penalty and deduction controls.
The startup validator and index installer must use the matching backend code. Retain all
`CHALLENGE_INDEXES` and social competition indexes, including unique owner/source controls,
reward pending/history/protection/available indexes, competition member batches/final ranks
and financial due-work indexes. No destructive migration/backfill or new environment values.

Back up the entire operational database, not only application research exports. Include auth,
workspace ownership, research, personal challenge data and controls, competition membership,
immutable social scoring evidence, final results, notifications and delivery controls. Preserve
the existing encryption/signing keys separately using established recovery practice. Research
restore retains debt, deductions, grants and spent inventory; restored unfinished challenges
are cancelled and restored history does not grant again. Existing supported research imports
remain compatible; older backends may reject extended backup fields or ignore new controls.

## Deployment and rollback

1. After acceptance and explicit publication approval, prepare reviewed main-to-production PRs.
2. Before deployment, confirm full backup/recovery coverage and turn off unattended deployment.
3. Deploy backend first. Require healthy startup, successful scope validation/index installation,
   then authenticated competition list, Rewards and existing research reads.
4. Deploy matching frontend. Preserve all current caps, offsets, secrets and notification opt-ins.
   SSE and Web Push stay disabled. No new provider or live-email test is required.
5. Smoke-test navigation, three-view roadmap, challenge/Rewards rendering, competition creation
   controls and both themes/mobile. Use synthetic accounts for financial mutations, never
   manufacture task completions, XP, penalties or protection in a real research workspace.

Prefer a compatible forward fix. After new records/accounting writes, do not downgrade to a
backend that ignores debts, financial phases, policy versions or reward idempotency. An older
frontend can omit newer controls; it cannot safely replace the debt-aware backend. A database
rollback requires a coordinated complete operational restore and owner approval; research-only
restoration is not a financial rollback.

## Evidence and remaining gate

Phase 10.1–10.3 accepted/targeted evidence is retained in their implementation notes. Phase
10.4 records only affected server policy/history/count tests, browser corrections, builds and
scoped quality checks. Private acceptance credentials, scenario IDs, journals, screenshots and
fixture scripts live under `.artifacts/feature-10-4/` and must never be published. Existing
research/accounts are preserved. Owner acceptance is complete; production deployment approval
remains required. Global competitions, Achievements redesign, weekly streak schedules,
Web Push activation and SSE remain outside this release.

## Accepted deferred refinements — not implemented

- D29: remove the creator's High Stakes consent checkbox; creation will imply consent.
  Invited participants must still explicitly accept. The accepted release retains the checkbox.
- D30: replace the visible View payments button with View deductions in a three-dot menu,
  if deduction detail remains useful. Preserve all accounting history.
- D31: move shared reward inventory/history to a dedicated Rewards page. The accepted
  release keeps it under Challenges → Rewards.
- D32: show cumulative lost XP in the header XP popover, separately from pending penalties.

These are future UX work, not release blockers or permission to change this accepted candidate.
Help & Guide remains consistent with the functionality actually shipping.

## Publication baseline and evidence

Remote production branch baselines at release preparation: backend
`790326636e322e46c8644a9acf862bd3ae1e25cc`; frontend
`d4c8fdd9c77b3bf681bf924161cd90902186bf0c`. These are Git references, not a fresh
attestation of hosted service revisions. Both production merges had identical trees to main;
they were fast-forwarded locally without changing the validated application source.

Reuse the accepted phase evidence and final builds/declarations, scoped quality results,
financial/restore/isolation regressions and both-theme/mobile browser acceptance. Publication
checks cover exact staging, secret/artifact exclusions, ancestry and GitHub CI/mergeability.
No additional local test campaign or browser scenario is required absent a specific failure.
The full operational backup is a mandatory owner prerequisite before deployment; this
publication task neither accesses production data nor claims that backup has been completed.
