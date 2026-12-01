# Canonical authenticated configuration proposal

## Preserved contract

| Setting          | Required local value / policy                                                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser          | `http://localhost:4300`; keep `localhost` for origin/cookie continuity                                                                                               |
| Backend          | Existing auth container, loopback `127.0.0.1:3100`; entrypoint `dist-auth/auth-main.js`                                                                              |
| Runtime          | `APP_RUNTIME_MODE=auth-dev`, `NODE_ENV=development`, `AUTH_PORT=3100`; production remains refused                                                                    |
| Database         | `AUTH_MONGODB_URI=mongodb://mongodb:27017/phd_quest_auth_dev?replicaSet=rs0` in Docker; host equivalent uses `127.0.0.1` and `directConnection=true`                 |
| Origins          | `AUTH_PUBLIC_ORIGIN=http://localhost:4300`, `AUTH_ALLOWED_ORIGINS=http://localhost:4300`                                                                             |
| Google callback  | `http://localhost:4300/api/auth/google/callback` for login and explicit linking; no second callback or provider-console change                                       |
| Frontend proxy   | Existing `proxy.auth.cjs` -> `http://127.0.0.1:3100`; preserve Origin, no legacy 3000 fallback                                                                       |
| MongoDB          | Existing `rs0`, network `phd-quest_default`, external volume `phd-quest_mongo_data`; no topology, marker or volume changes                                           |
| Provider secrets | Existing ignored `phd-quest-auth-stage-b/infra/.env.auth`; preserve encryption/rate keys, Google client/secret, Resend key/sender/recipient and restrictions exactly |

Read-only inspection confirms running settings validate, secrets/effective provider configuration match the ignored file, no test issuer is configured and the image has no host mounts. No canonical `infra/.env.auth` exists yet. No provider values are printed or copied in Phase 1.

## Proposed source/configuration edits after approval

1. Backend `package.json`: default build targets the existing auth TypeScript build; start/start:dev/start:prod select only authenticated startup. Add a small local launcher that reads the ignored file in memory, binds the explicit host contract above, validates before launch and refuses contradictory/legacy configuration. Keep `src/main.ts` legacy refusal. Do not read legacy `MONGODB_URI` as fallback or generate keys, create database markers, seed journeys or invoke migration.
2. Root backend Dockerfile: use the existing explicit-copy, non-root `infra/Dockerfile.auth` recipe for the default image entrypoint. This edits source only; do not rebuild/recreate the daily backend container merely to integrate Git.
3. `infra/docker-compose.yml`: retain the existing MongoDB service/project/network/volume definition; remove legacy backend/frontend service definitions from the default file. Retain their stopped containers; no `--remove-orphans`, teardown or profile enabling the legacy app. `infra/docker-compose.auth.yml` keeps its existing project/database/ports; make Mailpit opt-in rather than an automatic dependency for the currently selected Resend provider. Do not apply these files to running services as part of Git integration.
4. Frontend already defaults to 4300/auth proxy. Replace stale README/legacy proxy guidance and disable obsolete legacy startup configuration; align Docker-context exclusions with protected artifacts. Keep auth routes, scopes and provider flow unchanged.
5. Consolidate current READMEs, infra/local setup and verification pointers. Preserve historical architecture/migration/recovery evidence as dated records; add current entry links rather than presenting old commands as current instructions. Migration remains operator-only with signed consent and no startup hook.

## Secure local transfer and retirement

After approval, copy the existing backend worktree `infra/.env.auth` to canonical backend `infra/.env.auth` only if the destination is absent; otherwise compare privately and stop on disagreement. Restrict destination access to the operator/SYSTEM, verify byte equality in memory, and verify Git/Docker exclusion before use. Never overwrite, regenerate, rotate, echo or stage it. Do not copy local database files or private evidence into tracked locations. Existing container configuration is not updated by this copy.

Retain both authentication worktrees, their ignored dependencies/builds and private artifacts. Native 4300 still uses its worktree; its Node executable is under canonical backend `.artifacts/tools/node24/`. Backend runs a self-contained accepted image. Compose labels and path-bound recovery approvals still reference the auth worktree. Do not move/rewrite signed evidence to pretend old path bindings remain valid.

Eventual retirement requires a separate reviewed inventory, protected byte-verified copies of ignored configuration/recovery artifacts/keys in separate appropriate locations, path-dependency resolution, canonical runtime continuity and explicit removal approval. Leave `D:\PhD\recovery` untouched. No transfer, worktree removal, runtime restart or provider change was performed in Phase 1.
