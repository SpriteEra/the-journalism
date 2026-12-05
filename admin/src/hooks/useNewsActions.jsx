import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { Archive, ArchiveRestore, FileClock, Send } from "lucide-react";
import { useConfirm } from "../components/ui";
import { errMsg } from "../lib/api";
import { NEWS_KEYS, newsApi } from "./news";
import usePermission from "./usePermission";

/**
 * The status actions of a story, in ONE place (the server enforces the same rules, this only decides what to offer):
 *
 *   PUBLISHED  -> Archive
 *   SCHEDULED  -> Publish now, Back to draft (unschedule)
 *   DRAFT / APPROVED / PENDING_REVIEW -> Publish now (needs news.publish)
 *   ARCHIVED   -> Publish again (same URL, same date)
 *
 * const { menuFor } = useNewsActions();   menuFor(story) -> [{ key, icon, label, tone, onClick }]
 */
export default function useNewsActions({ onDone } = {}) {
  const confirm = useConfirm();
  const qc = useQueryClient();
  const { can, user } = usePermission();

  const refresh = () => { NEWS_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] })); onDone?.(); };
  const act = async (label, fn, ok) => {
    const id = toast.loading(`${label}…`);
    try { const r = await fn(); toast.success(r?.message || ok, { id }); refresh(); return true; }
    catch (e) { toast.error(errMsg(e, `${label} failed`), { id }); return false; }
  };

  const isOwn = (n) => String(n.author?._id ?? n.author) === String(user?.id || user?._id);
  /** the server asks for update.own on your own stories and update.any on everybody else's */
  const mayTouch = (n) => can("news.update.any") || (isOwn(n) && can("news.update.own"));

  const run = {
    publishNow: async (n) => (await confirm({ title: "Publish now?", message: `“${n.title}” goes live immediately${n.status === "SCHEDULED" ? " instead of at its scheduled time" : ""}.`, confirmLabel: "Publish now" })) && act("Publishing", () => newsApi.publishNow(n.news_id), "News published"),
    archive: async (n) => (await confirm({ title: "Archive this story?", message: `“${n.title}” is taken off the website. It stays here: you can edit it and publish it again at the same link.`, tone: "danger", confirmLabel: "Archive" })) && act("Archiving", () => newsApi.archive(n.news_id), "News archived"),
    publishAgain: async (n) => (await confirm({ title: "Publish again?", message: `“${n.title}” goes back on the website at its old link and with its original date.`, confirmLabel: "Publish again" })) && act("Publishing", () => newsApi.publishArchived(n.news_id), "News is live again"),
    unschedule: async (n) => (await confirm({ title: "Back to draft?", message: `“${n.title}” will not be published at its scheduled time. You can schedule it again later.`, confirmLabel: "Move to draft" })) && act("Updating", () => newsApi.unschedule(n.news_id), "Moved back to draft"),
  };

  const menuFor = (n) => {
    const items = [];
    const touch = mayTouch(n);
    if (n.status === "PUBLISHED" && can("news.publish") && touch) items.push({ key: "archive", icon: Archive, label: "Archive", tone: "danger", onClick: () => run.archive(n) });
    if (n.status === "SCHEDULED") {
      if (can("news.publish")) items.push({ key: "now", icon: Send, label: "Publish now", onClick: () => run.publishNow(n) });
      if (can("news.schedule") && touch) items.push({ key: "unschedule", icon: FileClock, label: "Back to draft", onClick: () => run.unschedule(n) });
    }
    if (["DRAFT", "APPROVED"].includes(n.status) && can("news.publish") && touch) items.push({ key: "now", icon: Send, label: "Publish now", onClick: () => run.publishNow(n) });
    if (n.status === "ARCHIVED" && can("news.publish") && touch) items.push({ key: "again", icon: ArchiveRestore, label: "Publish again", onClick: () => run.publishAgain(n) });
    return items;
  };

  return { run, menuFor, mayTouch, isOwn };
}
