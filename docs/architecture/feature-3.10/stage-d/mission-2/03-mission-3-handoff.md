# Mission 3 handoff

Mission 2 does not complete Stage D. Port 3100 remains auth/workspace-only. No real research owner is designated. Live Google and Resend verification remains pending and does not block local isolation verification. Stage E is **Authentication Frontend**; Stage F is **Migration & Security Validation**.

## Authorized initialization still required

Mission 3 must define and implement idempotent personal-workspace initialization with existing membership authorization, fences and transactions. Cover journey templates, Preparation Camp, locked achievement definitions and explicit skill starter templates. Do not seed on GET or read resolution. Do not repair missing ownership or infer a historical owner. Retain import/restore behavior for intentionally empty workspaces.

Re-enable and adapt the two explicitly retained deferred test bodies: skill starter initialization (`test/skills/skills.test.cjs`) and additive startup journey upgrade (`test/research/preparation-camp.check.cjs`). Their Mission 2 skips are not passing evidence. Remove obsolete calls to repository `onModuleInit` when implementing the authorized scoped replacement.

## Complete authenticated runtime composition

The research provider/model/controller composition currently exists in disposable authenticated tests. Do not import legacy `AppModule` into auth-dev as a shortcut. Build the complete authenticated research API explicitly, review module wiring and lifecycle readers/writers, then deliberately graduate persistent initialization/collection allowlists and DDL only within Mission 3's approved database boundary. Production remains refused until its later security and migration gates.

Review every public/protected route, method, permission, CSRF requirement, body limit, CORS method/header and error projection against the Stage A inventory and Stage C contract. Only OWNER/PERSONAL operation is supported. Reserved roles, shared workspaces and client ownership selectors must remain denied. Preserve the user-wide active timer constraint if additional workspace selection is introduced later.

## Regression and security gates

Run the full combined authenticated runtime regression, including old runner compositions not part of the focused Mission 2 command, HTTP workflows and browser checks. The new `npm run test:research-isolation:mission2` builds both backend entrypoints and runs the bounded owned-database auth/workspace/research suite. It requires an explicit local `AUTH_TEST_MONGODB_URI` seed named `phd_quest_auth_test`; harnesses create UUID databases with ownership proof. No real data is used.

Retain deterministic revocation races, import proof/session/revision binding, history-sensitive planning, complete typed graph remapping and repeated restore/import tests. Validate the eventual frontend auth lifecycle in Stage E, including timer continuation across logout without exposing previous-user state. Manual browser/accessibility checks and live external providers are not replaced by API tests.

Research v1 exports omit ownership and operational controls, and restores generate new root IDs/generations/session IDs. Do not promise stable root IDs across portable restore. Keep the approved conservative policy for old identity-less checkpoint links. Missing historical associations remain unresolved; do not guess their meaning. Historical task composites and reward receipt distinctions must remain intact.

## Later decisions remain later

Real ownership migration requires explicit D-01 account/workspace designation and an exact Stage F migration/index plan. No data adoption or production index migration was executed here. Deployment/provider domains, public-release retention policy and actual infrastructure provisioning retain their existing gates. Public multi-user release is not approved by these local tests.

Stop after Mission 2 for explicit acceptance. This handoff does not authorize Mission 3, Stage E, real-data migration, deployment, merge or push.
