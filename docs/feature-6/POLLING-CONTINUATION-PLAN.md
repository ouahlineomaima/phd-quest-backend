# Feature 6 - polling-based continuation proposal

**28 December 2026 implementation status:** the owner subsequently approved both work packages together. See [local implementation and verification](NOTIFICATIONS-IMPLEMENTATION.md). The original proposal and investigation closure below remain historical evidence; SSE stays disabled and suspended. Publication/deployment are not authorized.

27 December 2026. **PLAN FOR OWNER APPROVAL; NO APPLICATION IMPLEMENTATION.** SSE investigation is suspended indefinitely. Browser-direct SSE remains **UNVERIFIED**: both direct attempts stopped at readiness, before cancellation measurements. The earlier Pages relay experiment remains a separate measured cancellation failure. Neither result is being rewritten or accepted as a transport success.

## Investigation closure

The owner confirms deletion of `phdq-f6-direct-api-d4df6c21` (`srv-dcood9avcj2c7395lm80`) and unchanged production resources. No provider request was made to reconfirm deletion. Run `d4df6c21` is **CLOSED - READINESS GUARD FAILURE - CLEANUP COMPLETE** and must never be reused.

Its two synthetic client/control keys were logically retired: four usable occurrences in `config.private.json` and `render.private.env` became `[RETIRED_EXPERIMENT_KEY]`. The restricted manifest and separate `credential-retirement.private.json` record owner deletion, scope, original/resulting file hashes and zero residual matches across 217 scoped files. Seventeen other existing run files, including the consumed journal, measurement ledger, historical receipts and source fingerprints, remained byte-identical. Ledger SHA-256 remains `6126a7a993894b34cdfaaa37565fc15fa8d5f4e2668131fe99d8bdd11cd3a81f`. Branch `experiment/f6-direct-d4df6c21` remains pinned to `3ee808049acc773bcca20a3337bb6830ab79304e`. Both repositories' indexes, refs and tracked application diffs were unchanged by retirement.

This is logical credential retirement, not guaranteed erasure of storage sectors, snapshots, memory, editor/clipboard history, external copies or provider retention. Original evidence hashes are preserved; intentional credential/configuration redactions have separate before/after hashes. No usable key values enter this report.

Keep accepted Phase 6.2.A and disabled Phase 6.2.B source/tests/configuration intact. Do not enable the SSE gateway, frontend provider, replay dispatcher or experimental transports. Their unresolved cancellation assertions remain visible. Ticket authorization, direct-origin/IP-trust decisions and further transport experiments are deferred indefinitely. They do not block a separately verified polling release.

## Existing implementation to reuse

- Backend `notifications/.../notifications.service.ts`: paginated history, unread counts, actionable social notices, transaction-bound deterministic insertion and guarded victory claims. Current notification types are social-only; research types/preferences are not implemented yet.
- `notification-delivery.service.ts` and `social/.../social-worker.ts`: leased outbox, obsolete-work checks, bounded recovery, startup catch-up and non-overlapping 30-second worker ticks. Existing batches are 20 competition reconciliations and a default 10 email jobs per tick.
- Frontend `features/social/social-sync.ts`, `notifications-state.ts`, `social-data.ts`, `core/services/sync-leader.ts` and `sync-recovery.ts`: visible/query-scoped 30-second polling, single-flight/coalescing, safe invalidation broadcasts, context caching, generation checks and scoped Retry-After/backoff. Followers still fetch their own authoritative data. Without coordination support, bounded per-tab fallback remains necessary.
- `toast.service.ts` / shared `toasts.ts`: global queue, achievement/victory presentation, dismissal, hover/focus pause and modal-aware placement. Reuse rather than add another notification surface.
- Feature 4.2 email budgets: authentication priority, quota offsets/boundaries, provider cooldown, idempotency and ambiguous-delivery safeguards. Reuse the existing MongoDB client, ownership fences and transaction/write contracts.

## Shortest implementation sequence

One approval can cover the following two work packages and their single consolidated verification pass. No separate transport phase or intermediate feasibility gate is proposed. Final manual acceptance and publication/deployment authorization remain separate.

### 1. Notification UX, preferences and durable research triggers

Extend the existing center/bell, filters, pagination, read state and contextual actions; preserve social contracts and current designs. Add a minimal per-user preference record for approved event categories/channels, with workspace-scoped research events derived exclusively from trusted context. Keep account-scoped social recipients unchanged. Use conservative external-channel opt-in and separate security/account email behavior from optional research preferences.

Add typed research/readiness/milestone notices through the existing notification module. Persist notices and optional delivery jobs in the same managed transaction as the authoritative change, using a unique semantic key (recipient/workspace/type/source/transition version). Post-commit signals may coalesce local refreshes; correctness rests on persisted records and subsequent REST reads, not signals or an SSE connection. Do not activate a second generic event/replay poller merely to duplicate notification history.

Derive validation-readiness transitions from existing business rules; recheck current eligibility before presenting an action. Never validate goals/checkpoints/levels automatically or grant XP. Changes that remove readiness make the action obsolete; repeated reads must not recreate notices. Restored/historical records must not produce a celebration storm or require a historical backfill.

Reuse the achievement/victory queue for approved milestones without new rewards. Preserve existing victory claim semantics. Extend durable deduplication where needed, distinguishing a unique claim from guaranteed human-visible presentation: a tab can close after a claim. Fix toast lifecycle in that shared component (focus moving within a toast, pointer leave, dismissal, route/modal changes, expiry and account teardown); refreshes must not replay old success messages. Persistent center history remains the recovery surface.

