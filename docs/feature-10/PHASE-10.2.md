# Phase 10.2 — Rewards and Streak Freeze

Final status (2027-01-01): owner accepted this phase as part of Feature 10. Historical pending/uncommitted notes below describe implementation-time status; see RELEASE.md for current publication authorization and deferred D29-D32.

Local implementation; owner acceptance pending. Phase 10.1 thresholds, identities,
period reservations, activation locks and measured activity remain unchanged.

## Rewards and accounting

The versioned policy issues Bronze/Silver/Gold 1/2/3 `streak_freeze` units at eligible
completion. Personal/manual/restored rows issue none. Issuance verifies the durable
completion snapshot against the policy and period reservation proof, then inserts
one unique grant and increments the scoped inventory in the same transaction.
Live completion celebrations include earned units. Deferred 10.1 receipts reconcile
silently; inventory is available from actual issuance time, never backdated to an old
completion. Invalid/missing durable evidence fails closed rather than inferring a grant.

The existing `personal_challenge_credits` operational collection gains reward-account,
reward-grant and freeze-consumption record kinds. Grants carry reward type, source
challenge, policy, amount, remaining units and availability time. Consumption records
identify the protected date, source grant, timezone and reconciliation time. The
existing scoped challenge/source uniqueness guarantees one grant per source and one
consumption per daily date. A shared account write fence serializes grants/spends.
There is no inventory cap or expiration and no competition reward implementation.
New indexes cover deferred receipts, available grants, scoped history and protected
dates. No new collections, dependencies, configuration, migrations or destructive
backfill. Startup must retain createIndex permissions.

## Daily streak protection

Existing ApplicationClock timezone and exact IANA day boundaries remain authoritative.
Lazy reconciliation runs in existing transactions during summary/Activity/Rewards
access and challenge synchronization. It needs no punctual job, browser timer or new
poller. At most 50 deferred receipts and 366 closed dates are processed per call;
Rewards reports pending catch-up and provides Refresh. Once inventory is exhausted,
unprotectable history can be advanced safely because later grants cannot repair it.

Only closed, inactive days with an existing streak consume a unit. Consecutive missed
days consume earliest available units until exhausted. A grant must precede that day's
ending boundary. Active/ongoing/pre-streak days consume nothing. Protected days bridge
the daily streak without incrementing it; the next actual day adds one. Daily activity,
tasks, XP and source history are never written by protection. Consecutive-active-day
challenges still require actual consecutive activity. Existing actual-active-day
achievement eligibility remains separate (`longestActiveStreak`); this avoids changing
achievement/backup rules or manufacturing achievement evidence. Already earned records
are preserved. This phase adds neither weekly schedules nor achievement redesign.

Consumption creates one grouped in-app notification per reconciliation batch using
existing milestone preferences and durable keys. It is explicitly non-celebratory;
no external delivery is scheduled. Historic reward issuance does not replay celebrations.

## API and compatibility

`GET /api/challenges/rewards?page=1&pageSize=10` uses the existing authenticated workspace
permissions. Sizes 5/10/20/50; stable newest-first `(at, _id)` database pagination.
Response: `{ balance, reconciliationPending, items, pagination }`. Each safe history
item is `{ id, rewardType, amount, at, date, source, kind }`; positive grants/negative
consumption, ISO reconciliation/issuance time, date-only protected date when applicable.
Pagination uses existing page/pageSize/total/totalPages/hasPrevious/hasNext. No raw owner
or persistence records are exposed. Existing challenge fields remain compatible;
`earnedFreezes` is additive, and policy `rewardsIssued` is true. Gamification adds
`freezeBalance`, `freezeReconciliationPending`, `longestActiveStreak`. Activity days add
`streakProtected` while streakEligible/metrics/consistency retain actual activity only.
The existing synchronize command remains CSRF-protected and historical presentation
silent. These read endpoints may settle automatic due protection, never research edits.

Research backup envelopes do not export inventory, grants, reservations or protected
date control. Restore retains those operational records, marks restored challenge
history non-rewarding and cancels unfinished restored rows. Repeated restore cannot
restore spent units, issue again, release reservations or import fabricated protection.
A full operational backup is required to recover reward/control and authentication
state. Deploy the compatible backend before frontend. Older backends do not calculate
protected streaks or understand the Rewards endpoint; prefer a forward fix after new
writes. Never delete/rewrite control data to force a downgrade.

## UX, documentation and acceptance

D9–D14: aligned snowflakes, functional reward wording, recoverable overlap rejection
without reopening, shared start countdown on both surfaces, paired manual tracking
fields and shared scrollable-body/fixed-footer forms. Rewards shows actual balance,
paginated acquisitions/consumption and a meaningful empty state. Activity uses an
accent snowflake, legend and accessible protected-day status. Header links to Rewards.

Help & Guide impact assessed and updated for actual issuance, both manual modes,
automatic protection, historical limits and backup behavior. Design System documents
these reused patterns. Focused tests/screenshots use isolated synthetic databases and
loopback-only browser environments; no production or real email. Existing 10.1 evidence
is reused. Final actual results and known limitations are recorded below after checks.

Manual acceptance: correct an overlap in the open form; create Simple and Measurable
challenges on mobile; inspect completion reward/one celebration; open header Rewards,
inspect history and protected Activity dates in both themes. No Phase 10.3 work,
commit, push or deployment is authorized.

## Actual verification

- 8 reward integration results passed (seven scenarios and parent): tier issuance,
  non-rewarding/restored exclusion, concurrent/deferred grants, consecutive misses,
  simultaneous summaries, active/ongoing exclusion, exhaustion, delayed availability,
  timezone boundaries, transactional rollback, actual-only challenge progress,
  restart persistence, pagination/isolation, research restore and live earned-reward
  celebration content. Fixtures were corrected to reauthenticate after simulated
  session expiry, use consistent timezone boundaries and restore a valid earlier
  research backup. No authentication or backup checks were bypassed.
- 2 streak/achievement unit results passed: protected bridging without an increment
  and unchanged actual-day achievement progress. Seven affected 10.1 manual/backup/
  celebration/startup regression results also passed. Unrelated accepted evidence reused.
- 2 frontend unit results passed: overlap/validation recovery versus retained stale
  guards, and shared upcoming countdown/date semantics.
- Focused browser groups passed: inventory/history/header navigation in both themes;
  a real overlap rejection corrected without reopening; actual Simple/Measurable
  creation with paired desktop fields, mobile stacking, keyboard access, scrollable
  body and visible submit footer; protected calendar labels/legend, Dashboard countdown
  and responsive Rewards. A layout follow-up reused successful mutation checks after
  fixing a test that read the Dashboard before its API response: 278 requests and
  zero page errors. Private evidence: `.artifacts/feature-10-2/`.
- Backend build/authenticated declaration generation and final frontend build passed.
  Scoped lint and formatting passed after type-only lint corrections. No full suites,
  production access, provider requests or real emails.

Acceptance runtime resumed at `http://127.0.0.1:4312/app/challenges?tab=rewards`
(backend `http://127.0.0.1:53154`), retaining its original database, accounts and
research data. No fixture reseed, commit, push, merge or deployment. No known
implementation blocker; owner acceptance remains required. Catch-up bounds and
conservative non-retroactive availability are intentional limitations. Deferred Web
Push/SSE, weekly schedules, competition rewards and achievement redesign remain off-scope.
