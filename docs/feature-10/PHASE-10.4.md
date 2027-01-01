# Phase 10.4 — Final corrections and release readiness

Final status (2027-01-01): owner accepted this phase as part of Feature 10. Historical pending/uncommitted notes below describe implementation-time status; see RELEASE.md for current publication authorization and deferred D29-D32.

Local and uncommitted; owner acceptance and separate publication/deployment approval required.

## Corrections

D20/D25: mode first, then Information, Competition rules, Ranking rewards and invitations.
Three equal ranking fields share one desktop row and stack on mobile. D23 closes creation
without opening details; normal list refresh/success feedback remains. D24 adds safe
`invitationCount` (member count excluding the creator), without changing participant counts.
D28 uses labeled medal/snowflake groups rather than punctuation-separated allocations.
D27 keeps essential eligibility, consent, High Stakes consequences and recovery warnings;
ordinary internal explanations are removed. Permanent copy/UX principles already exist in
both AGENTS.md files and apply to future work.

D26: new `competition-rewards-v2` agreements always include the High Stakes one-Freeze
last-place penalty. Explicit false is rejected; Classic true is rejected. Existing v1
agreements retain their captured penalty and version, including metadata edits. Settlement
continues to read the persisted agreement, with no retroactive obligations or backfill.

D21/D22: Rewards pages paginate logical entries (grants, protection uses, penalty obligations).
Competition names resolve in one bounded page lookup, falling back to the saved title or
Unavailable competition. Each obligation displays current paid/pending totals once. Its
deduction records remain unchanged, accessible through authenticated/workspace-scoped
`GET /api/challenges/rewards/:id/payments?page=1&pageSize=5`. Existing page validation bounds
apply; newest-first ordering uses at and ID, with count/pagination metadata. Cross-workspace
or invalid IDs return 404. Expansion uses explicit reads, not a polling timer. Accounting
records and idempotency keys are untouched; research-only restore still cannot erase them.

## Release precautions

Phases 10.1–10.3 tracking, reward settlement, concurrency, XP/history and restore evidence
remain applicable. No dependency, configuration, destructive migration or new collection.
Additive Feature 10 startup indexes must install successfully; see PHASE-10.1/10.2/10.3.
Back up the full operational database before release: research, authentication/workspaces,
social evidence/membership, competitions, notifications, challenge eligibility/grants,
inventory, protected days and penalty/deduction controls. A research export is insufficient.

Deploy backend first, verify health/indexes and existing roadmap/research reads, then frontend.
Confirm challenge/reward and competition list reads before synthetic release smoke activity.
Do not use real research actions to manufacture rewards or penalties. No environment changes
are required. Keep SSE and Web Push disabled and existing email/security settings unchanged.
After accounting writes, older backends may ignore debts, revalidation metadata or bounded
financial phases; prefer compatible forward fixes. Never restore research alone to roll back
financial changes. Operational restoration requires a coordinated full backup and owner approval.

## Acceptance and documentation

Help & Guide impact: competition creation, mandatory new High Stakes agreement, invitation
counts and expandable payment history updated. Design System records compact sections,
equal ranking fields, labeled reward groups and accessible paginated expansions. Existing
accepted 10.1–10.3 evidence is reused; actual focused results and private fixture guide follow.
No production access, real email, model switching/delegation, commit, push or deployment.

## Actual final verification and acceptance data

- Four affected backend results passed: mandatory new High Stakes policy and preserved old
  agreements; grouped history/payment pagination/name fallback/isolation and zero/multiple
  invitation counts; competition HTTP lists including global rankings; allocation/tie policy.
- Backend build and authenticated declarations passed; frontend build passed. Scoped lint and
  formatting cover changed code/tests/docs. Prior 10.1?10.3 financial, multi-user, concurrency,
  restore, protection and synchronization evidence was reused without repeating those suites.
- Three focused browser groups passed: names/grouped penalties/paid and pending totals with
  expansion; mode-first form/equal ranking fields/mobile/both themes/consent; zero/two invitations
  and creation closing without a drawer. No page errors or HTTP 500s. The first browser pass
  completed two groups before an incorrect button-versus-tab selector stopped the final flow;
  only that remaining creation/count flow was continued, without repeating successful groups.
- Five named synthetic accounts were added with all mutual friendships established through
  normal requests/acceptance. Existing accounts, plan titles and original tasks were preserved.
  Eight prepared competitions plus two browser-created count examples cover scheduled Classic,
  pending High Stakes invitations, active differing scores, a shared first place, earned rewards,
  automatic consumption, forfeiture, XP charges and a partially paid pending penalty. Guarded
  planning/task commands generated activity under an isolated fixture clock; normal competition
  settlement issued/charged rewards. No counter edits, fabricated ledger entries or database reset.
- Private guide: backend .artifacts/feature-10-4/ACCEPTANCE.private.md. The primary account
  has 0 available Freezes and 60 XP pending after 40 XP paid toward Final Stretch; its history
  contains a 2-Freeze shared-first reward, one automatic use and one forfeiture. Five accounts
  share the existing synthetic test password recorded only in the ignored guide.

Acceptance: http://127.0.0.1:4312 (backend http://127.0.0.1:53154). Original database preserved;
only the owned runtime was resumed. Scheduled dates advance normally, so test pending
invitation scenarios before their displayed start. Private fixtures, journals, screenshots and
credentials are ignored and excluded from release material. Feature 10 RELEASE.md records
backend-first deployment, startup indexes, full operational backup and downgrade precautions.
No known implementation blocker; owner acceptance/publication/deployment approval remain.
