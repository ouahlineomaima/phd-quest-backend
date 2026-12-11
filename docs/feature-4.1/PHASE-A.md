# Feature 4.1 Phase A — production authentication and synchronization hotfix

Status: **Phase A deployed and accepted: 25/25 local and 13/13 production manual checks passed**, user validated, including the C3 correction, with no outstanding blockers. Backend hotfix `e7afa9bd936c17d870e0d3d49892d5b457d235da` is contained in production merge `f13bc71b1829e51edc0e7205b0cc5f1b7f563d31`; frontend hotfix `cb37eb74440c1c09a45bd749d08a708f599adae0` is contained in production merge `236cfbfdb6c9ce9e1cc4458a310c936b3278a182`. Remote ancestry was inspected; production runtime acceptance is the user's evidence, not a new live check.

The implementation and release-preparation sections below retain Phase A's historical evidence and original rollout precautions. Phase B1 now integrates the approved hotfix into unreleased main without commits; see [PHASE-B1.md](PHASE-B1.md). No B1 tests, builds, lint or browser scenarios have run. Further commits, publication and deployment remain separately gated; Feature 4 remains unpublished.

Deferred production observation: Focus current-state requests occur on repeated tab returns. Additional optimization is explicitly deferred until after Feature 4 publication; it is not part of B1.

## Isolation and baseline

- Both repositories use `hotfix/4.1-auth-sync`, created from deployed frontend `a161741f6e09b019c2df12896a2e43ad1b4075a6` and backend `cf95c718217e91e8448f4905bd8c7ae452f5c6f4`.
- Live production refs and Cloudflare successful deployment evidence matched these revisions. Render identity was confirmed by the owner during investigation.
- Main remains frontend `f34f77625d8c3aabc86ac5d2f728ed36277fcb6c` and backend `d3868efc8c00f896c64ad98725795ff394247923`. Unreleased main was not merged into this hotfix.
- The managed UX-demo writers were stopped before source switching. Their configuration and data, the social acceptance fixtures, personal databases and recovery artifacts are retained. No Docker resources were replaced.

## Root cause

The old `session` action charged identity checks, session management and research reads/writes to one fixed 120/IP and 120/account per 15-minute budget. Idle Focus reads ran every 15 seconds, even in hidden tabs without a timer. Visible authentication probes added one CSRF read/minute/tab. Equivalent lifecycle probes could overlap. These reads do not need a new CSRF token; the token is stable within its session.

Five idle requests/minute/tab exhaust the shared budget with ordinary multi-tab use. A subsequent bootstrap `me` returned 429 and produced the access error screen, despite a valid session. Main's unreleased social polling amplified demand further. This patch contains no social implementation.

## Implemented rate policy

Fixed windows; limits are **IP / account**. Classification comes from trusted controller metadata and HTTP method, never a client header or URL query parameter.

| Purpose                               | Limit      | Window | Routes                                                                                       |
| ------------------------------------- | ---------- | ------ | -------------------------------------------------------------------------------------------- |
| Identity                              | 120 / 30   | 5 min  | `auth/me`, `auth/csrf`, `auth/sessions`, `workspaces/current`, GET `research/initialization` |
| Session management                    | 120 / 30   | 5 min  | logout, logout-all, individual session revocation                                            |
| Research reads, aggregate             | 1000 / 250 | 5 min  | Ordinary authenticated reads **plus** expensive reads                                        |
| Research writes, aggregate            | 300 / 60   | 5 min  | Ordinary authenticated commands **plus** expensive writes                                    |
| Expensive reads, additional sublimit  | 60 / 12    | 5 min  | Backup export/preview; weekly and roadmap import preview                                     |
| Expensive writes, additional sublimit | 30 / 6     | 5 min  | Backup restore; weekly and roadmap import confirmation                                       |

Sensitive authentication limits are unchanged:

| Action           | IP / account  | Window |
| ---------------- | ------------- | ------ |
| Flow             | 60 / disabled | 15 min |
| Register         | 10 / 3        | 60 min |
| Login            | 40 / 10       | 15 min |
| Verification     | 30 / disabled | 15 min |
| Resend / forgot  | 10 / 3        | 60 min |
| Reset            | 20 / disabled | 15 min |
| Google start     | 30 / disabled | 15 min |
| Callback         | 60 / disabled | 15 min |
| Identity linking | 10 / 10       | 15 min |
| Reauthentication | 20 / 10       | 15 min |

New environment override names are `AUTH_RATE_IDENTITY_{IP,ACCOUNT}`, `AUTH_RATE_SESSION_MANAGEMENT_{IP,ACCOUNT}`, `AUTH_RATE_READ_{IP,ACCOUNT}`, `AUTH_RATE_WRITE_{IP,ACCOUNT}`, `AUTH_RATE_HEAVY_READ_{IP,ACCOUNT}` and `AUTH_RATE_HEAVY_WRITE_{IP,ACCOUNT}`. Defaults need no provider/environment changes. New authenticated policies require positive limits. The legacy `AUTH_RATE_SESSION_*` setting is still parsed but no longer controls these classified endpoints; do not use it to tune the new policies.

Rationale: previous legitimate workloads reached 19 requests/minute during navigation; a 250-read/5-minute account allowance supports sustained interactive use and multiple bounded fallback tabs, while expensive work has substantially smaller caps. Twelve ordinary writes/minute supports manual edits and concurrent tabs; imports/restores have a six-per-five-minute sublimit. Identity and revocation have independent reserved allowances. Across these four families, accepted requests are bounded by 370/account and 1540/IP per five minutes, with the expensive sublimits included. Read floods cannot consume identity or mutation allowances. Sensitive action budgets remain independent.

### Persistence and error contract

The existing `auth_rate_limits` collection, unique `(bucketKey, windowStart)` index and TTL index remain unchanged. Optional `groups` counters are atomically incremented in a versioned authenticated bucket document. This needs no backfill or index migration. Old records remain valid and expire normally; sensitive-action key derivation is unchanged.

An admitted authenticated request still makes at most two rate-counter updates, one/IP and one/account; subgroup/aggregate accounting does not add another round trip. Denied IP attempts still cost a counter update and session validation. Distributed persisted enforcement is retained rather than replacing it with resettable process-local counters.

429 retains `AUTH_RATE_LIMITED` and `details.retryAfterSeconds`, adding `rateLimitScope` and `limitedBy` plus the standard `Retry-After` header. The existing Pages proxy already forwards that header. No proxy trust, origin, cookies, ownership or permission check was relaxed.

## Frontend lifecycle and recovery

- Bootstrap remains authoritative: me → workspace → initialization → CSRF, with coherent response identity headers. Concurrent bootstraps and equivalent CSRF reads are single-flight.
- CSRF remains memory-only and session-bound. Research mutations reuse it. A bootstrap token read confirms the current cookie/session context; tokens are never persisted or broadcast.
- Overlapping focus/online/visibility probes are coalesced. Successive return/reconnection events reuse a successful identity confirmation for 60 seconds; failed checks never refresh this clock. A visible idle identity probe runs every five minutes. Explicit account-change events bypass freshness by invalidating context, and every authenticated API request retains server-side session/permission validation. There is no extension of server session or token lifetime.
- Session generations cancel obsolete reads and clear token/private synchronization state. Authentication broadcast IDs are deduplicated with a bounded set. A cookie identity/token change triggers a fresh authoritative bootstrap.
- An explicit account-change/restore event invalidates an obsolete in-flight bootstrap before revalidation; only equivalent work within the same valid context is coalesced. Endpoint-local error presentation does not suppress revocation or permission enforcement for owned private requests. A 429 still preserves access.
- `SyncRecovery` coordinates identity/read/write/expensive scopes, honors both Retry-After forms and body seconds, and preserves visible data during transient failures. Same-context tabs exchange only non-secret scope/deadline metadata. IP cooldowns remain applicable after account changes.
- Network/5xx failures use exponential backoff from two seconds, capped at 60 seconds with jitter; explicit retry delays are respected. Equivalent in-flight reads are shared. Missed refreshes are not queued individually.
- Shared ResearchApi GETs (including meeting summaries) and global gamification reads join scoped admission/recovery. Up to 32 distinct reads can wait; equivalent URLs share one operation, context reset cancels them, and authorization failures are never retried. Focus-current uses non-waiting admission so a read cooldown cannot hold explicit timer commands behind a queued poll. Mutation methods never enter the GET retry path.
- A 429 does not revoke or expire a session. A temporarily blocked initial bootstrap can recover using reads after its cooldown, including when the cooldown expires while the tab is away. Shared background reads wait while hidden and resume on return. Ambiguous saves/logout/other mutations are never replayed automatically; inspect current state and explicitly act again.

