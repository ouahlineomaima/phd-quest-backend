# Phase 6.1.B — experimental packaging handoff

16 December 2026. Owner approved experimental packaging and temporary backend branch publication. **Infrastructure creation and hosted measurements remain pending owner setup and free-quota confirmation.** No Phase 6.2 work. The [approved specification](PHASE-6.1-B-PREPARATION.md) supplies procedures/acceptance criteria; [Phase A](PHASE-6.1-A.md) remains the accepted local transport/durability evidence.

## Pinned run and delivery

| Item                        | Exact value                                   |
| --------------------------- | --------------------------------------------- |
| RUN_ID                      | `dfc3be2a-f5cc-4c2d-9bbe-0c668d7890dd`        |
| Backend branch              | `experiment/f6-61b-dfc3be2a`                  |
| Render Hobby workspace      | `phdq-f6-61b-dfc3be2a`                        |
| Render Free web service     | `phdq-f6-61b-api-dfc3be2a`                    |
| Pages Direct Upload project | `phdq-f6-61b-dfc3be2a`                        |
| Atlas project / cluster     | `phdq-f6-61b-dfc3be2a` / `f6-experiment`      |
| Atlas database / SCRAM user | `phdq_f6_61b_dfc3be2a` / `f6_61b_rw_dfc3be2a` |

Backend main stays at `8b865b13777230cadbc79540f4224bc1e33c6530`; frontend main stays at `472179659dabc8cbf3402699776a03ce098294d7`. Fresh backend origin/main matches local main. Fetched origin/production is `b3d7f4adae5376f7f5ad261398be33086a418b9a`, contains main and has the same file tree. Local production/main refs are not updated. Publication uses a separate Git index/commit tree so the current main checkout, original index and unrelated untracked Phase A files remain untouched. No production branch is pushed.

Files in `test/feasibility/hosted/` are standalone experimental entry points. They are not imported by application bundles/startup. Existing local experiment guards are unchanged. Only this hosted adapter accepts a remote **pinned temporary** SRV hostname, exact experimental username/database and matching owner marker. Missing marker is refused before DDL; transactional collections are explicitly created before transactions. No URI/db override is accepted through HTTP.

## Local private files and upload artifact

Paths refer to this existing workspace:

- Private manifest: `D:\PhD\phd-quest\phd-quest-backend\.artifacts\feature-6-hosted\dfc3be2a\manifest.private.json`.
- Configuration/key file: same directory, `config.private.json`. Four distinct 32-byte keys already exist; they are **not** printed or committed. HOSTED_EXECUTION_APPROVED remains false.
- Convenience exports: same directory, `render.private.env` and `pages.private.env`. These initially contain Atlas placeholders; edit config privately and regenerate before using them. The directory's Windows ACL grants only the current user and SYSTEM, with parent inheritance removed.
- Frontend upload folder: `D:\PhD\phd-quest\phd-quest-frontend\.artifacts\feature-6-hosted\dfc3be2a\pages`.
- ZIP: `D:\PhD\phd-quest\phd-quest-frontend\.artifacts\feature-6-hosted\dfc3be2a\pages-direct-upload.zip`.

The folder/ZIP contains only `_worker.js`, `_routes.json`, `_headers`, `index.html`, `client.js`, `style.css`, `package.public.json`; no keys/config/DB URI or Angular build. The public package manifest records hashes, source-proxy hash and target compatibility date `2026-12-02`. Its proxy is generated from the existing source with only experimental authorization/cursor forwarding and the SSE lifetime candidate; root production files are unchanged. No frontend Git publication is needed.

## Owner setup (no resources created by this handoff)

