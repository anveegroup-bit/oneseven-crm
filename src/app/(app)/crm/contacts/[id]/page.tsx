import Link from "next/link";
import { notFound } from "next/navigation";
import { canEdit, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { membersFor } from "@/lib/crm-data";
import { inr } from "@/lib/format";
import { ActivityComposer, FollowUps, ReachOut, StageChip, Timeline } from "@/components/crm-ui";
import { OS, PageHeader } from "@/components/ui";

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession({ app: "crm" });
  const c = await db.contact.findFirst({
    where: { id, organizationId: s.org.id },
    include: {
      company: true, owner: { select: { name: true } },
      deals: { orderBy: { createdAt: "desc" }, include: { stage: true } },
      activities: { orderBy: { createdAt: "desc" }, include: { author: { select: { name: true } }, assignee: { select: { name: true } } } },
    },
  });
  if (!c) notFound();
  const edit = canEdit(s.role);
  const members = edit ? await membersFor(s.org.id) : [];
  return (
    <>
      <PageHeader eyebrow={<><OS /> CRM · Contact</>} title={c.name} subtitle={[c.title, c.company?.name, c.city].filter(Boolean).join(" · ") || undefined} crumbs={[{ href: "/crm/contacts", label: "Contacts" }]}
        actions={edit ? <Link href={`/crm/deals/new?contact=${c.id}`} className="btn-primary">New deal</Link> : undefined} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          <section className="card p-[22px]">
            <h2 className="text-xl">Deals</h2>
            {c.deals.length ? (
              <ul className="mt-3 divide-y divide-line">
                {c.deals.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0"><Link href={`/crm/deals/${d.id}`} className="text-ink hover:text-link">{d.title}</Link><p className="text-sm text-muted-2">{inr(d.value)}</p></div>
                    <StageChip stage={d.stage} />
                  </li>
                ))}
              </ul>
            ) : <p className="mt-3 text-muted">No deals yet.</p>}
          </section>
          {edit && <section className="card p-[22px]"><h2 className="mb-3 text-xl">Log or schedule</h2><ActivityComposer link={{ contactId: c.id }} members={members} me={s.user.id} /></section>}
          <section className="card p-[22px]"><h2 className="text-xl">Timeline</h2><FollowUps items={c.activities} canEdit={edit} /><Timeline items={c.activities} /></section>
        </div>
        <aside className="order-first space-y-5 lg:order-last">
          <section className="card p-[22px]">
            <h2 className="mb-3 text-xl">Details</h2>
            <dl className="space-y-2 text-sm">
              {[["Mobile", c.phone], ["Email", c.email], ["Company", c.company?.name], ["City", c.city], ["Owner", c.owner?.name]].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3"><dt className="text-muted-2">{k}</dt><dd className="truncate text-right text-ink">{v || "—"}</dd></div>
              ))}
            </dl>
          </section>
          {edit && <section className="card p-[22px]"><h2 className="mb-3 text-xl">Reach out</h2><ReachOut to="contact" id={c.id} name={c.name} email={c.email} phone={c.phone} orgName={s.org.name} /></section>}
        </aside>
      </div>
    </>
  );
}
