# Local multi-account acceptance

Feature 4 is closed locally: all 43 original checks,14 refinements and 22 final checks passed (user validated). Normal UX demo is now the running environment. The acceptance database and latest manual activity are retained; `use` reactivates it and `normal` switches back, without seed/reset. Dated fixture scores below describe preparation, not a guarantee that manually completed scenarios remain unfinished. See [FINAL-ACCEPTANCE.md](FINAL-ACCEPTANCE.md).

Use the existing canonical frontend on 4200 and backend on 3000. The dedicated database is **phd_quest_social_acceptance**, on the existing local rs0 replica set. It is independent of phd_quest_ux_demo, original research/auth databases and Atlas. Production configuration, secrets, recovery artifacts and MongoDB volumes are retained.

## Commands

From the backend repository, using Node 24:

```text
node scripts/social-acceptance/cli.cjs seed
node scripts/social-acceptance/cli.cjs use
node scripts/social-acceptance/cli.cjs verify
node scripts/social-acceptance/cli.cjs stop
node scripts/social-acceptance/cli.cjs normal
```

`seed` retains completed fixtures without duplicating accounts/records. `use` checks readiness/ownership/preservation, stops only the managed UX-demo backend, then starts the acceptance backend. `normal` stops only managed acceptance and restores the original managed UX-demo backend. Unknown processes occupying3000 are never killed. The existing frontend does not need another runtime or proxy configuration. Switching databases requires signing in again; no sessions/provider secrets are copied between environments.

Mailpit uses the **existing** opt-in Compose service:

```text
docker compose -f infra/docker-compose.auth.yml --profile mailpit up -d --no-deps mailpit
```

Only Mailpit is started, not auth-backend/MongoDB recreation. Inspect http://localhost:8025 and search `to:alex@social-acceptance.test` or another fixture recipient. SMTP is loopback1025, synthetic .test/.invalid recipients only. Existing captured emails are not cleared. No live provider credentials are loaded.

## Credentials and scenarios

Open the restricted, Git-ignored file:

```text
.artifacts/social-acceptance/ACCEPTANCE.private.md
```

It contains six synthetic account emails, their generated local-only password, current friend codes, scenario IDs/instructions and an ordered manual checklist. The private config/manifest are beside it; never commit these files or paste their credentials into public documentation.

Alex is primary; Sam/Maya are accepted friends, Lena has an incoming request, Noah an outgoing request, Rio is a verified non-friend with initialized zero activity. Domain-generated research covers prior-month, monthly and weekly history, unique completions, measured Focus, first goal validations, streak days, roadmap progression and ordinary achievements. Equal goal totals exercise shared ranks.

Twelve competition fixtures cover upcoming race/challenge, incoming/outgoing invitations, active race/challenge, completed race/challenge, shared winners, targetless expiry, cancellation and withdrawal. Alex's active task race starts at 2/3; the private guide identifies the remaining task for a legitimate manual victory. Active windows last seven days after the dated seed anchor. The guide is date-aware; refresh explicitly when fixtures age out.

The offline fixture builder uses normal domain services/APIs and an explicit synthetic clock. Accounts are normally registered/verified via local captured mail; their retained imported synthetic research history predates registration. Timers use persisted running anchors and ordinary stop commands. No scores, XP counters or competitive interval receipts are fabricated. Automatic worker ticks are disabled only inside this owned offline fixture process; explicit domain settlement establishes each scenario. Running acceptance uses the normal real clock and worker.

## Controlled reset and deadline tests

```text
node scripts/social-acceptance/cli.cjs stop
node scripts/social-acceptance/cli.cjs reset --confirm-owned-fixtures
node scripts/social-acceptance/cli.cjs seed
node scripts/social-acceptance/cli.cjs use
```

Reset refuses a running managed acceptance writer, wrong ownership/marker, unexpected collections/accounts/workspaces or a different database. Only this fixed owned namespace is cleared, retaining indexes/configuration/keys and existing recovery artifacts. An incomplete seed never silently replays over records; inspect it, then explicitly reset owned fixtures. Repeated seed is non-destructive. UX-demo research digest is checked before and after operations; an unexplained change stops the tooling rather than silently replacing its baseline.

For a fast deadline test, with acceptance stopped:

```text
node scripts/social-acceptance/cli.cjs deadline activeChallenge
node scripts/social-acceptance/cli.cjs use
```

Only an allowed named manifest scenario is reconciled using its persisted deadline and the existing domain service in an isolated process clock. It does not change the operating-system clock, production rules or any other database. Automatic worker bootstrap is disabled in that controlled process, so it cannot settle other fixture windows. Reset/reseed to repeat. Do not use controlled-clock fixtures as real research history or restore personal backups into this environment.

## Browser verification

The frontend `test/social/social.browser.cjs` checks ownership, copies only fixture account/workspace/research/social records to a freshly reserved disposable auth-test database, excludes all transient sessions/action tokens/rate limits and development markers, then routes browser API requests to the actual isolated backend. Independent synthetic logins create fresh sessions; no permanent user or copied session is impersonated. The disposable target is cleaned only through the existing test-owner helper. The manual acceptance source and UX-demo research remain unchanged.

Required seed environment for the existing test harness:

```text
AUTH_TEST_MONGODB_URI=mongodb://127.0.0.1:27017/phd_quest_auth_test?directConnection=true&replicaSet=rs0
```

Screenshots are private local artifacts in the frontend `.artifacts/feature-4/screenshots/`. SMTP capture is verified on the reusable acceptance seed; provider-failure/retry behavior reuses the accepted isolated mocked-delivery evidence. No live provider tests or production operations are part of acceptance.

# Final refinements (additive)

Keep the existing six-account environment and all manual acceptance activity. Do not reset it to prepare the refinements. With the managed acceptance backend stopped, `node scripts/social-acceptance/cli.cjs refine` adds isolated goal-race, tie and zero-score scenarios through normal domain operations and reserves an ignored private receipt first. It is idempotent once complete and refuses replay after interrupted preparation; inspect such a receipt rather than forcing a retry. Use `use` afterwards. Existing research in other local/production databases is untouched.

Open `.artifacts/social-acceptance/REFINEMENTS.private.md` for the new goal-validation victory test (two competitions from one action), polling/request/email cases and latest instructions. Existing credentials and friend codes stay in `ACCEPTANCE.private.md`. The original2/3 race may legitimately have been completed by the user; it is not reset. Mailpit keeps all existing messages and newly branded synthetic invitations.

After a completed preparation, `refine` checks the retained receipt and does not duplicate scenarios. For a deliberately new generation, stop acceptance and securely archive (do not overwrite/delete) `refinements.private.ejson` and `REFINEMENTS.private.md` before explicitly running `refine` again. Preserve the archived receipt and all old competition/research records. An interrupted preparing receipt requires inspection, not this regeneration procedure. Explicit full fixture reset also leaves old receipts intact; stale receipts are refused rather than silently reused.
