# Proposed repository integration - not executed

## Inspected state

All four checkouts were clean. Live `git ls-remote --heads origin main` confirmed the remote tips; no fetch or remote-tracking update was needed.

| Repository | Canonical main | Accepted feature tip before Phase 1 docs | Live origin/main | Main-only / feature-only commits | Proposed outgoing before Phase 1 docs |
| ---------- | -------------- | ---------------------------------------- | ---------------- | -------------------------------- | ------------------------------------- |
| Backend    | `99bc64d`      | `709c9b2` (`feat/auth-stage-b`)          | `de31233`        | 0 / 29                           | 30                                    |
| Frontend   | `f6c800c`      | `d5ba8a7` (`feat/auth-stage-e`)          | `f6c800c`        | 0 / 11                           | 11                                    |

The backend's unpushed Stage A commit is already an ancestor of the accepted feature branch and will be preserved. Both integrations are fast-forwards: no current content merge conflict, cherry-pick, squash, rebase or history rewrite is needed. Phase 1's local documentation commit increases backend counts by one; subsequent integration commits will add to them. Final hashes/counts must be recomputed before push.

## Exact proposed Git operations after explicit approval

Run in PowerShell from `D:\PhD\phd-quest`. Recheck all four worktrees are clean, `main` is checked out in each canonical repository, feature tips match the approved review, and live remote tips remain known ancestors. Stop and revise the plan if any check differs; never discard unrelated edits.

```powershell
git -C phd-quest-backend merge-base --is-ancestor main feat/auth-stage-b
git -C phd-quest-frontend merge-base --is-ancestor main feat/auth-stage-e
git -C phd-quest-backend merge --ff-only feat/auth-stage-b
git -C phd-quest-frontend merge --ff-only feat/auth-stage-e
```

Check each exit code before the next operation. There is no `git switch` in feature worktrees: `main` is already checked out canonically. Retain all accepted branches/commits and worktrees. Do not run reset/clean, pruning, removal, compose teardown, migration, restore or push.

Then implement only the [approved startup/configuration changes](02-canonical-configuration.md) and current contact-report redaction in canonical checkouts, consolidate the two READMEs and local infrastructure guidance, and create separate local Conventional Commits, staging explicit related paths. Suggested messages: `fix(runtime): make authenticated startup the canonical default`, `docs(auth): consolidate canonical setup and recovery guidance`. No dependency upgrades or application authorization/domain redesign.

## Risks and recovery

- Git integration does not replace the running backend image or native frontend process. Keep them serving throughout; no runtime interruption is proposed for this approval.
- Fast-forwarding one repository before an unexpected failure in the other can leave partial local integration. The retained runtime remains on its accepted image/worktree. Report the exact local tips and resolve forward; do not reset canonical history or roll back data automatically.
- Legacy defaults/readmes can restart the wrong application; fix/refuse them before calling canonical startup ready. Current configuration transfer is separate from Git and must preserve keys exactly.
- If a proposed configuration/build fails, retain existing runtime/configuration and stop. A corrective Git commit can reverse only integration-specific configuration if needed. Never revert research, restore a historical auth database or replay migration.
- Any future frontend handover off the active worktree requires a brief owned-process restart on 4300 and separate approval. No worktree retirement is included here.

Stop again after targeted integrated verification at **READY FOR FINAL ACCEPTANCE AND PUSH APPROVAL**.
