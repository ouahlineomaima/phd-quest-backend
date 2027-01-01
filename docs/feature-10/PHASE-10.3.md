# Phase 10.3 — Competition Rewards & High Stakes

Final status (2027-01-01): owner accepted this phase as part of Feature 10. Historical pending/uncommitted notes below describe implementation-time status; see RELEASE.md for current publication authorization and deferred D29-D32.

Historical phase record: Phase 10.4 supersedes the optional new High Stakes configuration with mandatory-penalty v2 agreements; persisted v1 agreements remain unchanged. See PHASE-10.4.md and the backend RELEASE.md.

Local implementation; awaiting owner acceptance. No publication or production operations authorized.

## Policy and settlement

New competitions capture `competition-rewards-v1`: Classic by default; optional High Stakes
last-place penalty, with explicit consent at creation and acceptance. Creator participation starts
at creation, so financial/scoring rules lock then; pre-start title/description edits remain possible.
Legacy competitions without `rewardPolicy` retain their existing scoring and acquire no obligations.

Three nonnegative integer allocations total at most six (default 3/2/1), system-funded.
Minimum qualifying scores: tasks 20, Focus 36,000 measured seconds, earned XP 200,
actual consecutive active days 14, validated goals 5. At least two participants must each
meet that minimum; High Stakes also needs four registered participants. All-participant
ties, cancellation, insufficient participation/performance and races without a target winner
void financial results. Original victory/scoring semantics are retained independently.

Tied ranks split the sum of their occupied allocation slots with integer division; the remainder
is waived. Below-threshold ranks are not backfilled. A tied last place waives the one-Freeze
penalty. A unique zero-activity last place can be penalized. Penalty takes precedence over reward.
Pre-start withdrawals have no penalty; post-start High Stakes withdrawals retain financial
eligibility and prospective scoring, with no immediate charge. No inventory reservation.

The existing competition fence serializes activity, membership changes and settlement. Scores
freeze at the authoritative cutoff. `rewardSettlement` persists scores/payouts/complete and an
ID cursor. Each invocation handles at most 50 scores and 50 payouts; completion is recorded only
after all members are processed. MongoDB window ranks/tie sizes are calculated before paging.
Winners are authoritative per member; the compatibility `winners` array samples at most 50 and
`winnerCount` gives the full count. Participant endpoints use genuine database pagination.
Existing technical safeguards remain: 100 open competitions per user and 40 invitations/hour.
There is no new per-competition participant ceiling. Existing 30-second social worker/polling is
reused, including unfinished financial batches; no new polling infrastructure.

## Accounting and XP consumers

Operational records reuse `personal_challenge_credits` and its unique owner/source index.
Grants, Freeze consumption/forfeiture, penalty obligations and negative XP deduction receipts
are separate from research data. Transactions use the shared account write fence. Worker
recipients must resolve to their registered workspace; request paths retain authentication,
authorization and trusted workspace scoping.

Penalty: one available Freeze, otherwise up to 100 net XP. Unpaid debts settle oldest first,
in batches of 50, without an aggregate debt cap, interest, expiry or participation restriction.
A completely unpaid debt can consume a future Freeze; any XP payment makes its remainder
XP-only. No full-Freeze-plus-partial-XP charging. Remaining due work persists for subsequent
transactions/reads. Old closed-day protection is reconciled before new settlement, preventing
retroactive use of a new grant. Account/source uniqueness makes transaction retry idempotent.

| Surface                                                                     | XP meaning                                                    |
| --------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Header available XP / gamification `totalXp`                                | max(0, earned XP − durable deductions)                        |
| Header player level / level progress                                        | gross earned high-water mark, never reduced by penalties      |
| Weekly earnings, task receipts, Activity and research statistics            | original gross earned XP                                      |
| Achievements, personal challenge tracking, social stats/competition scoring | original gross earned XP                                      |
| Rewards history                                                             | separate original grants, charges and outstanding obligations |

Original XP receipts, task history, streak eligibility and research progression are not rewritten.
Additive optional summary fields: `earnedXp`, `xpDeductions`, `progressionXp`, `pendingPenaltyXp`.
Weekly-plan response snapshots are finalized after reward/debt hooks. Frontend mutation refreshes
are coalesced; existing notification responses carry scoped `accountingVersion` to invalidate
header/Rewards after worker or other-tab settlement. No additional polling timer.

## Compatibility and deployment

No new collection, destructive migration or configuration. Additive indexes: `reward_pending_penalties`,
`competition_member_batches`, `competition_final_ranks`, `competition_financial_due`; existing
startup index installation must finish successfully. Preserve all prior challenge/reward indexes.
Research exports/imports retain their schemas. Research-only restore cannot erase operational
debt, reverse deductions, restore spent inventory or duplicate grants. Retained XP high-water
preserves attained progression even after research restore. Gross earned history still reflects
the restored dataset, while durable deductions remain; this can delay future net XP availability.

