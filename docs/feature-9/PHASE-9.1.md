# Feature 9.1 — Dedicated roadmap management

Owner accepted Phase 9.1 and all final corrections as part of Feature 9.
See RELEASE.md for publication status and deployment precautions. No production
operations or migration were performed during implementation.

## Contract and safeguards

The existing workspace-scoped roadmap command/preview/confirm protocol remains
authoritative. New non-destructive commands use the same workspace revision and
transaction: `reorder-years {yearIds}`, `reorder-levels {yearId,levelIds}` and
`move-level {levelId,yearId}`. Ordering arrays must be complete permutations of
their current members. A move appends a locked research level to its destination.
Camp stays separate. Display numbers are derived; Mongo level IDs, immutable
legacy aliases, year UUIDs and checkpoint UUIDs remain stable.

Every structural result must satisfy the existing topology validator. Completed
levels remain an uninterrupted historical prefix, the current level stays the
next unfinished level, and the relative sequence of completed/current levels
cannot change. Current/completed levels cannot move across years. Future levels
cannot move ahead of existing progression. Existing deletion proofs, reference
checks, required-checkpoint and sticky revalidation rules remain unchanged.
Ordering allocates unused positive positions above the current year maximum to
avoid intermediate collisions with the existing unique year/order index inside
the transaction; these positions are internal, not displayed numbers.

Optional `roadmap_state.years[].islandStyle` accepts `watchtower`, `observatory`,
`temple` or `fortress`. Add/rename-year commands accept it. Missing styles derive
deterministically from stable year IDs without write-on-read or backfill. Multiple
years may share a style. V2 roadmap template years accept this optional property;
V1 and old V2 inputs remain valid. Template export includes resolved styles but
never exports runtime progress/associations. Full research backups preserve those.
Backup export/remapping materializes legacy defaults before regenerating year IDs.
No new collection, index, environment setting or backup envelope version.

Planning create/edit-goal commands optionally accept
`goalCheckpointLinks: [{levelId,checkpointIdentity}]`. Omission preserves links;
an explicit empty array removes only this goal's checkpoint associations. The
guarded preview binds stable identities and checks ownership, existence and the
100-goal checkpoint limit. Confirmation persists goal changes and invokes the
existing checkpoint link command within the same transaction. `ROADMAP_UPDATE`
is required in addition to the original goal permissions. Other goals, tasks,
manual validation, XP and history are preserved. Checkpoint-side linking remains
the same many-to-many relationship; no redundant association storage is added.

## Frontend and documentation

`/app/roadmap/manage` reuses the roadmap component with route data, existing
editors and unsaved-change guard. Expandable years contain inline level editors;
only one level is expanded for editing at a time. Overview and checkpoint drafts
save independently per level. Structural operations are individual atomic commands.
The progression route retains level details, goal linking and validation without
structural edit controls. Year editors use a keyboard-accessible 2×2 native radio
picker with temporary consistent SVG previews. Final artwork/map belongs to 9.2.

Help & Guide impact: updated navigation, editing/reordering/movement, decorative
styles, template versus backup export and goal-side checkpoint links. The roadmap
AI prompt documents optional decorative styles. Design System documents inline
management groups, accessible action controls and decorative choice pickers.

## Verification and release

Focused verification passed: two strict command/style unit tests and five
transactional test results (parent plus four scenario groups), covering ordering,
cross-year movement, stale revisions, ownership, atomic goal/checkpoint links,
Camp completion/Level 1 activation, historical revalidation, templates and backup
remapping. Existing level-management evidence is reused for unchanged checkpoint
deletion, rewards and outcome/checkpoint reorder rules.

Browser checks used the preserved synthetic acceptance environment on port 4312:
dedicated navigation, year/style creation and reload, inline level/outcome and
checkpoint saves, cancelled navigation retaining drafts, accessible reordering,
cross-year movement, goal-side linking and checkpoint-side unlink/relink,
template export, keyboard radio selection/cancellation, disclosure action
isolation, progression details and layouts at 1440/390px in both themes.
Successful paths were reused while rerunning corrected paths only. One test
assumption was corrected: an edited goal returns to its read-only drawer rather
than closing that drawer. Repeated full-page test initialization briefly hit the
existing synthetic auth identity limit; its normal window expired without
changing configuration or counters. Final targeted browser pass passed with no
page errors. No auth optimization is included.

