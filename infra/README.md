# Local authenticated infrastructure

The approved daily application is http://localhost:4200; authenticated API is loopback 3000. Both apps run natively from the original canonical repositories. Existing MongoDB 8/rs0, network phd-quest_default and external volume phd-quest_mongo_data are retained. The original database remains a protected recovery source. Obsolete app containers and temporary worktrees are retired after verified preservation; MongoDB/volumes are never removed.

## Configuration and validation

From the canonical backend checkout, these commands validate configuration only:

```powershell
docker compose -f infra/docker-compose.yml config --quiet
docker compose -f infra/docker-compose.auth.yml config --quiet
docker compose -f infra/docker-compose.auth.yml --profile mailpit config --quiet
npm run auth:local:check
```

Do not print rendered Compose configuration: it contains secrets. Default infra/docker-compose.yml now defines only the unchanged MongoDB service, its existing project name and external volume. Auth Compose retains project phd-quest-auth, backend/image/network/database/ports and reads ignored infra/.env.auth. Mailpit is opt-in through profile mailpit; Resend startup has no Mailpit dependency. Compose definitions match 3000/4200 for an optional Docker API; they are not started beside the active native API.

## Lifecycle boundaries

Keep the existing healthy MongoDB and canonical native applications running. For an explicitly intended cold start of the already-configured backend only, first inspect the existing container/configuration and use the existing container; do not apply up --build merely because repository source changed. Source build configuration is not proof that the live image was replaced.

The root backend Dockerfile and infra/Dockerfile.auth both build the authenticated entrypoint with explicit source copies and non-root execution. Persistent migration/provisioning is never a build, install or startup command. App startup still ensures authorized collection/index definitions in the marked auth database; production least-privilege provisioning remains Feature 3.12 work.

No compose down, --remove-orphans, database reset, volume removal, initialization replay or worktree removal is needed for repository integration. The user authorized and accepted consolidation to the canonical repositories; see the final consolidation report. Native frontend npm start remains on localhost:4200 and proxies /api to loopback 3000.

## Secrets, data and recovery

Canonical infra/.env.auth is ignored, restricted to operator/SYSTEM and preserved with unchanged secret/provider values; only port/origin/callback fields were updated. Preserve provider credentials, sender/single-recipient policy and distinct encryption/rate keys. Do not copy the example over it or rotate keys as setup. Do not put secrets in Docker arguments, rendered output, screenshots, Git or frontend configuration.

Host read-only database tools use mongodb://127.0.0.1:27017/phd_quest_auth_dev?replicaSet=rs0&directConnection=true. Never use the original phd_quest as an auth/test fallback. Do not write through Compass for verification. Local MongoDB is unauthenticated and loopback-only; public deployment requires a separately approved security configuration.

Keep original/recovery files and path-bound evidence in their protected canonical preservation location documented by final consolidation. Historical signed bytes are never rewritten. Local-only recovery is an explicit accepted exception; D:\PhD\recovery is unchanged and no off-host read-back is claimed. Historical Docker/Mailpit loss remains accepted without reconstruction. Later legitimate activity can invalidate migration compensation; do not restore old snapshots over it.

See [current setup](../README.md), [Mission 4](../docs/architecture/feature-3.10/stage-f/mission-4/02-canonical-configuration.md), [verification](../docs/VERIFICATION.md) and [recovery](../docs/architecture/feature-3.10/stage-f/mission-3/01-recovery-and-authorization-gate.md). infra/validation and earlier stage setup reports are historical evidence, not current startup instructions.
