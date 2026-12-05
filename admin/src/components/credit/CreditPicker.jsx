import { useEffect, useState } from "react";
import { Search, UserPlus, X } from "lucide-react";
import { Avatar, Badge, Button, Card, CardHeader } from "../ui";
import usePermission from "../../hooks/usePermission";
import { useCreditPeople } from "../../hooks/admin";
import { asPerson } from "../../lib/credit";
import GuestFormModal from "./GuestFormModal";

const Person = ({ p, right }) => (
  <div className="flex min-w-0 items-center gap-3">
    <Avatar name={p.fullName} src={p.profile} size="sm" />
    <div className="min-w-0 flex-1">
      <p className="hindi-font truncate text-sm font-medium text-fg">{p.fullName}{p.isGuest && <Badge tone="neutral" size="sm" className="ml-2 align-middle">Guest</Badge>}</p>
      <p className="truncate text-xs text-fg-subtle">@{p.username}{p.designation ? ` · ${p.designation}` : ""}</p>
    </div>
    {right}
  </div>
);

/**
 * "Give credit": optional byline shown on the website instead of the writer.
 *   value    = the credited person (object) or null
 *   onChange = (person | null)
 *   excludeId = the story's real author (cannot be credited to themselves)
 * Searching and choosing needs credit.give. Creating a new guest from here needs guest.create as well.
 * Without credit.give an existing credit is only shown.
 */
export default function CreditPicker({ value, onChange, excludeId }) {
  const { can } = usePermission();
  const canGive = can("credit.give");
  const canGuest = can("guest.create");
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [guestOpen, setGuestOpen] = useState(false);
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const { data: people = [], isFetching } = useCreditPeople(dq, excludeId || undefined, canGive && open);
  const person = asPerson(value);

  if (!canGive && !person) return null;

  const choose = (p) => { onChange(asPerson(p)); setOpen(false); setQ(""); };

  return (
    <Card padded={false}>
      <CardHeader title="Credit" description="Optional · show another person as the author on the website"
        info="The story still belongs to you (approval, statistics and permissions stay with you). Only the name and photo shown to readers change." />
      <div className="space-y-3 p-2.5 sm:p-5">
        {person ? (
          <div className="rounded-xl border border-line bg-surface-2/50 p-3">
            <Person p={person} right={canGive && (
              <div className="flex shrink-0 items-center gap-1">
                <Button type="button" size="sm" variant="ghost" onClick={() => setOpen((o) => !o)}>Change</Button>
                <Button type="button" size="sm" variant="ghost" aria-label="Remove credit" onClick={() => onChange(null)}><X className="size-4" /></Button>
              </div>
            )} />
          </div>
        ) : (
          <p className="text-sm text-fg-subtle">No credit given. Readers see you as the author.</p>
        )}

        {canGive && !person && !open && (
          <Button type="button" size="sm" variant="outline" leftIcon={Search} onClick={() => setOpen(true)}>Give credit to…</Button>
        )}

        {canGive && open && (
          <div className="space-y-2 rounded-xl border border-line p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or username"
                className="h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm text-fg outline-none focus:border-fg" />
            </div>
            <ul className="max-h-60 divide-y divide-line overflow-y-auto" role="listbox" aria-label="People">
              {people.map((p) => {
                const pp = asPerson(p);
                return (
                  <li key={pp._id}>
                    <button type="button" role="option" aria-selected={person?._id === pp._id} onClick={() => choose(pp)} className="block w-full px-2 py-2 text-left hover:bg-surface-2"><Person p={pp} /></button>
                  </li>
                );
              })}
              {!people.length && <li className="px-2 py-3 text-sm text-fg-subtle">{isFetching ? "Searching…" : "Nobody found."}</li>}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {canGuest
                ? <Button type="button" size="sm" variant="ghost" leftIcon={UserPlus} onClick={() => setGuestOpen(true)}>Add a new guest</Button>
                : <span />}
              <Button type="button" size="sm" variant="ghost" onClick={() => { setOpen(false); setQ(""); }}>Close</Button>
            </div>
          </div>
        )}
      </div>
      {guestOpen && <GuestFormModal initialName={q} onClose={() => setGuestOpen(false)} onCreated={(p) => choose(p)} />}
    </Card>
  );
}