### 2. Durable reminders and optional delivery channels

Add indexed due-work records only for approved reminder types, with source/version, trusted recipient/workspace, due time, expiry, lease and deterministic delivery identity. Reuse the existing worker and outbox pattern: bounded claims, expired-lease recovery, transactionally unique notifications, current-source/pref checks and cancellation of obsolete work. Edits/rescheduling must not send the old reminder. Use existing date attribution rules and explicit timezone handling; no automatic research mutation or rewards.

Use a capped reminder batch (initially at most 10 per existing worker tick), shared across instances through database claims. No new scheduler service, broker, Cron or keep-alive. Catch overdue work on startup/wake; apply an explicit expiry/coalescing policy so a long sleep does not create a flood. Render Free remains the development baseline: delivery can be late while the backend sleeps. If punctual unattended reminders become a release requirement, an owner hosting/scheduling decision is required before claiming support.

- **In-app:** persistent center entry plus optional queued toast; existing poll discovers it.
- **Desktop:** explicit user permission, feature detection and one scoped presentation claim across tabs; denied/unsupported states fall back to the center. Page-based notifications cannot promise delivery after closure.
- **Email:** extend approved templates/outbox types at normal priority; preserve authentication reserves, existing limits/cooldowns and ambiguity policy. Recheck preferences and source eligibility before delivery. Do not promise exactly-once external delivery or bypass exhausted budgets.
- **Web Push:** retain in Feature 6 using a minimal service worker, explicit permission/subscription management, protected VAPID configuration and the same durable delivery identity. No cache/offline-app redesign or new hosted service. Bind subscriptions to the authenticated owner, prevent cross-account leakage on shared devices, validate delivery endpoints against SSRF, bound subscriptions/retries/payloads, expire revoked endpoints and minimize lock-screen content. Delivery may reach a closed page on supported browsers, but cannot wake this backend to generate due work. Any missing sender dependency must be justified before addition; do not implement bespoke cryptography. Real browser/provider delivery remains a later acceptance check, not existing evidence.

## Scope decisions and workload controls

| Requirement                                                                    | Disposition                                                                                                     |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Notification history, preferences, readiness, milestone UX and reminders       | Retain; implement within existing modules and business rules.                                                   |
| Transactional durability, ownership, restart recovery and duplicate prevention | Retain; typed notices/jobs become the durable records for these features.                                       |
| Live synchronization                                                           | Adapt to authoritative REST snapshots and current polling/invalidation coordination; no instant-delivery claim. |
| Desktop, budgeted email and Web Push                                           | Retain, opt-in/capability-dependent; share jobs/preferences and document delivery limits.                       |
| SSE replay/cursors, tickets, stream cleanup and direct-client IP trust         | Defer indefinitely; preserve disabled code and failing evidence.                                                |
| Change streams, Cron, always-on hosting, brokers and precise delivery SLA      | Defer; no infrastructure change in the proposed implementation.                                                 |

Keep one logical notification poll every 30 seconds per visible coordinated account/workspace/query (nominally 2/minute, 120/hour), not a new loop per notification type/channel. This is an intended steady-state schedule, not a measured total: initial snapshots, different active query pages, follower invalidations, explicit actions, failures and unsupported leadership add requests. Hidden tabs do not periodically poll. Use the already available bounded lease fallback where appropriate, without claiming infallible leadership; database uniqueness/claims remain authoritative.

Keep Friends/Competitions polling page-aware, avoid repeated context fetches for unchanged notices, and preserve conditional nonempty victory claims. Leave Focus synchronization unchanged (existing running/paused/idle intervals 15/60/120 seconds). Read polls must not fetch CSRF or revalidate sessions unnecessarily; explicit mutations still use existing CSRF, authorization and quotas. Scope cooldowns/generation checks to the current account/workspace, coalesce triggers, prevent overlapping reads, honor Retry-After and never blindly retry commands. Retain only bounded queues/pages/jobs; use indexed due queries rather than scans or per-notice timers. No quota increases are proposed.

New optional preference/job/subscription persistence and indexes require explicit collection-allowlist/schema and backup classification in implementation. Preserve legacy notification types and old research backups; never restore transient delivery leases/subscriptions as live sends. A research-only export is not full notification/reminder operational recovery. Document upgrade/rollback restrictions before release; no existing research migration/backfill is planned.

## Consolidated verification and documentation

Reuse accepted auth, Focus, social and email evidence. Add only changed-scope cases: transactional commit/abort; concurrent unique notices/claims; readiness transitions; restart/lease/obsolete reminder recovery; preference isolation; cross-tab dedup/cooldowns; toast lifecycle/accessibility; email budget deferral/ambiguity; push permission/subscription/revocation/security. Run each affected build once, scoped lint/format checks and one concise synthetic two-tab browser pass covering both themes/mobile and the delivery UI. Do not rerun SSE experiments, long simulations or the full application suites. External delivery tests require approved non-production configuration; no live email/push is implied by this plan.

**Help & Guide impact:** none from closure/planning itself; no application behavior changed. Implementation must update the same-cycle guide for notification preferences, readiness versus manual validation, reminders, browser permissions, delivery delays and recovery; update Privacy for push subscriptions/delivery providers, Design System for toast/celebration patterns, and deployment/backup documentation. Do not advertise disabled real-time functionality or unsupported punctual delivery.

**Current approval gate:** approve this polling-based scope before implementation. No application change, experiment, build, test, infrastructure operation, commit or push was performed for this reassessment.