1. **Confirm $0 and quotas first.** Choose Free/Hobby explicitly everywhere; no upgrade, paid disk, paid worker, monitoring pinger or credit-card fallback. Use the separate Render workspace to isolate instance-hour usage. Confirm Cloudflare free request headroom and record provider IDs/actual names/free-quota confirmation in the private manifest. Stop if the plan cannot remain free.
2. **Create Atlas project/Free cluster** with the exact names above, in a region close to Render. Use only that project's Data Explorer to create `_experiment_owner` in database `phdq_f6_61b_dfc3be2a` and insert:

   ```json
   { "_id": "feature-6.1-b", "runId": "dfc3be2a-f5cc-4c2d-9bbe-0c668d7890dd" }
   ```

   Create user `f6_61b_rw_dfc3be2a`, expiring after the experiment, with readWrite **only** on this database; restrict it to this cluster where supported. No broader roles. Do not copy any existing credentials or data.

3. **Create the new Render Hobby workspace and Web Service.** Select the existing backend repository and branch `experiment/f6-61b-dfc3be2a`. Use Native Node, Free instance, root repository directory, Node `24.22.3`, build `npm ci --omit=dev --ignore-scripts --no-audit --no-fund`, start `node test/feasibility/hosted/server.cjs`, auto-deploy OFF. Do not import render.yaml or attach environment groups. Initial environment must include `F6_EXPERIMENT_ENABLED=false`; this starts only the process-ready listener, with no DB connection/work. Bind PORT is supplied by Render. Keep default platform TCP health checks and no external pinger. Use the temporary service's Connect → Outbound CIDRs for the **new Atlas project's** network allowlist; never `0.0.0.0/0`.
4. **Create a new Pages Direct Upload project** named `phdq-f6-61b-dfc3be2a`, with no Git integration/custom domain. Use the prepared ZIP/folder; advanced-mode `_worker.js` must be at the upload root. Set compatibility date `2026-12-02`, no added flags. Do not select the application Pages project. Do not add preview bindings; the worker also rejects any origin other than the configured temporary root hostname.
5. **Finish private values.** Open `config.private.json` locally. Set F6_ATLAS_HOST to the new SRV host `f6-experiment.<cluster-id>.mongodb.net`. Set F6_MONGODB_URI to the new user's connection string with the exact database path and `retryWrites=true&w=majority`; percent-encode the password. Example structure only:

   ```text
   mongodb+srv://f6_61b_rw_dfc3be2a:<encoded-password>@f6-experiment.<cluster-id>.mongodb.net/phdq_f6_61b_dfc3be2a?retryWrites=true&w=majority
   ```

   If the providers add name suffixes, update F6_PUBLIC_ORIGIN/F6_API_ORIGIN with their actual temporary HTTPS names, still beginning with this run's exact service/project prefix. Keep F6_RUN_ID and F6_DB_NAME unchanged. Regenerate the private export files with `node test/feasibility/hosted/private-settings.cjs` from the backend repository. Never share the file contents in chat.

6. **Configure only the temporary resources.** Use the table below. Atlas URI belongs only in Render. Use encrypted secrets for all four keys in Pages. Copy each existing fresh key from the private file; do not generate different values in each dashboard. No AUTH_, PHDQ_, Google, Resend, Turnstile or application session settings. Leave Render disabled and HOSTED_EXECUTION_APPROVED false at this handoff.
7. **Confirm setup is complete.** Supply only confirmation that the resources/settings are ready, free quotas are available and actual resource IDs are recorded privately. Do not send credentials. Activation, one authorized experimental deployment/measurement run and its limits follow that confirmation; no measurements are started by opening the static page.

