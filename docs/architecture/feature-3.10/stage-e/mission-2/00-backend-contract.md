# Stage E Mission 2 backend additions

The isolated authenticated application adds persistent empty-journey intent and safe response context metadata. The canonical legacy runtime, ownership model, permissions, templates, XP rules and portable v1 schema are unchanged. No new collection, index or dependency is required.

## Explicit empty intent

`POST /api/research/initialization/empty` accepts exactly `{}`. It uses the existing authentication, workspace, permissions, session CSRF, transactional write guard and authorization fences used by explicit default initialization. The current workspace's `_application_control.researchInitialization.source` may additionally be `empty`.

`GET /api/research/initialization` then returns `state: "empty"`, `canInitialize: true`, the existing template version and the intent timestamp in the existing `initializedAt` field. The timestamp records the choice; `empty` explicitly does not assert that templates were initialized. Reads do not create intent or infer it from record counts.

The command only records missing intent. Repeated or concurrent choices preserve existing data and intent, including `explicit` and `restore`. No defaults, deletions or resets occur. Like existing guarded no-op commands, a repeated choice can advance the workspace revision; it invalidates outstanding previews. A later explicit default command is allowed from `empty` and fills only missing components under the existing conservative initializer. A restored workspace remains `restored` and cannot be default-seeded by these commands. Backup contents remain portable research only; a restore explicitly records destination restore intent.

## Account methods

`GET /api/auth/me` retains `user` and adds `methods`, a sorted distinct array of the current user's persisted identity provider names (`password`, `google`). It exposes no identity subjects, issuer, hashes, provider tokens or credentials. Account operations continue to use the existing session, recent-authentication and explicit-linking endpoints; matching email never merges accounts.

## Response context

The isolated auth application's global interceptor reads the trusted request symbols populated by successful guards. It adds `X-PhDQ-User` and `X-PhDQ-Session` to authenticated responses and `X-PhDQ-Workspace` where workspace authorization resolved. Session metadata is the same non-bearer identifier already exposed by the authenticated session list. Unauthenticated requests expose none of these identifiers. Existing `Cache-Control: no-store` remains in effect.

These are response metadata, never client ownership selectors or authorization proofs. Spoofed incoming headers do not change their values or the selected workspace. No portable JSON fields or CORS origins are added. The same-origin frontend requires coherent metadata across bootstrap reads and discards private reads from another session/workspace before publication. Authorization, CSRF and transaction fences still enforce all mutations server-side.

## Focused verification

Node 24, existing replica set, owned UUID databases only. Auth build plus the following sequential set passes 74 entries: 67 individual cases and 7 parent groups, with zero failures, skips, cancellations or todos (67.317 seconds):

```text
node --test --test-concurrency=1 test/research-isolation/empty-intent.test.cjs test/research-isolation/initialization.test.cjs test/auth/unit.test.cjs test/auth/integration.test.cjs test/research-isolation/portability.test.cjs test/research-isolation/activity.test.cjs
```

The new ten-case empty-intent group covers actual concurrent MongoDB transactions, a second API instance/new session, existing custom records, later defaults, restore precedence, CSRF/unknown fields/anonymous calls, response metadata/spoof rejection, rollback and four revocation races. Retained suites cover actual mock OIDC and explicit linking/recent authentication, timer independence/discard/exactly-once rewards, signed portability proofs, root/checkpoint remapping and historical receipt preservation.

Live providers, production proxy/cookies and accessibility acceptance remain Mission 3. Real-data recovery/ownership/migration remains Stage F. No merge, push or deployment is authorized.
