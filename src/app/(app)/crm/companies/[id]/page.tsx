import Link from "next/link";
import { notFound } from "next/navigation";
import { canEdit, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { membersFor } from "@/lib/crm-data";
import { inr } from "@/lib/format";
import { ActivityComposer, FollowUps, StageChip, Timeline } from "@/components/crm-ui";
import { OS, PageHeader } from "@/components/ui";

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession({ app: "crm" });
  const c = await db.company.findFirst({
    where: { id, organizationId: s.org.id },
    include: {
      contacts: { orderBy: { name: "asc" } },
      deals: { orderBy: { createdAt: "desc" }, include: { stage: true } },
      activities: { orderBy: { createdAt: "desc" }, include: { author: { select: { name: true } }, assignee: { select: { name: true } } } },
    },
  });
  if (!c) notFound();
  const edit = canEdit(s.role);
  const members = edit ? await membersFor(s.org.id) : [];
  // The company timeline also shows activity logged on its contacts and deals.
  const related = await db.activity.findMany({
    where: { organizationId: s.org.id, OR: [{ companyId: c.id }, { contactId: { in: c.contacts.map((x) => x.id) } }, { dealId: { in: c.deals.map((x) => x.id) } }] },
    orderBy: { createdAt: "desc" }, take: 200, include: { author: { select: { name: true } }, assignee: { select: { name: true } } },
  });
  return (
    <>
      <PageHeader eyebrow={<><OS /> CRM · Company</>} title={c.name} subtitle={[c.industry, c.city, c.gstin && `GSTIN ${c.gstin}`].filter(Boolean).join(" · ") || undefined} crumbs={[{ href: "/crm/companies", label: "Companies" }]}
        actions={edit ? <Link href={`/crm/deals/new?company=${c.id}`} className="btn-primary">New deal</Link> : undefined} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="card p-[22px]"><h2 className="text-xl">People</h2>
          {c.contacts.length ? <ul className="mt-3 divide-y divide-line">{c.contacts.map((p) => (
            <li key={p.id} className="py-2.5"><Link href={`/crm/contacts/${p.id}`} className="text-ink hover:text-link">{p.name}</Link><p className="text-sm text-muted-2">{[p.title, p.phone, p.email].filter(Boolean).join(" · ")}</p></li>
          ))}</ul> : <p className="mt-3 text-muted">No contacts yet.</p>}
        </section>
        <section className="card p-[22px]"><h2 className="text-xl">Deals</h2>
          {c.deals.length ? <ul className="mt-3 divide-y divide-line">{c.deals.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><Link href={`/crm/deals/${d.id}`} className="text-ink hover:text-link">{d.title}</Link><p className="text-sm text-muted-2">{inr(d.value)}</p></div><StageChip stage={d.stage} /></li>
          ))}</ul> : <p className="mt-3 text-muted">No deals yet.</p>}
        </section>
      </div>
      {edit && <section className="card mt-6 p-[22px]"><h2 className="mb-3 text-xl">Log or schedule</h2><ActivityComposer link={{ companyId: c.id }} members={members} me={s.user.id} /></section>}
      <section className="card mt-6 p-[22px]"><h2 className="text-xl">Timeline</h2><FollowUps items={related} canEdit={edit} /><Timeline items={related} /></section>
    </>
  );
}
