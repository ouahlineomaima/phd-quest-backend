# Feature 9.2 — Gamified adventure map and checkpoint corrections

Owner accepted Phase 9.2 and its visual refinements as part of Feature 9.
This phase record describes the pre-9.3 scope; see PHASE-9.3.md and RELEASE.md for
the final accepted release. No Phase 9.4 application-wide cleanup is included.

## Architecture and compatibility

The progression route uses a responsive Camp/year island layout with semantic
level markers, decorative SVG trails and static sky. Management retains its own
route/editors and now previews the same real artwork. Stable year style IDs and
deterministic defaults from 9.1 are unchanged. No map state, display coordinates
or deadline data is persisted. Array order remains authoritative and marker
display numbers/identities come from the existing response. Empty years render
without artificial levels. DOM order follows progression even when visual rows
snake. Long titles and high level counts grow the layout, with painted foreground
terraces for extra rows and no stretched architecture.

Art assets are local alpha-preserving WebP files at 640/1280 widths, generated
through the built-in image tool from the approved visual direction. Five reusable
painted islands cover Camp, Watchtower, Observatory, Temple and Fortress. SVG
connectors/background and native HTML controls remain code-native. See sibling
frontend `docs/feature-9/ARTWORK.md` for prompts and fingerprints.

## D6–D10

- D6: Add checkpoint is at the upper right before validated progress.
- D7: Existing `checkpointInside` combines evidence with validation, rejects locked
  levels and can touch validation timestamps/revalidation state. New non-destructive
  `save-evidence {levelId, checkpointIdentity, evidence}` uses the same revision,
  ownership, transaction and `ROADMAP_UPDATE` permission as checkpoint editing.
  Evidence is the existing string, max 2000 characters, trimmed; `""` clears it.
  Current, locked and completed V2 levels support notes. Only the note (and ordinary
  record update timestamp) changes; status, first/last validation, completion,
  revalidation, links and reward semantics remain untouched. Legacy mixed endpoint
  behavior stays backward-compatible; flexible management still requires V2.
- D8: The header retains validation status; a bottom timestamp appears only when
  a validation date exists. No repeated Not validated label.
- D9: Confirmed existing rule, unchanged: current and historically completed levels
  permit checkpoint validation/invalidation. Locked levels reject it. Linked goals
  are optional; zero goals, unfinished goals and validated goals do not change
  eligibility. No linked-progress or evidence-content threshold is checked. Level
  completion still separately requires at least one required checkpoint and every
  required checkpoint validated. Historical required invalidation sets sticky
  Needs revalidation and does not rewind later progress.
- D10: Validate/Undo opens the existing compact confirmation with checkpoint name
  and explicit action. No mutation on opening/cancellation. The opened revision,
  checkpoint identity, intended toggle and evidence draft are captured. Eligibility
  is rechecked, in-flight submissions are blocked, stale/uncertain failures stay
  contextual and cannot automatically retry. Historical required invalidation
  explicitly warns of revalidation. Completion/revalidation retain the 9.1 pattern.

No roadmap collection, index, schema, backup format or migration is added. Existing note
strings already round-trip in backups. Deploy backend before this frontend because
older backends reject `save-evidence`; a frontend rollback can retain the new
backend. The rolling email policy, SSE and Web Push settings are untouched.

## Verification and limitations

Targeted verification completed:

- Backend evidence/eligibility integration: four passing test results (parent and
  three scenario groups), covering note add/edit/clear, current/locked eligibility
  with all linked-goal states, historical validation preservation, stale writes,
  ownership, input limits and backup validation.
- Frontend layout: two passing tests covering responsive counts up to 200 research
  levels, empty years, long titles, stable order, bounded coordinates and marker
  states.
- Browser: checkpoint evidence persistence, modal opening/cancellation without a
  mutation, one submission on double activation and toolbar ordering passed.
  The initial run then stopped on a picker test timing assumption. After correcting
  the test's wait/capture setup, the visual follow-up passed both themes, mobile,
  reduced motion, actual-art pickers, repeated styles, empty years, long titles,
  additional terrain tiers and marker variants. Previously passed mutation checks
  were reused rather than repeated. No browser errors or external requests occurred
  in the final visual pass.
