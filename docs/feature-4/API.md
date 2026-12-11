# Feature 4 API contract

All paths prefixed `/api`. Existing authenticated session/verified-account and no-store response policy apply. All mutations (including discovery) require existing trusted Origin/session-CSRF headers. Client ownership/workspace fields and unknown DTO fields are rejected. POSTs return 201, GET/PATCH 200; existing error envelope/code conventions apply (400 invalid/ineligible, 401 session, 403 CSRF/origin/permissions, 404 unavailable/not owned, 409 stale version/state/cooldown/capacity, 429 rate limit). Dates serialize ISO UTC.

## Common shapes

Pagination request: `page=1&pageSize=20&search=...`; integers page 1–10000, size 1–50, search max100 characters. Response `{items:[],pagination:{page,pageSize,total,totalPages,hasPrevious,hasNext}}`. Lists are stable newest-first with `_id` tie-break; leaderboard ordering uses shared rank/score/userId and search after ranking. Search matches authorized display names/competition titles literally, never public accounts. Notifications have no text search in V1 (inherited search is ignored).

Identity strings: users are existing 24-character lowercase ObjectId hex; friendship/notification IDs are hashed opaque strings; competition IDs UUIDs. Social `id` strings are references, never authentication tokens. No If-Match required on social commands: optimistic rule/request versions travel as integer `version`; existing research APIs retain If-Match/revision rules.

## Friends

| Method/path                  | Request                                                                                               | Response                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| POST /friends/initialize     | `{}`                                                                                                  | `{friendCode}`; idempotent guarded initialization                               |
| POST /friends/discover       | `{by:"email"\|"code",value}`                                                                          | `{eligible:true}` only; generic error for unavailable recipients                |
| POST /friends/requests       | same exact lookup                                                                                     | `{id,status:"pending",version}`                                                 |
| GET /friends                 | common query + `list=friends\|incoming\|outgoing` (default friends)                                   | page of `{id,userId,displayName,status,version,createdAt,updatedAt,acceptedAt}` |
| POST /friends/:id/accept     | `{version}`                                                                                           | `{id,status,version}`; recipient only                                           |
| POST /friends/:id/decline    | `{version}`                                                                                           | same; recipient only, seven-day cooldown                                        |
| POST /friends/:id/cancel     | `{version}`                                                                                           | same; requester only                                                            |
| POST /friends/:id/remove     | `{version}`                                                                                           | same; either accepted friend                                                    |
| GET /friends/:userId/profile | none                                                                                                  | own/accepted-friend aggregate profile below                                     |
| GET /friends/leaderboard     | common + `period=weekly\|monthly\|all`, `metric=xp\|tasks\|focus\|streak\|goals` (defaults weekly/xp) | aggregate leaderboard below                                                     |

Profile: `{userId,displayName,avatar:{type:"initials",text},metrics:{xp,tasks,focus,streak,goals},currentStreak,researchLevel,unlockedAchievements,coverage:{available,completeHistory:false,zeroMeaning:"no-retained-qualifying-records",taskHistory,focus,goals}}`. Metrics can be null; units Focus seconds, streak days, others count/points. `streak` metric is longest retained run; `currentStreak` is separate.

