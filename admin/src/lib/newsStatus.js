/**
 * News lifecycle, as the server defines it (utils/newsStatus.js on the API). `status` is the ONLY thing the panel reads:
 * there is no draft / isPublished / need_approval any more.
 *
 *   DRAFT -> PENDING_REVIEW -> APPROVED -> SCHEDULED | PUBLISHED -> ARCHIVED
 *   REJECTED goes back to DRAFT / PENDING_REVIEW.  ARCHIVED can only be edited and published again.
 */
export const STATUS = {
  DRAFT: { label: "Draft", tone: "neutral" },
  PENDING_REVIEW: { label: "Needs approval", tone: "warning" },
  APPROVED: { label: "Approved", tone: "info" },
  SCHEDULED: { label: "Scheduled", tone: "info" },
  PUBLISHED: { label: "Published", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  ARCHIVED: { label: "Archived", tone: "neutral" },
};

export const statusOf = (n) => STATUS[n?.status] || { label: n?.status || "—", tone: "neutral" };

/** where the story's edit screen sits in each state (the query only tells the editor how it was opened) */
export const editQueryFor = (n) => (n?.status === "PENDING_REVIEW" ? "?mode=edit" : n?.status === "DRAFT" || n?.status === "REJECTED" ? "?mode=edit&type=draft" : "?mode=edit");

/** is it on the website right now? */
export const isLive = (n) => n?.status === "PUBLISHED";
/** can the person still change the URL? (server rule: until the first publish) */
export const urlEditable = (n) => !n?.urlLocked && n?.status !== "PUBLISHED" && n?.status !== "ARCHIVED";

/** the status tabs of the news pages: [status list sent to the API, route, label] */
export const NEWS_TABS = [
  { key: "published", statuses: ["PUBLISHED"], to: "/dashboard/news", label: "Published", counts: ["PUBLISHED"] },
  // { key: "review", statuses: ["PENDING_REVIEW"], to: "/dashboard/review-news", label: "Needs approval", counts: ["PENDING_REVIEW"] },
  { key: "scheduled", statuses: ["SCHEDULED"], to: "/dashboard/schedule-news", label: "Scheduled", counts: ["SCHEDULED"] },
  { key: "draft", statuses: ["DRAFT", "REJECTED"], to: "/dashboard/draft-news", label: "Drafts", counts: ["DRAFT", "REJECTED"] },
  { key: "archived", statuses: ["ARCHIVED"], to: "/dashboard/archived-news", label: "Archived", counts: ["ARCHIVED"] },
];

/** the exact moment the story is (or will be) on the site, in IST */
export const fmtPublishAt = (value) => (value && !Number.isNaN(new Date(value).getTime())
  ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true })
  : "—");

/** "in 3h 10m" / "Publishing shortly" for a scheduled story */
export const timeLeft = (iso) => {
  if (!iso) return null;
  const m = Math.round((new Date(iso) - Date.now()) / 60000);
  if (m <= 0) return "Publishing shortly";
  if (m < 60) return `in ${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `in ${h}h ${m % 60}m`;
  return `in ${Math.floor(h / 24)}d ${h % 24}h`;
};

/**
 * The line under a story's title in the table: when it is (or will be) on the site.
 * PUBLISHED "Published 05 Dec 2026, 10:54 am" / SCHEDULED "Goes live ... · in 3h" / ARCHIVED "Archived ..." / waiting for approval with a chosen time.
 */
export const publishLine = (n) => {
  if (!n) return null;
  if (n.status === "PUBLISHED") return { label: "Published", value: fmtPublishAt(n.publishAt || n.post_time || n.createdAt) };
  if (n.status === "SCHEDULED") return { label: "Goes live", value: fmtPublishAt(n.publishAt), extra: timeLeft(n.publishAt) };
  if (n.status === "ARCHIVED") return { label: "Archived", value: fmtPublishAt(n.archivedAt || n.updatedAt), extra: n.archivedBy?.username ? `by ${n.archivedBy.username}` : null };
  if (n.publishAt && ["PENDING_REVIEW", "APPROVED"].includes(n.status)) return { label: "Wants to go live", value: fmtPublishAt(n.publishAt) };
  return null;
};

/** who / where the story is for: its categories and its place (state, district, location), as plain names */
export const forLine = (n) => {
  const names = (list, key) => (list || []).map((x) => x?.name || x?.displayName || x?.[key]).filter(Boolean);
  const topic = [...names(n.category), ...names(n.subCategory)];
  const place = [...names(n.state, "state"), ...names(n.district, "district")];
  if (n.location) place.push(n.location);
  return { topic: [...new Set(topic)], place: [...new Set(place)] };
};