- Backend build and authentication declaration generation passed. Frontend
  production build passed. Scoped lint, formatting and diff whitespace checks
  passed; prior 9.1 evidence is reused.

Evidence and screenshots are preserved in ignored `.artifacts/feature-9-2/`.
Full-map captures expand the test scroll container only for capture; ordinary
mobile scrolling to the last marker was checked separately. Deadline variants use
presentation fixtures, not persisted dates. Only disposable owned synthetic
databases were used. The preserved manual runtime was resumed with the updated
backend at `http://127.0.0.1:4312`; its existing research database was not reseeded.

Deadline markers are presentation only, defaulting to no deadline. They do not
imply real dates or enabled reminders. Very large years use connected painted
terraces under one year landmark; this intentionally trades a single oversized
canvas for readable controls. Bespoke generated art follows the reference family,
not a pixel-for-pixel extraction of the board.

Help & Guide impact: map navigation/statuses, separate evidence saving and exact
checkpoint eligibility/confirmation instructions are updated. Design System
documents artwork reuse, dynamic layout, markers and checkpoint actions.

## Owner acceptance

1. Inspect the full map in dark/light and mobile; open levels by pointer/keyboard.
2. Check all four styles in year editing; reload to confirm the chosen art.
3. Confirm empty years/long titles and varied level counts stay readable.
4. Add/edit/clear a locked-level note, reload, and confirm validation is unchanged.
5. Open/cancel checkpoint validation; confirm once and check status/history.
6. In management, verify Add checkpoint is above progress and status is not repeated.

## Final approved visual refinements

The frontend now uses painted light/dark landscapes with multiple mountain ranges,
clouds and atmospheric depth. A reusable decorative SVG sign carries live year/title
text beside each landmark. Style-specific vertical/horizontal anchors keep buildings
visible; long titles grow upwards with reserved space. Local summit artwork adds a
permanent grounded PhD Defense destination after the final year, with a golden flag
and HTML text on its painted wooden sign. Its path is layered behind the summit.
The destination is not persisted, editable, reorderable or associated with any
level, checkpoint, XP, completion state or reminder. Finishing all research levels
does not change it. Marker tooltips use concise Level/title/status wording.

No backend application, API, database or backup changes are needed for this pass.
Previous checkpoint, management, authorization and progression evidence remains
valid. Help & Guide, Design System and frontend artwork/prompts/manifests are updated.
New evidence is isolated in `.artifacts/feature-9-2/refinements/`; previous captures
remain intact. Visual review corrected sign-frame growth for long titles and moved
the summit trail behind its artwork. Targeted frontend layout tests cover permanent
destination behavior, ordering/count changes, completed journeys and banner bounds.
Owner visual acceptance remains pending; no publication or deployment performed.

Final refinement verification: all three frontend layout tests passed, including
empty/reordered journeys and an unchanged summit when every level is completed.
The isolated visual browser pass passed concise keyboard tooltips, theme-specific
landscapes, mobile/desktop layouts, all styles, empty years, long titles, extra
terrain tiers, non-interactive summit placement and banner/marker separation.
No validation requests, external requests or browser errors occurred. Scoped ESLint,
Prettier and the final frontend production build passed. All 15 local artwork/sign
fingerprints match their manifests. Only affected checks were rerun after visual
corrections; unaffected backend and mutation evidence was reused. Capture-only
scroll expansion waits for ResizeObserver before screenshots to avoid a transient
capture-width mismatch. The existing port-4312 acceptance runtime/data is preserved.

### Remaining visual acceptance pass

