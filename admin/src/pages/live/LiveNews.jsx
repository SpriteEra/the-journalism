import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BadgeCheck, ExternalLink, Eye, FilterX, Link2, MessageCircle, MoreVertical, Pencil, Plus, Radio, RefreshCw, Trash2, UserCheck, Zap } from "lucide-react";
import toast from "react-hot-toast";
import { cn } from "../../lib/cn";
import httpClient from "../../api/httpClient";
import usePermission from "../../hooks/usePermission";
import { useApiMutation } from "../../hooks/admin";
import { useLiveNewsList } from "../../hooks/live";
import { Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, IconButton, Menu, MenuItem, MenuSeparator, PageHeader, Pagination, SearchInput, StatusBadge, Tabs } from "../../components/ui";
import ApprovalInfoModal, { ApprovalBadge, approvalState, hasApprovalInfo } from "../../components/common/ApprovalInfoModal";
import { fmtISTDateTime } from "../../lib/time";
import { siteUrl } from "../../lib/share";

const TABS = [
  { value: "all", label: "All" },
  { value: "live", label: "Published" },
  { value: "scheduled", label: "Scheduled" },
  { value: "draft", label: "Drafts" },
  { value: "ended", label: "Ended" },
];

const nameOf = (p) => (p && typeof p === "object" ? p.fullName || p.username : "") || "";
const idOf = (x) => String(x?._id ?? x ?? "");

/**
 * The date that sits under the title (same idea as publishLine in NewsList):
 *   scheduled -> "Goes live", live -> "Published" (post_time, stamped once when it really went public), ended -> "Ended".
 * The "Added" column is createdAt, the moment the story was first saved.
 */
const dateLine = (l) => {
  if (l.status === "scheduled") return { label: "Goes live", value: l.startTime };
  if (l.status === "live") return { label: "Published", value: l.post_time };
  if (l.status === "ended") return { label: "Ended", value: l.endTime };
  return null;
};

function Cover({ src, alt, to }) {
  const img = src
    ? <img src={src} alt={alt || ""} loading="lazy" className="h-12 w-20 shrink-0 rounded-md bg-surface-3 object-cover" />
    : <span className="grid h-12 w-20 shrink-0 place-items-center rounded-md bg-surface-3 text-fg-faint"><Radio className="size-5" /></span>;
  return to ? <Link to={to} aria-label={alt} className="shrink-0 transition-opacity hover:opacity-90">{img}</Link> : img;
}

