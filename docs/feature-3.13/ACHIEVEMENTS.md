# Review 08 — read-only achievement progress

`GET /api/achievements` adds optional `progress: {current, target, unit, percentage}` to locked definitions. Counts use existing eligibility evidence and gamification in one scoped snapshot transaction. They are bounded to each threshold; unknown definitions return null. No schema or backup changes.

Distinct task history includes zero-XP completions and counts a repeated composite source once. Streak progress uses the longest qualifying streak. Research milestones retain existing Preparation Camp and historical-validation exclusions. Stored unlocks and dates remain permanent even when current evidence decreases. Reads never evaluate or mutate records.

Existing guarded write transactions continue evaluating eligibility after planning, task completion/reopening, goal validation and roadmap validation/completion. No added rewards, evaluation endpoints or automatic mutations.

Verification: 3 focused checks passed across `test/research/achievements-progress.check.cjs` and `test/research/achievements.check.cjs`, using ownership-reserved synthetic databases. They cover all eight evidence mappings, real automatic eligibility, read-only backup equality, zero-XP tasks, recompletion, concurrent idempotency and preserved unlock dates/XP. Authenticated production build, configured lint and changed-file formatting passed. Personal/production databases and recovery material were untouched.

The frontend companion documents scoped synchronization, silent historical loads and queued unlock notices in its Review 08 report and Design System. Only the managed UX demo backend was restarted to expose the new read; local ports remain 4200/3000. No migration, push or deployment.
