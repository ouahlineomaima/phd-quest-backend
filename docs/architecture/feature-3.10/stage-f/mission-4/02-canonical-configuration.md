# Canonical authenticated configuration - integrated

> Current runtime and retirement details are superseded by the user-authorized [final consolidation](../../FINAL-CONSOLIDATION.md). Earlier snapshots/results below remain dated evidence.

Implemented after explicit Phases 2-3 approval: backend `82a03cd`, frontend `5f3ca54`. The approved source changes below are complete. Source/build verification is distinct from the retained daily runtime; no container rebuild/recreation, frontend handover or service restart occurred.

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

Phase 1 confirmed running settings validate, secrets/providers match the ignored file, no test issuer and no image host mounts. After approval, absent canonical `infra/.env.auth` was created with operator/SYSTEM-only permissions before writing secret bytes, then verified byte-identical to source. Source/running configuration remain unchanged. Actual `auth:local:check` passes without starting the application/database/providers or printing values.

## Implemented source/configuration changes

1. Backend `package.json`: default build targets the existing auth TypeScript build; start/start:dev/start:prod select only authenticated startup. Add a small local launcher that reads the ignored file in memory, binds the explicit host contract above, validates before launch and refuses contradictory/legacy configuration. Keep `src/main.ts` legacy refusal. Do not read legacy `MONGODB_URI` as fallback or generate keys, create database markers, seed journeys or invoke migration.
2. Root backend Dockerfile: use the existing explicit-copy, non-root `infra/Dockerfile.auth` recipe for the default image entrypoint. This edits source only; do not rebuild/recreate the daily backend container merely to integrate Git.
3. `infra/docker-compose.yml`: retain the existing MongoDB service/project/network/volume definition; remove legacy backend/frontend service definitions from the default file. Retain their stopped containers; no `--remove-orphans`, teardown or profile enabling the legacy app. `infra/docker-compose.auth.yml` keeps its existing project/database/ports; make Mailpit opt-in rather than an automatic dependency for the currently selected Resend provider. Do not apply these files to running services as part of Git integration.
4. Frontend already defaults to 4300/auth proxy. Replace stale README/legacy proxy guidance and disable obsolete legacy startup configuration; align Docker-context exclusions with protected artifacts. Keep auth routes, scopes and provider flow unchanged.
5. Consolidate current READMEs, infra/local setup and verification pointers. Preserve historical architecture/migration/recovery evidence as dated records; add current entry links rather than presenting old commands as current instructions. Migration remains operator-only with signed consent and no startup hook.

## Secure local transfer and retirement

The approved copy used the absent destination, disabled inherited permissions and allowed only operator/SYSTEM before writing secrets. Byte equality and Git/Docker exclusion passed. No existing file was overwritten, key regenerated/rotated, or provider value staged. The source was retained and existing container settings are not updated by this copy. Future copies must refuse overwrites/disagreement; never place private evidence/database files in tracked locations.

Retain both authentication worktrees, their ignored dependencies/builds and private artifacts. Native 4300 still uses its worktree; its Node executable is under canonical backend `.artifacts/tools/node24/`. Backend runs a self-contained accepted image. Compose labels and path-bound recovery approvals still reference the auth worktree. Do not move/rewrite signed evidence to pretend old path bindings remain valid.

Eventual retirement requires separate reviewed inventory, protected byte-verified copies, path-dependency resolution, canonical runtime continuity and explicit removal approval. `D:\PhD\recovery`/path-bound evidence remain untouched. Only the approved configuration copy occurred; no worktree removal, runtime restart or provider change. Three Compose configurations validate without apply; MongoDB service/project/volume match the approved original. Launcher is `scripts/start-auth.cjs`; frontend old proxy and Dockerfile are deleted, with authenticated host defaults retained.
