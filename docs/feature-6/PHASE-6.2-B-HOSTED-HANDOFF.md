# Phase 6.2.B — hosted experiment closed

## Final state — supersedes historical preparation below

26 December 2026. **Run `3fe78c78` CLOSED — MEASURED FAILURE — CLEANUP COMPLETE.** The single approved controller invocation finished: two direct Render controls PASS; all twelve native/relay Pages cancellation cases FAIL the unchanged five-second criterion. See the [actual results](PHASE-6.2-B-HOSTED-RESULTS.md) and [cleanup record](PHASE-6.2-B-CLEANUP-READINESS.md). Phase 6.2.B remains blocked; stop for architectural alternatives review.

- After suspension, the owner confirmed all five manual cleanup checks passed: Render `phdq-f6-62b-cancel-api-3fe78c78` (`srv-dco16kl9fdbs73fbgirg`) and Pages `phdq-f6-62b-cancel-3fe78c78` (`c998d471-dff6-46c3-ace8-220a1f2504fc`) are deleted; production resources are unchanged. No provider request was made to verify this owner confirmation. Render logs matching all 14 measured cases remain preserved.
- The single boot-bound stop succeeded, owned browser/context cleanup completed, and the owned Pages tail stopped with zero remaining capture processes. Private execution approval is **false**. The attempt is consumed; never remove or reuse its journal.
- Corrected capture was started for deployment `49ae3051-dc49-4aea-965f-719068973198`, but retained zero sanitized Worker records. Worker-hop attribution remains **UNVERIFIED**; local framing tests and the observed connection do not establish hosted event delivery.
- The controller verified exact runtime commit `6ed580894f6ea59f5d33fb0f7f0d5eb1a9aacd52`, source hash, run ID, activation, expiry and consistent boot. The owner waived the unavailable Render dashboard deployment ID if unnecessary; that ID remains unverified.
- The final invocation gate had 640 seconds before unchanged expiry `2026-12-26T20:21:18.383Z`. No extension, retry, redeployment, source/package/key change or repeated test/build occurred. Remote enable configuration was preserved; suspension stops the temporary service.
- Usage: 67 controller Render requests, 13 Function requests, 14 streams, at most one concurrent, 892,928 bytes conservative body reservation. Controller budgets held; provider billing/service-hour use was not independently measured.
- Preserve private `attempt.json`, `evidence.jsonl`, `execution-summary.private.json`, `render-owner-evidence.private.json`, manifest, source/package fingerprints and historical evidence. The experimental branch is retained; production, databases, existing environments and unrelated application changes remain untouched.
- Only the three experiment keys were logically retired by redacting usable values in `config.private.json`, `pages.private.env` and `render.private.env`, preserving structure and non-secret metadata. The private manifest records final cleanup; `credential-retirement.private.json` separately records intentional before/after hashes. Original measurement hashes and historical receipts remain unchanged. Physical erasure, external copies and provider retention are not guaranteed.

**Stop for architectural alternatives review.** No further capture, activation or measurement is authorized for this closed run. All setup/readiness statements and commands below are historical; their references to usable keys, live resources or preservation before deletion are superseded by final cleanup above. Do not recreate keys or resources from them.

## Historical preparation record

26 December 2026. **Execution remains stopped; approved local framing correction passes six focused tests. Stop for owner review.** See the [results/correction report](PHASE-6.2-B-HOSTED-RESULTS.md). Render remains owner-confirmed Suspended and the private execution flag false. No controller/runtime request/measurement occurred, including during this correction. The [approved experiment plan](PHASE-6.2-B-HOSTED-PLAN.md), deployed implementation, package fingerprints, keys and fixed expiry remain preserved.

## Current deployment readiness

