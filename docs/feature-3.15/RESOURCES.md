# Feature 3.15 — Resource Manager backend

**CLOSED LOCALLY — user functional acceptance recorded.** Backend integration and
the 21-check resource suite are accepted. Final selector/category feedback corrections
are frontend-only; existing backend contracts remain intact. A separate local backend
closure commit is authorized. Production deployment remains deferred.

Local backend implementation on main. Feature 3.14 and its navigation refinement are
accepted and closed: frontend `712f8d3`, backend `fa2777d`. Both trees were clean before
3.15 began. Separate local closure commits are now authorized by user acceptance.
Production, personal research and recovery artifacts are unchanged.

## Model and invariants

Three workspace-owned collections with stable Mongo ObjectId root IDs:

| Collection            | Fields beyond id and workspace ownership                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `resource_categories` | name, case-folded trimmed nameKey, optional immutable defaultKey, icon, color, sortOrder, archivedAt, createdAt, updatedAt, editVersion |
| `resources`           | categoryId, title, original url, normalizedUrl, provider, description, archivedAt, createdAt, updatedAt, editVersion                    |
| `resource_links`      | resourceId, targetType (`task`/`goal`), targetRef, createdAt                                                                            |

Public responses exclude ownership, Mongo internals and nameKey. IDs are lowercase
24-character hex strings. Dates are ISO instants, archive state is null or an instant;
editVersion is an opaque UUID. Task targets always use `weekId:taskId`; goals use root
IDs. Resources do not change completion, XP, streaks, achievements or goal progress.

The eight defaults are AI conversation, Scientific paper, Documentation, Research
notes, File or document, Video, Website and Other. Authenticated frontend entry automatically
calls the guarded initialization POST; explicit Journey setup also supports it. Initialization
is transactional and idempotent; when defaults are already available the POST performs
only a read and does not advance the workspace revision. GETs never
initialize data. Existing/renamed/archived defaults are recognized by defaultKey and
left intact. A custom category already using a default name supplies that option unchanged;
it is not renamed or converted into a protected default. Empty-workspace and restore
commands themselves do not seed categories; the next authenticated entry supplies missing defaults.

Category names are unique per workspace, including archived entries. There are at
most 200 categories including archived ones. Defaults can be renamed or archived,
never permanently deleted. Custom deletion checks all resources, including archived
ones. Reordering changes active category order only; ties use root ID. Resource
archive state is independent of category archive state. Creating or moving a
resource into an archived category requires restoration first.

URLs must be HTTP/S, at most 4096 characters, without embedded credentials, spaces
or control characters. Retain the trimmed original URL. WHATWG URL normalization
canonicalizes host/scheme/default port and standard URL syntax; preserve path case,
query ordering and values, fragments and trailing slashes. Do not remove tracking
parameters or guess equivalent content. Unique workspace+normalizedUrl covers
archived resources. Provider detection parses hostnames only; manual labels override
it. No network fetching, metadata scraping or storage is performed.

All writes use ResearchWriteService, live session/membership validation, workspace
revision fencing and transactions. Mutations of versioned records require quoted
`If-Match: "<editVersion>"`. Missing precondition is 428, invalid syntax 400, stale
record 409. Resource link inserts are idempotent and protected by a unique compound
index. Rescheduling moves their composite task reference in the same planning
transaction. Permitted task/plan deletion cleans only affected task links atomically.
Goal edits, validation and archiving preserve resource links. There is currently no
permanent goal-deletion API; no new goal-deletion behavior is introduced.

## HTTP API

All paths below have `/api` prefix. Existing session, origin, CSRF, workspace and
permission guards apply. GET needs RESOURCE_READ; writes need RESOURCE_MANAGE.
Personal owners receive explicit grants. Linking or reading a target also checks
PLAN_READ or GOAL_READ. There is no user-supplied workspace selector.

Pagination: `page=1&pageSize=5`, maximum pageSize 50, maximum page 100000. SQL-style
offset/limit is executed in MongoDB, never by slicing loaded collections. Return:

```json
{
  "items": [],
  "pagination": {
    "page": 1,
    "pageSize": 5,
    "total": 0,
    "totalPages": 0,
    "hasPrevious": false,
    "hasNext": false
  }
}
```

Categories additionally return the workspace `revision`. Dates are serialized ISO
strings. Standard GET/PATCH/DELETE responses are 200; POST responses are 201, except
the existing planning preview is 200. Validation is strict: unknown fields and null
values for optional inputs are rejected. Standard application errors remain in use
(400, 401, 403, 404, 409 and 428).

