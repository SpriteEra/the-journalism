# News status workflow: what changed and how to deploy

Copy the files over your project (same folder names). Delete `controller/schedulenews.controller.js`. `model/scheduleNews.model.js` can stay until the migration has run, then delete it too.

## The rules (all enforced on the server)

| | |
|---|---|
| Status | `DRAFT, PENDING_REVIEW, APPROVED, SCHEDULED, PUBLISHED, REJECTED, ARCHIVED` is the only truth. `draft / isPublished / need_approval / post_time` are derived from it by the model hook, so every other controller keeps working. |
| Archived | edit only (needs **`news.edit_archived`**) and publish again (needs `news.publish`). Never back to draft / review / schedule. |
| Published | can only be archived. It cannot go back to draft. |
| URL | slug and section can be edited by the reporter until the story is published for the first time. After that they are locked for everyone. Archive -> publish keeps the same URL. |
| `publishAt` | the publish date. Published now: the moment of publishing. Scheduled: the time the editor chose (it stays that date when the scheduler publishes it). `post_time` is its indexed copy for published stories. |
| Past dates | **admin only** (role `admin`, not a grantable permission) and only with `backdate: true`. Everybody else gets 400. |
| Approval | a user without `news.publish` who submits or schedules goes to `PENDING_REVIEW`. An approver (never the author) moves it to `APPROVED`, then `SCHEDULED` (future time) or `PUBLISHED`. Editing an approved / scheduled story without publish rights sends it back to review. |
| Scheduler | every minute, atomic claim (safe on every worker), catches up after a restart. An incomplete story is sent back to draft instead of going live. |
| Log | `statusLog` on the story (max 100 entries, not loaded unless asked). Every move, who, when, note. |

## Request body (create-news / update-news)

`intent`: `"draft" | "publish" | "schedule" | "save"`. Old forms still work (`draft: true`, or `post_time` / `publishAt` present means schedule).
Extra fields: `slug` (editable until first publish), `regenerateSlug`, `publishAt` (ISO) or `post_time {date,time}` (IST), `backdate` (admin, past date), `sendNotification`.
Responses now include `status`, `publishAt`, `slug`, `path`. List and single responses include `urlLocked`; the single response includes `actions` (what this person may do) for showing / hiding buttons.

## New endpoints (under the admin prefix, same as the others)

`GET /get-news?status=SCHEDULED` (any status, or `PUBLISHED,ARCHIVED`) / `GET /news-status-counts` (tab badges) / `GET /news-status-log/:id` / `GET /news-slug-check?slug=&news_id=` /
`PUT /publish-news` / `PUT /archive-news/:id` / `PUT /publish-archived-news/:id` / `PUT /unschedule-news/:id` / `PUT /reschedule-news/:id`.
The review endpoints (`/review/news/:id/approve | reject | resubmit`) use the same workflow; approve accepts `hold: true` to stop at `APPROVED`.
The old schedule URLs keep working and forward to the same handlers.

## Deploy order (big collection: do it in this order)

1. Back up. Run `node scripts/migrate-news-status.js` (dry run, prints the counts per status). Check the numbers.
2. `node scripts/migrate-news-status.js --apply --retire-legacy` (status for every story + old scheduled stories become News; the old collection is renamed, not deleted).
3. Deploy the code. Run step 2 once more (it is safe to repeat) to catch stories written between 2 and 3.
4. `node scripts/migrate-news-status.js --indexes` shows what is built / dropped, then `--indexes --apply` (off-peak). The new public indexes are **partial** (only published, not deleted stories), so they stay small as drafts and archives grow.
5. Small edits already applied in the copies in this folder: `index.js` (starts the scheduler), `analytics.service.js`, `reporter.performance.controller.js`, `tag.controller.js`, `mediaRef.js`, `backup.controller.js` (no more schedule model).

## Things to know

* `news.edit_archived` is a new permission. The built-in admin has it; give it to other roles in the role editor.
* Saving a story twice from two screens now fails the second save with 409 (optimistic concurrency) instead of overwriting.
* Removed from the news controller: `updateOldNews`, `runMigration`, `updateAdminTrust` (one-off helpers, calls were commented out).
* The Google News sitemap now uses the publish date (`post_time`), not the creation date.
* `tests/newsStatus.test.mjs`: `node --test tests/` checks the transition rules (archived, published, past date, review).
* Public controllers (`public.controller.js` etc.) were not changed; they keep sorting on `post_time`, which is indexed and always equal to `publishAt`.
