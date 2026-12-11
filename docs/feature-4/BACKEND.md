# Feature 4 — Social backend

Backend and frontend integration on main; uncommitted for review and local multi-account acceptance. Production rollout and publication are not authorized. Feature 3.15 closure commits: backend `d91107e`, frontend `773fc22`. See [local acceptance](LOCAL-ACCEPTANCE.md) and [integration verification](FRONTEND-ACCEPTANCE.md).

## Architecture and privacy

`social` supplies shared DTOs, persistence, aggregate statistics, evidence and worker orchestration. `friends`, `competitions` and `notifications` retain separate controllers/business services using the existing api/business/persistence structure. No dependencies or infrastructure were added.

Every route requires the existing authenticated identity. Mutations retain trusted origin, session CSRF, transactional live-session/user validation and workspace authorization fencing. Ownership and scoring workspace are resolved server-side. Friendship grants no research permissions. Discovery is exact, authenticated and deliberately minimal; no account directory or recipient email appears in responses.

Friendship is one SHA-256 canonical sorted user pair. Crossed requests conflict rather than implicitly accept. Decline imposes a seven-day pair cooldown. A guarded POST initializes a 96-bit random unique friend code; GET never initializes data. Discovery/request/competition-invite limits are respectively 15/20/40 per account per hour in existing HMAC-keyed rate buckets. Defensive bounds: 50 pending requests, 500 accepted friends, 100 unfinished invitations/participations per account. Finished competition history does not consume the latter bound or research write fences.

Accepted-friend profile and leaderboard access uses a dedicated aggregate service; existing workspace repositories and guards are not relaxed. Only display name, initials avatar and aggregate statistics are returned. No email, credentials, private titles, notes, resources or detailed history. Queries authorize before and after aggregation, so removing a friendship revokes subsequent aggregate responses. Participants who are not friends see competition display names/scores only.

## Collections and indexes

| Collection               | Purpose and uniqueness                                                                                                                                     | Additional indexes                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| social_profiles          | User-string `_id`; unique random friendCode                                                                                                                | unique friendCode                           |
| friendships              | Canonical pair `_id`, roles, status, version, lifecycle                                                                                                    | users/status/updatedAt/_id                  |
| competitions             | UUID, rules/version, creator timezone, server boundaries, state, final outcome/fence                                                                       | state/startsAt/endsAt; state/reconcileAfter |
| competition_members      | Deterministic competition:user `_id`; unique competition/user; trusted personal workspace, acceptance/version, evidence projection, immutable final result | user/status/invitedAt/_id                   |
| notifications            | Deterministic recipient/type/reference/version event `_id`                                                                                                 | recipient/createdAt/_id; recipient/readAt   |
| notification_outbox      | Job UUID; notification reference, attempts, lease, retry and provider reference                                                                            | state/nextAttemptAt/leaseUntil              |
| social_activity_evidence | Hashed competition/user/metric/source `_id`; immutable event or proven interval                                                                            | competition/user/session/kind               |

An additional user/workspace/session/kind/source evidence index supports bounded Focus discard lookups. The seventh collection is the necessary minimal deviation from the six conceptual collections: mutable/deletable research records cannot prove historical boundary intervals or preserve competition outcomes after restore. It stores references/timing/amounts, never research content. Member scores are bounded projections of this evidence, not independent research statistics. Final scores are recomputed from evidence at the authoritative cutoff.

Both guarded startup collection allowlists recognize the seven additive collections. Startup creates only missing collections/indexes after existing database-identity checks. Existing users/research are not backfilled, migrated or seeded. No production environment/configuration changes. MongoDB replica-set transactions remain required.

## Authoritative statistics

| Metric | Friend statistics                                                                                         | Competition event and unit                                                                                     |
| ------ | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| XP     | Retained XP ledger `amount`/`awardedAt`                                                                   | Actual positive first-completion award; server award timestamp; XP points                                      |
| Tasks  | Earliest composite weekId:taskId first marker or task XP receipt, deduplicated                            | First completion only, including explicitly zero-XP tasks; task count                                          |
| Focus  | Retained finalized measured focusedSeconds; exclude breaks/discarded; ignore corrected effective duration | Proven running-interval overlap, scored only on finalization inside window; whole measured seconds             |
| Streak | Existing eligible daily activity; longest consecutive run within period; current run ends today/yesterday | Existing qualifying task-completion event, date in fixed competition timezone; longest consecutive run in days |
| Goals  | Retained firstCompletedAt; no fabricated legacy timestamps                                                | First manual validation only; goal count                                                                       |