| Method/path                                           | Body/query and response                                                                                               |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| GET `/resource-categories`                            | pagination, status=`active` (default)/`archived`/`all`; items ordered sortOrder then id                               |
| POST `/resource-categories/initialize`                | empty body; `{items:Category[8]}`, including archived defaults                                                        |
| POST `/resource-categories`                           | `{name,icon,color}`; Category                                                                                         |
| PATCH `/resource-categories/:id`                      | same full fields, If-Match; Category                                                                                  |
| POST `/resource-categories/:id/archive` or `/restore` | empty body, If-Match; Category                                                                                        |
| POST `/resource-categories/reorder`                   | `{categoryIds,revision}`, every active ID exactly once; `{saved:true}`                                                |
| DELETE `/resource-categories/:id`                     | `{confirmation:"DELETE CATEGORY"}`, If-Match; `{deleted:true}`                                                        |
| GET `/resources`                                      | pagination, search, categoryId, provider, status as above, sort=`updated` (default)/`created`/`title`; Resource items |
| POST `/resources`                                     | creation fields below; `{resource:Resource,reused:boolean}`                                                           |
| GET `/resources/:id`                                  | Resource                                                                                                              |
| PATCH `/resources/:id`                                | `{categoryId,title,url,provider?,description?}`, If-Match; Resource                                                   |
| POST `/resources/:id/archive` or `/restore`           | empty body, If-Match; Resource                                                                                        |
| POST `/resources/:id/delete/preview`                  | read-only; `{id,editVersion,impact:{tasks,goals,total},revision,digest,confirmation:"DELETE RESOURCE"}`               |
| DELETE `/resources/:id`                               | `{confirmation:"DELETE RESOURCE",revision,digest}`, If-Match; `{deleted:true,removedLinks}`                           |
| GET `/resources/:id/links`                            | pagination; Link items, createdAt descending then id descending                                                       |
| POST `/resources/:id/links`                           | `{links:[Target],allowArchived?:boolean}` (1–100); `{items:Link[]}`                                                   |
| DELETE `/resources/:id/links/:linkId`                 | unlink only; `{unlinked:true}`                                                                                        |
| GET `/resources/targets/:targetType/:targetRef`       | URL-encode composite targetRef; pagination; Link items each with `resource:Resource`                                  |

Category: `{id,editVersion,name,defaultKey:string|null,icon,color,sortOrder,archivedAt,createdAt,updatedAt}`.
Resource: `{id,editVersion,categoryId,title,url,normalizedUrl,provider,description,archivedAt,createdAt,updatedAt}`.
GET list/detail additionally provide `linkCounts:{tasks,goals,total}`, aggregated in
one bounded batch per result page; these are read projections, not stored progress.
Link: `{id,resourceId,targetType,targetRef,createdAt}`. Target: `{targetType,targetRef}`.
GET `/resources/:id/links` also accepts optional `targetType=task|goal`, applied before
database pagination. Items include safe `target:{title,status,date}` (or null for an
unavailable target), obtained with bounded workspace-scoped batch queries. Reading
labels requires PLAN_READ/GOAL_READ for the selected types. Counts and labels require
no new indexes or schema changes.

GET `/resources/activities?resourceId=<id>&targetType=task|goal&search=...&page=1&pageSize=5`
provides safe `{targetType,targetRef,title,status,date,linked}` options. It checks the
resource owner and corresponding PLAN_READ/GOAL_READ permission, escapes literal search,
and paginates/counts in MongoDB (workspace match before task unwind, stable ordering,
facet count plus skip/limit). Existing-link flags use one bounded scoped lookup of
the page's exact target identities. No full collection is materialized. Max pageSize is 50.
Resource-side Save links reuses the existing transactional POST of up to 100 targets;
no new mutation contract is introduced. Category-in-use deletion now returns
RESOURCE_CATEGORY_IN_USE and directs users to reassign active and archived resources.
Resource import category-mismatch conflicts add safe resourceTitle, existingCategory
and importedCategory display fields; proof and projection semantics are unchanged.

Names are at most 160 characters; titles 240, provider 80, description 5000.
Icons: sparkles, book, file, notes, video, globe, link, folder. Colors: purple, cyan,
gold, green. Search matches escaped literal substrings in title, description, URL or
provider. Provider filtering is exact. Updated/created sorts are descending; title
ascending; each uses matching root-ID tie-breaking. No unbounded resource/link reads.
The target-to-resource query uses one bounded page and one batched resource lookup.

