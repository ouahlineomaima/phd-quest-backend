# Feature 4 — closed locally

Final release closure: B4 and B5 are owner approved, including all 9 final manual checks and Privacy/Terms wording. See [RELEASE-CLOSURE.md](RELEASE-CLOSURE.md) for current status, the fresh production-backup blocker and exact release/rollback instructions. Original runtime and release-prerequisite notes below are historical; no production release has occurred.

**11 December 2026: final manual acceptance PASS — user validated.** All 43 original functional checks (including sending by friend code), all fourteen refinements and all 22 final manual acceptance checks passed. The user reports no blocking issues. This supersedes pending-acceptance statements in the historical implementation/refinement reports. These are separate check groups, not a sum of distinct automated tests.

| Accepted group                                        | Result                                 |
| ----------------------------------------------------- | -------------------------------------- |
| Original functional checklist                         | 43/43 PASS — user validated            |
| F4-01 bell placement                                  | PASS — user validated                  |
| F4-02 direct Add friend                               | PASS — user validated                  |
| F4-03 toast validation feedback                       | PASS — user validated                  |
| F4-04 branded social emails                           | PASS — user validated                  |
| F4-05 atomic cancellation notifications               | PASS — user validated                  |
| F4-06 meaningful notification details                 | PASS — user validated                  |
| F4-07 focused researcher drawer                       | PASS — user validated                  |
| F4-08 silent background refresh                       | PASS — user validated                  |
| F4-09 direct creation/partial invitation recovery     | PASS — user validated                  |
| F4-10 top invitation actions                          | PASS — user validated                  |
| F4-11 management/Leave competition semantics          | PASS — user validated                  |
| F4-12 compact competition navigation                  | PASS — user validated                  |
| F4-13 comparative score challenges                    | PASS — user validated                  |
| F4-14 authoritative deduplicated victory celebrations | PASS — user validated                  |
| Final manual checklist                                | 22/22 PASS — user explicitly validated |

Accepted limitation: other users' notifications arrive at the next visible thirty-second poll. The [Feature 6 backlog](../../../phd-quest-frontend/docs/feature-4/FEATURE-6-BACKLOG.md) evaluates SSE/WebSockets later; no event-driven infrastructure is implemented now. Source: the user's Feature 4 final closure and release preparation brief. It reports the aggregate final checklist result; no unavailable individual checklist wording is invented here.

## Review and verification

Reviewed the full Feature 4 change inventory: scoped frontend providers/routes/shared controls, friend privacy/statistics, competition DTOs/commands/scoring fences/finalization, notification/outbox/claim handling, research hooks/restore proofs and strictly local acceptance tooling. No application changes were necessary during closure.

Reuse the valid evidence in [VERIFICATION.md](VERIFICATION.md), [FRONTEND-ACCEPTANCE.md](FRONTEND-ACCEPTANCE.md) and [REFINEMENT-VERIFICATION.md](REFINEMENT-VERIFICATION.md): 29 backend social results, 61 affected research/auth/Focus/resource results, 9 backend integration/refinement results and 22 frontend checks; both production builds and affected lint/format/whitespace checks pass. Full real synthetic browser workflows, goal/task-driven victories, account/privacy isolation, dark/light/mobile layouts, silent-refresh stability and local Mailpit rendering passed. These suites/builds are not rerun wholesale for documentation-only closure.

Closure checks: all22 inexpensive frontend social/private-scope/achievement regressions reran successfully; current changed-file formatting/whitespace and secret/private-artifact scans pass in both repositories (zero findings). Existing build/lint/backend/browser evidence remains valid because no application code changed. Normal synthetic UX login, authenticated weekly-plan/goal/gamification reads and logout passed without changing the research fingerprint (four plans, twelve goals,345 ledger XP). Frontend4200 and backend `/api/health` return200; anonymous Friends returns401. No permanent account/session was impersonated. Staged contents are reviewed before the separately authorized local commits; commit hashes are reported from Git after creation, rather than embedded recursively in their own files.

## Restored local environment

The managed social writer is stopped; the canonical frontend remains on 4200 and the normal managed UX-demo backend runs on 3000 with its existing configuration. No setup, seed, reset, restore, migration or provider change was performed. Sign in using the existing local UX-demo credentials after switching; acceptance cookies do not authenticate a different database.

The UX-demo research/control fingerprint remains exactly `f056789773f385e80d7d10e1e6fbde5086bd9f29638c2a9d1f49a1c41a8a0b39`. At closure the acceptance dataset contains six users, nineteen competitions and 52 scoring evidence records, reflecting the user's latest legitimate manual testing. A before/after digest of all persistent acceptance account/workspace/research/social/control collections matches exactly; all five existing private config/manifest/guide files match their prior hashes. Transient sessions/tokens/rate limits are excluded because TTL expiry is legitimate. The restricted ignored `closure-*.private.ejson` receipt records this comparison. Earlier fixture inventories are historical, not an instruction to reset counts.

Reactivate later from the backend repository with Node 24:

```text
node scripts/social-acceptance/cli.cjs use
node scripts/social-acceptance/cli.cjs verify
```

Return with `node scripts/social-acceptance/cli.cjs normal`. No reseeding/reset is needed. See [LOCAL-ACCEPTANCE.md](LOCAL-ACCEPTANCE.md); credentials and private evidence remain ignored in `.artifacts/social-acceptance/`. Personal databases, production, provider secrets, MongoDB volumes and recovery artifacts are untouched.

## Release status and limitations

Feature 4 is **officially closed locally**, ready for a separately authorized production release. [RELEASE-PLAN.md](RELEASE-PLAN.md) covers additive database initialization, the accumulated unreleased features, operational backup, rollback limits, real email and multi-account beta prerequisites. No production preflight, real-recipient delivery, new registration policy, public launch, push, PR, merge or deployment is claimed.

Keep retained-history coverage limits, immutable final results, conservative invitation limits/fixed timezone, sleeping-host delays and at-most-once transient victory claims (a lost claim response can miss a toast; permanent history remains). Legacy generic notification text is not backfilled. Research exports omit social/account recovery data. Prior local-only recovery and Docker/Mailpit exceptions remain accepted; no off-host verification or exact preservation of previously affected emails is claimed.

Help & Guide impact: existing in-app social guidance and Design System reflect the accepted behavior; no new user workflow/content change is required for closure. Current acceptance/release documentation and repository workflow status are updated in the same cycle. Future features retain the mandatory impact assessment and explicit Git authorization policy.