Profiles additionally expose the current roadmap display level (or highest completed), unlocked achievement count and current streak. Leaderboard periods share the existing application timezone (Africa/Casablanca), Sunday–Saturday/calendar month/as-of retained history. Missing history is explicitly incomplete; null denotes no reliable initialized/retained activity basis. Numeric zero means no retained qualifying record, not proof that lost history never existed. All-time lower boundary is 1900-01-01. No independent lifetime counters or backfill.

Source records are grouped/deduplicated in MongoDB. Friend graph is bounded to 500; at most 501 aggregate researcher rows are ranked with shared ranks (1,1,3), then paginated. Friend/competition/notification lists use database pagination. Statistics run outside transactions because the task aggregation uses `$unionWith`; authorization is rechecked afterwards. No synthetic cross-account ResearchContext or raw-record response.

## Competition lifecycle and timing

- Future calendar dates only, one to ninety inclusive days. Creator's valid IANA timezone is fixed at creation; start midnight inclusive, midnight after end exclusive. DST uses actual timezone boundaries.
- Creator auto-accepts. Invite accepted friends before start; explicit accept/decline with current rule version. At most twenty recorded invitations/participants, including declined/withdrawn rows; no slot recycling in V1.
- Scoring-rule/date/target changes before start increment version and renew non-withdrawn invitee invitations/notifications. Metadata-only edits preserve acceptance. No editing/joining after start.
- At start, fewer than two accepted participants cancels. Creator withdrawal before start cancels; active withdrawal forfeits ranking and fewer than two remaining cancels. Friend removal preserves participation.
- Race requires a positive integer target. Earliest server target timestamp is the logical end; identical timestamps share winners. Deadline without target has none. Challenge has no target, ends at deadline, shares the highest positive score; all-zero has no winners.
- Research mutations and settlement acquire the same competition transaction fence. Evidence/event IDs deduplicate retries, task recompletion and goal revalidation. Winner selection uses server-observed event time, not refresh/worker order. A one-millisecond publication watermark prevents settlement in the same server timestamp as target evidence. Server clocks must remain synchronized.
- GETs derive logical state without writes. `persistedState`, `finalized` and `settlementPending` distinguish logical completion from durable settlement; final winner flags/IDs are authoritative only when finalized. An event after a race's earliest target cannot increase its final score. Final timestamp/reason/rank/score/winner records are immutable.
- The durable worker runs on startup/every 30 seconds, handles up to twenty due competitions fairly via reconcileAfter, and recovers after inactivity. MongoDB fences protect multiple workers. Client reads are not required to establish outcomes. A sleeping host delays notifications/materialization, not the event cutoff.

Focus intervals use persisted server anchors and confirmed millisecond deltas. Paused/break intervals never count. A session starting before the window can contribute proven overlap when finalized within it; a session finalized at/after the exclusive deadline contributes zero. Interval receipts are per session/edit version; one final receipt per session/competition. Legacy/client-created sessions lacking proven anchors cannot fabricate competitive duration. Fractional milliseconds accumulate before flooring each finalized session to seconds. Effective-duration corrections and applying task time do not change measured score. Discard before logical completion appends a negative evidence receipt; discarded sessions cannot contribute to unfinished scores. Discard after a competition has logically ended cannot rewrite its result. This is friendly competition, not strict anti-cheating: configurable task complexity/XP remain fairness limits.

## Research backup restoration

Social collections are outside research V1/V2 backups. Existing research backup formats remain unchanged. Preview adds `socialImpact` warning/count/policy, and binds its existing proof to both file digest and current competition membership/rule fingerprint. Restore rechecks inside the original guarded transaction. Changed participation requires a fresh preview.

Restoring a scoring workspace withdraws its accepted participation in logically unfinished competitions, with reason `workspace-restored`, before replacing research. Relationships, notifications and logically ended/final results survive. It never imports competitive evidence or replays activity from backup. A scheduled competition whose creator is withdrawn by restoration cannot be started by that creator; normal minimum-participant settlement still applies at its scheduled start. This special restore policy does not grant post-start edits or replacement scoring identities.

## Notifications and email operations

