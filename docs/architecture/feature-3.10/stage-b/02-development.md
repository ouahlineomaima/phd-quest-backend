# Isolated local development

Historical Stage B instructions. Current daily application is authenticated localhost:4300; legacy writers remain stopped. Use [canonical setup](../../../../README.md) and [current infrastructure](../../../../infra/README.md), not the old simultaneous legacy startup or account-creation commands below.

Use `D:\PhD\phd-quest\phd-quest-auth-stage-b`, branch `feat/auth-stage-b`. Keep the ordinary backend/frontend checkouts and their containers running. Node 24.15+ is required; verification used 24.22.3. The existing Mongo replica set and Docker network `phd-quest_default` must already be available.

## Start and stop

From the auth worktree, create **only if absent** `infra/.env.auth` with independently generated secrets. This file is ignored by Git and Docker context:

```powershell
node -e "const fs=require('node:fs'),c=require('node:crypto');const f='infra/.env.auth';if(fs.existsSync(f))throw Error('Keep existing local secrets');fs.writeFileSync(f,'AUTH_ENCRYPTION_KEY='+c.randomBytes(32).toString('hex')+'\nAUTH_RATE_KEY='+c.randomBytes(32).toString('hex')+'\nAUTH_EMAIL_FROM=PhD Quest <accounts@phd-quest.test>\n');"
docker compose -f infra/docker-compose.auth.yml up -d --build
```

The API is `http://localhost:3100/api`; Mailpit UI is `http://localhost:8025`, SMTP port 1025. Host bindings are `127.0.0.1` only. The database is exactly `phd_quest_auth_dev` on the existing replica set, with its own `_auth_development` marker. It is retained for manual testing and never treated as a disposable database. The SMTP adapter accepts `.test`/`.invalid` recipients only and no relay is configured. Mailpit messages are ephemeral container storage.

Source is copied into the auth image: after edits rebuild/recreate only auth, without touching the research services:

```powershell
docker compose -f infra/docker-compose.auth.yml up -d --build auth-backend
docker compose -f infra/docker-compose.auth.yml stop auth-backend mailpit
```

Do not remove the research Mongo volume or run a research Compose teardown. No auth collections should ever be created in `phd_quest`. Startup refuses unrelated collections/nonempty unmarked dev databases rather than repairing or deleting them.

## Exercise the API without frontend pages

All accounts must be synthetic. Keep cookies in memory with a PowerShell web session:

```powershell
$base = 'http://localhost:3100/api/auth'
$headers = @{ Origin='http://localhost:3100'; 'X-PhDQ-Auth'='1' }
$flow = Invoke-RestMethod -Method Post -Uri "$base/flow" -Headers $headers -ContentType 'application/json' -Body '{}' -SessionVariable authBrowser
$headers['X-CSRF-Token'] = $flow.csrfToken
$registration = @{ email='manual-researcher@example.test'; displayName='Synthetic Researcher'; password='a synthetic research passphrase'; passwordConfirmation='a synthetic research passphrase' } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$base/register" -Headers $headers -WebSession $authBrowser -ContentType 'application/json' -Body $registration
```

Open Mailpit, read the verification email, and copy its fragment token. Submit it explicitly; opening the email URL does not verify anything:

```powershell
$confirmation = @{ token='TOKEN_FROM_MAILPIT' } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$base/email/verify" -Headers $headers -WebSession $authBrowser -ContentType 'application/json' -Body $confirmation
$credentials = @{ email='manual-researcher@example.test'; password='a synthetic research passphrase' } | ConvertTo-Json
$login = Invoke-RestMethod -Method Post -Uri "$base/login" -Headers $headers -WebSession $authBrowser -ContentType 'application/json' -Body $credentials
$headers['X-CSRF-Token'] = $login.csrfToken
Invoke-RestMethod -Uri "$base/me" -WebSession $authBrowser
```

For recovery, start `/flow` in a separate web session, POST `/password/forgot {email}`, then POST `/password/reset {token,password,passwordConfirmation}` using the Mailpit reset token. Old sessions must fail `/me`; login with the new password is required. If verification is opened from another browser, provide the password or return to the original browser; Google-only pending accounts should redo the Google flow in the confirming browser to obtain a fresh bound verification. This blocks pre-registered-password account hijacking. No emails are sent inside transactions; if delivery fails, the committed account remains and `/email/resend` recovers safely.

Automated actual-SMTP smoke (one synthetic dev account retained, final session logged out):

```powershell
npm ci
npm run build
npm run build:auth
$env:AUTH_MAILPIT_SMOKE='1'
node test/auth/mailpit-smoke.cjs
```

## Disposable tests and benchmark

```powershell
npm run test:auth:unit
$env:AUTH_TEST_MONGODB_URI='mongodb://127.0.0.1:27017/phd_quest_auth_test?directConnection=true'
npm run test:auth:integration
node test/auth/benchmark.cjs
npm run lint
npm run format:check
```

The seed name is an explicit opt-in, not a database used for tests. The harness generates a random `phd_quest_auth_test_<32 hex>` name, proves it empty, writes an ownership UUID before initializing auth, and rechecks the exact URI/marker before dropping that one database. Tests reject real database names, external API overrides and missing ownership. Controlled clocks avoid waiting for expiration. The mock OIDC issuer binds loopback, signs real RS256 tokens, serves JWKS, validates code/PKCE/redirect and closes after tests. No Google or external email requests occur in the automated suite.

## Optional real Google validation

Create/configure a user-controlled Google OAuth web client and test consent users. Register exactly `http://localhost:3100/api/auth/google/callback`. Add `AUTH_GOOGLE_CLIENT_ID`, `AUTH_GOOGLE_CLIENT_SECRET`, and that exact `AUTH_GOOGLE_REDIRECT_URI` to the ignored auth env file; recreate only auth-backend. Do not use a test issuer in dev. Only `openid email profile` are requested.

Obtain pre-auth flow cookies/CSRF, POST `/auth/google/start {}`, and navigate the **same browser** to `authorizationUrl` (use browser fetch from the configured loopback origin if necessary). Confirm callback JSON, cookie/session, repeated subject login, collision rejection, disabled-account denial and explicit recent-auth linking. Provider cancellation must consume the transaction. Test two accounts and ensure identities never transfer. Third-party-address verification additionally needs an authorized deliverable mail adapter in a later stage; local Mailpit deliberately does not send external email. Google is safely disabled without credentials. Real Google validation remains a required pre-release gate; Stage B does not create external accounts or fabricate credentials.
