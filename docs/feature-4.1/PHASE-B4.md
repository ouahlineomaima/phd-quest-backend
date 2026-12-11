# B4 — minimal consolidated verification

Final acceptance: all 9 B5 manual checks and Privacy/Terms wording are owner approved. Feature 4/4.1 are closed locally; see [CLOSURE.md](CLOSURE.md). Statements below about uncommitted work describe the B4 handoff, before the separately authorized final local commits. No production release is implied.

11 December 2026. B1–B3 and open-beta source remain uncommitted on main. Production unchanged; no provider calls, live mail, publication, migration, or real research mutations. Existing Phase A acceptance (25/25 local, 13/13 production) is reused, not repeated.

## Actual results

| Check                                                                       | Result                                                 |
| --------------------------------------------------------------------------- | ------------------------------------------------------ |
| Backend authenticated TypeScript build                                      | PASS, once                                             |
| Frontend production build                                                   | PASS, once                                             |
| Frontend affected auth/scope/recovery/social cases                          | PASS, 57                                               |
| Backend auth/rate/social refinements                                        | PASS, 10                                               |
| Persistent embedded/standalone Focus breaks, restart, ownership, backup     | PASS, 9                                                |
| Production admission/provider cases, including persisted open/closed policy | PASS, 5                                                |
| Selected signed mock-Google collision and explicit linking                  | PASS, 2                                                |
| Concise integrated browser scenario                                         | PASS; frontend report lists 8 checks, 147 API requests |

Node counts include parent tests. No full suites, hour workload, lint sweep, repeated successful application builds or screenshot campaign. Backend integration databases were newly reserved owned disposable namespaces and released by existing tooling.

Evidence: ignored backend .artifacts/b4-{backend,integration,breaks,open-integration,google}.log and frontend .angular/b4-{unit,build,browser}.log. The first backend log includes setup failures from a missing required AUTH_TEST_MONGODB_URI; affected database cases passed after explicitly supplying the disposable seed. The Focus filename-only discovery entry in that initial filtered run is not counted as lifecycle coverage; the subsequent 9-case run is.

Production policy checks preserve fail-closed configuration, mandatory password verification, authoritative Google email rules, quotas, duplicate protection and mocked multi-recipient verified-domain delivery. Persisted synthetic registrations produce separate workspaces and no pre-verification session. Changing admission to closed rejects new signup without creating records or sending mail and preserves existing-account login. HTTPS/edge validation evidence remains unchanged; live Google, DNS, sender verification and delivery were not retested.

Concurrent task completion and duplicate time application retain one XP effect and exactly one duration addition. Fractional Focus duration, paused-break persistence across backend restart, read-only natural-expiry projection, guarded finalization, legacy breaks and V1/V2 restore behavior passed. Social coverage includes pending hints independent of page, simultaneous durable claims, empty-claim fence preservation, unchanged research history and isolated social-command cooldown metadata. Frontend tests cover single-flight reads/probes, generation isolation, leader/fallback polling, coalescing, Retry-After, transport backoff and no mutation replay.

The browser uses the actual built frontend and a disposable clone of six synthetic acceptance accounts, with memory email. It covers legal pages without private bootstrap, both themes/narrow legal layout, same-account tabs, independent-account denial, friend request/cross-tab cancellation, one injected read 429 with automatic authoritative recovery and preserved access, and task-driven victory discovery. The protected UX-demo digest remained unchanged. No long-duration workload claim is made.

## Corrections and remaining limitations

No application-code correction was needed. Verification-only corrections scoped duplicate legal links; allowed either same-account tab to win a durable claim; and removed a full-suite token-exchange-count assumption from the filtered OIDC test (real exchange/link/collision assertions remain). A retained manual race already had another winner; a fresh race was created through normal commands only in the disposable clone. The source fixture was not reset or reseeded.

No confirmed source blocker remains from these essential checks. Real provider/DNS/inbox readiness, owner legal/operational review and final deployment approval remain external release prerequisites; no public-readiness guarantee is inferred. Focus current-state reads on repeated tab returns stay deliberately deferred. Polling remains bounded/visible/query-scoped with per-tab fallback where coordination is unavailable. No SSE or Feature 4.2 implementation.

The owner explicitly accepts distributed-registration/email-quota abuse exposure temporarily. Feature 4.2 must follow Feature 4 deployment immediately, before all other backlog work; see ../feature-4.2/REGISTRATION-SECURITY.md. Closed admission requires applying its environment change/restart; it is not an instantaneous universal email shutdown. Backend-first deployment and frontend-first rollback remain required; activation/deployment are not authorized here.

## Manual handoff

Matching uncommitted-main application: http://localhost:4200 and backend http://127.0.0.1:3000/api/health. Backend uses the existing owned phd_quest_social_acceptance environment and synthetic Mailpit configuration; no reseed or private environment file change. Frontend serves the single production build with a fixed loopback API proxy, avoiding a second build. The current local server is a temporary process; the usual npm start remains the future development launcher once that listener is stopped.

Credentials and existing fixture details remain only in .artifacts/social-acceptance/ACCEPTANCE.private.md. Retain Phase A environment/configuration, all local databases and recovery artifacts. Browser tests do not overwrite the manual fixture; existing manual outcomes (including completed races) remain valid.

Manual checklist: sign in with an existing synthetic account; use two tabs and switch pages; pause/resume/reload Focus and a break; exercise one social request and notification action; inspect competitions using current fixture state; check /privacy and /terms signed in/out; verify another synthetic account cannot access the first account's research. Do not expect an already-finished manual race to generate a new victory.

Help & Guide impact: existing B1–B3 recovery/social guidance and open-registration/legal links are verified by affected checks. B4 adds no user workflow, so no further in-app wording is needed. Implementation/open-beta/release-priority documentation and repository guidelines are updated. All changes remain unstaged and uncommitted; manual acceptance and publication remain separate approvals.
