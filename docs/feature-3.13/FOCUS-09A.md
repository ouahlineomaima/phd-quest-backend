# Review 09A — Focus history reads

`GET /api/focus-sessions` retains its response shape and scoped snapshot transaction. Optional query fields: `search` (literal task-title substring, maximum 160 characters), `status` (`all`, `saved`, `applied`, `discarded`) and `source` (`all`, `independent`, `linked`). Unknown values are rejected. Default limit is 10; the existing maximum remains 50. Filtering precedes counting/pagination, and invalid pages clamp to the last available page (one for an empty result). Sorting and exclusion of breaks/unfinished sessions are unchanged.

No lifecycle commands, timer accounting, application/correction writes, authorization guards, persistence models, indexes or backup formats change. Independent sessions are selected by null task reference; missing task titles never imply independence. The frontend uses the existing application preview and If-Match contracts for correction/application.

The focused history integration check reserves a synthetic database through the existing ownership harness. It covers filtering, 10/20/50 sizes, clamping, literal metacharacters, invalid inputs, workspace isolation, unchanged backup data on reads, corrected-versus-measured duration, concurrent exactly-once application and unchanged XP/streak history. Synthetic historical fixtures satisfy the unchanged full-workspace backup validator. Existing manual-clock tests also confirm that navigation/inactivity/disconnection never expire or automatically pause a timer.

Localhost:3000 remains the managed UX demo backend, restarted only to load the new read behavior. Personal/production databases, provider configuration and recovery artifacts are untouched. Review 09B break transitions remain deferred. No migration, push or deployment.

Verification passed: authenticated build, configured lint and changed-file formatting; 10 manual-clock checks and the focused history integration check. The integration check additionally verifies that measured summary statistics are unchanged after correction/application. No full regression or provider suites were repeated.
