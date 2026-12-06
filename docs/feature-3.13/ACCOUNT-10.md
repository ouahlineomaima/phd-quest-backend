# Review 10 — focused account name updates

Two session-authenticated, exact-origin/CSRF-protected commands extend the existing Auth controller:

- `POST /api/auth/profile`: `{displayName, expectedDisplayName}`. Trimmed, nonblank display name, 1–100 characters; targets only the current identity.
- `POST /api/auth/workspace`: `{name, expectedName}`. Trimmed, nonblank name, 1–110 characters; targets only the current personal workspace. The schema minimum is relaxed from the generated default's 11-character minimum to one; no existing records are rewritten.

Both use the existing authentication transaction and session/user fences, rejecting revoked or changed credentials. Workspace updates additionally resolve current ownership/membership and fence authorization inside the same transaction. No caller-selected identity/workspace IDs, credential fields, role or membership updates are accepted. Expected-original-value matching prevents stale concurrent name overwrites; conflicts return 409 without a partial update. Names are display metadata, not new sign-in identifiers. Password changes/deletion remain deferred.

Initialization status/contracts and session revocation semantics are unchanged. The frontend rechecks initialization eligibility on direct setup entry and keeps restoration in Settings. Existing backup/restore operations remain research-scoped.

`test/auth/account-review.test.cjs` passes four subtests plus their parent using ownership-reserved synthetic databases: persistence/credential preservation; validation/origin/isolation/concurrency; initialized/empty/restored eligibility; recent-authentication/session ownership/revocation. No personal/production databases, accounts or recovery artifacts are modified.

**Help & Guide impact: updated** in the canonical frontend account/setup/recovery topics and planning instructions. Both AGENTS.md files require same-cycle guide assessment and reporting for future work. Local UX demo only; no push/deployment.
