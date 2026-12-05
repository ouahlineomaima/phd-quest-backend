# Feature 3.13 local UX/UI demonstration environment

This persistent, synthetic workspace supports screenshot-led UI review. It uses the canonical
repositories and unchanged research/authentication flows. It is not a copy of real research.

| Setting               | Value                                                                              |
| --------------------- | ---------------------------------------------------------------------------------- |
| Frontend              | `http://localhost:4200`                                                            |
| Backend               | `http://127.0.0.1:3000` (`/api/health`)                                            |
| Database              | `phd_quest_ux_demo` on the existing local `rs0` replica set                        |
| Database URI          | `mongodb://127.0.0.1:27017/phd_quest_ux_demo?replicaSet=rs0&directConnection=true` |
| Account               | `researcher@ux-demo.test` — Alex Morgan, synthetic researcher                      |
| Private configuration | `.artifacts/ux-demo/config.private.ejson` in the backend repository                |

## Start and reuse

Use Node 24 matching `.nvmrc`; existing dependencies and the local MongoDB replica set must
already be available. No installation, Docker reconfiguration or volume operation is needed.

In the backend repository, run once after checkout or relevant backend source changes:

```powershell
npm run build
npm run ux:setup
npm run ux:start
```

`ux:setup` creates fresh local encryption/rate keys, a random demo password, a dedicated
ownership marker and the fixture. If setup already completed, it preserves all edits without
reseeding. An incomplete setup fails closed; it never automatically resets or replaces data.
`ux:start` checks database ownership and port availability, starts only the demo backend in
the background and writes its PID/log inside the ignored directory. It refuses an occupied
port; it does not stop another application.

In the frontend repository, run `npm start` if port 4200 is not already serving the canonical
Angular application. Its existing loopback-only proxy routes `/api` to port 3000. No frontend
configuration change is required. Use **localhost**, not `127.0.0.1`, in the browser.

Open `http://localhost:4200/login`. Use the email above and the `password` value from the
private configuration file. Open that file locally; do not paste its keys or password into
issues, screenshots or chat. The synthetic account was registered and email-verified using
the normal authentication API, with its action email captured in memory. Login uses the
normal password hashing, session cookies, CSRF checks and workspace guards.

If Node 24 is not on PATH, the existing local tool can run each command directly:

```powershell
$demoNode = '.artifacts/tools/node24/node-v24.22.3-win-x64/node.exe'
& $demoNode scripts/ux-demo/cli.cjs start
& $demoNode scripts/ux-demo/cli.cjs verify
& $demoNode scripts/ux-demo/cli.cjs stop
```

Run these commands as your normal Windows user. The private directory permits that user
and SYSTEM only; sandboxed processes may require permission to access it.

## Stop

Run `npm run ux:stop` from the backend repository. It verifies the recorded process command
before stopping it and retains the database and configuration. In the frontend terminal,
press Ctrl+C. MongoDB may remain running. To run the backend in a visible terminal instead,
use `node scripts/ux-demo/cli.cjs serve` and stop it with Ctrl+C.

Do not use the ordinary backend `npm start` for this review environment: that existing
launcher intentionally remains pinned to the preserved development research database.

## Fixture coverage and consistency

The initial fixture includes three weeks/42 tasks with descriptions, estimates, optional
tasks and pending/completed states; weekly, monthly and research goals including partial,
100%-but-unvalidated, manually completed and archived goals; completed/current/locked
roadmap chapters with connected checkpoints; all six skill categories and 24 skills with
varying proficiency, linked activities, evidence and proficiency history; two synthetic
supervisors and scheduled/completed/cancelled meetings with linked actions; and eight
historical focus sessions, including a standalone session. No timer is left running.

Historical task completion commands generate XP, daily activity and achievement eligibility
through existing transactions. No progress percentages, XP balances or streak totals are
invented or directly stored by the fixture. At initial verification on 2026-12-03, the
ledger contained 315 XP, the current streak was three days and the longest was five days.
The achievement catalogue includes six unlocked and two locked entries.

Historical instants are supplied only to the setup process through the existing injectable
clock. The running backend uses real time. Streaks and today's activity therefore change
naturally; fixtures remain anchored to their setup dates. Edits, completions and timers in
the demo persist across restarts. No automatic reset or date shifting occurs.

## Isolation and verification

- Demo mode requires explicit `AUTH_UX_DEMO=1`, the exact local URI/database, port 3000,
  localhost:4200 origin and in-memory email. Research/Atlas targets and live providers are refused.
- The launcher constructs its own environment. It never loads `infra/.env.auth`, production
  variables, recovery keys or Google/Resend credentials. Fresh demo keys are independent.
- Normal local, test and production safeguards remain separate. The demo's session-read
  allowance is 1000 per existing rate window to support repeated screenshot navigation;
  credential/registration limits and all authentication/authorization checks remain active.
- All demo configuration, process logs and screenshots are Git-ignored under `.artifacts/ux-demo`.
  Do not commit or deploy them. Google OAuth and external email delivery are intentionally off.
- `npm run ux:verify` checks normal login, existing backup export/preview validation, ledger
  totals, representative goal/roadmap states, endpoint availability and absence of active timers.
  It creates/logs out only its own synthetic verification session; it does not restore a backup.
- `node --test test/auth/ux-demo.test.cjs test/auth/startup.test.cjs` checks changed configuration
  boundaries. `node test/ux-demo/browser.cjs` checks normal browser login and authenticated
  screen availability; screenshots/evidence stay ignored. These are environment checks,
  not a full accessibility or visual-regression acceptance suite.

The existing `phd_quest` and `phd_quest_auth_dev` databases are protected recovery sources.
Before/after BSON fingerprints of their nontransient collections are retained separately
under `.artifacts/ux-demo-preservation`. Sessions, action tokens and rate-limit TTL records
are excluded from that preservation comparison. Production and existing recovery artifacts
are neither accessed nor modified by the demo tooling.

## Flexible roadmap reuse — Review 05B.2

The existing demo now uses roadmap model V2, retaining its original 13 default chapters and research history. Start/stop/reuse instructions above are unchanged. Management edits persist between restarts; no automatic reseeding or migration runs. `node scripts/ux-demo/roadmap-upgrade.cjs` is an explicit, synthetic-only upgrade/recovery rehearsal and is a no-op once V2 is present. Encrypted recovery evidence and keys remain in the existing restricted, ignored demo directory. See [flexible roadmap verification and production preparation](FLEXIBLE-ROADMAP.md).