- Current deployment: **`49ae3051-dc49-4aea-965f-719068973198`**; Cloudflare reports successful deployment on branch `experiment` in this temporary project's production environment. It supersedes `ec084e96-ebcb-483c-8037-7b3659686270`, whose missing-binding evidence remains preserved.
- Canonical hostname: `phdq-f6-62b-cancel-3fe78c78.pages.dev`; project ID `c998d471-dff6-46c3-ace8-220a1f2504fc` verified. Neither that hostname nor the deployment URL was requested.
- Compatibility date `2026-07-30` and `enable_request_signal` verified through control-plane metadata. The original eight-file upload package and proxy/source fingerprints remain unchanged. Wrangler performed only its necessary upload/bundling; no package rebuild or application tests were run.
- **All six bindings verified** in both project and resulting deployment metadata. `F6_CANCEL_CLIENT_KEY` and `F6_CANCEL_EDGE_KEY` remain `secret_text`; no secret update/rotation occurred. `F6_CANCEL_RUN_ID`, `F6_CANCEL_PUBLIC_ORIGIN`, `F6_CANCEL_API_ORIGIN` and `F6_CANCEL_EXPIRES_AT` are `plain_text` and exactly match the approved private configuration. Secret values were not printed or copied into Wrangler configuration.
- The owner-approved four-variable correction was applied to `D:\PhD\phd-quest\phd-quest-frontend\.artifacts\feature-6-cancellation\3fe78c78\wrangler.json`, then deployed once using the cached CLI and the proven isolated working directory. The proposed file remains as evidence. No asset/proxy/source file changed, and no package/application rebuild or repeated test suite was performed. Wrangler's necessary upload bundling was the only compilation.
- Fixed expiry remains `2026-12-26T20:21:18.383Z`; do not renew it. Local execution approval and the Render enable export remain false. Render deployment/8-of-8 infrastructure checks are owner-confirmed, not independently tested through a runtime endpoint.
- Private manifest/config and log-capture target now record the new verified deployment. Successful correction/value/hash evidence is retained in restricted `pages-deployment-four-vars/receipt.private.json` and `deployment-readiness-current.private.json`; the previous failed-readiness evidence remains in `pages-deployment/` and `pages-deployment-cwd-correction/`. There were two actual deployments total: the original upload and the one explicitly approved corrective deployment. The unsupported `--config` invocation was proven to fail before upload. No ambiguous request was replayed.

IDs and numeric quotas have been recorded and passed local preflight. Pages deployment metadata/package recheck also passed. The multiline-framing defect discovered before measurements is now corrected **locally** by a bounded adapter before the unchanged sanitizer. All six new focused tests pass; no hosted capture was started to claim end-to-end validation. Remaining gates: owner review/continuation approval, usable log capture, exact post-activation Render deployment/commit and log-collection confirmation, and at least ten minutes remaining before unchanged expiry. Render stays Suspended; no measurement has run.

`start-pages-log-capture.private.ps1` targets exact deployment `49ae3051-dc49-4aea-965f-719068973198`. Its corrected pipeline is `Wrangler → tail-framer.cjs → unchanged sanitize-tail`; raw disk logs remain disabled and only sanitized NDJSON is emitted by the adapter. UTF-8 is explicit/restored. The script now also requires verified local framing readiness and still requires separate `-CaptureApproved`, correct project/deployment identity and unexpired time. Its prior version is preserved. The corrected script was AST-parsed only, not started; permissions are unchanged. There is no active log tail, browser or experiment stream, and no execution flag was changed.

## Prepared files and identities

| Item                                            | Value                                                                                               |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Run ID                                          | `3fe78c78-7247-4881-978e-d300487ddc4c`                                                              |
| New Pages project                               | `phdq-f6-62b-cancel-3fe78c78`                                                                       |
| New Render Free service                         | `phdq-f6-62b-cancel-api-3fe78c78`                                                                   |
| Authorized backend experiment branch            | `experiment/f6-62b-cancel-3fe78c78`                                                                 |
| Frontend upload folder                          | `D:\PhD\phd-quest\phd-quest-frontend\.artifacts\feature-6-cancellation\3fe78c78\pages`              |
| Active isolated Wrangler config, outside upload | Same parent directory, `wrangler.json`; original/proposed configurations retained as evidence       |
| Public source/package fingerprints              | Upload folder, `package.public.json`                                                                |
| Prepared private configuration                  | `D:\PhD\phd-quest\phd-quest-backend\.artifacts\feature-6-cancellation\3fe78c78\config.private.json` |

The same restricted backend directory contains `render.private.env`, `pages.private.env` and `manifest.private.json`. ACL inheritance is removed, with only the current Windows owner and SYSTEM granted full control; owner read/edit access was verified. Three independent 32-byte keys are kept there only. Render and Pages exports share the edge key; only Pages receives the client key, only Render receives the control key. `HOSTED_EXECUTION_APPROVED=false`, `F6_CANCEL_ENABLED=false` and the owner's global execution-readiness booleans remain false. The synchronized fixed expiry is `2026-12-26T20:21:18.383Z` in both exports/private config and the Pages binding. Do not extend it, recreate these files or regenerate keys. No secret values belong in this handoff.

