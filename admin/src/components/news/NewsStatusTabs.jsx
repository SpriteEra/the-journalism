import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useNewsStatusCounts } from "../../hooks/news";
import usePermission from "../../hooks/usePermission";
import { NEWS_TABS } from "../../lib/newsStatus";
import { Tabs } from "../ui";

/**
 * The news pages as tabs with live counts: Published / Needs approval / Scheduled / Drafts / Archived.
 * A tab is shown only to people who may use that page. Counts come from ONE cached request (/news-status-counts).
 */
const SEE = {
  published: () => true,
  draft: () => true,
  review: (can) => can("news.approve"),
  scheduled: (can) => can("news.schedule"),
  archived: (can) => can("news.publish") || can("news.edit_archived"),
};

export default function NewsStatusTabs({ current }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { can } = usePermission();
  const counts = useNewsStatusCounts().data;
  const items = NEWS_TABS.filter((x) => SEE[x.key](can)).map((x) => ({
    value: x.key,
    label: t(x.label),
    count: counts ? x.counts.reduce((n, s) => n + (counts[s] || 0), 0) : undefined,
  }));
  if (items.length < 2) return null;
  return <Tabs value={current} items={items} onChange={(k) => navigate(NEWS_TABS.find((x) => x.key === k).to)} className="mb-3" />;
}