Social action + persistent notification + applicable job commit atomically. Event-key upsert prevents duplicate notifications/jobs. Email only for friend-request received and competition invitation/renewal; acceptance/decline/start/completion are in-app only. Notification contextual reads and commands recheck current ownership, role, invitation version and status. Poll while visible every 30 seconds; refresh immediately after relevant actions.

Outbox processing uses 120-second token leases, maximum six attempts, exponential 30-second–one-hour retry delays, obsolete-invitation checks, and stable provider idempotency keys. Permanent HTTP failures terminate; 429/network/5xx retry. Provider bodies, credentials, emails and raw exceptions are not logged. The 23-hour ambiguity cutoff starts at the first provider attempt; it avoids retries outside [Resend's 24-hour idempotency window](https://resend.com/docs/dashboard/emails/idempotency-keys). A cold host can deliver an unattempted old job if still actionable. Never blindly requeue an uncertain terminal delivery outside the provider window.

Existing authentication delivery is unchanged. Existing memory/Mailpit/explicit development-recipient restrictions remain. Local memory/SMTP delivery cannot promise provider-side crash deduplication; production Resend uses its idempotency support. Email failure cannot undo social/in-app success. Links require authentication and never accept invitations automatically. Feature 4 frontend routes are reserved until that implementation; they are not advertised as available today.

Production prerequisites (not executed): retain origin/proxy/CSRF/ownership guards; configure an unrestricted verified Resend sending domain (or separately approved compatible provider), `AUTH_EMAIL_PROVIDER=resend`, `AUTH_EMAIL_FROM`, `AUTH_RESEND_API_KEY`. Existing optional `AUTH_RESEND_TEST_RECIPIENT` is intentionally restrictive when set; remove it only through explicit production approval. The resend.dev test sender cannot provide unrestricted real-recipient mail. Restricted-beta registration/verification policy remains unchanged; multiple eligible accounts must be explicitly admitted. Do not weaken registration or Google identity linking to test social features.

## Upgrade, recovery and rollback

Before eventual deployment: preserve a whole-database encrypted operational backup including social/evidence/outbox collections, retain database identity/secrets, validate additive indexes on isolated staging, then deploy backend before frontend. Research backup is not a social/account disaster-recovery backup. Lease/idempotency rules must be honored if recovering an operational backup; do not replay old delivered email jobs.

Old guarded Atlas/research migration tools explicitly reject unknown collections. Their allowlists were deliberately not widened: transferring social graphs/evidence requires a separately approved recovery/transfer scope. No migration or replay was run here.

Rollback to `d91107e` is **not** a safe checkout-and-start: its startup allowlists reject the new collections, and older builds do not preserve scoring hooks. Use a reviewed compatibility build that recognizes/retains all collections, disables social writes/worker as required, and preserves existing research-version restrictions. Never drop social tables/evidence to make an older build start. Existing roadmap/Focus new-reader downgrade limitations still apply. Production and recovery artifacts remain unchanged.

## Help & Guide impact / next frontend

The frontend cycle now implements the social pages, persistent bell/history, drawers and restore warning. Its in-app Help & Guide is updated for private access, friend codes/cooldown, leaderboard units/coverage/ties, fixed dates/timezone, renewed acceptance, withdrawal/restore forfeiture, provisional versus final results, notification actions and email limits. Weekly-plan AI Agent Toolkit contracts are unchanged; social scores and evidence are not plan-import data. Feature 3.15 Help & Guide remains closed/accepted.

Frontend scope: separate Friends/Competitions under Social; header bell/history; competition lateral drawer Overview/Leaderboard/Participants. Use server permittedActions/version fields, preserve dirty-state conventions, explicitly show restore socialImpact, refresh affected lists after actions, and poll only while visible. Never calculate authoritative winners or submit client scores. See [API](API.md) and [verification](VERIFICATION.md).

# Final refinement reference

See [REFINEMENT-VERIFICATION.md](REFINEMENT-VERIFICATION.md) and the additions in API.md for named/cancellation notifications, shared email branding, authoritative ranked counts and durable victory claims. Existing scoring, leaving (`/withdraw` internally), finalization, authorization and delivery guarantees are preserved. User-facing terminology is Leave competition. The current frontend uses silent refresh and a shared queued trophy toast; Feature 6 event-driven transport remains deferred. Local acceptance refinements are additive and never reset previous manual activity.
