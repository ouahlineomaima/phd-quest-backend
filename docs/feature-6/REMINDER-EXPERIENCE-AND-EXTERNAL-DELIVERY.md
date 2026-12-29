# Reminder experience and external delivery

> Current release supersession: Web Push is deferred and hidden. Its implementation/configuration notes below are retained solely for future activation, not current owner actions. The reset-time mismatch is corrected by the release changes in [RELEASE-READINESS.md](RELEASE-READINESS.md); use that document for current email acceptance and rollout.

Local, uncommitted work; SSE stays disabled. No live sends, production access, configuration change or deployment. Existing scheduling, eligibility and delivery evidence is reused.

## Changes and compatibility

Supported reminders use the shared queue with muted amber, category/icon, authoritative title/context and navigation. They retain expiry/dismissal and have no confetti. Celebrations preempt them. Four original synthesized reminder cues last roughly 0.7–0.9 seconds; no assets, services or dependencies. Shared SoundControls supplies matching 44px selector/Play–Stop controls, tooltips, accessible labels and purple volume sliders. Accepted celebration voices are unchanged.

Optional DTO/storage field `reminderSound: {enabled:boolean, style:'soft-bell'|'digital-pulse'|'warm-chime'|'attention', volume:integer 0..100}` defaults to enabled/soft-bell/50. It persists with revision checks and resets only with reminders. Omitted values preserve saved settings; sound changes do not alter schedule fingerprints/jobs. Claims include `reminderKind` and authoritative `reminderSoundAllowed`. Only new claimed in-app toasts play cues, respecting quiet hours, bounded deduplication and celebration priority; history/reload do not replay audio. Native Desktop/Push sound is platform-controlled.

Backend first for the optional fields/current operational validator. Preserve existing scoped collMod/recovery precautions; no research backfill, new collection or index. Research backup V1/V2 is unchanged and does not include operational preferences/history.

## Existing delivery review

Email uses existing normal-priority budgets, authentication reserves, durable counters, provider cooldowns, idempotency and ambiguous-send handling. Resend has a five-second deadline; ambiguous sends are not blindly retried. Push retains HTTPS endpoint allowlisting, minimal payloads, refused redirects, five-second sends, per-device acknowledgement, expiry/revocation checks and expired-endpoint cleanup.

Preserve all existing limits and [usage-offset procedures](../feature-4.2/RELEASE.md). Never clear/reseed durable quota controls, assume zero usage or increase allowances. **Boundary limitation:** current main accepts only UTC `AUTH_EMAIL_MONTH_START_DAY`, not the previously reported 20:34:22.041Z reset time. Exact provider alignment cannot be claimed. Current provider headroom and an owner-reviewed safe budget policy are prerequisites for real email acceptance; do not silently approximate the period.

## Secure configuration, after separate authorization

Use an existing approved non-production configuration bound to synthetic data and an owner-controlled real inbox. The current `auth-test` runner intentionally rejects live providers: do not change its mode or repoint its database. Owner must identify/approve the safe non-test target and a maximum of **one email and one push**. No new hosted project/experiment is necessary.

```dotenv
AUTH_EMAIL_PROVIDER=resend
AUTH_EMAIL_FROM=PhD Quest <notifications@send.phd-quest.com>
AUTH_RESEND_API_KEY=<protected key for the verified sending domain>
AUTH_RESEND_TEST_RECIPIENT=<single controlled inbox; required in auth-dev>
NOTIFICATIONS_PUSH_ENABLED=false
NOTIFICATIONS_VAPID_PUBLIC_KEY=<87-character unpadded base64url public key>
NOTIFICATIONS_VAPID_PRIVATE_KEY=<43-character private key from the same pair>
NOTIFICATIONS_VAPID_SUBJECT=mailto:support@phd-quest.com
```

Keep keys only in restricted ignored configuration/encrypted backend secrets; no frontend secret or new Pages binding. Generate a fresh independent standard VAPID pair with the installed library, only after authorization, writing directly into an existing restricted ignored directory:

```powershell
& .artifacts/tools/node24/node-v24.22.3-win-x64/node.exe --input-type=module -e "import * as push from 'web-push'; import fs from 'node:fs'; fs.writeFileSync(process.argv[1], JSON.stringify(push.generateVAPIDKeys()), {flag:'wx',mode:0o600});" .artifacts/feature-6-notifications/vapid.private.json
```