## Focus synchronization

Visible leader intervals: running 15 seconds; paused 60 seconds; no timer 120 seconds. The scheduling check is local every five seconds. Hidden tabs make no periodic Focus/identity requests and release leadership. Return/reconnection refreshes current state. Idle visible cross-device discovery is approximately two minutes plus scheduling/network delay; failures can extend this.

Existing BroadcastChannel signals invalidate state. A visibility-bound Web Lock elects one leader per account/workspace in a browser profile. Timer payloads, task titles, owner tokens and credentials are not broadcast. Followers perform initial/return reads and refresh on authoritative state changes, retaining local display interpolation between reads. If browser coordination is unavailable, each visible tab uses the same bounded intervals; server limits remain authoritative. Browser profiles/devices do not share a leader.

Polling never pauses/stops a timer. Persisted anchors, manual controls, versions, active-slot uniqueness, task-time application and completion rules are unchanged. No Focus schema or backup changes are made.

## Verification evidence

Before evidence: deployed single idle tab 5/min; two tabs reached 429 after approximately 10.5 minutes. Existing main/social workload is documented in the diagnostic report, not included here as deployed code.

The final controlled hour passed: **96 requests, zero unexpected 429s**, covering 15 minutes each of idle, running, paused and hidden behavior plus explicit navigation/start/pause. The count includes one late initial dashboard summary completion. Separate hidden-running recovery preserved exactly 900 seconds of Focus plus 120 seconds away, excluding paused time.

| Scenario                                                     | Before                               | After                                                                        |
| ------------------------------------------------------------ | ------------------------------------ | ---------------------------------------------------------------------------- |
| Successful-login bootstrap including initial dashboard reads | 13 requests                          | 13 (12 before measurement; 1 completion tail)                                |
| Idle recurring requests, 15 min                              | 75                                   | 9 (7 Focus +2 identity; final interval also contains the initial tail above) |
| Running, 15 min                                              | approximately 75                     | 62                                                                           |
| Paused, 15 min                                               | approximately 75                     | 18                                                                           |
| Hidden paused, 15 min                                        | 60 Focus polls                       | 0                                                                            |
| Two same-account visible tabs, 10 min                        | approximately 100 recurring requests | 7                                                                            |
| Coordination unavailable, one tab, 10 min                    | approximately 50                     | 6                                                                            |

Before cadence uses the completed deployed-version investigation; running/paused/hidden projections follow its unconditional 15s Focus interval. In a separate **local replay** of the measured idle cadence with the exact cf95c71 limiter loaded in memory, five-minute cost decreased from **25→3 HTTP requests** and **210→25 database commands** (~88%). Before: 135 finds, 50 counter updates, 25 commits. After: 15 finds, 6 counter updates, 3 commits and 1 session-activity touch. No counter batching or weaker process-local enforcement is used.

Database command counts are distinct from document counts or hosting billing units. The final idle browser interval recorded 75 database commands/15min, running 553 and paused 154; hidden intervals recorded none. HTTP counts use response completion while database monitoring uses command start, so an initialization request straddling the boundary can appear in only one interval view. Setup/cleanup is excluded. Browser clocks are explicitly paused, callbacks advanced, and real HTTP settled before the next step; production is not load-tested.

Additional PASS evidence:

