# Activity and portability contract

## Ownership and indexes

Core research records inherit `workspaceId`; embedded tasks, checkpoints, skill evidence and meeting actions inherit their parent. Activity requires both authenticated `userId` **and** `workspaceId`. Missing ownership is never a fallback. HTTP DTOs reject supplied ownership, and persistence helpers replace ownership with trusted context. Public projections and portable records omit ownership/control fields.

| Collection      | Supporting constraints                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| focus_sessions  | Globally unique `sessionId`; unique `userId` where `activeSlot: workspace`; history `(userId, workspaceId, endedAt DESC, sessionId)` |
| xp_transactions | Unique `(userId, workspaceId, sourceType, sourceId)`                                                                                 |
| daily_activity  | Unique `(userId, workspaceId, date)`                                                                                                 |
| achievements    | Unique `(userId, workspaceId, code)`                                                                                                 |

The historical `activeSlot: workspace` value does **not** mean workspace-only uniqueness. Running and paused sessions occupy one slot per user across all workspaces. Other-workspace slot conflicts return a generic conflict, never private session details. Different users can run concurrently.

Task completion atomically records status/history, immutable reward receipts, calendar activity, achievements and revision. Reopening does not remove awards or first-completion history; recompletion cannot award again, including after portable restore. Explicitly linked optional tasks retain their existing contribution semantics. No automatic goal/checkpoint completion or new rewards were added.

## Portable v1 identity policy

Export includes only authorized research sections. Authentication users, provider identities, sessions, tokens, memberships, rate buckets, secrets and operational revision/fence records are excluded. Focus tab owner tokens and lease-control fields are redacted. Exports validate against the existing v1 contract before returning.

Restore validates the input graph before preparing destination records. It retains v1 compatibility for old six-section backups and later optional focus/meeting/skill sections. Empty uninitialized roadmaps and partial achievement catalogs are valid; populated journeys still require valid 12/13-level structure and evidence. The pre-existing compatibility rule adds Preparation Camp to historical 12-level backups; empty workspaces receive no default journey. `discardedAt` is an optional v1 timer history field.

| Identity                                                         | Destination behavior                                                                    |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Root Mongo IDs, including skill singleton marker                 | Fresh ObjectIds, mapped separately by typed section                                     |
| Goal references, objective mappings and migration provenance     | Consistent goal/plan maps, including historical missing references                      |
| `weekId:taskId`, task IDs, XP source IDs, daily event source IDs | Preserved calendar/local identity under destination ownership; parent plan IDs remapped |
| Checkpoint generation UUIDs                                      | Consistently refreshed across checkpoints, skills and meetings                          |
| Identity-less checkpoint links                                   | Preserved without inventing a generation; remain unverified                             |
| Skill category, prerequisites, research-goal associations        | Typed maps; missing historical references remain missing                                |
| Supervisor/meeting/goal references                               | Typed maps; embedded action/task associations retained                                  |
| Focus session IDs                                                | Fresh globally unique UUIDs; task composites and application provenance preserved       |
| Embedded evidence, proficiency history and action IDs            | Retained under remapped parent; text/URLs/timestamps unchanged                          |

There is no blind string replacement. IDs appearing in prose remain literal. Remapping never creates missing records. Current required references must validate; explicitly supported historical missing associations remain unresolved, rather than attaching foreign records.

Every restored running or paused timer becomes paused with refreshed edit identity and cleared tab ownership/leases. A running interval's elapsed time through `exportedAt` is added to confirmed milliseconds; restoration never credits time after export or applies duration automatically. An active timer in another workspace for the same user prevents restoring another active slot atomically.

## Preview, authorization and transaction policy

The existing `digest` wire field is an opaque HMAC-SHA256 proof, not a client-recomputable payload hash. Its canonical input includes operation, authenticated user, workspace, login session, payload and expected revision. Verification uses constant-time comparison. Backup restore, roadmap import, weekly planning and objective migration use this shared proof service. A different payload, session, destination or revision requires a new preview.

Confirmation rechecks permissions and live session/account/membership state through the existing fences inside the domain transaction. Workspace revision advances atomically with all writes and rolls back on any failure. Restore deletes only scoped records and inserts only trusted destination records; authentication records and other workspaces are untouched. Portability never weakens global Mongo `_id` uniqueness.

Roadmap replacement refreshes checkpoint generations and clears obsolete checkpoint-to-goal links. Goals, task contributions, XP, weekly plans and achievement history retain their existing behavior. JSON imports do not acquire ownership fields or a new format version.