Preserve restricted Windows ACLs; `mode` alone is insufficient. Never reuse authentication/retired experiment keys. Backend validates the key pair and subject; authenticated preferences expose only the public key. Enable Push only after separate approval. Keep current HTTPS origins, REST proxy, cookie/CSRF/trust and session binding. Serve `/notification-worker.js` as JavaScript at application origin/root scope; it has no research cache/fetch handler. Browser needs a secure context, Service Worker/PushManager and notification/OS permission. Closed-tab delivery depends on the platform and cannot wake Render to generate reminders.

## Minimal real acceptance and stop conditions

1. Owner confirms target, verified synthetic account whose email matches the controlled test-recipient inbox, private keys, current Resend usage/period/headroom and existing security settings. Any deployment/configuration still needs separate approval; PAYG remains off.
2. Explicitly Connect the browser, grant permission, enable only the tested category's Email/Push channels and Save. Create one future synthetic reminder with appropriate quiet settings; leave unrelated accounts/channels untouched.
3. Allow normal worker cadence. Close the tab after enrollment for the supported closed-tab Push check. Confirm one matching email, one minimal Push alert and safe contextual navigation/sign-in. Record provider acknowledgement and observed delivery separately. Render Free sleep can delay dispatch; do not use keep-alive or generate repeated events.
4. Reopen, inspect history, disconnect Push and disable the tested external channels. Preserve receipts/counters. Stop on ambiguous delivery, quota/cooldown or identity mismatch; never force retry a possibly delivered event.

Real provider delivery/OS behavior remains unverified until authorized. Help & Guide, Design System and Privacy are updated for reminder presentation, audio, controls and stored preferences. Targeted results and the sole current runtime are recorded below after verification.

## Actual targeted verification

Backend declaration build PASS; frontend production build PASS (346.52 kB initial / 95.58 kB estimated transfer). Three frontend cases and one backend integration case PASS: reminder queue/context/deduplication; four cues, mute/quiet/preview stop and celebration priority; unchanged accepted celebration voices; API/storage persistence, strict bounds, independent reset, schedule-fingerprint preservation and quiet claim metadata. Scoped lint/format and whitespace checks PASS. No old full suites or live provider checks repeated.

Four browser checkpoints PASS across focused runs: permission Default/Granted/Denied and explicit activation in the initial run, then three remaining checkpoints in `acceptance-152a74f1` (shared keyboard Play/Stop, matching heights, four cues without history, volume/mute/save, independent reset and actual worker reminder presentation/navigation in dark desktop/light mobile). The initial overall failure is retained; a disabled-state assertion ran before Angular rendered, so only remaining checks were rerun with render-aware waits. Contextual reminder URLs are parsed as Router UrlTrees to preserve goal/meeting/competition query parameters. No live email/push sends.

Current acceptance remains http://127.0.0.1:4312, with the same protected guide at `.artifacts/feature-6-notifications/acceptance-6852bae0/ACCEPTANCE.private.md`. The updated backend resumes its saved protected environment and original isolated database: accounts, preferences and research fixtures are preserved. The prior runner is stopped; browser-only temporary runtime is closed. Recheck only reminder appearance/navigation, the four new cues and compact Play/Stop/volume controls. Previously accepted scheduling/readiness need no repetition. Real delivery and the provider-period limitation above remain owner gates. No commits, pushes or deployment.

Distinct reminder IDs remain separate even when their display titles match, retaining each contextual link; only identical semantic IDs are deduplicated. The targeted queue case covers this. The matching acceptance runtime was resumed successfully with its original database/configuration; application and backend health returned HTTP 200. No superseded runner remains active.

Current release status: Web Push is deferred and hidden. Its technical configuration above is future-only. Approved rolling 32-day email budgeting, conservative cutover and release activation are documented in [RELEASE-READINESS.md](RELEASE-READINESS.md), which supersedes prior active Push and unresolved-reset instructions.

Final release addendum: owner confirms the one-shot notification email was received. Calendar/provider reset synchronization is superseded by the approved rolling policy in [RELEASE-READINESS.md](RELEASE-READINESS.md). Automatic notification email is default-off until release activation; Push remains hidden/disabled and SSE suspended. Historical verification and provider instructions above are preserved as evidence, not current activation prerequisites.
