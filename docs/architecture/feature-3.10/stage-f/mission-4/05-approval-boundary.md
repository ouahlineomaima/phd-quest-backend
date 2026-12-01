# Phase 1 approval boundary

**READY FOR REPOSITORY INTEGRATION APPROVAL.** Review the [exact Git plan](01-repository-integration-plan.md), [configuration changes](02-canonical-configuration.md), [verification plan](03-verification-and-preservation.md) and [acceptance/push gates](04-synchronization-and-acceptance.md).

The requested approval would cover both fast-forwards, narrow canonical authenticated startup/Docker/Compose/default documentation hardening, current contact-report redaction, a protected byte-identical ignored configuration copy, local commits and focused Phase 3 verification. It would not authorize worktree removal, provider changes, live backend recreation, frontend handover/restart, database changes, migration replay, real rollback, deployment, merge conflict resolution that alters accepted behavior, push or Feature 3.11.

No runtime interruption is needed for the proposed Git/configuration preparation: the accepted backend image and active frontend worktree are retained. A future switch of the live frontend to canonical source would require a brief 4300 interruption and its own approval. Keep all original/recovery files and runtime dependencies until that separate continuity/retirement decision.

Source-level corrections can be made through local forward commits while the daily runtime stays unchanged. Database rollback is never part of repository integration recovery. Later legitimate research may invalidate guarded migration compensation; preserve it rather than attempting baseline restoration.

Phase 1 adds sanitized documentation only and makes a local Conventional Commit on `feat/auth-stage-b`; no frontend or canonical branch commit. The exact documentation commit and updated outgoing count are recorded in the delivery message. Wait for explicit approval before Phase 2. Stop again for final acceptance/push approval after Phase 3.
