import { useNewsStatusLog } from "../../hooks/news";
import { statusOf } from "../../lib/newsStatus";
import { formatDate } from "../../utils/utils";

const LABEL = {
  CREATED: "Created", UPDATED: "Edited", SUBMITTED_FOR_REVIEW: "Sent for approval", APPROVED: "Approved", REJECTED: "Rejected",
  SCHEDULED: "Scheduled", SCHEDULE_UPDATED: "Schedule changed", UNSCHEDULED: "Taken off the schedule", PUBLISHED: "Published", ARCHIVED: "Archived", RESTORED: "Published again from the archive",
};

/**
 * Who moved the story through which status, newest first. Used on the story page and in the list ("Status history").
 * A story written before the workflow existed has no saved log: the server then rebuilds it from the story's own dates and says so (`derived`).
 */
export default function StatusHistory({ newsId }) {
  const { data, isPending, isError, refetch } = useNewsStatusLog(newsId);
  if (isPending) return <p className="text-xs text-fg-subtle">Loading…</p>;
  if (isError) return <p className="text-xs text-danger">Could not load the history. <button type="button" className="underline" onClick={() => refetch()}>Try again</button></p>;
  if (!data?.log?.length) return <p className="text-xs text-fg-subtle">No history yet.</p>;
  return (
    <div>
      {data.derived && <p className="mb-3 rounded-lg bg-surface-2 px-3 py-2 text-xs text-fg-muted">This story is older than the status history. These steps are rebuilt from its saved dates, so they are approximate and do not show every edit.</p>}
      <ol className="space-y-3">
        {[...data.log].reverse().map((e, i) => (
          <li key={i} className="text-sm">
            <p className="font-medium text-fg">
              {LABEL[e.action] || e.action}
              {e.toStatus && e.fromStatus !== e.toStatus ? <span className="font-normal text-fg-subtle"> · {statusOf({ status: e.toStatus }).label}</span> : null}
            </p>
            <p className="text-xs text-fg-subtle">
              {e.performedByType === "SYSTEM" ? "Automatically" : `@${e.performedBy?.username || "—"}`} · {formatDate(e.performedAt)}
            </p>
            {e.note && <p className="mt-0.5 text-xs text-fg-muted">{e.note}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}