- One concurrent equivalent CSRF request during overlapping lifecycle events.
- A timer created by another authenticated device/session appeared in both leader/follower tabs after 120 simulated seconds; external stop cleared both.
- Known read cooldown suppressed all non-auth background reads while identity checks remained available; visible state survived and recovery was automatic.
- Network/503 recovery remained bounded; coordination-disabled fallback and two accounts sharing one IP produced no unexpected limits.
- Real browser revocation, expiration, normal second-account login, isolation and explicit sign-out passed.
- Concurrent task completion and time application preserved exactly one XP award, one qualifying streak activity and one time increment.
- Frontend: 41 focused authentication/recovery/scope checks passed. Backend: 17 existing authentication checks plus 3 targeted API/concurrency checks passed across focused runs. Initial fixture seed/stale-artifact assertions were corrected; no failed check is counted as passed without a successful rerun.
- Backend authenticated production compilation and frontend production build passed. Scoped lint passed. Final formatting, whitespace and secret/artifact checks are recorded in the acceptance matrix below.

Sanitized local evidence is in ignored `.artifacts/auth-hotfix/{workload,cost}.json`. Authentication/provider integration evidence unchanged by this patch is reused. Live Google/Resend and production capacity/load tests were not repeated.

Affected backend files: authentication settings/guard/controller/rate service/repository/model/interface, bootstrap identity endpoint metadata, bulk-operation metadata and exception headers. Frontend: authentication lifecycle/interceptor/session, Focus synchronization, shared read admission/recovery, gamification, access messaging and Help & Guide. Targeted tests, quality scope and the synthetic local launcher accompany these changes; no dependency or hosting configuration change is included.

## Local acceptance and preservation

### C3 manual acceptance blocker

The original 1.5-second probe guard coalesced simultaneous events but admitted successive tab returns. On fresh disposable accounts, 40 returns across two tabs generated 23 CSRF requests; the account identity group reached 31 against its 30/5-minute allowance. The rejected CSRF response identified `identity` / `account`, with 227 seconds remaining. Reload then sent `auth/me` into the same exhausted bucket (193 seconds remaining) and reached `/auth/access`. Research and IP budgets were not the exhausted budget.

Before any correction, existing acceptance counters and the paused timer were inspected read-only and captured in a new restricted ignored snapshot. No counters were reset. The earlier failing window had already expired through TTL; the runtime log contained only its ready message, so the original manual trace is not claimed as recovered. The exact sequence above comes from the fresh controlled reproduction.

The correction replaces the 1.5-second guard with a 60-second successful-identity freshness window and retains single-flight deduplication. Cooldown recovery bypasses freshness only when a failed probe needs revalidation. Explicit context invalidation, reload bootstrap, permissions, 401 handling and all rate limits remain unchanged. An already authenticated shell stays open on a background 429. A cold reload cannot trust prior private state and must still verify access before displaying it; if genuinely limited it waits for guarded automatic recovery.

Targeted follow-up verification passed:

| Same controlled sequence                    | Before                          | After        |
| ------------------------------------------- | ------------------------------- | ------------ |
| CSRF requests across 40 returns / two tabs  | 23                              | 2            |
| Account identity counter before reload      | 31 (limit 30)                   | 10           |
| Paused Focus reload destination             | `/auth/access` after `me` 429   | `/app/focus` |
| Maximum concurrent equivalent CSRF requests | Existing single-flight retained | 1            |

The paused session retained exactly 17 seconds through reload; explicit resume added exactly 3 seconds and another reload retained 20 seconds. A separate intentional identity exhaustion produced an observed background CSRF 429 while keeping the authenticated shell open, zero additional cooldown CSRF requests, and successful CSRF responses after expiry. No research mutation was replayed. New regression checks cover freshness, cooldown recovery, revocation/expiry and explicit account-context invalidation. All 36 affected authentication/recovery checks passed in the final run; previous unrelated build/research-scope evidence is reused. Targeted lint, formatting and whitespace checks passed. Browser evidence uses fresh disposable accounts and is retained under unique ignored `tab-switch-before-*` / `tab-switch-after-*` filenames; prior reports were not overwritten.

