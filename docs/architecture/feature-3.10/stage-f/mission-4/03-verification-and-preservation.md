# Verification and preservation plan

## Actual Phase 1 evidence

- Both canonical and authentication worktrees clean before review; ancestry and live remote tips inspected. No canonical branches changed. Current feature branch receives only these preparation documents.
- Limited Docker/process inspection: auth backend running/healthy, existing accepted image; native frontend 4300 listening; MongoDB healthy on loopback 27017; original backend/frontend and Mailpit stopped with restart policy `no`. Backend binds loopback 3100 and has no host mounts. No restart or recreation performed.
- Configuration validated read-only with booleans only: existing keys/providers match the running container, auth database/origins/ports retained, Resend single-recipient restriction present. No secret values disclosed.
- Tracked/outgoing blob security scan performed; the one already-published contact-address finding and scan limits are in [security review](00-security-review.md). No database query was needed; Mission 3's three-user/two-workspace preservation evidence is reused.
- **New application tests/builds/provider tests: 0.** Accepted evidence retained: Stage E 268 passing entries; Mission 2 61 passing entries; Mission 3 11 final gate tests plus the separately retained encryption test; all 15 Mission 3 manual checks user-validated. These are different stage scopes, not additive new coverage or newly executed results.

## After integration approval only

Run operations sequentially when resource-intensive. Review exact integrated commits/clean states and final ignored/trackable paths. Build affected backend auth/normal artifacts as required by the final script changes, then frontend. Use only focused launcher/configuration checks: authentic defaults, wrong database/origin refusal, missing secrets, no legacy fallback, no startup migration; synthetic inputs, no permanent writes. Counts/results stay PENDING until actually run. Do not repeat accepted Stage A-F corpora or live Google/Resend flows.

Check frontend and direct/proxied backend health and anonymous authorization refusal without copying sessions or impersonating users. User-controlled authenticated UI checks remain a later acceptance gate; a public health 200 is not database-readiness/isolation proof. Verify the continuing daily runtime without restarting it solely for these checks. Canonical files/builds and the retained live-runtime paths must be reported separately; canonical process handover remains outside this proposal.

Capture lightweight read-only preservation evidence immediately around any later approved runtime-affecting step. Record current counts/owner/control/catalog facts and inspect differences within that interval. Existing migration baseline (142 copied records, historical revision 3) is not a frozen live-database assertion: legitimate user research, login/logout/session activity and evidenced TTL expiry can explain changes. Do not label unexplained differences PASS, replace baselines to hide failures or restore old data. Preserve all accounts, the original database and later legitimate work.

Record local commits, actual targeted counts, manual checklist and final outgoing ranges; stop **READY FOR FINAL ACCEPTANCE AND PUSH APPROVAL**. Any required runtime interruption/configuration departure from the approved contract must be presented before execution.
