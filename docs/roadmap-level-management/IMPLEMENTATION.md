# Roadmap level management — owner acceptance

25 December 2026. Owner acceptance is complete: all six final UX checks passed without feedback; prior functional and automated evidence is accepted. Feature 6 remains paused at 6.1.B. This independent enhancement is approved for commits, main publication and production PR preparation, but not deployment or PR merge. Existing experimental files, branch refs, configuration, real research and recovery artifacts are preserved. See [release instructions](RELEASE.md).

## Behavior and interfaces

Overview editing supports ordered expected outcomes (up to 20, each 300 characters). Checkpoints has a local definition/order editor (up to 100), with accessible Move up/down buttons, required/optional switches and the existing fields. Save changes commits one draft transaction; Cancel editing discards it. Validation/evidence and goal linking remain explicit actions outside the structural draft. New checkpoints receive server-generated stable IDs/UUIDs and start unvalidated. Existing checkpoint metadata/order edits preserve identities, goal links, evidence and validation dates.

Deletion uses the existing revision-bound preview/confirmation endpoints. A structural draft that removes checkpoints prompts once when saving and reports association impact; no extra typed confirmation is added. Validated checkpoints must first be explicitly invalidated in persisted state. Linked goals/tasks are retained; only the removed checkpoint's associations disappear. Existing Skill Tree/meeting references continue to block deletion, and the last required checkpoint is protected unless the same atomic draft supplies a required replacement. Level/year deletion safeguards and level ordering are unchanged.

Historically completed levels retain status `completed`, their original completedAt and the uninterrupted historical prefix. Adding/promoting an unvalidated required checkpoint or invalidating a required checkpoint sets a separate, sticky needsRevalidation condition. Optional checkpoints, metadata/outcome edits and reorder do not trigger it. Removing pending work cannot clear it. Revalidate level is an explicit action requiring all remaining required checkpoints; it clears the condition without invoking progression or reward/achievement evaluation. The current and subsequent levels stay unchanged. Preparation Camp remains Level 0 and completion unlocks Level 1.

To keep existing first-checkpoint achievement evidence verifiable after a formerly validated checkpoint is explicitly deleted, the level retains its earliest checkpoint-validation timestamp. This records a real historical fact rather than fabricating an achievement or weakening backup validation.

### API and storage

No new endpoints, collections or indexes. Existing `POST /api/roadmap/commands`, `/commands/preview` and `/commands/confirm` retain authentication, CSRF, workspace permissions, transaction fences and optimistic revision checks.

- `edit-level` accepts optional `objectives: string[]`; omission preserves existing outcomes.
- New `edit-checkpoints` accepts `levelId`, ordered `checkpoints: [{checkpointIdentity?, title, description, mandatory}]`, and explicit `deleteCheckpointIds: UUID[]`. Omit identity only for a new checkpoint. History, ID and goal-link fields are not client-editable in this payload. Membership must exactly match retained/new/explicitly deleted entries. Deletions require the signed preview digest and `confirmation: "DELETE"`.
- New `revalidate-level` accepts `levelId` and `confirm: true`, and requires roadmap-update plus checkpoint-validation permission.
- Existing checkpoint commands support historical definition edits, validation correction and goal linking under the same guards.
- Optional persisted/returned level fields: `needsRevalidation: boolean`, `validationUpdatedAt: Date`, `firstCheckpointValidatedAt: Date`. Missing fields retain original behavior. Reads never backfill or mark old completed levels for review.

V1/V2 backup readers accept the optional metadata and preserve it through export/remapping/restoration. Date fields restore as dates; malformed flags, impossible dates and inconsistent completion are rejected. SchemaVersion remains unchanged. Roadmap import JSON contracts remain unchanged and replacement creates fresh progress without inherited review flags. Existing per-workspace goal/skill/meeting reference guards remain authoritative.

### Deployment and downgrade precautions

No data migration or destructive backfill. Deploy the compatible backend first, then frontend, only after separate approval. Take an approved backup before a future upgrade. Older readers may reject the new optional fields and historical checkpoint validation dates; older writers also prohibit historical edits. Once review/history metadata is written, prefer a compatible forward fix. Do not strip metadata or restore an old database to force rollback or erase later research. Production has not been accessed.

## Verification

| Check                                                 | Result                                                                      |
| ----------------------------------------------------- | --------------------------------------------------------------------------- |
| Existing flexible-roadmap regression scenarios        | PASS, 11; valid evidence reused after the targeted compatibility correction |
| New owned-database integration scenarios              | PASS, 8                                                                     |
| Real browser persistence/interaction/layout groups    | PASS, 5                                                                     |
| Direct checkpoint-action UX correction browser checks | PASS, 7; separate freshly owned fixture, actual API saves and reloads       |
| Backend / frontend production builds                  | PASS / PASS                                                                 |
| Changed-scope TypeScript/template lint and formatting | PASS                                                                        |
| Owner final UX acceptance                             | PASS, 6/6 user validated; prior functional verification accepted            |
| Production deployment                                 | NOT EXECUTED / NOT AUTHORIZED                                               |

Representative browser images: ignored `.artifacts/roadmap-level-management/browser/dark-desktop.png` and `light-mobile.png`. The isolated acceptance runtime uses the normal sign-in flow; its URL and synthetic credentials are in `.artifacts/roadmap-level-management/ACCEPTANCE.private.md`. Do not enter personal research there. Existing application runtimes are unchanged.