export default function LiveNews() {
  const { can, user } = usePermission();
  const navigate = useNavigate();
  const [params, setParams] = useState({ page: 1, limit: 20, status: "all", search: "" });
  const [search, setSearch] = useState("");
  const [deleting, setDeleting] = useState(null);
  const [approval, setApproval] = useState(null);   // the row whose approval popup is open
  const { data, isLoading, isFetching, error, refetch } = useLiveNewsList(params);
  const patch = (p) => setParams((s) => ({ ...s, page: 1, ...p }));
  const canReview = can("live.manage.any");
  const goLive = useApiMutation((l) => httpClient.put(`/live/${l.slug}`, { status: "live" }).then((r) => r.data), { invalidate: ["live-news"], success: "Published" });
  const del = useApiMutation(() => httpClient.delete(`/live/${deleting.slug}`).then((r) => r.data), { invalidate: ["live-news"], onSuccess: () => setDeleting(null) });
  const showStatus = (l) => approvalState(l) !== "pending";
  const clearSearch = () => { setSearch(""); patch({ search: "" }); };

  const writeBtn = can("live.create") && <Button leftIcon={Plus} onClick={() => navigate("/dashboard/live/new")}>New live news</Button>;

  // ───────────── every row action lives in one three-dot menu (same as NewsList) ─────────────
  const rowActions = (l) => {
    const url = siteUrl(`/live/${l.slug}`);
    const onSite = ["live", "ended"].includes(l.status);
    return (
      <div className="flex justify-end">
        <Menu trigger={<IconButton label="More" size="icon-sm"><MoreVertical className="size-4" /></IconButton>} width="w-52">
          <MenuItem icon={Pencil} onClick={() => navigate(`/dashboard/live/${l.slug}/edit`)}>Edit</MenuItem>
          {canReview && hasApprovalInfo(l) && <MenuItem icon={BadgeCheck} onClick={() => setApproval(l)}>Approval details</MenuItem>}
          {["draft", "scheduled"].includes(l.status) && can("live.publish") && <MenuItem icon={Zap} onClick={() => goLive.mutate(l)}>Publish now</MenuItem>}
          {onSite && <MenuItem icon={ExternalLink} onClick={() => window.open(url, "_blank", "noopener")}>View on website</MenuItem>}
          {onSite && (
            <>
              <MenuSeparator />
              <MenuItem icon={MessageCircle} as="a" href={`https://wa.me/?text=${encodeURIComponent(`*${l.title}*\n${url}`)}`} target="_blank" rel="noreferrer">WhatsApp</MenuItem>
              <MenuItem icon={Link2} onClick={() => navigator.clipboard?.writeText(url).then(() => toast.success("Link copied"))}>Copy link</MenuItem>
            </>
          )}
          <MenuSeparator />
          <MenuItem icon={Trash2} tone="danger" onClick={() => setDeleting(l)}>Delete</MenuItem>
        </Menu>
      </div>
    );
  };

  // credit pill, written for whoever is looking (same rule as NewsList / NewsCard):
  //   the story's owner -> "Credited to <name>", the credited person -> "Credited by <owner>", anyone else -> both
  const creditCell = (l) => {
    const c = l.credit && typeof l.credit === "object" ? l.credit : null;
    if (!c) return null;
    if (idOf(c) === idOf(l.author)) return null;
    const me = String(user?.id || user?._id || "");
    const authorName = nameOf(l.author) || "—";
    const creditName = nameOf(c) || "—";
    let text;
    if (me && idOf(c) === me) text = <>Credited by <span className="font-medium text-fg-muted">{authorName}</span></>;
    else if (me && idOf(l.author) === me) text = <>Credited to <span className="font-medium text-fg-muted">{creditName}</span></>;
    else text = <>Credited to <span className="font-medium text-fg-muted">{creditName}</span> <span className="text-fg-faint">· Written by {authorName}</span></>;
    return (
      <span className="mt-0.5 inline-flex w-fit max-w-[16rem] items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] text-accent">
        <UserCheck className="size-3 shrink-0" /><span className="truncate">{text}</span>
      </span>
    );
  };

  const columns = [
    {
      key: "title", header: "Live news", primary: true, cell: (l) => {
        const d = dateLine(l);
        return (
          <div className="flex min-w-0 items-center gap-3">
            <Cover src={l.image} alt={l.title} to={`/dashboard/live/${l.slug}/edit`} />
            <div className="min-w-0">
              <Link to={`/dashboard/live/${l.slug}/edit`} className="hindi-font line-clamp-2 max-w-sm font-medium text-fg hover:text-primary lg:text-base">{l.title}</Link>
              {d && <p className="mt-0.5 text-xs text-fg-muted"><span className="text-fg-subtle">{d.label}</span> {d.value ? fmtISTDateTime(d.value) : "—"}</p>}
              {creditCell(l)}
            </div>
          </div>
        );
      },
    },
    {
      key: "status", header: "Status", cell: (l) => (
        <div className="flex flex-col items-start gap-1">
          {showStatus(l) && <StatusBadge status={l.status === "live" ? "published" : l.status} />}
          <ApprovalBadge item={l} onClick={canReview ? setApproval : undefined} />
        </div>
      ),
    },
    // the person the website shows as the writer is under the title (credit pill); this column is who wrote it
    { key: "by", header: "By", cell: (l) => nameOf(l.author) || "—" },
    // the publish date sits under the title; this column is when the story was written
    { key: "when", header: "Added", cell: (l) => <span className="text-xs">{l.createdAt ? fmtISTDateTime(l.createdAt) : "—"}</span> },
    { key: "views", header: "Views", align: "right", cell: (l) => <span className="inline-flex items-center gap-1 text-fg-muted"><Eye className="size-3.5" />{(l.activity?.total_reads ?? 0).toLocaleString("en-IN")}</span> },
    { key: "actions", header: "Actions", align: "right", cell: rowActions },
  ];

  // phones keep a compact card (the table is hidden below sm)
  const mobileCard = (l) => {
    const d = dateLine(l);
    return (
      <div className="space-y-3 rounded-xl border border-line bg-surface p-3">
        <div className="flex items-start gap-3">
          <Cover src={l.image} alt={l.title} to={`/dashboard/live/${l.slug}/edit`} />
          <div className="min-w-0 flex-1">
            <Link to={`/dashboard/live/${l.slug}/edit`} className="hindi-font line-clamp-2 text-sm font-medium text-fg">{l.title}</Link>
            {d && <p className="mt-0.5 text-xs text-fg-muted"><span className="text-fg-subtle">{d.label}</span> {d.value ? fmtISTDateTime(d.value) : "—"}</p>}
            {creditCell(l)}
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {showStatus(l) && <StatusBadge status={l.status === "live" ? "published" : l.status} />}
          <ApprovalBadge item={l} onClick={canReview ? setApproval : undefined} />
          <span className="text-xs text-fg-subtle">by {nameOf(l.author) || "—"}</span>
          <span className="ml-auto inline-flex items-center gap-1 text-xs text-fg-subtle"><Eye className="size-3.5" />{(l.activity?.total_reads ?? 0).toLocaleString("en-IN")}</span>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
          <span className="text-xs text-fg-subtle">Added {l.createdAt ? fmtISTDateTime(l.createdAt) : "—"}</span>
          {rowActions(l)}
        </div>
      </div>
    );
  };

  const emptyState = (
    <EmptyState
      icon={Radio}
      title={params.search ? "No live news found" : "No live news yet"}
      description={params.search ? "Try clearing the search." : "Create one to start covering an event live."}
      action={params.search ? <Button variant="outline" onClick={clearSearch}>Clear all</Button> : writeBtn || null}
    />
  );

  return (
    <div className="flex flex-1 flex-col">
      <PageHeader
        title="Live news"
        description="Write a live story and publish it on the website."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => refetch()} disabled={isFetching} aria-label="Reload" title="Reload" className="!px-2.5">
              <RefreshCw className={cn("size-4", isFetching && "animate-spin")} />
            </Button>
            {writeBtn}
          </div>
        }
      />

      <div className="mb-3 overflow-x-auto">
        <Tabs variant="pill" value={params.status} onChange={(status) => patch({ status })} items={TABS} />
      </div>

      <Card padded={false} className="mb-2 overflow-visible rounded-lg">
        <div className="flex items-center gap-1.5 p-1 sm:p-2.5">
          <form className="min-w-0 flex-1" onSubmit={(e) => { e.preventDefault(); patch({ search }); }}>
            <SearchInput
              value={search}
              onChange={(v) => { setSearch(v); if (!v && params.search) patch({ search: "" }); }}
              placeholder="Search title (Enter)"
            />
          </form>
        </div>

        {params.search && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2">
            <button
              type="button"
              onClick={clearSearch}
              className="inline-flex items-center gap-1 rounded-full bg-surface-3 px-2.5 py-1 text-xs font-medium text-fg-muted hover:bg-danger-soft hover:text-danger"
            >
              “{params.search}” ×
            </button>
            <Button variant="ghost" size="xs" leftIcon={FilterX} className="ml-auto" onClick={clearSearch}>Clear all</Button>
          </div>
        )}
      </Card>

      {error ? <Card><ErrorState error={error} onRetry={refetch} /></Card> : (
        <Card padded={false} className={cn("overflow-hidden transition-opacity", isFetching && !isLoading && "opacity-70")}>
          <DataTable
            contained
            breakpoint="sm"
            columns={columns}
            rows={data?.items}
            loading={isLoading}
            mobileCard={mobileCard}
            empty={emptyState}
          />
        </Card>
      )}

      {Boolean(data?.total) && (
        <Card padded={false} className="mt-4">
          <Pagination page={params.page} total={data.total} limit={params.limit} onPage={(page) => setParams((s) => ({ ...s, page }))} onLimit={(limit) => patch({ limit })} limits={[20, 40, 60]} />
        </Card>
      )}

      {deleting && <ConfirmDialog open onClose={() => setDeleting(null)} tone="danger" loading={del.isPending} onConfirm={() => del.mutate()} confirmLabel="Delete" title="Delete this live news?" message={`“${deleting.title}” will be removed from the website.`} />}
      <ApprovalInfoModal
        item={canReview ? approval : null}
        onClose={() => setApproval(null)}
        reviewTo={approval ? `/dashboard/review/live/${approval.slug}` : undefined}
      />
    </div>
  );
}