No backend application behavior, rate threshold, session lifetime or provider configuration changed for this blocker. No broad regression or production/provider test was repeated. Help & Guide now explains recent-check reuse and authoritative reload checks. The user subsequently approved C3 as part of the final 25/25 manual checks; the blocker is resolved with no outstanding observations.

Node 24 in the backend repository:

```text
node scripts/auth-hotfix/cli.cjs setup
node scripts/auth-hotfix/cli.cjs start
node scripts/auth-hotfix/cli.cjs status
node scripts/auth-hotfix/cli.cjs stop
```

Setup initializes only a fresh UUID-named owned test database. Repeated setup preserves completed fixtures and refuses incomplete setup rather than overwriting it. Separate keys and login instructions live in ignored, restricted `.artifacts/auth-hotfix/`. Open `ACCEPTANCE.private.md` locally; never commit it. Real provider credentials and `.env.auth` are not loaded. Stop retains the database.

Frontend: run the Angular CLI on localhost:4301 with the child-process variable `PHDQ_AUTH_PROXY_TARGET=http://127.0.0.1:3101` and existing `proxy.auth.cjs`. Normal 4200/3000 configuration is unchanged. Use a separate browser profile and the two synthetic accounts. Check idle/active/paused timers, hide/return/reload, multiple tabs, account isolation, explicit task-time review/save, logout and login. Live Google/Resend are deliberately absent.

Read-only pre/post fingerprints matched for all four protected databases: original research, authenticated development, UX-demo and social acceptance. Counts were unchanged. The UX-demo and social-acceptance private configuration files were byte-identical. Transient session/rate-limit records are excluded from persistent-record comparisons. `.env.auth` was absent at the initial snapshot and was neither loaded nor modified; no provider-configuration hash comparison is claimed. Recovery artifacts are untouched.

### Final local acceptance matrix

| Requirement                                                                  | Result                                |
| ---------------------------------------------------------------------------- | ------------------------------------- |
| Verified deployed baselines; main and Feature 4 retained                     | PASS                                  |
| Separate synthetic accounts/database and explicit runtime identity           | PASS                                  |
| Authentication, CSRF single-flight, revocation and account isolation         | PASS                                  |
| Purpose-specific persisted limits and intentional exhaustion protection      | PASS                                  |
| One-hour workload, multi-tab coordination and bounded failure recovery       | PASS                                  |
| Timer continuity and exactly-once task/time effects                          | PASS                                  |
| Builds and scoped lint                                                       | PASS                                  |
| Formatting, whitespace and outgoing secret/artifact checks                   | PASS                                  |
| Four protected database fingerprints and two existing private configurations | PASS                                  |
| Local manual acceptance, including C3                                        | PASS — 25/25, user validated          |
| Production manual acceptance                                                 | PASS — 13/13, user validated          |
| Local hotfix commits                                                         | APPROVED — one per repository         |
| Phase A publication, merge and deployment                                    | COMPLETE — accepted hotfix only       |
| Phase B1 verification and final integration commit                           | PENDING — not authorized in this step |

The Phase A closure retained its isolated acceptance environment. During B1, only the source-watching frontend on4301 was stopped before switching to main, preventing an automatic build or unverified runtime handover; the already compiled backend on3101 was left running. Fixture data, configuration and recovery artifacts are retained. Normal source-bound 4200/3000 writers remain stopped. Both main branches and Feature 4 commits are retained. No new production/provider/load test or Feature 4 social readiness claim is made.

Final closure review found only approved hotfix source, focused tests, quality-tool scope entries, the synthetic launcher and documentation. No dependency/lockfile, hosting configuration, research schema, generated build output, private evidence or recovery artifact is included. Sensitive authentication limits, trusted IP resolution, CSRF/origin validation, workspace authorization, timer state and exactly-once research effects remain protected. Existing verification evidence is reused exclusively: no tests, builds, lint, automated verification suites or browser scenarios were executed for this closure. Git review and documentation edits are the only preparation for the two local commits.

