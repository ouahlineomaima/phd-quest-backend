# Research roadmap import — current contract

Import is **replacement**, not the preserving V1 → V2 workspace migration. To keep saved
validation/history while enabling management, use the explicit
[roadmap upgrade](feature-3.13/UPGRADE.md). Keep a full workspace backup before intentionally
replacing a map.

## Planned-content files

The current [V2 example](contracts/roadmap.v2.example.json) defines `schemaVersion: 2`,
`roadmapId`, `title`, ordered `years` and `levels`. Years use file-local IDs/titles;
Preparation Camp has `phase: "preparation"` and `yearId: null`, followed by research levels
in declared year order with `phase: "research"` and their file-local yearId. Levels contain
title, description, objectives and checkpoints; no displayed level number or saved identity.

Limits are 20 years, 200 research levels plus Camp, 100 checkpoints per level and 500 KiB
per file. Empty years/setup levels are valid. A planned level cannot actually complete
without a required checkpoint and validation of all required checkpoints. Checkpoints use
file-local unique slugs, title, optional description and boolean `required`; the stored
domain field remains `mandatory`. Exact field limits/validation live in the existing
import validators and the platform-independent AI Agent Toolkit prompt.

Legacy [V1 files](contracts/roadmap.v1.example.json) retain the fixed three-year/twelve-level
contract; recognized twelve-level files gain default independent Preparation Camp. Both
formats contain planned content only. Unknown fields, saved progress, database/UUID
identities, timestamps, evidence, XP, relationship links and settings are rejected.

## Preview, confirmation and effects

1. On Roadmap, choose **Import roadmap**, select the file and inspect all normalized levels,
   counts, reset warnings and blockers. Preview is read-only.
2. Existing goals with related level contexts block replacement. Detach those contexts
   explicitly and preview again; immutable identities must never be silently retargeted
   using an old number or title.
3. Type `REPLACE ROADMAP` and confirm only when replacement is intended. The signed
   workspace/session/revision-bound preview and transaction-time checks remain required.

- `POST /api/roadmap/import/preview`: `{roadmap}`; returns normalized content, totals,
  blockers/reset warnings, digest and destination revision.
- `POST /api/roadmap/import/confirm`: `{roadmap, digest, revision, confirmation: "REPLACE ROADMAP"}`;
  atomically revalidates/replaces the map and writes its V2 state. Stale/duplicate submissions
  conflict. Inspect and preview again; never retry an uncertain mutation blindly.

Replacement creates fresh level/year/checkpoint identities, clears checkpoint goal links
and resets checkpoint validation/evidence/history and level completion. Preparation Camp
starts current; progression remains manual. The default dates do not advance it automatically.
Goals and their task links, weekly plans, XP, activity, historical achievements and Focus
history remain. Unresolved old-generation references are never guessed into the new map.
Import grants no XP or achievements. Historical awards remain historical.

Journey title/ID remain preview metadata; level content and year headings are persisted.
Current flexible workspaces export V2 research backups, whose updated reader validates
and remaps relationships together. See [backup compatibility](BACKUP.md) and
[flexible roadmap details](feature-3.13/FLEXIBLE-ROADMAP.md). The preserving migration and
full recovery rules must not be replaced by an import or an old-backend downgrade.

Focused import/restore/isolation coverage is retained in the owned
`test/research-isolation/flexible-roadmap.test.cjs`; use the explicit local auth-test seed
and existing harness. No real roadmap replacement belongs in automated verification.
