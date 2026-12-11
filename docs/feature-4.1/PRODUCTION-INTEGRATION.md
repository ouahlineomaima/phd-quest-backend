# Production-history integration and publication

The owner authorizes merging origin/production into main, resolving the known conflicts, committing and publishing main with PRs targeting production. PR merges, deployment, production configuration changes and database access remain prohibited.

## Reviewed inputs and resolution

- Validated backend release candidate: fe94c51bac96cfee3cddc6b46f04a5cc322fb3ff.
- Fetched production: f13bc71b1829e51edc0e7205b0cc5f1b7f563d31; its entire tree matches the approved Phase A hotfix e7afa9bd936c17d870e0d3d49892d5b457d235da. No unexpected production-only implementation exists.
- docs/feature-4.1/PHASE-A.md: compared the original production closure with main's later acceptance record. Retain main's implementation/history plus the updated 13/13 production acceptance and B1 provenance. The original is retained in the production parent; no history is rewritten.
- quality-scope.json: retain main's reviewed superset. Static path comparison confirms all 175 production TypeScript and 113 JavaScript files remain covered (candidate226/125); no format coverage is lost.

After resolving both conflicts, the entire working tree matched the validated candidate before documentation edits. Final application source, tests, scripts, dependency files, hosting/build configuration and quality scope must remain identical to that candidate. Only recovery-exception/publication documentation and repository guidelines change. B4/B5 evidence therefore remains valid; no builds or tests are repeated.

The merge records production as an ancestor of main and retains all accepted unreleased main commits. No force push, rebase or production reset is used. Publication safety review uses the existing outgoing-history scanner; final hashes and PR URLs are reported from Git/GitHub after publication.

## Recovery and operations

The owner reports a successful current production application research export and accepts its limited coverage temporarily. Full operational backup tooling is deferred; no full-account/social/control recovery, encryption, checksum, independent restore or off-host PASS is claimed. See [release closure](../feature-4/RELEASE-CLOSURE.md) for the precise exception, unchanged production rollback references, backend-first deployment and downgrade restrictions.

Help & Guide impact: application content and behavior are unchanged from B4/B5; only operator/release documentation changes. No in-app update or new verification campaign is needed. Feature 4.2 remains the immediate post-deployment priority.
