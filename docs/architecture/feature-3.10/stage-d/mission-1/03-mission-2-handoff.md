# Mission 2 handoff

Mission 1 does not complete Stage D. The runtime on 3100 remains auth/workspace-only. No real research owner has been assigned. External Google/Resend verification is still pending and does not block local isolation work.

## Required activity persistence and indexes

`research-activity-contracts.ts` records contracts without registering models, creating activity collections or executing DDL. Mission 2 must update each existing schema/repository and every lifecycle reader/writer before activating it. No fallback to historical missing-owner rows is allowed.

| Collection      | Required predicate                                                                            | Uniqueness/idempotency                                                                                                                                                                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| focus_sessions  | userId AND workspaceId on research history, task linkage/application and workspace operations | Keep globally unique sessionId. One running/paused session per **user across all workspaces**: unique userId partial activeSlot=workspace. The historical field value does not imply a workspace-only uniqueness rule. History index begins userId,workspaceId. |
| xp_transactions | userId AND workspaceId                                                                        | Unique userId,workspaceId,sourceType,sourceId; immutable receipts and recompletion idempotency remain.                                                                                                                                                          |
| daily_activity  | userId AND workspaceId                                                                        | Unique userId,workspaceId,date; preserve original local date, event history and streak logic.                                                                                                                                                                   |
| achievements    | userId AND workspaceId                                                                        | Unique userId,workspaceId,code; preserve historical evidence and award rules.                                                                                                                                                                                   |

Before public/runtime activation, review existing raw schemas and operational callers, TTL/lease cleanup, natural keys, sparse/partial indexes and business invariants together. Do not apply these proposed indexes to the real database before its separately approved migration/backfill strategy.

## Deferred call chains

- TaskProgressService completion/reopening -> XP ledger, daily activity and achievement evaluation. Keep one transaction, authoritative status, first-completion history, no duplicate XP and existing streak semantics.
- WeeklyPlanningService confirmation -> core projection persistence/reference migration -> achievements.evaluateCurrent. All apply/confirmation routes remain unavailable. XP-changing previews and history-sensitive move/delete/import previews also wait; focus/XP/daily history guards must be isolated before enabling them. Existing scoped repository predicates are preparatory, not evidence of integrated activity safety.
- GoalsService complete/reopen/archive -> achievements.evaluateCurrent. Manual state and task progress remain independent; do not automatically complete goals.
- Roadmap checkpoint validation/level completion -> achievements. Preserve current chapter progression and manual validation; percentages never unlock chapters. RoadmapImportService replacement/import remains unregistered.
- FocusSessionsService -> timer lifecycle, one active timer per user, leases, apply/discard accounting, linked task actual time and optional completion. Use trusted user/workspace context throughout. Do not change focus history or infer an actor for existing sessions.
- Dashboard -> scoped goals/roadmap/skills/meetings plus scoped activity/XP/streak/timer summaries. Do not compose it until all required activity sources are isolated.
- GoalMigrationService, BackupService/Repository and import services retain legacy signatures and are deliberately unregistered. The shared write/revision boundary rejects omitted scope; adding guards alone cannot enable these services.

No no-op reward/achievement provider exists. Optional achievement injection allows safe service construction; all deferred service entry points reject before their existing body. Replace those phase gates only after the real dependencies participate in trusted transaction context.

## Backup/import integration

Keep portable schemaVersion 1 compatibility. Export only the caller's research records and history, excluding auth users, identities, tokens, sessions, memberships, secrets, rate buckets and operational authorization fields. Restore must assign destination ownership from context and safely remap root IDs, plan/task composites, goal links, checkpoint generation IDs, skill/category/prerequisite/evidence relationships, supervisors/meetings/actions and applicable activity/receipt references. Preserve timestamps, manual states, immutable receipts and timer invariants. Old identity-less checkpoint links remain unverified under the approved conservative policy.

Validate the full graph within destination scope, perform atomic restore with the research revision and transaction authorization protocol, and preserve identifiers/idempotency distinctions needed by history. Never run a global collection replacement. Concurrent workspace changes must be isolated. Weekly-plan and roadmap JSON contracts gain no ownership fields. Roadmap replacement clears old checkpoint links, retains goals/task links and preserves XP/achievement history. Import confirmation tokens/previews require destination scope and revision binding, not just object IDs.

## Required verification and later gates

Extend the owned test composition rather than exposing partial APIs on 3100. Restore the real providers; preserve the original assertions when adapting legacy integration fixtures to trusted actors. Rerun timer lifecycle/application/race tests, task XP/streak idempotency, manual goal/roadmap state transitions, historical move/delete protection, achievements, dashboard joins and complete two-user backup/import/remapping scenarios. Race membership/session/account changes against these transactions as in Mission 1's deterministic barriers.

Legacy test programs that compose the old Database/Backup modules or unscoped completion/import services are **deferred to Mission 2**, not disabled or counted as passing: `test/skills/skills.test.cjs`, `test/meetings/meetings.check.cjs`, `test/plans/unified-goals.integration.cjs`, import/planning workflow integrations, `test/progress/transactions.check.cjs` and research goal/roadmap/import checks. Some filenames are runner entry points rather than Node leaf tests; report actual execution counts when adapting them. Full combined runtime/frontend regression and authorized default initialization belong to Mission 3. Real ownership migration remains Stage F with explicit designation approval.

Open risks: unisolated activity services, full backup replacement, legacy import/migration callers and absent frontend integration remain release gates. Never import legacy AppModule into auth-dev as a shortcut. There is no new product/ownership decision blocking Mission 2; real-data assignment and production/provider policy decisions remain with their existing later gates.
