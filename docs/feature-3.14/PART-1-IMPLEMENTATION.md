# Feature 3.14 — Part 1 backend implementation

Implemented locally on `main`; production and frontend remain unchanged.

The read-only Activity module exposes yearly summary, bounded daily ranges, selected-day
totals and database-paginated daily events. Its exact DTOs, source audit, historical
coverage, timezone rules, query/index decisions and Part 2 integration instructions are in
[ACTIVITY-API.md](ACTIVITY-API.md).

## Executed verification

| Check                                                                                  | Result                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authenticated backend production TypeScript build                                      | PASS                                                                                                                                                                                                       |
| Configured backend lint, followed by changed Activity/test lint after final refinement | PASS                                                                                                                                                                                                       |
| Changed/new-file Prettier and whitespace                                               | PASS                                                                                                                                                                                                       |
| Focused Activity tests                                                                 | PASS — 13 Node results, including parent/subtests; no skipped cases                                                                                                                                        |
| Authentication / permissions / ownership                                               | PASS — anonymous denial, service permission denial, cross-workspace and cross-user isolation                                                                                                               |
| Historical sources / consistency                                                       | PASS — first-task deduplication, separate weeks, zero-XP and removed-task receipts, measured Focus/break exclusions, retained validation markers, empty/legacy/future history, leap/offset/year boundaries |
| Pagination / query bounds                                                              | PASS — database count/sort/skip/limit, default five, maximum fifty, deterministic ties, full daily totals independent of pages                                                                             |
| Research preservation                                                                  | PASS — byte-identical synthetic research/XP/achievements/revision records before and after all Activity reads; real transition checks use only the owned disposable fixture                                |
| Isolated local backend availability                                                    | PASS — UX-demo backend health HTTP 200 on port 3000; anonymous Activity request HTTP 401                                                                                                                   |
| Production / live Atlas / provider tests                                               | NOT EXECUTED — intentionally outside scope                                                                                                                                                                 |

Tests use the existing reserved `phd_quest_auth_test_<UUID>` harness, synthetic accounts,
in-memory email and guarded cleanup of that test database only. No personal/production
database or existing recovery artifact was a test target. Docker was restarted by the
user; only the existing local MongoDB container and isolated UX-demo backend were started.
No containers/volumes were rebuilt, replaced or deleted.

## Limitations and release implications

- Journey start is explicitly the earliest retained dated activity, not an invented
  actual start date. Empty history has a null start and null consistency.
- Retained first markers and receipts do not reconstruct missing legacy dates, deleted
  zero-XP tasks or removed goals/checkpoints. Coverage is partial; recorded zeros are
  distinguished from unavailable periods. No historical backfill is attempted.
- Existing streak/XP mutation semantics, exactly-once receipts, timer persistence and
  backup format are unchanged. No schema, collection, index or migration is added.
- Per-command majority reads and an event-time cutoff are used; no single multi-command
  snapshot or historical timezone ledger is claimed. Concurrent edits can be reconciled
  with another read. No GET finalizes a timer or advances a research revision.
- No functional blocker remains for Part 2. Production latency/query-plan profiling for
  unusually large histories remains unexecuted. Atlas Free memory/stage limits and the
  optional future XP time index are documented; no production index operation is required
  by this change or executed here.

**Help & Guide impact:** assessed and carried forward to Part 2 in the API handoff. Explain
recorded coverage, first-completion counts versus streak transitions, Focus exclusions,
consistency and independent calendar/heatmap filters when the frontend is implemented.
Existing user-facing XP/streak/backup instructions are still valid; no Activity screen is
advertised yet.

Local commits only. No push, production PR, deployment or migration is authorized or
performed. Feature 3.13 remains closed locally; Feature 3.14 Part 2 is not implemented.

## Final Feature 3.14 closure — user accepted

The preceding record describes backend Part 1 at implementation. Frontend Part 2, final
heatmap/calendar spacing and profile navigation refinements are now completed and manually
accepted by the user. Feature 3.14 is **closed locally**. Its accepted verification evidence
is reused without another test run. Production remains unchanged and publication deferred.

The user approves local closure commits, including the shared rule requiring explicit
approval before commits or publication. Feature 3.15 must remain uncommitted until separately
approved. No push, PR, merge, deployment or migration is authorized by this closure.