Creation body is `{categoryId,title,url,provider?,description?,links?:Target[],reuseExisting?,archivedResolution?}`.
Duplicate URL gives 409 RESOURCE_DUPLICATE with safe existing resourceId and archive
flag in `details:[{resourceId,archived}]`, matching the standard error envelope.
Explicit reuseExisting preserves existing metadata and adds requested links.
An archived match additionally requires archivedResolution=`reuse` or `restore`.
Creating and linking is atomic; dangling/cross-workspace targets abort all writes.
Unchanged optional provider/description fields are preserved on edits. An edited URL
does not silently overwrite a manual provider label. Resource deletion requires a
fresh impact-bound proof and unchanged revision; failures never remove partial links.

## Additive weekly import

Existing schemaVersion-1 weekly JSON is unchanged without resourceImport. Existing
task IDs remain lowercase local IDs; `R1`/`G1` in examples are document aliases, not
new persisted identity contracts. The optional extension is:

```json
{
  "resourceImport": {
    "resources": [
      {
        "id": "R1",
        "title": "Methodology discussion",
        "url": "https://chatgpt.com/c/example",
        "category": "AI conversation",
        "provider": "ChatGPT",
        "description": "Optional notes"
      }
    ],
    "links": {
      "tasks": [{ "taskId": "read-methods", "resourceIds": ["R1"] }],
      "goals": [{ "goalId": "objective:0", "resourceIds": ["R1"] }]
    }
  }
}
```

The root still requires the existing weekly fields (`objectives` is the legacy v1
transport for Weekly Goal titles). Limits remain 500 KiB/200 tasks/20 objectives;
resourceImport allows 100 resources, 200 task groups and 100 goal groups, each with
at most 100 distinct resource IDs. Duplicate temporary IDs or normalized URLs are
rejected. Empty/omitted links imports resources without associations. Resource IDs
are local to this document and never leak into persisted task/goal identities.

TaskId resolves to that imported week's task, or an explicit composite reference
to an existing task. Projected safe-merge identities take precedence; retired or
skipped tasks are never resurrected. GoalId accepts an existing workspace goal ID,
a verified objective source ID, or `objective:N` (zero-based imported objective)
through the existing objectiveGoalMappings. An unknown alias such as G1 requires
an explicit mapping to an existing goal; titles are never matched. Linking never
creates activities; existing import behavior may independently import tasks/goals.

Use existing POST `/weekly-plans/planning/preview` with kind=`import`, requestId UUID,
importedPlan and optional resourceResolutions:

```json
{
  "categories": [{ "category": "My bibliography", "action": "create" }],
  "archivedResources": [{ "resourceId": "R1", "action": "restore" }],
  "goals": [{ "sourceId": "G1", "goalId": "0123456789abcdef01234567" }]
}
```

Category actions: create (new custom category), map (requires existing categoryId),
restore, reuse (explicitly preserve the existing category/metadata). Resolutions must
refer to this document. An archived category requires restore/reuse; new resources
cannot be created in an archived category. Existing URL metadata always wins,
including category; differing incoming category requires explicit acknowledgment
via category resolution. Existing archived URLs require explicit reuse/restore.
Unknown categories appear in proposedCategories until explicitly created or mapped.
Create does not silently create default categories or override reserved identity.

Preview extends the existing response with resourceImport:
`{proposedCategories,categories:[{action,category}],resources:[{sourceId,action,resource}],links:[{resourceId,target,exists}],conflicts}`.
Issues also feed existing canConfirm/issue handling. Category proposals contain name
and nameKey. New-resource IDs are deterministic workspace+normalized-URL hashes;
new custom categories use workspace+normalized-name hashes. Preview versions are
not edit preconditions: use authoritative confirm responses. No preview writes.

Confirm remains `/weekly-plans/planning/confirm` with `{command,revision,digest}`.
The existing session-bound HMAC covers the entire nested command and resolutions;
workspace revision fences include resource edits. Projection is recalculated in
the same guarded transaction as plan, task, goal and resource writes. Imported links
are added with one idempotent bulk upsert; existing-pair preview is one bounded query.
Failure rolls back all sections. Repeated imports do not duplicate URLs or links;
omitted links remove nothing. Existing planning achievement evaluation is unchanged.

The older `/weekly-plans/import/preview` also returns resourceImport conflicts and
canImport=false when unresolved. Its new-week-only confirm cannot accept resolutions;
use the existing planning merge endpoints for explicit conflict resolution. Existing
safe-merge restrictions, workload checks and historical progress protections remain.

## Backup, upgrade and recovery

Optional backup data/count sections: resourceCategories, resources, resourceLinks.
SchemaVersion remains 1/2 as selected by the existing roadmap writer. Old backups
without sections restore empty resource collections, with no category backfill.
An explicit full-workspace replacement replaces resources too. New readers preserve
metadata, ordering/archive state and timestamps, reject malformed/unknown fields,
duplicate names/URLs/associations and dangling/cross-workspace references. Root
resource/category/link IDs and goal targets remap with destination ownership; task
calendar/composite identities retain their meaning. Edit versions regenerate.