Deploy backend first, then frontend, only after separate release authorization. Before release,
take a full operational backup covering auth/workspaces, research, social evidence/membership,
competitions, notifications and all challenge/accounting controls. A research export alone is
insufficient. Do not downgrade to a backend that ignores debts, financial phases or retained
High Stakes participation after new writes; prefer a compatible forward fix. No production
changes or real email sends were performed locally. SSE and Web Push remain disabled.

## Verification and documentation impact

Targeted financial policy/integration, prior Freeze protection regression and focused browser
checks are recorded below after execution. Phase 10.1/10.2 evidence is reused for unchanged
tracking, sounds, reduced motion, challenge creation and activity semantics.

Help & Guide impact: updated competition rules, meaningful consent, reward history, debt/XP
semantics and recovery limitations. Frontend Design System documents semantic ledger rows,
strong inventory hierarchy, equal mobile indicators and authoritative refresh integration.
No artwork, sound, model setting or dependency changes. No delegated models used; billing
model identity is not exposed by this environment.

## Actual targeted results

- 8 financial integration cases passed: Classic thresholds/ties/legacy exclusion, High Stakes
  consent/withdrawal and XP fallback, void/tied-last cases, oldest-first future debt payment,
  restore/restart/isolation/progression, final-hook weekly response, concurrent grant/protection/
  penalty, and 60-member resumable settlement/global pagination.
- 2 policy units plus 7 prior Freeze integration cases and 2 streak/achievement units passed
  (19 unique backend leaf cases). One frontend refresh-coalescing unit passed.
- 7 focused browser groups passed: real weekly task completion immediately updated the header;
  external settlement updated it through existing notification polling; semantic Rewards in both
  themes; equal single-line mobile indicators/no overflow; Classic/High Stakes creation; explicit
  invitation consent with cancellation doing nothing; corrected checkbox layout in both themes/mobile.
- Backend build/declarations, final frontend build, scoped lint/formatting and diff whitespace
  checks passed. A final backend correction keeps global leaderboard summaries/ranks independent
  of participant page; only affected pagination/concurrency checks were rerun.
- Initial fixture issues (parallel synthetic email selection, future backup date, lock test clock)
  were corrected. The first browser pass passed four accounting/layout groups before a test tried
  to open another form behind the automatically opened drawer; only the remaining social flow
  was rerun. Screenshot review corrected generic form styles expanding risk checkboxes.

Private evidence: backend .artifacts/feature-10-3/verification-summary.json, browser results and
screenshots. No private fixture, log or credential is intended for publication. Acceptance runtime
http://127.0.0.1:4312 (backend http://127.0.0.1:53154) resumed against the original preserved database,
without reseeding. Owner acceptance remains required. No known implementation blocker.

Manual acceptance: inspect inventory/history and four mobile indicators; create Classic with
custom allocations; inspect/accept or cancel a High Stakes invitation and its risk; complete a
reward-earning weekly task and observe the immediate balance; inspect final rankings and any
pending penalty in Rewards. Financial thresholds require genuine qualifying synthetic activity;
unchanged sound/reduced-motion and history behavior reuse accepted evidence. Background settlement
uses the existing worker and only runs while the service is awake. Backend-first release/full
operational backup and forward-compatible rollback precautions remain mandatory.

## Owner acceptance correction ? competition list HTTP 500

The owner reported /api/competitions returning 500 during ordinary polling. Isolated
reproduction confirmed MongoDB error 5371602: $documentNumber requires exactly one
top-level sortBy element. The member-sampling window incorrectly sorted by both the
viewer-priority flag and member ID, failing even for empty lists. Earlier browser
checks covered form/consent interactions but did not assert background list HTTP status.

Correction: use a single deterministic composite key (viewer priority + stable member ID)
for sample numbering, retaining global ranking before the bounded 50-member sample.
No polling interval, financial rule or data is changed. A focused HTTP regression covers
all four empty list tabs, populated upcoming/active/history lists, 65-member viewer
inclusion/global rank and cross-account isolation. Results follow the targeted run.

Help & Guide impact: assessed; no instruction changes required because the correction
restores the documented competition list behavior. No frontend source changes.

Correction verified: focused HTTP regression passed, backend build and authenticated
declarations passed, scoped lint/format passed. The preserved acceptance runtime was
resumed and active/upcoming/invitations/history each returned HTTP 200 through port 4312. No research mutations, frontend build, polling changes or repeated reward suites
were needed. All changes remain local/uncommitted.
