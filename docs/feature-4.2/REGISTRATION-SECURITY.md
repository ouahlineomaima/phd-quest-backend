# Feature 4.2 — Registration Security & Abuse Protection

Deferred implementation; mandatory next feature immediately after Feature 4 deployment and before every other backlog feature. The owner temporarily accepts the exposure documented in ../feature-4/OPEN-BETA.md for the planned release. No protection is removed, and no production activation is authorized by that acceptance.

Scope to approve next: application-wide admission and transactional-email budgets, distributed signup/bot mitigation, quota exhaustion and rapid admission shutdown, verification delivery failure handling, monitoring/alerts, pending-account retention policy, and bounce/complaint operations. Evaluate the smallest compatible safeguards; no infrastructure or challenge provider is selected yet.

Emergency control: set AUTH_REGISTRATION_MODE=closed and unset AUTH_BETA_EMAILS; apply the environment change through the normal separately approved restart/redeployment. This blocks new password and Google identities, while existing-account authentication continues. It does not revoke existing sessions or disable password recovery, verification or social email. There is no instantaneous live configuration reload or universal email kill switch. Keep verified sender configuration and all keys unchanged.

Acceptance must cover both signup paths, mandatory verification, collisions, distributed abuse, provider exhaustion, account isolation and recovery without blind send retries. Do not replace existing limits with larger thresholds.
