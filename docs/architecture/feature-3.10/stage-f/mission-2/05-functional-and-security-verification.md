# Functional, security and quality verification

Application tests use a separate owned migration pair: real research backup restored as source, destination collection/index definitions restored **without personal authentication rows**, then newly registered/verified synthetic users, memory email and synthetic Google-identity metadata. No copied password/session/token is used, no real Google/Resend request occurs and no persistent service is reconfigured. The real application attaches through its unchanged auth-test namespace/ownership contract.

## Authenticated API checks

The targeted API group verifies dashboard, planning, goals, roadmap/checkpoint generations, skills/categories/progress, supervisors/meetings, focus history, XP/streaks and achievements against migrated source values. Reads leave research unchanged. Explicit initialization after migration retains imported data/default counts and reports `restored`.

Historical task reopen/recompletion awards **zero additional XP** and retains original historical daily records. Recompletion on a new date intentionally records today's activity under the existing rules; it is a synthetic user action after migration, not fabricated migration activity. Applying an already-applied historical focus session changes no task duration or research receipt. No reward/streak rule was changed.

Anonymous access, missing CSRF, foreign reads/writes/references, client ownership injection, foreign/modified planning proofs and foreign backup proofs are denied without research changes. A second user's goal/progress and revision are independent. Portable v1 export preserves linked data; preview/import remain scoped, preserve reward history and reject replay. Ordinary portable restore intentionally remaps IDs within the synthetic user's workspace; it is tested for compatibility **after** migration and is never the migration mechanism. A synthetic meeting can reference migrated supervisor/goal/checkpoint identities. Source clone fingerprints remain unchanged.

## Actual Angular checks

The authenticated worktree's production build runs through a new ephemeral local static/proxy server against the owned migrated API. The harness leaves original 4200/3000 and isolated 4300/3100 runtimes untouched, blocks all external browser traffic and uses only synthetic accounts.

**Six browser test entries pass** (one parent/five cases): owner login enters the migrated journey without onboarding; dashboard/planning/goals/roadmap/skills/meetings/focus/achievements render at 1440px and 390px without horizontal overflow; actual weekly task buttons reopen/recomplete without duplicate XP; logout and second-user login clear migrated state and route the fresh user to setup. No page errors or live-provider attempts occurred. Screenshots contain research and remain private. This is Chromium evidence, not a claim of Firefox/WebKit, assistive-technology or live provider testing.

Retained final reports: `backend-final.tap` has **49 passes** (38 integration/rehearsal plus 11 API entries); `mapping-final.tap` has **five passes** and `identity-final.tap` has **one pass**; `angular-final.tap` has **six passes**. Total **61 passing entries: 56 individual cases and five parent groups**, with zero failures, skips, cancellations or todos. API evidence is ten cases plus one parent; browser evidence is five cases plus one parent. Browser evidence predates the final ordered-catalog signature hardening, which changes no transformation/application/UI behavior and is covered by the final backend suite and focused order-sensitivity case. A final shared task-reference/calendar validation check also passes, covering valid underscore IDs without changing the existing dataset or transformation. The complete 11-command CLI lifecycle also passes; the final identifier-only adjustment is separately covered by the focused contract case.

Unexecuted: real migration/rollback, real destination confirmation, real maintenance, off-host recovery copy, live Google/Resend flows and postmigration permanent-account UI acceptance. No Firefox/WebKit or assistive-technology session is claimed. These are disclosed later-phase/coverage limits, not silently passed tests.

## Build and quality evidence

Backend Nest production build and separate auth TypeScript build pass. Authenticated Angular production build passes (309.63 kB initial raw bundle; no application source changes). No provider or broad Stage E regression suite was rerun.

Scoped ESLint passes for all 15 migration/rehearsal JavaScript files. Prettier formatting, local documentation links, sensitive-value scan and staged/final diff checks pass. No application source or dependency version changes require a broader regression rerun.
