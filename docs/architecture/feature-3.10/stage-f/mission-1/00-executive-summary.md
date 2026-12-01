# Stage F, Mission 1 - Migration design and recovery preparation

**READY FOR MISSION 1 REVIEW.** Evidence date: 2026-12-01 (Africa/Casablanca; capture times below are UTC). This is a reviewed-data design and recovery exercise, not migration acceptance. Mission 2 and real-data cutover remain unauthorized.

The existing journey can be copied into the identified permanent personal workspace without remapping research identifiers. Fresh inspection found 142 research records plus the legacy control record, no active timers, no current relationship defects and no research identifier collisions. The destination has one qualifying verified Google/password personal OWNER binding and no research. Its immutable proposed binding is retained privately for explicit Mission 3 confirmation; no ownership was assigned.

## Mission 1 acceptance

| Requirement                     | Actual result        | Evidence                                                                                                                                                                                                       |
| ------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1.1 Fresh inventory            | PASS                 | [Inventory](01-source-and-destination-inventory.md): both databases, schemas, 34 collections, 84 indexes, identifiers, relationships, revisions and fingerprints.                                              |
| F1.2 Destination identification | PASS                 | One immutable candidate, active OWNER, verified active account, Google/password identities, empty personal workspace; private confirmation prepared. Actual owner approval for execution is PENDING Mission 3. |
| F1.3 Recovery backups           | PASS                 | [Recovery evidence](02-backup-and-restore-verification.md): method documented before capture; one pinned snapshot across both databases, 34 BSON files, manifests, SHA-256 and restricted access.              |
| F1.4 Isolated restore           | PASS                 | All 176 records and 84 index definitions verified; raw BSON identical; both owned temporary databases removed.                                                                                                 |
| F1.5 Migration mapping          | PASS (design)        | [Mapping](03-migration-mapping-and-design.md): twelve research collections, exact scope assignment, preserved identifiers, control transformation and compatible indexes. No migration implementation.         |
| F1.6 Consistency strategy       | PASS (design)        | [Maintenance plan](04-maintenance-and-consistency-strategy.md): explicit interruption approval, fresh backups, timer refusal, exclusive writers, atomicity and replay refusal.                                 |
| F1.7 Rollback strategy          | PASS (design)        | [Recovery plan](05-rollback-and-recovery-plan.md): precommit abort, guarded compensation, subsequent-work refusal and infrastructure recovery gates. No rollback executed.                                     |
| F1.8 Acceptance specification   | PASS (specification) | [Measurable criteria](06-acceptance-criteria.md); implementation, fault injection, migration and final authenticated UI checks are PENDING later missions.                                                     |

PASS for a design/specification requirement does not claim its future implementation or runtime test has passed.

## Preservation and boundaries

From initial inventory through the final retained preservation snapshot, all 143 source documents, its 30 indexes and revision 468 remained identical. The permanent account, credentials, linked identities, workspace/membership records, tokens, initialization intent, destination research and revision 2 remained unchanged. No persistent schema/index changes, service interruption, account recreation, migration, deployment, merge or push occurred.

The live authenticated backend continued handling requests. Its rate-limit counters and one session's activity/idle-expiry fields changed; three expired rate rows disappeared and three new windows appeared. These are documented [concurrent runtime effects](02-backup-and-restore-verification.md#persistent-data-preservation), not exact full-database preservation or newly approved manual account changes. Actor/request attribution was not collected. No application regression suites or provider flows were repeated. The previously accepted Stage E Docker/Mailpit exception was not reopened.

## Feasibility, remaining gates and next scope

No blocker remains for **Mission 1 review**. Migration feasibility is conditional on a fresh empty-destination/collision check, explicit immutable destination confirmation, a separately authorized maintenance window and exclusive access by database administrators. Active timers or unexpected data require refusal. Local restricted backups are verified, but an off-host recovery copy and availability of existing recovery configuration/keys remain unexecuted precautions before real cutover. Current backups are not a substitute for fresh Mission 3 baselines after daily work.

[Mission 2 handoff](07-mission-2-handoff.md) proposes an offline administrative tool and isolated rehearsals only, subject to new approval. Future provenance/control fields are proposals, not approved persistent changes. No next mission starts automatically.
