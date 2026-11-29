# Initialization and runtime contract

## Supported runtime

The isolated authenticated API remains `http://localhost:3100/api`, using `phd_quest_auth_dev`. Only verified ACTIVE users with matching active OWNER membership in their PERSONAL workspace may access research. Shared types, other roles, unsupported memberships and client ownership selectors confer no access. Accounts/sessions remain user-scoped. Real `phd_quest` data remains exclusively in the unchanged original application; no owner is designated or inferred.

All research roots require workspace ownership; personal activity requires user **and** workspace ownership. Parent-owned embedded identities, scope-first joins, immutable reward receipts, manual validation, user-wide active timers, calendar rules and conservative checkpoint-generation policy remain as verified in Missions 1–2. No missing-owner fallback exists.

The runtime's 99 declared endpoints are audited against the Stage A inventory and the actual Express router. Eighty research routes require AuthGuard → WorkspaceGuard → WorkspacePermissionsGuard, explicit recognized permissions and trusted context. Seventeen auth routes retain their purpose-specific Stage B public pre-authentication or protected account/session policies. Current workspace retains its protected Stage C contract; minimal health is public. Framework HEAD handling inherits GET authorization; CORS handles OPTIONS. The two `/api/goals/migration/{preview,confirm}` operator routes are absent. Their pure/scoped services remain available internally for validated legacy conversion and synthetic regression only.

## Initialization API

| Request                                           | Permission / behavior                                                                                    |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `GET /api/research/initialization`                | `WORKSPACE_READ`; read-only snapshot                                                                     |
| `POST /api/research/initialization`, body `{}`    | `ROADMAP_UPDATE` AND `SKILL_INITIALIZE` AND `ACHIEVEMENT_EVALUATE`; session CSRF; one fenced transaction |
| `POST /api/research-skills/initialize`, body `{}` | Existing `SKILL_INITIALIZE`; explicit skill-only starter operation                                       |

The combined grants cover all three existing template domains without adding a broader OWNER capability. Achievement initialization only inserts missing locked definitions; it does not evaluate eligibility or overwrite unlocks/custom fields. No body may supply ownership, templates, progress or initialization metadata.

Status example before an explicit request:

```json
{ "state": "not_requested", "templateVersion": null, "initializedAt": null, "canInitialize": true }
```

| State           | Meaning                                                                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `not_requested` | No recorded full-journey initialization/restore intent. This does **not** assert that the workspace is empty or require onboarding.             |
| `initialized`   | An explicit conservative initialization transaction completed. Existing content may differ from defaults and is retained.                       |
| `restored`      | A full restore explicitly established destination content, including an intentionally empty journey. Full initialization is a preserving no-op. |

`templateVersion: 1` identifies the initialization policy, not a claim that custom/restored content matches a template. `initializedAt` is the recorded intent time; for `restored` it is restore time. `canInitialize` is a capability indicator, never permission to initialize automatically. Stage E must wait for a deliberate user action.

The existing `_application_control` record stores optional `journeyInitialization: {templateVersion,source,initializedAt}`. It is authorization/operational metadata and is excluded from portable research files. GET, login, workspace resolution and startup never create it. Successful repeated mutation requests can advance the existing workspace revision while preserving all research records and intent.

## Existing, imported and restored content

- A truly fresh explicit request adds the unchanged roadmap, starter skills and locked definitions with fresh scoped IDs and checkpoint generations. All historical progress starts empty.
- Existing roadmap components/customizations are retained. A recognized historical twelve-chapter map can explicitly gain Preparation Camp; completed work/evidence remains, and the next research chapter waits for manual camp completion. Arbitrary partial maps are preserved rather than guessed/repaired.
- Existing custom skill trees/initialization markers prevent starter reseeding. Achievements are insert-only for missing definitions, preserving existing unlock dates and customizations.
- Weekly/roadmap imports retain their existing formats, proofs and behavior. Import alone does not claim full default initialization. Explicit initialization fills missing components while preserving imported roadmap content.
- Full backup v1 restore atomically marks `restored`, retains typed identity remapping, pauses restored active timers and preserves receipt/history semantics. Empty restores stay empty after later full-initialization requests. Skill-only initialization remains a separate deliberate user operation. No new initialization field is required in old backups.

## Request and transaction boundary

Writes require exact configured Origin, JSON, `X-PhDQ-Auth: 1` and session CSRF; cross-site fetch metadata denies mutation. Auth JSON is bounded at 8192 bytes; research parsing permits the existing 20 MiB backup plus a 64 KiB envelope, with domain limits still enforced. CORS credentials are permitted only for configured exact origins, with GET/POST/PATCH/DELETE/OPTIONS and Content-Type/X-PhDQ-Auth/X-CSRF-Token/If-Match. Default persistent origin remains localhost:3100; the unchanged original frontend is not switched to this API.

Sensitive mutations revalidate session/account/credential epoch and active membership through existing transactional fences, then write domain state and workspace revision atomically. Stale contexts, stale/foreign/modified/replayed preview proofs and foreign references fail without partial content/revision changes. Root foreign and missing identifiers share safe domain errors. Timer logout/expiry never pauses research; discard remains an explicit versioned user command.

Physical research DDL requires the exact isolated development namespace with its valid `_auth_development` marker or an owned UUID test namespace with matching `_test_owner`. Production and real-database startup remain refused. Default research instances are created only by the protected command, never by persistence startup.
