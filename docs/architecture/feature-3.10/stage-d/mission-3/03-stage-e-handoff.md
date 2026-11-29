# Stage E handoff: Authentication Frontend

Stage D delivers the integrated isolated backend on port 3100. Stage E remains **Authentication Frontend** and requires explicit acceptance/authorization before work begins. Stage F remains **Migration & Security Validation**, including explicit D-01 real-owner designation and the exact approved migration/index plan. No real research has been adopted, and this branch is not a production/public deployment.

## Authentication and workspace bootstrap

Use the existing [Stage B API contract](../../stage-b/01-api.md), [security policy](../../stage-b/03-security.md) and [Stage C workspace contract](../../stage-c/01-authorization-contract.md). Registration/verification/recovery, password/Google login, explicit identity linking, recent reauthentication, session listing/revocation and logout retain those contracts. Matching Google email never merges accounts automatically. Live Google and Resend validation remains pending; real signed mock OIDC coverage is retained.

Bootstrap identity through `/api/auth/me`, then `/api/workspaces/current`, then the read-only initialization status. Only active PERSONAL OWNER membership is supported. Treat 401 as lost authentication and 403 as denied workspace/permission; do not provision/repair membership from a GET or client selector. Do not assume that the first registrant owns any historical research.

A legacy session predating personal-workspace activation may receive 403 until a successful explicit login provisions its eligible account under the existing Stage C policy. Do not repair that state from a read or confuse it with missing research initialization.

The full protected research API is available: planning/tasks, unified goals, roadmap/checkpoints/import, skills, supervisors/meetings/actions, focus, XP/streaks/achievements, dashboard/progress and backup. The actual runtime has 80 research endpoints plus 17 auth, workspace and minimal health routes. Internal/operator objective migration endpoints remain absent. Use the [initialization/runtime contract](01-initialization-and-runtime-contract.md) and existing DTOs for exact methods and fields.

## Explicit initialization UX

Read `GET /api/research/initialization`. `not_requested` does not imply empty data; imported/custom work may already exist. Never call initialization automatically on page load, login, account switch or GET. A deliberate choice can send `POST` to that path with `{}` and normal session-CSRF headers. Fresh instances receive Preparation Camp plus 12 research levels, six skill categories/24 skills and eight locked definitions, with no progress.

`initialized` records a preserving completed command. `restored` protects explicit restore intent, including empty workspaces; `canInitialize:false` prevents treating empty restored data as missing onboarding. Do not reset imports/customizations to templates. Skill-only starter initialization remains the existing separate explicit action. Initialization state is operational metadata, not part of portable v1 research files.

## Browser and state requirements

Use the HttpOnly opaque session cookie; never store bearer credentials in localStorage or expose them to JS. Secure cookies use `__Host-` names on configured HTTPS; local HTTP retains unprefixed names, Path=/ and SameSite=Lax. Send credentials according to the selected same-origin/proxy arrangement. All mutations require trusted exact Origin, JSON, `X-PhDQ-Auth: 1` and the current flow/session `X-CSRF-Token`. Bootstrap and action-token exceptions follow Stage B's explicit policies. Send quoted `If-Match` for versioned editors; PATCH/DELETE and that header are allowed by the backend's CORS policy.

The persistent backend currently trusts localhost:3100. Stage E must deliberately configure its chosen local frontend/proxy origin; do not assume localhost:4200 or 127.0.0.1 aliases are already trusted. Preserve exact-origin checks, trusted proxy refusal and CORS credentials. A backend status 403 is not a reason to replay writes or weaken browser protections. Preserve the sanitized `{statusCode,code,message,details,timestamp,path}` error envelope; show safe messages through the existing centralized toast service.

On logout, expired session, account/workspace transition, cross-tab auth changes and BFCache return, cancel/clear private stores, drafts, reference caches, preview proofs, pending callbacks, timer UI ownership and stale responses. Use account-generation checks so late A responses cannot populate B's UI. Never replay queued mutations automatically. Existing root providers and feature facades require review; this was not implemented or claimed as frontend verification in Stage D.

Timer state continues on the server across logout, authentication expiration, navigation and offline/browser absence. Clear the old user's UI without pausing/stopping their timer. After reauthentication fetch the authoritative current timer and recover its server elapsed interval; never resume another user's cached session. Independent users can run concurrently; one running/paused slot per user is enforced across workspaces. `POST /api/focus-sessions/:id/discard` is explicit, requires CSRF/version checks, preserves history and prevents later time application. No automatic task completion or reward is added.

Import/planning/restore `digest` is an opaque signed proof bound to operation, user, workspace, login session, payload and revision. Preserve it with the exact reviewed payload; edits, login changes, workspace changes or intervening mutations require a new preview. Do not calculate a client replacement digest. Portable v1 restore remaps roots/checkpoint generations/session IDs; refetch entities and discard pre-restore editor versions/selections. Identity-less checkpoint links remain unverified until deliberately relinked.

## Remaining gates

Stage E must verify the authenticated frontend workflows, account-switch/late-response/cross-tab behavior, accessibility and desktop/mobile layouts. Stage D's browser evidence covers the unchanged original app read-only and native browser API cookie/CSRF/CORS/timer behavior against disposable data, not an authenticated Angular UI.

Live providers, production domains/proxies/retention, operational recovery and public-release security acceptance remain later gates. Stage F requires explicit real-owner designation and a reviewed migration/recovery plan before any real data or indexes change. No migration, deployment, new persistent infrastructure, merge or push is authorized by this handoff. Stop after Mission 3 for Stage D acceptance.