Frontend-only corrections replace backed/glowing rectangular trails with single,
subtle dashed cubic curves. The final connector joins the mountain's lower-left
climbing trail, approaching around its base for reversed desktop rows. New Defense
artwork emphasizes a large graduation cap over simpler icy, snow-covered peaks;
the flag is secondary. One alternative per background theme was generated and
selected for quieter fantasy-game ridges/clouds, including daylight sunlight.
Previous artwork and fingerprints remain preserved; islands/banners/markers and
all permanent destination semantics are unchanged. No API/schema/backup changes.

Affected layout tests (3), scoped frontend lint/format and production build passed.
Isolated browser layout/capture coverage includes both themes, desktop/mobile,
long titles, empty years, variable counts and one curved stroke per connection,
with no validation requests, external requests or page errors. Existing business
and persistence evidence is reused. Evidence: `.artifacts/feature-9-2/final-acceptance/`.
Help & Guide impact assessed: current instructions remain accurate because no
workflow changed. Frontend artwork prompts/manifests, Design System and phase
notes updated. Local uncommitted work only; final owner visual acceptance pending.

### Appearance preference and final serpentine refinement

Fantasy night is darkened with CSS to deep navy/indigo. One targeted built-in
image edit replaced the Defense cloud fringe with a firm snowy/rocky base while
preserving peaks/cap/flag; old assets and backgrounds remain unchanged. Desktop
rows mirror level marker coordinates as well as island placement. This changes
no level arrays, IDs, numbering, DOM/keyboard order or progression. Mobile remains
top-to-bottom. Side-aware connections avoid returning across reversed rows;
destination artwork and painted-trail anchors mirror while live text stays readable.

Manage roadmap has a compact Map appearance select: Fantasy Game defaults to the
simplified theme-specific backgrounds and grounded snowy summit; Anime Adventure
reuses the original detailed backgrounds and original summit. Both share one map
component/layout and the same islands, banners, markers and interactions.

Persistence reuses `notification_preferences`, scoped by authenticated user and
trusted personal workspace. Optional `mapAppearance` and `mapAppearanceVersion`
fields introduce no collection/index. The independent appearance version preserves
notification optimistic edits and initial browser-timezone setup. An appearance-only
record can retain notification `version: 0`; the existing strict validator now
accepts that default and the two allowlisted optional fields. Full notification
saves and resets preserve appearance, and appearance saves enqueue no deliveries
or reminder recalculations.

- GET `/api/notifications/preferences/map-appearance`: `{appearance, version}`;
  missing legacy values return `{"appearance":"fantasy-game","version":0}` without writes.
- POST same route: `{appearance:"fantasy-game"|"anime-adventure", version:number}`;
  guarded transaction returns the saved appearance and incremented appearance version.
- Authentication, session CSRF, ownership and workspace fences reuse existing guards.
  Invalid/extra input: 400; unauthenticated: 401; stale version: 409. No blind retries.

Deploy backend first. Existing startup initialization applies the additive strict
validator with its usual `collMod` privilege; no backfill or destructive migration.
No new environment variables or roadmap/import/research-backup format changes.
Appearance belongs to user preferences, not roadmap templates/research-only backups.
Older backends cannot serve the new endpoint and may reject/drop the new preference
fields on writes; retain the compatible backend or prefer a forward fix.

Verification: four targeted layout tests passed, covering row directions, stable
logical ordering, empty/incomplete rows, tier counts, connector endpoints and both
appearance layouts. One isolated API integration passed default/no-write reads,
authentication, account isolation, stale/invalid/extra-field rejection, concurrent
saves (one winner), notification save/reset preservation and zero delivery/reminder
effects. Browser verification passed all four appearance/theme combinations and
reload persistence. Existing research/checkpoint acceptance evidence is reused.
Backend build/declarations, frontend build and scoped quality checks passed after
correcting the preference validator and a TypeScript union narrowing issue.

Help & Guide, Design System and frontend artwork/phase notes are updated. Evidence
and four-theme/mobile captures: `.artifacts/feature-9-2/appearance-acceptance/`.
The preserved synthetic runtime remains at port 4312 with its existing database;
only its process was resumed to load the new API. No production access/publication.
