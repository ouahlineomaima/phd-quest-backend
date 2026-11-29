# Mission 1 implementation

2026-11-29. Stage D Mission 1 only, in the existing `phd-quest-auth-stage-b` worktree and `feat/auth-stage-b` branch. The canonical application remains independent and unchanged. No ownership assignment, migration, seed or production rollout is authorized by this implementation.

## Ownership and persistence

The Stage A classification remains nine WORKSPACE collections (eight research roots plus operational control) and four USER_AND_WORKSPACE activity collections. Compiled templates remain GLOBAL. No current research owner is inferred.

Required immutable ObjectId `workspaceId` is added to weekly plans, goals, roadmap levels, skill categories, research skills, skill-tree state, supervisors and meetings. Tasks, retired identities, objectives/mappings, checkpoints, evidence, proficiency history and actions inherit their parent's scope. Portable/unpersisted projection interfaces permit an absent ownership property; persisted model validation does not. Responses exclude ownership and session fields.

The existing WeeklyPlans, PlanningReferences, Goals, Roadmap, Skills and Meetings repositories are refactored in place. Scope is explicit on every database operation, including reference traversal, counts, existence, aggregates, joins, updates, replacements, deletes and upserts. A missing scope throws before querying; trailing throwing defaults allow deferred legacy callers to compile without granting global access. There is no missing-owner fallback. Insert ownership is assigned from server context; query predicates are conjunctive and update ownership paths are rejected. Repository mutations require an active caller transaction.

The new persistence module activates empty collections/indexes only in a UUID disposable `auth-test` database with its matching owner marker. Automatic schema DDL is disabled. It never seeds journey or skill content. The existing auth-dev database receives no research collections.

## Activated indexes in disposable tests

Every root retains Mongo's unique `_id`. These 13 secondary indexes are explicit in `CORE_INDEXES`; none is applied to real research data.

| Collection           | Keys after workspaceId            | Unique |
| -------------------- | --------------------------------- | ------ |
| weekly_plans         | weekId                            | Yes    |
| goals                | status, type, targetDate          | No     |
| roadmap_levels       | levelNumber                       | Yes    |
| skill_categories     | archivedAt, sortOrder             | No     |
| research_skills      | categoryId, archivedAt, sortOrder | No     |
| skill_tree_state     | none                              | Yes    |
| supervisors          | archivedAt, name                  | No     |
| supervisor_meetings  | archivedAt, scheduledAt           | No     |
| supervisor_meetings  | status, scheduledAt               | No     |
| supervisor_meetings  | supervisorIds, scheduledAt        | No     |
| supervisor_meetings  | actions.status, actions.dueDate   | No     |
| supervisor_meetings  | actions.phase                     | No     |
| _application_control | none                              | Yes    |

Global week/level constraints and fixed skill singleton IDs are not used by this test composition. Existing real index removal/backfill is explicitly outside Mission 1. Four activity schemas/indexes remain physically unchanged: their required ownership/idempotency contracts are recorded for Mission 2 rather than prematurely activated.

## Dependency and operation inventory

| Domain                | Isolated/test-reachable operations                                                                                                                                | Partial or deferred dependencies                                                                                                                                                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Weekly planning/tasks | List/detail; task description edit; planner context and core-only projections; scoped plan/task persistence component                                             | All planning confirmation calls achievement evaluation, so confirmation is unavailable. Completion/reopen, history-sensitive deletion/reschedule, imports and XP-changing previews wait for Mission 2. No manual planning apply route is claimed complete. |
| Unified goals         | Read and derived progress; create/edit, explicit promotion metadata and local task/week/level validation; scoped projection persistence                           | Complete/reopen/archive call achievement evaluation and are unavailable until Mission 2. Existing migration service is unregistered.                                                                                                                       |
| Roadmap               | Read and derived checkpoint progress; level title/description, year title, local goal links; scoped parent/checkpoint persistence                                 | Manual checkpoint validation and level completion call achievements: Mission 2. Import: Mission 2. Initial journey: Mission 3.                                                                                                                             |
| Skills                | Custom categories/skills; archive; prerequisites/cycle checks; proficiency changes including decreases; evidence; core task/goal/checkpoint associations; summary | These summaries read core entities, not activity history. Starter initialization is unavailable until Mission 3; definitions are retained unchanged.                                                                                                       |
| Supervisors/meetings  | Supervisor CRUD/archive; meeting reads/edits/status/archive; notes/outcomes; action CRUD; summaries; task/goal/checkpoint references                              | No activity/achievement dependency was found in these operations. Existing archive and optimistic-version policies remain.                                                                                                                                 |

Manual task creation/projection is scoped, but its existing final confirmation chain is genuinely deferred rather than replaced with partial reward behavior. Optional achievement injection permits construction of safe services; it is not a stub. The guarded deferred service entry always rejects before the preserved business body. No achievement call is silently skipped on a successful write.

## Runtime composition

Port 3100 remains the 19-route auth/workspace/health application (17 auth routes, current workspace and health). No research controller is imported there. The existing factory accepts additional imports only in `auth-test`; actual core controllers are assembled solely by the owned test harness, with no fake auth or achievement providers.

The branch's legacy `main` fails immediately before importing the legacy application, preventing accidental exposure of unisolated operations. The ordinary application uses the untouched canonical backend. Production and real-database refusal remain enforced by existing auth configuration. Frontend integration belongs to Mission 3.

See [transaction contract](01-isolation-and-transaction-contract.md), [verification](02-verification-report.md) and [Mission 2 handoff](03-mission-2-handoff.md).
