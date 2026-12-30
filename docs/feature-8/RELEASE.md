# Feature 8 — Acceptance and release preparation

## Accepted coverage

The owner reports **6/6 executed manual acceptance checks passed**, including the
final preview UX and persisted task/goal associations. These are owner-reported
results, not a new agent browser campaign. The owner accepts automated evidence
for the following five checks:

| Remaining check                              | Accepted evidence                                                                                                                                                                                                                                         | Result |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Repeat import without unintended duplicates  | `test/plans/import-v2.integration.cjs`: stable IDs/links/metadata and repeat v1 resource aliases; original browser save/reload/reuse/repeat checks, two explicit confirmations                                                                            | PASS   |
| Unknown refs warn without losing valid links | V2 unit/integration warnings and persisted valid links; final frontend `test/design-system/import-preview.test.cjs` excludes skipped/unknown refs and deduplicates resolved aliases                                                                       | PASS   |
| Cancellation saves nothing                   | Final corrected browser pass dismissed the dirty preview, observed dialog closure and zero confirmation requests; `ImportDialog.close()` changes local state only                                                                                         | PASS   |
| Legacy v1 JSON compatibility                 | Eight legacy import unit checks; actual v1 conversion/resource-alias repeat integration; unchanged v1 schema and historical identity path                                                                                                                 | PASS   |
| Help & Guide / AI prompt match final v2      | Focused release-only audit validated six canonical/download examples with the final strict DTO/date validator; checked local task/resource goal refs, v2 schema limits, optional goals, v2 prompt default, no invented URLs and explicit v1 compatibility | PASS   |

The documentation audit is the only additional verification needed at release
closure; it accessed no database. Existing 12 backend unit tests, six transactional
scenario groups, five frontend projection tests, affected metadata regression,
builds/declaration output, scoped lint/format and browser layout evidence are
reused. Final corrected preview checks cover both themes, desktop/mobile, keyboard
interaction, effective counts and agreement after a fresh guarded review. A
collapsed-disclosure test setup issue was corrected and only its affected path
rerun. No unresolved functional defect is known.

Private browser evidence, screenshots and operational logs remain ignored under
`.artifacts/feature-8-implementation/`; no credentials, runtime configurations,
synthetic database dumps or experimental harnesses belong in this release.
Help & Guide, downloadable v2 examples, AI planning prompts and Design System are
updated in the same implementation cycle. No unrelated Feature 6 work is included.

## Publication and production baselines

Remote production merge commits observed during preparation (Git only; not live
service inspection):

- Backend: `681a59f741529bfb75ce052861c2f64c87026174` (Feature 7 PR #8).
- Frontend: `6c94a8a22890cf400851ac03f58cdec2f2ec543c` (Feature 7 PR #10).

Both had source trees identical to the previous local main tips. Local main was
fast-forwarded to retain production ancestry without changing application source
or rewriting history. Feature 8 is published separately in both repositories as
main → production PRs. Only the owner merges and deploys; CI/mergeability are
reported from GitHub after publication. No production request, configuration
change or database access is part of release preparation.

## Deployment and compatibility

1. Preserve a fresh owner-managed backup and existing recovery artifacts. Review
   the PRs and CI, then merge/deploy **backend first**; confirm its health/version.
2. The updated backend accepts existing v1 files and old backup envelopes. No new
   environment variables, dependencies, collections, indexes, migration or backfill
   is required. Preserve all existing settings, limits and security controls.
3. Merge/deploy the frontend only after the matching backend is healthy. The new
   frontend needs v2 dispatch, goal resolution and saved-link preview metadata.
4. Run the short smoke checklist below. Keep SSE and Web Push disabled; no changes
   to their deployment settings are part of Feature 8.

New v2 imports add optional `weekly_plans.importedGoalMappings`; stored plan and
backup envelope versions do not change. The updated backup reader validates and
remaps these references. Existing V1/V2 backups remain readable. Backups with the
new field require the updated reader. Once such metadata is written, **do not
blindly downgrade the backend or remove mappings**: older strict schemas/readers
may reject records/backups or lose stable repeat-import identity. Prefer compatible
forward fixes. A frontend-only rollback can retain the new backend. Backend
rollback after new writes requires an owner-reviewed data-preserving recovery
plan; restoring an older backup would discard subsequent work and is not an
automatic rollback step.

## Owner smoke checklist

- Sign in and open Weekly planning; inspect existing tasks/goals and history.
- Preview a v2 file: create/reuse/skip, task links, warnings and daily/weekly goal
  summaries; cancel and confirm no saved changes. Preview a legacy v1 file.
- Check Help & Guide downloads and the AI Agent Toolkit v2 prompt.
- If persistence smoke testing is needed, use a dedicated synthetic workspace:
  confirm, reload and repeat; verify no duplicate goals/links. Do not experiment
  on personal research or require state-changing checks in a real workspace.

No PR merge, deployment or production data operation is authorized for the agent.
