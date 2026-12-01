# Local authenticated infrastructure

The approved daily application is http://localhost:4300; authenticated API is loopback 3100. Existing MongoDB 8/rs0, network phd-quest_default and external volume phd-quest_mongo_data are retained. The original database is recoverable, and legacy backend/frontend writers remain stopped. No integration command starts, rebuilds, recreates or removes them.

## Configuration and validation

From the canonical backend checkout, these commands validate configuration only:

```powershell
docker compose -f infra/docker-compose.yml config --quiet
docker compose -f infra/docker-compose.auth.yml config --quiet
docker compose -f infra/docker-compose.auth.yml --profile mailpit config --quiet
npm run auth:local:check
```

Do not print rendered Compose configuration: it contains secrets. Default infra/docker-compose.yml now defines only the unchanged MongoDB service, its existing project name and external volume. Auth Compose retains project phd-quest-auth, backend/image/network/database/ports and reads ignored infra/.env.auth. Mailpit is opt-in through profile mailpit; Resend startup has no Mailpit dependency. No Compose configuration was applied to the daily runtime merely for integration.

## Lifecycle boundaries

Keep the existing healthy MongoDB and accepted authenticated backend running. For an explicitly intended cold start of the already-configured backend only, first inspect the existing container/configuration and use the existing container; do not apply up --build merely because repository source changed. Source build configuration is not proof that the live image was replaced.

The root backend Dockerfile and infra/Dockerfile.auth both build the authenticated entrypoint with explicit source copies and non-root execution. Persistent migration/provisioning is never a build, install or startup command. App startup still ensures authorized collection/index definitions in the marked auth database; production least-privilege provisioning remains Feature 3.12 work.

No compose down, --remove-orphans, database reset, volume removal, initialization replay or worktree removal is needed for repository integration. A future frontend handover off its active worktree requires separate brief-restart approval. Native frontend npm start remains on localhost:4300 and proxies /api to loopback 3100.

## Secrets, data and recovery

Canonical infra/.env.auth is ignored, restricted to operator/SYSTEM and copied byte-for-byte from the retained auth worktree. Preserve provider credentials, sender/single-recipient policy and distinct encryption/rate keys. Do not copy the example over it or rotate keys as setup. Do not put secrets in Docker arguments, rendered output, screenshots, Git or frontend configuration.

Host read-only database tools use mongodb://127.0.0.1:27017/phd_quest_auth_dev?replicaSet=rs0&directConnection=true. Never use the original phd_quest as an auth/test fallback. Do not write through Compass for verification. Local MongoDB is unauthenticated and loopback-only; public deployment requires a separately approved security configuration.

Keep original/recovery files and path-bound evidence in their existing worktrees. Local-only recovery is an explicit accepted exception; D:\PhD\recovery is unchanged and no off-host read-back is claimed. Historical Docker/Mailpit loss remains accepted without reconstruction. Later legitimate activity can invalidate migration compensation; do not restore old snapshots over it.

See [current setup](../README.md), [Mission 4](../docs/architecture/feature-3.10/stage-f/mission-4/02-canonical-configuration.md), [verification](../docs/VERIFICATION.md) and [recovery](../docs/architecture/feature-3.10/stage-f/mission-3/01-recovery-and-authorization-gate.md). infra/validation and earlier stage setup reports are historical evidence, not current startup instructions.