Leaderboard: `{period:{from,to,asOf,timezone,type,weekStartsOn:0},metric,units,items:[{...profile,rank,value}],pagination,coverage:"retained-history-only"}`. `to` is inclusive week/month end, `asOf` is current data cutoff; future dates never score. Rank is null for unavailable data; equal eligible scores share rank. Supported avatar is initials, not private provider photo URLs. See [metric coverage](BACKEND.md#authoritative-statistics).

## Competitions

Create/full-edit body:

```json
{
  "title": "A focused research week",
  "description": "Optional, at most 2000 characters",
  "type": "race",
  "metric": "focus",
  "target": 6000,
  "startDate": "2027-01-03",
  "endDate": "2027-01-09",
  "timezone": "Africa/Casablanca"
}
```

Dates must be future when submitted; example is illustrative. Title nonblank max160. Target integer1–1000000000, required for race; omit entirely for challenge. Focus target6000 means100 minutes. Timezone must equal authenticated creator's account timezone at creation; edits must retain captured timezone even if profile timezone changes. PATCH additionally requires `{version}` and all create fields. No participant or workspace IDs in create/edit bodies.

| Method/path                        | Request                                                | Response                                          |
| ---------------------------------- | ------------------------------------------------------ | ------------------------------------------------- |
| POST /competitions                 | create body                                            | rules                                             |
| PATCH /competitions/:id            | full rules + version                                   | rules + `acceptancesReset`                        |
| GET /competitions                  | common + `list=active\|upcoming\|invitations\|history` | rules page; default active                        |
| GET /competitions/:id              | none                                                   | detail                                            |
| POST /competitions/:id/invitations | `{userId,version}`                                     | `{invited:true,version}`                          |
| POST /competitions/:id/accept      | `{version}`                                            | `{status:"accepted",version}`                     |
| POST /competitions/:id/decline     | `{version}`                                            | `{status:"declined",version}`                     |
| POST /competitions/:id/withdraw    | `{}`                                                   | `{withdrawn:true}`                                |
| POST /competitions/:id/cancel      | `{version}`                                            | `{cancelled:true}`                                |
| POST /competitions/:id/reconcile   | `{}`                                                   | detail after owned, idempotent guarded settlement |

Rules: `{id,creatorId,title,description,type,metric,target,startDate,endDate,startsAt,endsAt,timezone,state,version,completedAt,reason,winners:[userId]}`. `endsAt` exclusive. State scheduled/active/completed/cancelled. Completed reasons target-reached/deadline/deadline-without-target; cancellation creator-cancelled/creator-withdrew/insufficient-at-start/insufficient-remaining-participants.

Detail adds `{persistedState,finalized,settlementPending,currentUser:{status,score},participants:[{userId,displayName,status,score,eligible,rank,winner,targetAchievedAt}],permittedActions:{edit,invite,accept,decline,withdraw},units,coverage:"prospective-server-observed-evidence"}`. `state` is derived logical state even if worker has not materialized it. While settlementPending, do not present stored winner flags/IDs as final; use reconcile or await background settlement. Scheduled scores zero/ranks null. A pending invitee sees rules/own state, not the participant list; creator/previously accepted members can see permitted participant data. Withdrawn participants are ineligible. Final ranks/scores/winners are immutable.

List views use current membership and persisted state plus date boundaries; a just-ended race can briefly remain in Active until worker materialization. Detail is the authoritative logical-state view. Do not auto-retry a failed non-idempotent command; refresh state/context first. Rule changes invalidate old invitation notifications/actions.

## Notifications

| Method/path                        | Request                                          | Response                                              |
| ---------------------------------- | ------------------------------------------------ | ----------------------------------------------------- |
| GET /notifications                 | common + `status=all\|unread`                    | `{items,pagination,unread,pollAfterSeconds:30}`       |
| GET /notifications/unread-count    | none                                             | `{unread,pollAfterSeconds:30}`                        |
| GET /notifications/:id/context     | none                                             | `{id,version,actions:["accept","decline"]\|[],route}` |
| POST /notifications/:id/read-state | `{state:"read"\|"unread"}`                       | `{saved:true}`                                        |
| POST /notifications/read-all       | `{}`                                             | `{saved:true}`                                        |
| POST /notifications/:id/action     | `{version,action:"accept"\|"decline"\|"cancel"}` | result of underlying friend/competition command       |

Notification item: `{_id,actor,type,reference,version,title,createdAt,readAt}`. Recipient is omitted; no provider/outbox data. Types friend-request/friend-accepted/friend-declined/competition-invitation/competition-started/competition-completed. Cancel is only valid where the underlying authorized role allows it; current recipient invitation contexts offer accept/decline. Opening a notification must query current context and never infer authority from historical payload. Poll only while visible, refresh after actions, preserve unread state across reloads.

## Frontend integration additions (compatible)

- `GET /friends/summary` → `{friends,incoming,outgoing}`: authenticated account's relationship counts only.
- `GET /competitions/summary` → `{active,upcoming,victories}`: owned membership aggregates, victories include shared finalized wins. Lifecycle materialization may lag a worker tick; detail flags remain authoritative.
- Competition list items now add `creatorName`, `participantCount`, `acceptedCount`, `currentUser:{status,score,rank}`, `leadingScore`, `winnerNames`, `permittedActions`, `persistedState`, `finalized`, `settlementPending`. The page is selected in MongoDB; at most50×20 member rows and the corresponding display names are fetched in bulk. No per-card detail requests, private workspace IDs or research contents are returned. Logical state is derived by the server; pending scores remain provisional.
- Detail adds the same safe display/count/leading/winner-name metadata. Pending/never-accepted invitees retain rules/own-state access only: leadingScore is null and participant/winner names are withheld. Creator/previously accepted members see permitted competition standings. A hidden winner name is not evidence of a no-winner outcome.
- Searchable/paginated Friends selectors use the existing friends list endpoint. The frontend explicitly requests `pageSize=5`; backend defaults/bounds are unchanged.

## Research restoration

`POST /backup/preview` adds `socialImpact:{policy:"withdraw-unfinished-competitions",competitions:number,message:string}`. Existing backup JSON/V1/V2, restore body and explicit replacement confirmation remain unchanged. Render this warning before confirming restore. Proof binds current social participation; changes require a new preview. Social collections and final outcomes are never imported/exported by research backup.

# Final refinement additions

`POST /friends/requests` remains the single validation-and-send command for email and code. Discovery is optional and no longer a UI prerequisite. Cancelling a pending request atomically creates a named `friend-cancelled` notification for the recipient without email; stale original actions resolve to none. Existing error/rate/cooldown/version policies remain.

Notification history may contain optional `description` and finalized race `victory` metadata. Legacy records without them remain valid. Ordinary history hides internal celebration claim timestamps. Competition list/detail add `rankedCount` (zero where rankings are hidden) and detail adds authoritative current-user rank. `/withdraw` behavior is unchanged; the UI calls this Leave competition.

- `GET /notifications/victories/boundary` → `{since: ISO8601}`; authenticated, non-mutating.
- `POST /notifications/victories/claim` with `{since: ISO8601}` → `{items: [{id, competitionId, competitionName, metric, target, shared, achievedAt}]}`; authenticated session CSRF, owned guarded settlement/transactional durable claim, maximum20. Both notification creation and achievement times must be on/after boundary. Already claimed/old/losing/challenge results are excluded. No research mutation, new scoring or XP. Claim response loss can miss a celebration; permanent history survives. Existing notification recipient/date index is reused.

See REFINEMENT-VERIFICATION.md and frontend REFINEMENTS.md for delivery, compatibility and silent-refresh details.

## Feature 4.1 B2/B3 — optional synchronization metadata

Source implementation only; verification and publication remain pending.

- `GET /notifications` additionally accepts optional `victorySince` (strict ISO8601, maximum 40 characters). Existing requests remain valid. When supplied, its existing page response adds `victoryPending: boolean`, computed independently of the visible page for the authenticated recipient. It indicates an unclaimed boundary-eligible victory or an accepted owned target achievement awaiting guarded settlement. It is a hint, not claim authority or a promise of a win.
- Clients read this hint before calling the unchanged `/notifications/victories/claim`. No hint work means no background claim mutation. Old clients can still submit claims; empty eligible claims skip the social guarded-write/fence path. Real settlement, version/authorization checks, transactional batch size, history boundaries and durable claim markers are unchanged. Normal authentication/rate accounting remains in force.
- Existing social command quotas now include `details:{retryAfterSeconds,rateLimitScope,limitedBy:"account"}` and the standard `Retry-After` header without changing thresholds/windows. The scopes are `social_discovery`, `social_request` and `social_competition_invite`; each cools only its corresponding action, preserving unrelated research writes, reads and identity checks.
- Roll out backend before frontend: an older backend can reject the new optional query. Roll back frontend first. No collection/index change, migration, backfill or recovery operation is required. The implementation and pending consolidated verification plan are in `docs/feature-4.1/PHASE-B2-B3.md`.