Published backend commit: **`6ed580894f6ea59f5d33fb0f7f0d5eb1a9aacd52`**, on [experiment/f6-62b-cancel-3fe78c78](https://github.com/ouahlineomaima/phd-quest-backend/tree/experiment/f6-62b-cancel-3fe78c78). The exact remote branch hash matches the local commit. Its parent is the existing main baseline `7a59eae5236843e0a868be7d987655d77d57ee2d`; its only changes are the seven harness files and these two hosted-plan/handoff documents. All seven published source blobs match the accepted literal-byte fingerprints, and the added material excludes all three private key values and private artifacts.

The commit is pinned in `config.private.json` (`backendCommit`), `manifest.private.json` and `.artifacts/feature-6-cancellation/publication-3fe78c78/publication.public.json`. This final exact-hash annotation is local and uncommitted: embedding a commit's own hash in its tree is not possible. The source/package manifests verify literal bytes independently of the Git commit ID. No source file or upload artifact was rebuilt or changed during publication.

The original Git index and working branch were never switched: an isolated index produced the experimental commit. Backend and frontend remain on their original main HEADs (`7a59eae5236843e0a868be7d987655d77d57ee2d` and `4969ba0d5461636c07b5e020f8063e84373707f8`). Remote backend main and production remain unchanged. Unrelated uncommitted implementation files and the original indexes are preserved; only the two expressly updated handoff/plan documents differ from the prepublication file snapshot. No frontend commit/push or production publication occurred.

Both repositories' `test/feasibility/hosted-cancellation/` directories contain only experiment code. Backend: dependency-free HTTP/SSE server, validated settings/public profile, causal timing classifier, bounded controller/tail sanitizer, empty private-config example and focused tests. Frontend: two-arm Worker, inert controlled-browser page, packer and adapter-only tests. No application bootstrap, MongoDB, provider SDK or application auth service is loaded. The runner lazily reuses the existing browser launcher only after all execution gates pass.

The upload contains exactly `_worker.js`, `api-proxy.mjs`, `_routes.json`, `_headers`, `index.html`, `client.js`, `style.css`, `package.public.json`. The application proxy is a byte-identical copy, imported directly. The relay passes the actual incoming request and original proxy fetch signal/options without an extra stream wrapper. The native arm returns the upstream body directly. Instrumentation does not patch the proxy's internal cancellation callbacks.

## Readiness evidence and limits

- **PASS — 9 backend tests:** default-off/identity/key/expiry guards, five-second causal classification including boundary/forced/ambiguous cases, approval rejection before network/browser work, fragmented readiness frames, request/stream/byte/deadline limits, log redaction, synthetic slot uniqueness, duplicate prevention, natural versus safety-expiry cleanup, boot-bound stop and read-only metrics.
- **PASS — 3 frontend tests:** exact proxy bytes and isolated package contents, native/relay admission using a mocked fetch adapter, and a VM-controlled browser-client lifecycle with no automatic requests/storage or awaited cancellation promise. These are not native Workers or actual hosted/browser cancellation results.
- **PASS:** syntax for all nine JavaScript files, focused ESLint recommended rules for those files, formatting and whitespace. The first lint invocation duplicated globals already declared by source comments; the check environment was corrected and only the three affected lint results were rerun. No application correction was required.
- **PASS — deployment control-plane checks:** exact temporary project/deployment/branch, compatibility settings, six binding names, four non-secret values, encrypted Secret metadata, unchanged eight-file package/proxy and seven accepted backend-source fingerprints. These checks are not runtime or cancellation results.
- **PASS — execution preflight:** recorded Render/workspace IDs and numeric quota headroom; exact Pages deployment/six bindings/package metadata recheck. Quotas are owner-recorded, not provider billing API measurements.
- **Historical FAIL — log framing prerequisite:** actual cached Wrangler multiline JSON was incompatible with the original per-line-only pipeline; execution stopped before measurements.
- **PASS — local framing correction, 6 tests:** pretty-printed/fragmented UTF-8 JSON, nested console payloads, redaction, malformed/truncated input, memory/depth/output limits and CLI compatibility. Syntax/lint and PowerShell AST checks passed. Original sanitizer/deployed source/package bytes are unchanged; no application build, live capture or hosted test was run.
- **UNVERIFIED / not executed:** actual browser controller, direct controls, cancellation matrix and per-hop cleanup/timing. The Pages tail connection was started/closed but no runtime event capture was exercised. No new test/build/comparison or database check was run.

Node emits a typeless-module warning when the Node-only packaging test imports `_worker.js`; module syntax is detected and tests pass. It does not justify changing the application's package type. The Pages package uses ordinary module Worker syntax.

Production limits are fixed: 14 streams total, one subscriber, 60 Function requests, 120 Render requests, 2 MiB conservative transfer, quiet expiry 15 seconds/heartbeat expiry 35 seconds, unchanged 15-second heartbeat, 16 KiB per stream/1 KiB per frame and unchanged five-second cleanup criterion. Synthetic timer unit tests use shortened fixture deadlines, not changed deployment defaults. The controller reserves its stop request and persists each request reservation before dispatch. Runtime evidence is capped below 1 MiB: 768 KiB ledger, 128 KiB sanitized tail, small attempt metadata. A fresh run refuses an existing attempt journal. Process-local counters cannot enforce global provider billing; fixed expiry, owner quotas, non-resetting controller ledger and immediate suspension remain mandatory.

## Owner setup reference — follow current readiness status above

1. **Review the isolated publication, then obtain resource approval.** Backend experiment publication is complete only on the named temporary branch, never main/production. Only its seven harness files and the hosted plan/handoff are included over the existing main baseline. Use the exact verified commit above, already pinned in the prepared private files; frontend stays uncommitted/unpublished. Temporary resource creation/deployment and measurements still require separate owner approval. The unchanged proxy hash and eight-file package manifest must match at execution.
2. **Confirm free quota.** Use only a non-production Hobby workspace. Confirm at least one remaining service-hour, sufficient pipeline minutes, 10 MiB transfer headroom and 1,000 unused Pages/Workers requests. Record exact workspace/project/service IDs and cleanup ownership privately. No Atlas, paid instance, disk, cron, custom domain, shared production environment group or uptime monitor.
3. **Use the prepared private files locally.** Open the existing `config.private.json`, `render.private.env`, `pages.private.env` and `manifest.private.json` at the paths above. Credentials have already been generated under restricted permissions; do not copy the empty public example over them. Copy values directly into only the new resources' dashboards. Do not paste values into chat or shell arguments. Keep `HOSTED_EXECUTION_APPROVED=false`, `F6_CANCEL_ENABLED=false` and all readiness booleans false during setup. Resource IDs, quotas and Pages deployment ID remain pending owner entry.
4. **Set a fixed expiry.** At first deployment choose one UTC ISO timestamp with milliseconds, e.g. the format `YYYY-MM-DDTHH:mm:ss.sssZ`, no later than one hour from first service deployment. Save exactly that value locally and on both resources. Do not renew it or reset an attempt to continue; stop for review if setup consumes the budget. Execution additionally requires at least ten minutes before this expiry.
5. **Create Render Free service.** Name exactly `phdq-f6-62b-cancel-api-3fe78c78`; use the pinned temporary branch/commit, repository root, Node `24.22.3`, auto-deploy OFF, default TCP health checking. Build: `node --check test/feasibility/hosted-cancellation/server.cjs`. Start: `node test/feasibility/hosted-cancellation/server.cjs`. No application npm build/start/install is required. Managed `PORT` is honored on `0.0.0.0`. Set only the values below; keep enabled false.
6. **Create Pages Direct Upload project.** Name exactly `phdq-f6-62b-cancel-3fe78c78`; its experimental production-branch label can be `experiment` (no Git integration or repository production branch). Configure the six bindings below, all encrypted if required by the dashboard. The control key must never be added to Pages. Use compatibility date `2026-07-30` and `enable_request_signal` from the isolated config. Any hostname suffix/collision requires reviewed profile/package regeneration before publication, not an upstream override.
7. **Upload only the prepared folder.** Use the existing npm-cached Wrangler binary found during preparation (version `4.177.0`); the frontend has no repository-local Wrangler executable. This CLI rejects custom `--config` paths for Pages deployment. The isolated standard `wrangler.json` now includes the approved four-variable correction and unchanged expiry; the corrective deployment is complete. No further deployment is authorized or needed for this readiness step. Do not discover the application's root configuration. If the cache is removed, stop rather than downloading a CLI. The proven invocation below starts from the frontend directory and is historical/reference only:

   ```powershell
   $taskWrangler = Join-Path $env:LOCALAPPDATA 'npm-cache\_npx\32026684e21afda6\node_modules\wrangler\bin\wrangler.js'
   $taskNode = (Resolve-Path ..\phd-quest-backend\.artifacts\tools\node24\node-v24.22.3-win-x64\node.exe).Path
   Push-Location .artifacts\feature-6-cancellation\3fe78c78
   try { & $taskNode $taskWrangler pages deploy .\pages --project-name phdq-f6-62b-cancel-3fe78c78 --branch experiment --force }
   finally { Pop-Location }
   ```

   Pages binding changes require a new deployment before measurement. Record its exact deployment ID, published source fingerprints and backend commit in the private config. No Pages/Render activation or execution has been approved by this handoff.

| Location                  | Exact setting/value                                                         |
| ------------------------- | --------------------------------------------------------------------------- |
| Both                      | `F6_CANCEL_RUN_ID=3fe78c78-7247-4881-978e-d300487ddc4c`                     |
| Both                      | `F6_CANCEL_PUBLIC_ORIGIN=https://phdq-f6-62b-cancel-3fe78c78.pages.dev`     |
| Both                      | `F6_CANCEL_API_ORIGIN=https://phdq-f6-62b-cancel-api-3fe78c78.onrender.com` |
| Both                      | `F6_CANCEL_EXPIRES_AT=<same fixed UTC timestamp>`                           |
| Both, encrypted           | `F6_CANCEL_EDGE_KEY=<fresh edge key>`                                       |
| Pages only, encrypted     | `F6_CANCEL_CLIENT_KEY=<fresh client key>`                                   |
| Render only, encrypted    | `F6_CANCEL_CONTROL_KEY=<fresh controller key>`                              |
| Render                    | `NODE_VERSION=24.22.3`, `F6_CANCEL_ENABLED=false`                           |
| Private local config only | `HOSTED_EXECUTION_APPROVED=false`; do not put this file in either package.  |

Do not add AUTH_, PHDQ_, MongoDB, Google, Resend, old experiment or production settings. `PHDQ_*` values used by the unchanged proxy are constructed solely in the Worker from new temporary bindings. The server rejects application environment groups and the Worker rejects privileged control-key bindings.

## Readiness and future bounded execution

Owner checklist before requesting activation approval:

- Exact new hostnames, resource IDs, free plan/quotas and expiry confirmed; no old or production resource selected.
- Backend pinned commit/source hash and Pages deployment/package hash match; auto-deploy is off.
- Three distinct private keys configured in the correct places; no secret in static assets, log files or URLs.
- Service remains disabled and private execution flag remains false. No readiness endpoint is visited yet.
- Deployment-specific Pages live logs and temporary Render log capture can be started before the first request.
- Current browser executable and existing browser helper are available; no downloads or profile/session copying is required.
- The owner can suspend exactly `phdq-f6-62b-cancel-api-3fe78c78` promptly within the one-hour cap.

After a separate execution approval, start a deployment-specific `wrangler pages deployment tail <DEPLOYMENT_ID> --project-name phdq-f6-62b-cancel-3fe78c78 --format json` using the same isolated config. Pipe it directly into `node test/feasibility/hosted-cancellation/runner.cjs sanitize-tail <absolute-private-config-path>` from the backend directory, with the pinned Node executable. Do not first redirect raw tail envelopes to disk; they may contain headers. Run only one sanitizer writer at a time. Sanitization retains allowlisted run/case/stage fields, not headers/credentials. Render's structured synthetic console records can be sanitized through the same input after the edge writer stops; keep the origin/source of each capture with the report.

Only then activate the temporary server and local approval gate, update owner readiness booleans/quota numbers and run once, from backend:

```text
<Node-24.22.3> test/feasibility/hosted-cancellation/runner.cjs run <absolute-private-config-path> D:\PhD\phd-quest\phd-quest-frontend\.artifacts\feature-6-cancellation\3fe78c78\pages
```

The runner performs one direct/Pages readiness pair, two direct Render controls, then the twelve planned browser cells. There are no mutation retries, stream reconnects or warm-up polls. Direct-control failure stops attribution. Experimental cancellation FAIL results can be recorded across the single matrix only after bounded fixture cleanup is confirmed. Source/boot mismatch, quota/deadline, ambiguous cleanup or network/control failure halts the run. A case's timing result alone does not certify every hop: correlated tail review remains explicitly pending in the ledger. Missing signals/tail entries must remain UNVERIFIED.

The controller sends at most one boot-bound global stop, including on failure, then closes only its owned browser context. If stop is ambiguous, do not retry. Owner suspends the exact temporary service and confirms suspension; stopping the synthetic harness does not stop service-hour accounting. Keep evidence and resources intact for review. Resource/branch deletion needs separate approval. No real databases, Docker volumes, existing resources or recovery artifacts are touched.

## Historical remaining gates — resolved by the single execution above

The historical gates were followed by one separately approved execution, now closed with measured failures. Its journal is consumed and must not be reused. Render is owner-confirmed Suspended and private approval false. Review the results before authorizing any separate investigation. Phase 6.2.B remains unaccepted; no later phase starts automatically.

**Help & Guide impact:** none. This is isolated experimental tooling and does not activate application behavior. This handoff and the approved plan are the documentation updates. Main checkouts and unrelated implementation work remain preserved. No new commit, push, production operation, runtime request or measurement occurred in this corrective-deployment step. Further activation/execution still needs explicit approval.
