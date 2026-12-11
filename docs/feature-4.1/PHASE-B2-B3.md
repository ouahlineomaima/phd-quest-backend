# Feature 4.1 B2/B3 — social coordination and victory efficiency

Final status: B4 verification and B5 manual acceptance are approved; see [CLOSURE.md](CLOSURE.md). The preparation/uncommitted/unverified statements below are historical stage records.

B4 update: essential consolidated verification passed; see [PHASE-B4.md](PHASE-B4.md). Source remains uncommitted and production unchanged. Preparation-only verification statements below are retained as historical stage evidence.

Status: implementation prepared on main, **uncommitted and unverified**, including the approved B1 integration. No tests, builds, lint checks, browser scenarios or workload simulations were run. Prepared regression cases are not PASS evidence. Phase A's accepted production implementation remains unchanged.

## Implementation

- Frontend social views use the existing visibility-bound Web Locks leader and shared `SyncRecovery` through a small `watchSocial` adapter. Leadership is scoped to account, workspace and query. Each view confirms its own initial snapshot; only a visible leader polls that query every 30 seconds. Followers read on meaningful invalidation, return or explicit action. Distinct filters/pages are distinct queries. If BroadcastChannel or Web Locks cannot coordinate, visible per-tab polling remains bounded at 30 seconds; hidden periodic requests stop.
- Equivalent GETs use B1's existing ResearchApi single-flight/recovery. The adapter prevents overlapping loads, coalesces triggers for 75ms, retains at most one pending explicit refresh, and waits through known read cooldowns. Normal rapid return events reuse five-second social-read freshness; explicit actions and changed-data invalidations bypass that freshness. None of this changes the deferred Focus return behavior.
- Broadcasts contain only scope, a query fingerprint and a sender/invalidation marker, never response DTOs, tokens, drafts or query text. Authentication generation, workspace and local mutation epoch guard acceptance of responses. Context changes destroy subscriptions and caches. Research invalidations already carried by AuthLifecycle are not re-broadcast through a second social loop.
- Notification state publishes its stamp only when items, unread count or pagination change. Friends, competitions, leaderboards and drawers no longer subscribe to that stamp as a generic timer. They poll only while mounted and visible, retain their existing silent snapshots, query state, drafts and DOM, and refresh after explicit mutations. The first all-notifications history page reuses the global notification snapshot; other pages/filters retain backend pagination and query-scoped polling.
- A social mutation epoch (and a context revision for context reads) participates in the internal single-flight identity without changing request URLs. A post-mutation refresh cannot reuse an older in-flight snapshot. Global notification refresh queues behind an active claim rather than cancelling and resending it; stale page results are filtered while a valid same-account claim response can still announce its win.
- Notification contexts are coalesced and cached in the private SocialData instance (maximum 100 entries, 60-second reuse when requested). An unchanged row/version set does not refetch contexts on each tick or read-state change. New notification context identities and explicit research/social invalidation clear context reuse; opening/rechecking an item after expiry fetches fresh authority. Invitation actions always perform a fresh context read and still use the unchanged server version/permission checks. The cache is presentation-only, never an authorization grant.

## Backward-compatible API extension and writes

`GET /api/notifications` accepts optional `victorySince`, validated as a strict ISO8601 string (maximum 40 characters). Existing pagination/status parameters and legacy requests are unchanged. If supplied, the existing response additionally contains `victoryPending: boolean`.

The boolean uses up to two recipient/user-scoped `findOne` probes inside the existing snapshot: an uncelebrated victory satisfying both the created/achieved boundary, or an accepted owned target achievement awaiting finalization. It covers candidates outside the displayed notification page. It neither grants claim authority nor guarantees a toast; historical/non-winning settlement can legitimately return no victory items.

The frontend obtains its existing server boundary once and reads pending metadata before any claim. With no work, it issues no victory-claim POST. With work and no write cooldown, it invokes the unchanged guarded claim endpoint once, then refreshes notification state. A failed/ambiguous claim is not retried as a transport mutation: a later normal poll must inspect authoritative pending metadata first. Durable `celebratedAt` updates and the existing 20-item transactional batch retain at-most-once claims across tabs. As before, a response lost after commit can suppress a floating celebration; the durable notification remains available.

