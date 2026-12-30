# Feature 8 — Weekly plan JSON import

Owner acceptance is complete: six executed manual checks passed, including the
UX corrections and persisted associations. The remaining five checks are covered
by accepted automated/source evidence; see [RELEASE.md](RELEASE.md). Main publication
and production PR preparation are authorized. Merge, deployment and production
access remain owner-controlled and have not been performed.

## Contract

Canonical files: `../contracts/weekly-plan.v2.schema.json` and
`../contracts/weekly-plan.v2.example.json`. V1 schema and examples are unchanged.
Explicit version dispatch rejects mixed contracts. V2 preserves root/task limits,
500 KiB maximum and Sunday–Saturday/date rules. `goals` is optional (0–20), each
`{id,title}`; IDs use the same lowercase 1–64 character pattern as task IDs and
must be unique within the file. Titles are 1–300 characters. Tasks optionally
declare `goalRefs`, up to 100 unique local IDs. Empty plans, task-only plans and
standalone goals are supported. No goal/checkpoint import is introduced.

`resourceImport` retains existing resource/category/archived-resolution contracts.
In v2, `links.goals[].goalId` refers to a declared local goal ID; create/reuse
decisions resolve it server-side. Skipping a declared goal omits its resource links.
V1 retains `objectives`, objective aliases, historical mappings and conversion.

## Guarded preview

Existing file preview and planning preview/confirmation endpoints remain in use.
Planning commands optionally include `importGoalResolutions`:
`[{sourceId, action: "create"|"reuse"|"skip", goalId?}]`; only reuse accepts a
saved ID. Duplicate titles require an explicit decision. Reuse candidates must
belong to this workspace, be unarchived and have an overlapping eligible period;
actual task dates still pass existing period/promotion checks. Existing goal
metadata, validation/history and links are retained.

`goalImport` in the planning preview contains `goals` (local sourceId, title,
action, resolved goalId), eligible saved choices, warnings `{taskId,goalRef,message}`
and associationCount. It also returns bounded `savedTaskGoals` entries
`{taskId,goals:[{id,title}]}` captured before imported associations are projected,
including historical objective migration. This read-only metadata lets the client
retain saved additive links while editing incoming selections; it creates no new
query, record, schema migration or write behavior. Warnings for unknown/skipped task refs are non-blocking;
other valid refs remain. Missing resource targets remain explicit conflicts.
Preview editing changes the proof-bound imported task goalRefs. Import links are
additive: deselecting an incoming ref does not remove saved links. Use the regular
goal/task link editor for explicit unlinking. Metadata-only mode preserves goals
and tasks; v2 resource links require resolved goal declarations in content merge.

## Persistence and compatibility

Only additive `weekly_plans.importedGoalMappings` is introduced: up to 200 stable
`{sourceId,goalId}` bindings per week. The identity namespace is workspace/week/local
goal ID. New IDs are deterministic; existing bindings are authoritative, including
after backup remapping. A bound identity cannot be redirected or recreated;
skip it or use a new local ID. No title matching, silent metadata overwrite,
duplicate link or history reset occurs. Stored plan schemaVersion stays 1; file
schemaVersion 2 is independent. No collection/index/backfill changes.

Mappings are written with plans/goals/resources in the existing transaction.
Authentication, workspace permissions, revision/digest checks, stale-proof
rejection and uncertain-outcome behavior are unchanged. Backups export mappings;
the updated strict reader validates references and remaps owned goal IDs on
restore. Existing V1/V2 backups remain readable. Backups containing the new optional
field need this reader; deploy backend first and avoid downgrading after new writes.
Roadmap and backup envelope versions are unchanged.

## Documentation impact

Help & Guide and AI planning prompts now default to v2, optional local-ID goals,
editable contributions and explicit reuse/skip/warnings. V1 is documented as
compatibility only. Resource URLs remain optional and must never be invented.
The Design System documents searchable identity resolution and additive previews.

## Verification

F8-D1–D7 preview corrections: the only backend addition is read-only savedTaskGoals
metadata. The affected repeat-identity/additive-link regression passed, including
assertions that new incoming links are absent from the saved baseline and existing
links remain present. Backend builds passed. Prior transactional, isolation,
resource, history and backup verification below is reused without repetition.
The frontend's five draft-projection tests and focused browser checks passed;
no confirmation was submitted during the correction browser pass. Help & Guide,
Design System and frontend implementation documentation reflect the corrected UX.

2026-12-29: 12 unit tests passed (eight legacy import checks and four v2 groups): version dispatch/empty and standalone
plans/multiple links; strict contracts and limits; stable repeat identity and
metadata/history preservation; duplicate decisions/reuse/skip/unresolved refs.
Six transactional scenario groups passed using owned synthetic databases: v2
task/resource links; repeat identity and proof-bound edits; explicit reuse/skip and
cross-workspace rejection; v1 conversion/resource aliases; stale proofs, rollback
and completed-task history; export/strict restore/remapped identity and reimport.
The stale/rollback case was rerun alone after correcting its synthetic category
setup; successful unrelated cases were reused. No application defect was found
by these integration checks. Declaration/auth and application builds passed;
changed-scope lint/format and whitespace checks passed. No outstanding check failures.

Seven browser checks passed against the same preserved acceptance database:
keyboard association editing; desktop dark review; actual import persistence;
reload; duplicate-title blocking; mobile light overflow/footer; explicit reuse and
no duplicate goals/links. Two explicit import confirmations; 190 total browser
requests including assets, bounded at 200. No production or external requests.
Evidence is ignored under `.artifacts/feature-8-implementation/` (browser-results,
desktop/mobile screenshots). Unaffected Feature 7, Focus and migration evidence
is reused. Acceptance: `http://127.0.0.1:4312`, backend on loopback port 53154.

Manual acceptance: owner reports six of six executed checks passed, including
corrected interactions and persisted associations. Automated coverage for the
other five checks is recorded separately in RELEASE.md; it is not represented as
five additional manual checks. All execution used synthetic data. Existing
research, authentication data and historical recovery artifacts are preserved.
