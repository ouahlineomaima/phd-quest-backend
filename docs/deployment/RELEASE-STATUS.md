# Release acceptance — 2026-12-02

| Scope                                                                    | User-accepted status |
| ------------------------------------------------------------------------ | -------------------- |
| Feature 3.10 — identity, workspace isolation and canonical consolidation | Completed            |
| Feature 3.11 — premium landing page and onboarding                       | Completed            |
| Feature 3.12 — restricted-beta production preparation                    | Accepted             |

Proposed hosting names: Pages `phd-quest`, Render `phd-quest-api`, Atlas database `phd_quest_auth_production`. The committed Wrangler/Render settings match. Hostname availability is not claimed; no cloud resource has been provisioned.

The user authorizes fetching and checking both existing repositories, auditing outgoing history/private-artifact exclusions, pushing `main`, creating `production` at the accepted `main` HEAD and pushing it. Both local checkouts stay on `main`. Stop on conflicts, divergence or unexpected remote changes. No force-push, history rewrite, new repository/worktree, cloud deployment or data transfer is authorized.

Exact final local/remote branch hashes and synchronization outcomes are reported in delivery; this acceptance record does not predeclare a successful push. Deployment still requires the hosting/provider/secrets configuration and separate authorization described in [PRODUCTION.md](PRODUCTION.md). Preserve local databases, account/research history, provider configuration, MongoDB volume and recovery artifacts. The accepted local-only recovery and Docker/Mailpit exceptions remain unchanged.
