# Feature 3.13 — backend compatibility and local acceptance

**6 December 2026: all ten UX/UI reviews and final refinements PASS — user validated.**
The canonical frontend [final summary](../../../phd-quest-frontend/docs/feature-3.13/FINAL-ACCEPTANCE.md)
records screen acceptance and the consolidated Design System. Historical pending-acceptance
statements in individual reports are superseded by this closure. No production upgrade,
data conversion, push, merge or deployment occurs here.

| Accepted backend change    | Contract and evidence                                                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Flexible workspace roadmap | `roadmap_state` V2, stable root/year/checkpoint identities, guarded structure commands and explicit migration; [05B](FLEXIBLE-ROADMAP.md)    |
| Achievement progress       | Additive authoritative read projection; eligibility, permanent unlocks and ledger unchanged; [08](ACHIEVEMENTS.md)                           |
| Focus history/filtering    | Scoped server filtering before shared pagination, unchanged measured/effective application rules; [09A](FOCUS-09A.md)                        |
| Embedded persistent breaks | Optional strict metadata, no new collection/index/Focus state, active-slot/If-Match guards and compatible restoration; [09B](FOCUS-09B.md)   |
| Name updates               | Authenticated current-identity/current-owner commands, session/user/membership fences and expected-name conflict checks; [10](ACCOUNT-10.md) |

Existing transactional authorization, workspace isolation, manual progression, historical
XP/streak/achievement evidence and exactly-once operations are retained. Legacy templates
and stored identifiers/descriptions are not normalized destructively. No dependency or
production-runtime redesign is part of this feature.

The release needs an **explicit per-workspace roadmap conversion when legacy management
is desired**, not a deployment-wide data rewrite. Startup creates missing allowed research
collections/indexes after validating the existing production boundary. That additive DDL
already creates a rollback boundary for older binaries; see [UPGRADE.md](UPGRADE.md).
Focus break/profile/achievement additions need no destructive backfill.

Updated backup readers accept V1/V2 and validate/remap cross-feature references together.
Restored unfinished timers are frozen at export and paused with fresh edit versions;
expired breaks restore completed. Old readers cannot safely handle V2 topology/new break
metadata. Research export is not full credential/database recovery.

Closure reuses the existing review evidence and runs targeted roadmap/break/achievement/
account/production-boundary checks on owned synthetic databases or mocks. The final result
is recorded below after execution; no production database or live provider is tested.

Known/deferred: password changes/permanent deletion in **Personal Settings
& Customization**; skill/category restoration and atomic bulk ordering remain unsupported;
physical screen-reader/live-provider retesting is unexecuted. Previously documented security,
restricted-beta and recovery limitations remain. No new security audit result is invented.

**Help & Guide impact:** the frontend goal Relationships instruction is corrected and its
current Design System/release documents are consolidated. Both AGENTS.md files require
same-cycle guide impact assessment and reporting. Existing recovery artifacts, local
databases, provider secrets and the production database remain preserved.

## Final targeted results — PASS

- 37 Node results pass across flexible-roadmap, timer-break, achievement-progress, account
  and production runtime/security checks. Database cases use only reserved owned UUID test
  databases; production cases use mocks. Counts include parent/subtests.
- Frontend companion: 60 Node results and eight read-only synthetic browser groups pass;
  exact approved density/dial values and unchanged persisted demo research were checked.
- Authenticated backend and frontend production builds, configured lint, changed-file
  formatting/whitespace and local outgoing secret/private-artifact scans pass. Historical
  review evidence is reused; no all-review or live-provider replay.
- Current backup/Focus/import guides now consistently distinguish V1/V2/new-reader limits,
  paused restoration, preserving migration versus replacement and unsafe old-backend rollback.
- No unresolved local code/test blocker. Production preflight, fresh full recovery proof,
  any explicit workspace conversion and deployment/production acceptance remain **unexecuted**.

Runtime/source/configuration behavior is unchanged by backend consolidation. Publication,
merge and deployment require separate approval; local commits alone do not release Feature 3.13.

## Final closure refinement - 7 December 2026

The frontend completed the full AI Agent Toolkit prompt/content audit. Platform-specific assumptions were removed; ChatGPT is an example alongside compatible agents. Prompt intent, ordered structure, JSON contracts and copy behavior remain preserved. This item is completed and removed from deferred work. Backend source/configuration and databases are unchanged.

Feature 3.13 is closed locally. Production deployment is intentionally deferred. Continue development on main with local commits; no push, production PR, merge or deployment until explicit approval for those actions. The earlier upgrade runbook is preparation only.

Frontend refinement evidence: five content/contract checks, six focused Node results,
two synthetic browser groups, production build and configured lint pass. Backend changes
are documentation only; existing backend verification is reused. Changed-file formatting
and whitespace checks pass in both repositories. No full suite, live-provider test,
production operation or migration was repeated.