| Resource                | Binding and exact source                                                                                                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render                  | `NODE_VERSION=24.22.3`, `F6_EXPERIMENT_ENABLED=false`, `F6_RUN_ID=dfc3be2a-f5cc-4c2d-9bbe-0c668d7890dd`, `F6_DB_NAME=phdq_f6_61b_dfc3be2a`                                                                      |
| Render private settings | F6_ATLAS_HOST, F6_MONGODB_URI, F6_PUBLIC_ORIGIN and all four keys from `render.private.env` after replacing placeholders                                                                                        |
| Pages plaintext         | `F6_RUN_ID=dfc3be2a-f5cc-4c2d-9bbe-0c668d7890dd`, `F6_PUBLIC_ORIGIN=https://phdq-f6-61b-dfc3be2a.pages.dev`, `F6_API_ORIGIN=https://phdq-f6-61b-api-dfc3be2a.onrender.com` (actual generated names if suffixed) |
| Pages encrypted secrets | F6_EDGE_KEY, F6_CLIENT_KEY_A, F6_CLIENT_KEY_B, F6_CONTROL_KEY from the private file                                                                                                                             |

## Controls, bounds and verification

The static page makes **zero** automatic API requests. Keys remain in memory; no cookies/localStorage/service worker. Buttons issue only explicit reads, stream starts or named controls: events (8), atlas (160 plus one aborted attempt), schedule-idle (live/obsolete jobs due +18 minutes), one cooldown, stop. Scenario IDs are durable and cannot be replayed after ambiguity/reload. Atlas command emission is bounded; post-commit signals and bounded audience polling recover missed signals. The control key cannot open audience streams. Stream modes are fixed: normal 95 seconds, idle 22 minutes, slow 45 seconds/8 MiB. Reader cancellation and fetch abort are separate controls.

Render persists authenticated request admission (200), conservative byte reservations (32 MiB), two leased stream slots, event reservations (1,000) and a non-renewing three-hour work deadline. Event allocations are reserved before the workload, avoiding a shared quota document inside every event transaction. A command-rate guard stops new work over 100 monitored commands in a five-second window. Transactions have a five-second timeout; uncertain failures stop the workload without command replay. Metrics remain readable under the remaining request budget after work stops. All transaction collections exist before use; no application schemas, migrations or backup formats change.

Edge request/stream/byte counters are **per isolate**, not globally authoritative. The runner/operator must count total owned Function invocations against 200; the durable Render request limit excludes anonymous readiness and requests rejected at the edge. Internet-originated Function invocations cannot be globally capped by this stateless package. Do not mistake that limitation for an account billing limit. Provider quotas must be monitored, and suspend/delete the temporary service by the three-hour ceiling: stopping work does not itself stop Render instance-hour accounting. No admin credential is embedded to automate infrastructure shutdown.

Focused local results: backend packaging/config/auth/owner-marker-before-DDL/native-stream/concurrent-control checks **8 PASS**; frontend Workers packaging/isolation/cursor/cooldown/redirect checks **1 PASS**. Live loopback store wiring **BLOCKED: MongoDB 127.0.0.1:27017 was stopped**; its initial invocation failed to connect, and no existing environment was started/changed. The explicit live-DB check is retained behind F6_TEST_LOCAL_DB=1; it is not claimed passed. Existing Phase A transactional evidence is reused, while actual Atlas adapter wiring/metrics remain hosted PENDING. Installed Workers test runtime remains `2026-07-30`; target `2026-12-02` hosted behavior is unverified. No long streams, sleep windows, application builds or prior suites were repeated.

Frontend `pack.cjs` prepares only the upload; `packaging.test.cjs` uses local Miniflare with a synthetic outbound service. Backend `runner.cjs <private-config-path> ready|metrics|slow` refuses execution while HOSTED_EXECUTION_APPROVED is false. `slow` uses a genuinely paused Node HTTPS reader; other commands are single reads without retries. The UI's reconnect demonstration has at most three attempts and honors Retry-After, with no automatic mutation retry. Do not run these commands until setup confirmation. Sanitized results belong in the private run directory; no HARs or raw headers.

Cleanup follows the approved plan and recorded resource IDs; it affects only this run's temporary resources, never production, local DBs, volumes or prior recovery artifacts. **Help & Guide impact:** none; no application feature is introduced, and this operational guide is the documentation update.