Registered startup indexes cover category name/default uniqueness, category order,
URL uniqueness across archive states, updated/created/title/provider/category lists,
link uniqueness and both paginated directions. Search can scan workspace candidates
in MongoDB; no full-text system or external fetching is added. Startup creates empty
allowed collections/indexes, not research records. Resource collections are part of
the shared research inventory and guarded migration/recovery fingerprints; graph
inspection reuses strict resource validation. Existing private recovery artifacts
remain untouched. Old signed inventories/proofs must not be reused for a new run.

For a future approved production release, follow the cumulative [3.13 runbook](../feature-3.13/UPGRADE.md)
and [3.14 contract](../feature-3.14/ACTIVITY-API.md): protect verified backups and keys,
confirm identity/privileges/index readiness, deploy the compatible backend before
the future Resource UI, then perform lightweight authorization/read checks. Flexible
roadmap conversion remains an explicitly approved workspace action; embedded Focus
breaks require the new reader. 3.15 itself needs no backfill or research migration.

Do not roll back to an older backend/backup reader after resource writes: it cannot
preserve links on moves/deletes, may reject new collections and cannot restore the
extended backup. Never strip fields or delete collections to make downgrade succeed.
Prefer a forward fix; any true rollback requires separate approval, isolated restore
verification and explicit accounting for subsequent research. No production action,
transfer, restore or old authorization replay has been executed here.

## Frontend and Help & Guide handoff

The frontend implementation now lives in the canonical frontend repository; see its
`docs/feature-3.15/IMPLEMENTATION.md`. The following paragraph records the original
backend-only checkpoint, not the current combined implementation scope. The published
weekly-plan JSON Schema now matches the already implemented resourceImport validator.

Backend-only scope: no Resource UI, icons, sidebar, task/goal editors or in-app Help
have been changed. The frontend must add Resource navigation and forms, both-direction
paginated pickers, duplicate reuse/archive decisions, category management, deletion
impact confirmation, import resolution/proof handling and backup count presentation.
Keep resource linking separate from goal progress and completion actions. Reuse the
existing preview, notification, modal, field, dirty-state and pagination patterns.

**Help & Guide impact:** Resource workflows, AI Agent Toolkit weekly JSON extension,
temporary-ID/goal-mapping examples, URL/provider behavior, default initialization,
archive/delete distinctions and backup new-reader/downgrade limits require in-app
updates in the frontend implementation cycle. This backend document supplies that
contract; no unavailable UI is documented as currently shipped. Keep useful existing
weekly-plan prompts compatible without resourceImport.

## Verification

Focused owned-database checks are maintained in `test/resources/resources.test.cjs`.
They cover explicit initialization, lifecycle, URL/provider rules, concurrent reuse,
database pagination, auth/CSRF/isolation, link preservation and deletion, import
proofs/conflicts/idempotency/late transactional rollback, strict backups, actual
reference-remapping restore and old V1/V2 compatibility. Only synthetic owned test
databases are created/dropped. Results and local runtime status are reported after
the final build/lint/format checks; no broad historical suite or provider retest is
required for this backend cycle.

Backend-only checkpoint verification: **35 checks passed** across the resource suite (19),
legacy weekly import suite (8) and initialization suite (8). The initialization test
fixtures now use the accepted stable-ID roadmap commands and restored empty V2
topology contract; application behavior was not changed to satisfy stale assertions.
The authenticated backend build, changed-file lint and formatting checks passed.
The changed-file credential scan found no matches; the frontend remains clean and
Feature 3.15 stays unstaged/uncommitted.

The existing managed UX-demo backend was restarted without setup/reseeding and is
healthy on localhost:3000; anonymous resource/category reads return 401. The frontend
remains available on localhost:4200. A read-only before/after digest and collection
counts match for every synthetic research/control collection. Resource collections
remain empty until explicitly initialized or used. Personal/production databases,
provider configuration, recovery files and MongoDB volumes were not changed.

Manual acceptance refinement verification: the expanded focused resource suite passes
**21 checks**, including no-op initialization revision preservation, archived/custom
default-name preservation, paginated owned activity options, literal search and
cross-workspace rejection, and the published complete frontend JSON example's real
task/goal association persistence and repeat import. Original proofs, transactional
rollback and V1/V2 backup checks still pass. No real-data migration or production
operation is required. The frontend's authenticated-entry POST intentionally supplies
missing default categories in the isolated demonstration workspace; it never resets
existing categories or research history.