The browser review corrected a native asynchronous details-toggle race after
modal dismissal, the initial move-year selection, the management breadcrumb and
compact mobile heading layout. Summary activation now updates controlled state
directly, while action buttons retain independent behavior. Confirmed discard
also clears checkpoint edit mode; pending imports participate in navigation guards.

Backend auth build with declaration generation, Nest build, frontend production
build and scoped ESLint/Prettier checks passed. No full regression campaign or
production request was run. Ignored screenshots/results remain under
`.artifacts/feature-9-1/`; experimental files, original fixtures and Git indexes
are preserved. The acceptance runtime remains at
`http://127.0.0.1:4312/app/roadmap/manage` with synthetic roadmap additions only.

Deploy backend before frontend. Existing records need no migration. Once styles
are saved/exported, older strict readers may reject them; do not strip metadata
or downgrade blindly. Prefer a compatible forward fix. Frontend rollback can
retain the updated backend. SSE and Web Push remain disabled. No 9.2/9.3/9.4 work.

## Manual acceptance

1. Open Manage roadmap and return to progression; confirm progression details and
   validation remain available without structural edit controls.
2. Add/edit a year and choose each style; save/reload. Reorder future years and
   delete an empty year through its existing confirmation.
3. Add/edit future levels, reorder and move across eligible years. Confirm IDs
   and links remain stable and unsafe changes to current/history are rejected.
4. Edit outcomes/checkpoints; save one level, cancel another. Navigate away from
   a dirty editor and confirm the discard protection.
5. Link one goal to several checkpoints from its full editor, then change links
   from a checkpoint; reopen the other entry point and confirm synchronization.
6. Export/reimport a template in a disposable workspace; verify styles. Use a
   full research backup when preserving history and associations.

Owner acceptance pending; changes remain uncommitted.

## Owner acceptance corrections D1–D5

The dedicated management experience is owner-approved. Targeted corrections
remove repeated rule explanations from roadmap/level details, keep metadata and
outcomes in Overview and checkpoint progress/list/empty state in Checkpoints,
and use concise validated/not-validated labels. The overlap came from a layout
utility overriding the browser's default hidden-panel styling; explicit scoped
hidden rules preserve both drafts and validation DOM.

Level descriptions are optional in create/edit and V1/V2 template inputs. Missing
import descriptions normalize to an empty string; omitted edit descriptions
preserve the saved value. Blank descriptions clear it. Type/length validation
remains strict, and exports/backups continue writing a string. No persistence
schema or migration change is required by these corrections.

Camp completion, regular completion and historical revalidation now open a compact
confirmation. No preliminary checkbox or mutation on open/cancel. Explicit
confirmation sends the existing `confirm: true` guarded command, bound to the
opened revision. Eligibility and duplicate submission are checked again; failures
remain contextual and block resubmission until cancel/inspection. Historical
dates, progression and reward behavior are unchanged.

Help & Guide, roadmap prompt and Design System are updated in the same cycle.
Focused correction results are recorded after verification; prior unaffected
evidence remains accepted. Both existing acceptance accounts already have saved
roadmaps, so stateful completion checks use the existing owned-database browser
harness pattern and dispose only that test's database. The preserved port-4312
acceptance environment and its journeys remain available and unchanged.

Correction verification passed: the focused description unit case covers omitted,
blank, invalid and oversized values plus V1/V2 normalization; the owned-database
integration case covers creation, omitted-edit preservation, clearing, stale writes,
ownership and backup validation. Six browser scenario groups passed for both tab
entry points (empty/populated), blank-description saves, Camp/regular completion,
cancel/no-mutation, duplicate activation, revalidation/stale recovery and concise
blockers. A stale revalidation produced one expected 409 and blocked resubmission;
the explicit refreshed confirmation preserved the historical date/current level.
Both themes and desktop/mobile layouts were checked, with compact-dialog screenshots
under `.artifacts/feature-9-1/corrections/`. Browser fixture setup/visibility waits
were corrected; previously successful non-affected evidence remains reused.
Backend builds (including declaration output), frontend production build and scoped
lint/format passed. No production access or real email delivery occurred.

Screenshot review also caught the underlying drawer reopening above confirmation
on a desktop/mobile resize. Drawer relayout now waits until confirmation closes.
The affected-only follow-up passed topmost hit-testing across both themes and
desktop/mobile widths, keyboard cancellation and cancellation from both entry
points, with zero completion requests. Other functional checks were not repeated.
