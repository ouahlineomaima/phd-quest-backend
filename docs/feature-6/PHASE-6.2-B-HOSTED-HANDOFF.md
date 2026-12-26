# Phase 6.2.B — local hosted-harness handoff

26 December 2026. **Local implementation accepted; isolated backend publication and private setup preparation authorized.** The [approved experiment plan](PHASE-6.2-B-HOSTED-PLAN.md) remains the execution specification. Three fresh experiment keys and restricted private setup files have been prepared; execution is not approved. No hosted resource, deployment or measurement has been created. Local cancellation investigation is closed; the application foundation and its failing assertions remain preserved and disabled.

## Prepared files and identities

| Item                                     | Value                                                                                               |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Run ID                                   | `3fe78c78-7247-4881-978e-d300487ddc4c`                                                              |
| New Pages project                        | `phdq-f6-62b-cancel-3fe78c78`                                                                       |
| New Render Free service                  | `phdq-f6-62b-cancel-api-3fe78c78`                                                                   |
| Authorized backend experiment branch     | `experiment/f6-62b-cancel-3fe78c78`                                                                 |
| Frontend upload folder                   | `D:\PhD\phd-quest\phd-quest-frontend\.artifacts\feature-6-cancellation\3fe78c78\pages`              |
| Isolated Wrangler config, outside upload | Same parent directory, `wrangler.experimental.json`                                                 |
| Public source/package fingerprints       | Upload folder, `package.public.json`                                                                |
| Prepared private configuration           | `D:\PhD\phd-quest\phd-quest-backend\.artifacts\feature-6-cancellation\3fe78c78\config.private.json` |

The same restricted backend directory contains `render.private.env`, `pages.private.env` and `manifest.private.json`. ACL inheritance is removed, with only the current Windows owner and SYSTEM granted full control; owner read/edit access was verified. Three independent 32-byte keys are kept there only. Render and Pages exports share the edge key; only Pages receives the client key, only Render receives the control key. `HOSTED_EXECUTION_APPROVED=false`, `F6_CANCEL_ENABLED=false` and all owner-readiness booleans remain false. The fixed expiry is blank/pending deployment in both exports and private configuration. Do not recreate these files or regenerate keys during manual setup. No secret values belong in this handoff.

The pinned publication commit is recorded in `config.private.json` (`backendCommit`), `manifest.private.json` and the private publication receipt after successful remote verification. The local handoff is then updated with the actual published hash; embedding a commit's own hash in its tree is not possible. The source/package manifests verify literal file bytes independently of the Git commit ID.

Both repositories' `test/feasibility/hosted-cancellation/` directories contain only experiment code. Backend: dependency-free HTTP/SSE server, validated settings/public profile, causal timing classifier, bounded controller/tail sanitizer, empty private-config example and focused tests. Frontend: two-arm Worker, inert controlled-browser page, packer and adapter-only tests. No application bootstrap, MongoDB, provider SDK or application auth service is loaded. The runner lazily reuses the existing browser launcher only after all execution gates pass.

The upload contains exactly `_worker.js`, `api-proxy.mjs`, `_routes.json`, `_headers`, `index.html`, `client.js`, `style.css`, `package.public.json`. The application proxy is a byte-identical copy, imported directly. The relay passes the actual incoming request and original proxy fetch signal/options without an extra stream wrapper. The native arm returns the upstream body directly. Instrumentation does not patch the proxy's internal cancellation callbacks.

## Readiness evidence and limits

- **PASS — 9 backend tests:** default-off/identity/key/expiry guards, five-second causal classification including boundary/forced/ambiguous cases, approval rejection before network/browser work, fragmented readiness frames, request/stream/byte/deadline limits, log redaction, synthetic slot uniqueness, duplicate prevention, natural versus safety-expiry cleanup, boot-bound stop and read-only metrics.
- **PASS — 3 frontend tests:** exact proxy bytes and isolated package contents, native/relay admission using a mocked fetch adapter, and a VM-controlled browser-client lifecycle with no automatic requests/storage or awaited cancellation promise. These are not native Workers or actual hosted/browser cancellation results.
- **PASS:** syntax for all nine JavaScript files, focused ESLint recommended rules for those files, formatting and whitespace. The first lint invocation duplicated globals already declared by source comments; the check environment was corrected and only the three affected lint results were rerun. No application correction was required.
- **UNVERIFIED / not executed:** hosted deployment/binding compatibility, actual browser controller against hosted resources, Pages tails, provider quotas/identifiers, cancellation matrix and per-hop timing. No application build, full suite, Miniflare comparison, long stream or real database check was run.

Node emits a typeless-module warning when the Node-only packaging test imports `_worker.js`; module syntax is detected and tests pass. It does not justify changing the application's package type. The Pages package uses ordinary module Worker syntax.

