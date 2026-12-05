# Admin panel: status workflow update

Copy the `src/` folder over your admin project, then **delete these 3 files** (dead code that called URLs that do not exist any more):

    src/pages/ScheduleEditor.jsx
    src/components/ScheduleBlogEditor.jsx
    src/components/SchedulePublishForm.jsx

This admin needs the updated server (`news-status-update.zip`, backend) deployed first.

## What changed

* The panel reads only `status` (DRAFT, PENDING_REVIEW, APPROVED, SCHEDULED, PUBLISHED, REJECTED, ARCHIVED). `draft`, `isPublished` and `need_approval` are gone from every news screen.
* One list for every status (`NewsList`): Published, Drafts (+ Rejected switch), Scheduled, Archived. Status tabs with live counts on top of each page (`/news-status-counts`, one cached request).
* **In every row (table and cards):** the publish date under the title ("Published 05 Dec 2026, 10:54 am", "Goes live ... · in 3h", "Archived ..."), a "For:" line (category + state / district / location in the table, the place on the cards), and an **Added** column (when the story was written) instead of "Time".
* **Status history**: row menu > "Status history" opens who moved the story through which status. The old "History" item is now called "Edit history". Stories written before the workflow existed have no saved log, so the server rebuilds the steps from the story's own dates and the panel says so.
* New page **Archived** (`/dashboard/archived-news`, sidebar item). Editing an archived story needs `news.edit_archived`.
* Status actions in the list menu and on the story page, from one place (`hooks/useNewsActions.jsx`): Archive, Publish now, Back to draft, Publish again.
* Editor (`PublishForm`): sends `intent` (draft / publish / schedule / save). Buttons follow the status: archived = Save changes + Publish again; scheduled = Update, Reschedule, Publish now, Back to draft; published = Update.
* **Story link**: the reporter can type the link name (checked live) until the story is published. After that it is locked.
* **Past dates**: the schedule popup lets the admin role pick a date in the past. Nobody else can.
* `src/test/backend-routes.json` regenerated from the real server (276 routes).

## Checked

* `vite build` succeeds. PublishForm tests (6) and the new table test pass.
* Whole suite: 12 failures, **all 12 failed before this change too** (sidebar/permissions tests call `allowed`, which no longer exists in navConfig; Pagination / InfoTip / Ads / YouTube / NewsPreview tests; the API-contract test that cannot match `:p` template calls).
* Noticed, not changed: `AdsPages/DetailsAds.jsx` and `SliderAds.jsx` post to `/admin/ads/update-order` under the `/admin` prefix, so the real URL has `admin` twice.
