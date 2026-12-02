import Link from "next/link";
import type { LeadStatus, Prisma } from "@prisma/client";
import { canEdit, canManage, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { date, inr } from "@/lib/format";
import { LEAD_STATUS, LeadBadge } from "@/components/crm-ui";
import { Empty, OS, PageHeader } from "@/components/ui";

export const metadata = { title: "Leads" };

export default async function Leads({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; mine?: string; source?: string }> }) {
  const s = await requireSession({ app: "crm" });
  const sp = await searchParams;
  const status = (Object.keys(LEAD_STATUS) as LeadStatus[]).find((k) => k === sp.status);
  const q = sp.q?.trim();
  const where: Prisma.LeadWhereInput = {
    organizationId: s.org.id,
    ...(status ? { status } : { status: { not: "CONVERTED" } }),
    ...(sp.mine && { ownerId: s.user.id }),
    ...(sp.source && { source: sp.source }),
    ...(q && { OR: [{ name: { contains: q, mode: "insensitive" } }, { companyName: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { city: { contains: q, mode: "insensitive" } }] }),
  };
  const [leads, total, sources] = await Promise.all([
    db.lead.findMany({ where, orderBy: { createdAt: "desc" }, take: 200, include: { owner: { select: { name: true } }, activities: { where: { doneAt: null, dueAt: { not: null } }, orderBy: { dueAt: "asc" }, take: 1, select: { dueAt: true } } } }),
    db.lead.count({ where }),
    db.lead.groupBy({ by: ["source"], where: { organizationId: s.org.id }, _count: true }),
  ]);
  const now = new Date();
  return (
    <>
      <PageHeader
        eyebrow={<><OS /> CRM</>}
        title="Leads"
        subtitle={`${total.toLocaleString("en-IN")} ${status ? LEAD_STATUS[status].label.toLowerCase() : "open"} lead${total === 1 ? "" : "s"}`}
        actions={<>
          {canManage(s.role) && <Link href="/crm/leads/import" className="btn-secondary">Import CSV</Link>}
          {canEdit(s.role) && <Link href="/crm/leads/new" className="btn-primary">New lead</Link>}
        </>}
      />
      <form className="card mb-5 flex flex-wrap items-end gap-3 p-[18px]" role="search">
        <div className="min-w-48 flex-1"><label className="label" htmlFor="q">Search</label><input className="input" id="q" name="q" defaultValue={q} placeholder="Name, company, email, phone or city" /></div>
        <div><label className="label" htmlFor="status">Status</label>
          <select className="input" id="status" name="status" defaultValue={status ?? ""}>
            <option value="">Open (not converted)</option>
            {(Object.keys(LEAD_STATUS) as LeadStatus[]).map((k) => <option key={k} value={k}>{LEAD_STATUS[k].label}</option>)}
          </select></div>
        <div><label className="label" htmlFor="source">Source</label>
          <select className="input" id="source" name="source" defaultValue={sp.source ?? ""}>
            <option value="">All sources</option>
            {sources.filter((x) => x.source).map((x) => <option key={x.source} value={x.source!}>{x.source} ({x._count})</option>)}
          </select></div>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="mine" value="1" defaultChecked={!!sp.mine} className="h-4 w-4" /> Mine</label>
        <button className="btn-secondary">Filter</button>
      </form>
      {leads.length ? (
        <ul className="space-y-3">
          {leads.map((l) => {
            const next = l.activities[0]?.dueAt;
            return (
              <li key={l.id}>
                <Link href={`/crm/leads/${l.id}`} className="card card-hover block p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[17px] text-ink">{l.name}{l.companyName && <span className="text-muted"> · {l.companyName}</span>}</p>
                      <p className="truncate text-sm text-muted-2">{[l.phone, l.email, l.city, l.source].filter(Boolean).join(" · ")}</p>
                    </div>
                    <LeadBadge status={l.status} />
                  </div>
                  <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm text-muted">
                    <span>{l.owner?.name ?? "Unassigned"} · added {date(l.createdAt)}</span>
                    <span>
                      {next ? <span className={next < now ? "text-bad" : ""}>{next < now ? "Follow-up overdue" : `Follow-up ${date(next)}`}</span> : <span className="text-muted-2">No follow-up</span>}
                      {l.estimatedValue && <span className="ml-3 text-ink">{inr(l.estimatedValue, { compact: true })}</span>}
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : <Empty title={q || status || sp.source ? "No leads match these filters." : "No leads yet."}><Link className="link" href="/crm/leads/new">Add a lead</Link></Empty>}
      {total > leads.length && <p className="mt-4 text-sm text-muted-2">Showing the newest 200. Use search to narrow down.</p>}
    </>
  );
}
