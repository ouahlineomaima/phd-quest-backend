# Feature 6 production release record

Owner local/manual acceptance, the 12 final targeted budgeting/release cases, builds, scoped quality and the one received real email are accepted. The final three-channel label refinement passed its frontend build/lint/format. Production release and eventual optional-email activation are authorized; production acceptance is still pending.

## Publication scope

Publish accepted notification/reminder/celebration/Desktop/email implementation, shared UI, documentation and regressions. Retain the disabled realtime foundation and its evidence; SSE remains suspended indefinitely and direct SSE remains UNVERIFIED. Web Push stays hidden and disabled, with its dormant implementation retained. Standalone feasibility harnesses, private configurations, credentials, datasets, runtime files and measurement artifacts are excluded. Historical experiment branches and local evidence remain untouched.

Production ancestry was fetched and integrated by fast-forward only: production trees exactly matched the accepted main trees. Rollback reference **before this release**: backend production branch `03fceb1e6b1464d8b6c4325915fbaeceed1bd1d1`, frontend production branch `77da9be34bc857bbf917b13a4710267a09016d1d`. These are verified branch references; actual hosted revisions must be confirmed by the owner/deployment records before deployment.

## Deployment gate

Follow [exact configuration, cutover, recovery and smoke instructions](RELEASE-READINESS.md). Backend PR first; hold the frontend PR until compatible backend checks pass. Keep automatic notification email, migration approval, Push and realtime false and automatic cleanup disabled initially. Preserve actual limits, offsets, secrets and database identity. Exclude all old-version senders before setting migration approval true. The ordinary budget path must initialize conservatively before any provider send; never force a send to seed controls. Activate notification email only after the preceding safeguards, with security enforcement and saved opt-in intact.

Existing approved backup coverage is limited to the owner-operated research export; it does not preserve credentials, security controls/counters, receipts or the notification outbox. Historical migration artifacts are not current production backups. Full operational backup tooling remains deferred and must not be improvised from transfer tooling. Before backend deployment, record the best available fresh protected backup and its actual scope, and explicitly resolve/retain the operational recovery limitation. No production backup, database access or recovery integrity is claimed by this publication record.

## Current execution status

- Local functional/manual acceptance: complete; no repeated local campaign.
- Outgoing scope/secret review and main-to-production PR/CI: publication in progress; exact hashes/PR/check results are recorded by the release operator.
- Hosted deployment revisions, recovery precautions, rolling marker and automatic-email activation: not yet verified.
- Production smoke and final production closure: pending; no unnecessary real email or research mutation.

Frontend rollback may retain the compatible backend. After rolling initialization, do not downgrade an email-sending backend, remove controls, reseed offsets or restore selected operational records. Prefer a compatible forward fix. Render Free can delay scheduled delivery; quotas remain provider-dependent. Research-only recovery cannot reconstruct operational delivery/budget guarantees.

Help & Guide, Privacy and Design System are updated. Publication does not authorize another SSE experiment, Push activation, automatic deletion, additional real acceptance emails or unrelated changes.

## Publication CI correction

The first backend verify job passed build/lint and stopped at formatting in eleven historical Feature 6 Markdown reports. Only those reports were formatted and checked; recorded source fingerprints and measurement evidence remain preserved. The frontend verify job found five auth-interceptor fixtures lacking the new `PresentationContext` provider. Adding the real provider to the isolated test injector made all five failed cases pass, with test-file lint/format passing. Application source and security assertions are unchanged; no successful build or accepted campaign was repeated locally. Required GitHub CI must pass on the corrected heads before merge. Help & Guide impact: none from these documentation/test-only corrections.

Once formatting passed, backend CI exposed two unit-test files using `dist-auth` instead of the standard CI `dist` output. Their imports now use `dist`, matching the existing realtime/unit convention; integration files retain `dist-auth`. Preparing the previously absent normal local output was necessary to run just those failed unit files. This changes no application source or assertion and adds no build/suite requirement to CI.