Manual-runtime correction: retaining the frozen integration-test clock caused newly issued ten-minute authentication flow cookies to be expired relative to Chrome's clock. The flow returned 200, but login correctly returned `403 CSRF_REQUIRED` because the browser discarded its expired cookie. Retained acceptance fixtures now use advancing wall-clock time; automated fixtures retain their deterministic clock. `PHDQ_ROADMAP_ACCEPTANCE_ONLY=1` with `PHDQ_KEEP_ROADMAP_ACCEPTANCE=1` starts only the synthetic fixture without repeating the browser regression campaign. `PHDQ_ROADMAP_ACCEPTANCE_PORT` optionally preserves its loopback frontend port. A private snapshot preserves the earlier synthetic fixture. Application authentication, cookie lifetimes, CSRF validation and production settings were not changed. Help & Guide needs no additional content for this test-harness correction.

Correction verification: consecutive flow cookies advance and expire approximately ten minutes after wall-clock issuance; real browser sign-in returns 200 and the Research roadmap remains accessible after reload. The first smoke attempt used the wrong heading text (`Roadmap` instead of `Research roadmap`); only that smoke check was repeated with the actual heading. Syntax and focused formatting checks passed. The earlier regression/build evidence remains unchanged. The private guide retains explicit read permission for the desktop user.

Direct-action UX correction: Add checkpoint is available at the top right of the normal Checkpoints tab. Every card has compact edit/delete actions, a native drag handle and keyboard/touch Move up/down alternatives. Management actions start the existing structural draft automatically and reuse it without losing pending edits. Editing opens/focuses the selected card; controls sit outside the native summary and do not toggle disclosure. Validated deletion stays disabled with a keyboard-accessible explanatory tooltip. The existing atomic Save changes, Cancel editing, signed deletion preview, single confirmation and stale-write protections are unchanged. No backend application/API changes were needed for this correction.

Targeted correction evidence: seven browser checks passed in a separate disposable owned database: direct actions and validated-deletion tooltip; selected-editor focus/cancel; shared add/edit draft and optional completion consistency; real drag plus keyboard ordering and reload persistence; staged deletion/cancel/single guarded confirmation; two-tab 409 recovery retaining the draft; dark desktop/light mobile layout, fixed footer and preserved subsequent/current levels. The initial browser attempt used Escape to dismiss a tooltip and also closed the native drawer; only the test dismissal step was corrected. The frontend production build, affected-source lint, browser-check lint and formatting passed. Prior backend/integration evidence was reused without rerunning those suites. Screenshots/results are ignored under `.artifacts/roadmap-level-management/direct-actions/`. The owner's existing acceptance fixture remains running and was not used for test mutations. Help & Guide and frontend Design System instructions now describe direct actions instead of a global Edit checkpoints step. Owner acceptance is complete; release publication is authorized separately from deployment. Feature 6 remains paused.

Changed backend files: roadmap command parser, management/service, topology validation and model/interface; backup validation and date restoration. Changed frontend files: Roadmap component/template/styles, command/response types, Help & Guide and roadmap AI prompt. Design System conventions and focused integration/browser tests were updated. Existing endpoints, import JSON schema, application configuration, auth/rate policy, experimental files and dependencies were not changed.

Focused suites use freshly owned databases on a separate loopback MongoDB replica set launched from the installed executable. They do not use Docker volumes or existing local/production databases. Test processes verify the spawned server PID before initializing its replica set. Prior feature-wide suites are not repeated.

Coverage includes outcome CRUD/order; checkpoint metadata/order/new identities; optional versus required changes; explicit invalidation and signed deletion; actual retained task-backed goals, XP/streak/achievement records; sticky review; historical revalidation with later completed/current levels; old/new backup round trips and V1/V2 imports; strict payloads, ownership and stale-write rollback. The browser uses a fresh account and real backend saves/reloads, verifies one deletion confirmation, cancellation/draft retention, desktop/mobile, keyboard movement and both themes.

Detailed actual result counts and representative screenshots are recorded in the final implementation report and ignored `.artifacts/roadmap-level-management/` evidence. Changed-scope lint/format checks and production builds apply only to the affected applications; corrections rerun only affected checks. A pre-existing global toast stack can cover mobile tabs after rapid consecutive actions; the browser dismisses accumulated toasts before its mobile layout check. Toast behavior is outside this enhancement.

## Manual acceptance

1. Open a level → Overview → Edit level. Add/edit/remove/reorder outcomes using keyboard buttons. Save, reload and confirm; repeat with Cancel editing and verify nothing persisted.
2. In the normal Checkpoints tab, use Add checkpoint or a card's edit/delete icons. Drag its handle or use Move up/down to reorder. Each action starts the shared structural draft automatically; repeated actions preserve pending edits. Save changes and reload. Existing IDs, links, evidence and history must stay intact. Cancel editing must discard the draft. There is no global Edit checkpoints entry step; action controls do not toggle the card's disclosure.
3. Confirm a validated checkpoint cannot be removed. Cancel structural editing, explicitly undo its validation, then remove it while retaining another required checkpoint. Saving should ask once; linked goals/tasks must remain.
4. In an earlier completed level with a later level current, add an unvalidated required checkpoint. It should show Needs revalidation while keeping its completedAt and later progress unchanged. Optional additions alone should not trigger it.
5. Delete a pending required checkpoint while retaining another required one: the review condition must remain. Validate all required checkpoints and explicitly Revalidate level. Current position, XP, streaks, achievements and original completion date must remain unchanged.
6. Open two editors/tabs; save in one, then attempt a stale save in the other. It must fail with the draft retained. Inspect the latest state before resolving it.
7. In a fresh synthetic journey, validate/complete Preparation Camp and verify Level 1 becomes current. Export/restore a backup in an isolated workspace and verify revalidation metadata and associations survive.

**Help & Guide impact:** updated roadmap editing/progression, association/deletion instructions, AI roadmap prompt and backup downgrade guidance. Frontend Design System documents ordered drafts and historical revalidation. Existing import/prompt JSON schemas are unchanged.