Production limits are fixed: 14 streams total, one subscriber, 60 Function requests, 120 Render requests, 2 MiB conservative transfer, quiet expiry 15 seconds/heartbeat expiry 35 seconds, unchanged 15-second heartbeat, 16 KiB per stream/1 KiB per frame and unchanged five-second cleanup criterion. Synthetic timer unit tests use shortened fixture deadlines, not changed deployment defaults. The controller reserves its stop request and persists each request reservation before dispatch. Runtime evidence is capped below 1 MiB: 768 KiB ledger, 128 KiB sanitized tail, small attempt metadata. A fresh run refuses an existing attempt journal. Process-local counters cannot enforce global provider billing; fixed expiry, owner quotas, non-resetting controller ledger and immediate suspension remain mandatory.

## Owner setup — only after separate approval

1. **Review the isolated publication, then obtain resource approval.** Backend experiment publication is authorized only to the named temporary branch, never main/production. Only its seven harness files and the hosted plan/handoff are included over the existing main baseline. Record the verified remote commit in the prepared private files; frontend stays uncommitted/unpublished. Temporary resource creation/deployment and measurements still require separate owner approval. The unchanged proxy hash and eight-file package manifest must match at execution.
2. **Confirm free quota.** Use only a non-production Hobby workspace. Confirm at least one remaining service-hour, sufficient pipeline minutes, 10 MiB transfer headroom and 1,000 unused Pages/Workers requests. Record exact workspace/project/service IDs and cleanup ownership privately. No Atlas, paid instance, disk, cron, custom domain, shared production environment group or uptime monitor.
3. **Use the prepared private files locally.** Open the existing `config.private.json`, `render.private.env`, `pages.private.env` and `manifest.private.json` at the paths above. Credentials have already been generated under restricted permissions; do not copy the empty public example over them. Copy values directly into only the new resources' dashboards. Do not paste values into chat or shell arguments. Keep `HOSTED_EXECUTION_APPROVED=false`, `F6_CANCEL_ENABLED=false` and all readiness booleans false during setup. Resource IDs, quotas and Pages deployment ID remain pending owner entry.
4. **Set a fixed expiry.** At first deployment choose one UTC ISO timestamp with milliseconds, e.g. the format `YYYY-MM-DDTHH:mm:ss.sssZ`, no later than one hour from first service deployment. Save exactly that value locally and on both resources. Do not renew it or reset an attempt to continue; stop for review if setup consumes the budget. Execution additionally requires at least ten minutes before this expiry.
5. **Create Render Free service.** Name exactly `phdq-f6-62b-cancel-api-3fe78c78`; use the pinned temporary branch/commit, repository root, Node `24.22.3`, auto-deploy OFF, default TCP health checking. Build: `node --check test/feasibility/hosted-cancellation/server.cjs`. Start: `node test/feasibility/hosted-cancellation/server.cjs`. No application npm build/start/install is required. Managed `PORT` is honored on `0.0.0.0`. Set only the values below; keep enabled false.
6. **Create Pages Direct Upload project.** Name exactly `phdq-f6-62b-cancel-3fe78c78`; its experimental production-branch label can be `experiment` (no Git integration or repository production branch). Configure the six bindings below, all encrypted if required by the dashboard. The control key must never be added to Pages. Use compatibility date `2026-07-30` and `enable_request_signal` from the isolated config. Any hostname suffix/collision requires reviewed profile/package regeneration before publication, not an upstream override.
7. **Upload only the prepared folder.** Use the existing npm-cached Wrangler binary found during preparation (version `4.177.0`, verified from its package metadata only); the frontend has no repository-local Wrangler executable. Use explicit config and project selection. If the cache is removed, stop for an owner-approved tooling decision rather than using npx to download anything. Do not install a CLI or allow root configuration discovery. The following command runs from the frontend directory, is documentation only and must not run before deployment approval:

   ```powershell
   $taskWrangler = Join-Path $env:LOCALAPPDATA 'npm-cache\_npx\32026684e21afda6\node_modules\wrangler\bin\wrangler.js'
   & ..\phd-quest-backend\.artifacts\tools\node24\node-v24.22.3-win-x64\node.exe $taskWrangler pages deploy .artifacts\feature-6-cancellation\3fe78c78\pages --config .artifacts\feature-6-cancellation\3fe78c78\wrangler.experimental.json --project-name phdq-f6-62b-cancel-3fe78c78 --branch experiment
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

## Remaining gates

Local preparation is ready for review, not for activation. Backend branch publication/private-file preparation are the only newly authorized actions. Outstanding: owner approval for resource creation/deployment, dashboard configuration using the prepared keys, fixed expiry, confirmed free quotas/identities, captured deployment fingerprints and log-tail readiness, followed by separate hosted execution approval. No actual hosted or authenticated cancellation result is claimed. Phase 6.2.B acceptance remains blocked and no later phase starts automatically.

**Help & Guide impact:** none. This is isolated experimental tooling and does not activate application behavior. This handoff and the approved plan are the documentation updates. Main checkouts and unrelated implementation work must remain unchanged; only the named experimental backend branch is authorized for commit/publication. No frontend publication or hosted action is authorized.