The legacy claim controller still runs bounded target reconciliation, retaining competition fences, timestamp/tie semantics and immediate own-target discovery. `NotificationsService.claimVictories` now checks for eligible rows before entering `repo.write`. An idle empty claim from an older client therefore skips the social profile, membership and mutation write-fence path; ordinary authentication/rate/session accounting remains. A genuine concurrent claim race can still enter a transaction before another client consumes its work, which is necessary to keep the existing exactly-once safeguards.

`SocialRepository.rate` retains its existing per-action limits/windows and now reports actual remaining-window seconds, account scope and the matching `social_discovery`, `social_request` or `social_competition_invite` cooldown. Existing Retry-After forwarding applies. A social action quota does not cool routine reads, identity, research writes or unrelated social actions. Social commands check the shared admission state before sending and return a local wait message if blocked; they are never queued for automatic mutation replay. No quota was raised or disabled.

No collections, indexes, backfills or migrations are introduced. Pending probes use the existing recipient/date and member user/status indexes. Query cost still depends on retained notifications/memberships; no new production index benefit or measured workload reduction is claimed.

## Remaining polling and rollout constraints

- Global notification reads: one visible coordinated leader per account/workspace, every 30 seconds; no idle victory POST. Initial/follower confirmation and meaningful changes can add reads.
- Active social views: each distinct query polls every 30 seconds, including visible drawers. Summary/list requests in a view still use their existing backend contracts. Different queries, profiles/devices, or unsupported coordination have separate bounded requests. No hidden periodic polling, SSE or new infrastructure.
- The existing server worker remains unchanged: every 30 seconds, bounded to 20 due competitions per tick, plus existing delivery work. The pending hint preserves guarded early own-target settlement. Cold starts, backlog, inactivity and cooldowns can delay discovery; no hard real-time guarantee is made.
- Backend **must precede frontend**: older Feature 4 callers omit the optional query and remain supported, but an old backend may reject the new query. Roll back frontend before backend. Do not restore a database or erase research/notification history for code rollback.
- Accepted deferral: Focus current-state requests on repeated tab returns are unchanged. Further optimization waits until after Feature 4 publication.

## Essential coverage prepared, not executed

Extended existing `test/social/refinements.test.cjs` for pending hints, invalid boundary input, empty-claim fence preservation, unchanged concurrent durable wins, and scoped social-command quota metadata. Extended/replaced relevant frontend `test/social/social.test.cjs` cases for facade/context reuse, unchanged notification snapshots, conditional claims, visible leader/follower polling, coalescing, cooldown recovery, foreign-account rejection, late-response suppression and no-channel fallback. Existing shared recovery tests cover HTTP Retry-After, network/503 backoff and context cancellation.

Minimal separately authorized B1–B3 verification:

1. Build each affected application once; lint/format only the changed scope. Run the affected auth/recovery and new social unit cases, one existing persistent Focus/break integration case and the affected social refinement case in fresh owned synthetic databases. Do not repeat all Feature 4/provider suites or the Phase A hour.
2. One concise browser pass: two same-account tabs plus an independent account; idle/hidden/return, query changes and one explicit social mutation; verify request coalescing, no context fan-out, unread/actions, drafts and scroll retention. Check an actual victory (including one outside the current page), paused Focus/break continuity, account switch and scoped 429/network recovery.
3. Inspect short request/write counts only for the changed paths, not a new long workload simulation. Confirm empty claims do not fence profiles and valid wins are claimed once. Record actual outcomes separately; all combined-main verification remains pending.

## Preservation and documentation

Existing B1 changes remain unstaged, main/hotfix commit references are unchanged, and no runtime was started or rebuilt for B2/B3. The retained compiled Phase A backend is not a verification runtime for this source. No database, fixture, configuration, provider secret, recovery artifact or production environment was accessed or changed.

Help & Guide impact: Troubleshooting now explains visible silent social refresh, coordinated tabs and delayed recovery without loss of view/drafts. No technical identifiers, unsupported controls or transport promises were added. The authoritative Feature 4 API documentation records the optional hint. No notification UI redesign or Focus return optimization is included. Final integration commits, pushes, PRs and deployment remain gated.
