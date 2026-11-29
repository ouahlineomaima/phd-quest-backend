# Isolation and transaction contract

## Trusted context and permission mapping

Existing Stage C guards execute in order: AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard. Every registered core method has explicit permission metadata and an auth policy; mutation policies require session CSRF. `@CurrentWorkspace()` supplies the immutable server context. Its additional identity field carries the existing authenticated proof for transaction revalidation; no ownership/session details are added to public workspace or auth responses.

| Operation                                      | Existing permission                                  |
| ---------------------------------------------- | ---------------------------------------------------- |
| Weekly plan read/context/preview               | PLAN_READ; planner also GOAL_READ                    |
| Task description edit                          | TASK_UPDATE                                          |
| Goal read/create/edit                          | GOAL_READ / GOAL_CREATE / GOAL_UPDATE + GOAL_PROMOTE |
| Roadmap read / title, year and goal-link edits | ROADMAP_READ / ROADMAP_UPDATE                        |
| Skills read / custom mutations                 | SKILL_READ / SKILL_UPDATE                            |
| Supervisor read / mutations                    | SUPERVISOR_READ / SUPERVISOR_MANAGE                  |
| Meeting/action read / mutations                | MEETING_READ / MEETING_MANAGE                        |

Only the existing personal OWNER operates. Metadata does not introduce grants for reserved roles. Goal edit conservatively requires both update and promotion because the existing endpoint also changes goal scope; a future narrower role model may split those actions explicitly. Deferred completion/validation/import/migration routes have no HTTP mapping.

Repository methods require explicit context and parent workspace predicates even when the identifier is globally unique. Raw native operations cast workspace/record IDs to ObjectId. Aggregations match the owner before projecting/unwinding; foreign `$lookup` pipelines also match ownership. Client filters cannot replace the trusted `$and` owner predicate. Updates reject owner paths; creation assigns trusted ownership last. Missing-owner records are inaccessible. No request header/body/query can select another workspace.

## Write protocol

`ResearchWriteService.run` is the only supported core service write boundary:

1. Check explicit known permissions against the context and static personal OWNER grants.
2. Enter the existing application-write transaction wrapper, with snapshot reads and majority commit.
3. Revalidate session/account/credential epoch through `SessionService.validateInside`, which writes the existing user and session fences.
4. Freshly resolve persisted personal workspace and active OWNER membership inside that same transaction; recheck workspace and permissions.
5. Increment `authorizationFence` on that active membership. A missing fence field starts at zero through Mongo `$inc`; no startup backfill occurs.
6. Increment/upsert this workspace's operational revision, then execute domain mutations and relationship checks using the same session/context.

The membership fence is hidden from normal model selection. Existing revocation/reset/disable paths write the same user/session documents; membership invalidation writes the same membership document. If the authorization-changing transaction commits first, a conflicting writer retries its snapshot and rejects the now-invalid authority. If the research writer holds the fences first, it can commit before the revocation. This is transaction ordering, not cancellation of an already committed write. Future membership-management commands must retain this same-document coordination. No membership API or collaboration policy is introduced.

Both domain data and revision roll back on failure. A workspace without a control row reads revision zero without creating one. `_application_control` uses unique workspaceId and an ordinary generated `_id`; no global `writes` singleton remains in this branch's supported core path. Mongo transaction retries and bounded workspace-key upsert retries handle first writes. Same-workspace writes serialize through fences/revision; independent users/workspaces can write concurrently. The existing quoted record If-Match checks remain and reject stale edits without advancing revision. Planner confirmations retain their revision-plus-one comparison but are deferred because of achievement dependencies.

Read context is request-time evidence, never a cached write capability. Retaining an old context cannot bypass transaction revalidation. Plain active transactions do not authorize an external caller: service entry guards and ResearchWriteService remain mandatory. Repository transaction checks prevent accidental standalone mutation but are not substitutes for authorization.

## References and errors

Goal task composites remain `weekId:taskId`; equal task IDs across users or weeks do not grant access. Checkpoints remain level/checkpoint identity pairs, with the approved immutable UUID generation semantics preserved. New skill/meeting links capture only locally resolved checkpoint generations; identity-less historical links remain unverified until explicitly relinked. Prerequisites, categories, goal/task links and supervisor IDs resolve only within the same workspace and caller transaction. Reverse references and core bulk updates are scoped too.

Foreign and nonexistent root IDs produce the same domain 404; foreign relationship targets produce the ordinary invalid-reference 400, without foreign titles or ownership information. Corrupt historical associations are not repaired: existing missing/unverified behavior is retained, or the existing safe conflict rejects unresolved goal/checkpoint progress. Foreign categories are excluded by scoped summary joins.

The auth exception filter continues sanitizing server failures. Deferred operations return 404 when unregistered; explicitly gated preview/service branches return sanitized 503. A missing trusted scope gives 403 before database access. No route returns raw persistence or session state.