## Release and future main integration

1. Local manual acceptance (25/25) and separate commit approval are complete. Record one hotfix commit in each repository; retain main and recovery artifacts.
2. Only after separate publication approval, push hotfix branches and open PRs targeting existing production branches. Never merge unreleased main into the hotfix.
3. Deploy backend first, then frontend after explicit merge/deployment approval. Existing production config, database, providers and volumes stay unchanged. No data/index migration or seeding is required.
4. Essential acceptance: login/reload, two tabs, idle/active Focus, account isolation, one intentional explicit save, and observed recovery. Avoid provider/load regression suites already accepted elsewhere.
5. Roll back code only if necessary, backend/frontend in a compatible order. Old code can ignore the new transient counter documents; research/Focus/backup formats are unchanged. Reverting the backend reinstates the original starvation risk. Do not restore a database or delete new user activity to roll back this hotfix.
6. After approval, cherry-pick the separate accepted hotfix commits onto preserved main. Resolve Auth/profile and persistent-break Focus conflicts deliberately; keep Feature 4's accepted behavior. Adapt social polling to the shared admission/recovery contract in Phase B, remove unconditional empty victory claims and unchanged-data fan-out, and repeat only affected cross-feature checks.

SSE/WebSockets remain deferred. Feature 4 production remains blocked pending its application-wide synchronization follow-up. Help & Guide recovery/timer guidance is updated in this hotfix; the existing main documentation workflow remains in effect.

### Deployment prerequisites and mixed-version compatibility

- Obtain separate push/PR, merge and deployment authorization. Reconfirm deployed refs against the recorded baselines before publication; stop on unexpected production divergence. Publish only these hotfix branches, never unreleased main.
- Preserve the existing production database, provider secrets, cookie settings, origins, proxy trust and recovery artifacts. No new service, dependency, environment change, index creation, research seeding or migration is needed. The new policy defaults apply automatically; legacy `AUTH_RATE_SESSION_*` overrides no longer govern classified routes. Existing new-policy overrides, if any, must be reviewed rather than blindly enlarged.
- Deploy the backend hotfix first. Its URLs, request bodies, success DTOs, cookie/CSRF contracts and identity headers remain compatible with the deployed frontend. Rate errors retain their existing code/body fields and add scope metadata and `Retry-After`; the existing proxy forwards the header. Briefly confirm the backend revision and health, then deploy the frontend hotfix promptly. Old frontend tabs retain old polling until reloaded and can still create identity pressure; backend-first compatibility is not a claim that old clients receive the new synchronization behavior.
- The new frontend accepts a legacy 429 without scope metadata using conservative authenticated cooldown handling. This supports a temporary backend rollback but does not solve the old shared-budget starvation.
- Roll back code only, normally the frontend first and then the backend if necessary, to the recorded compatible baselines. Keep research activity and recovery artifacts. The optional versioned rate counters use existing indexes and expire normally; do not clear rate records, restore databases or replay migrations. Sensitive-auth counters keep their previous keys. Reverting the backend restores the old 120/15-minute shared budget and its known failure risk.

### Production smoke checklist — documentation only, not executed

1. Confirm exact deployed hotfix revisions, direct/proxied health and absence of provider/proxy configuration changes.
2. Sign in normally; reload and verify the correct account/workspace. Exercise two tabs and rapid hide/return without repetitive CSRF calls or access interruption.
3. Check a short idle/hidden observation, then explicit Focus start, pause, paused reload and resume. Confirm elapsed time and task association, with no automatic pause/stop.
4. With an approved synthetic production account/workspace, perform one deliberate confirmed research save/time application and inspect the saved result; never use personal research for testing.
5. Check normal sign-out and session revocation through authorized accounts, including loss of private access. Inspect naturally occurring cooldowns if present; do not intentionally flood production to exhaust limits or rerun provider/load suites.
6. Record any actual outcome separately. These production checks remain unexecuted until deployment is authorized; local acceptance does not mark them passed.
