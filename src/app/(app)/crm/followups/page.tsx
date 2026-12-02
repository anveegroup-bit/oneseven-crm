import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { canEdit, canManage, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { dateTime } from "@/lib/format";
import { toggleDone } from "../actions";
import { Empty, OS, PageHeader } from "@/components/ui";

export const metadata = { title: "My follow-ups" };

const KIND: Record<string, string> = { CALL: "Call", MEETING: "Meeting", TASK: "Task", NOTE: "Note", EMAIL: "Email", WHATSAPP: "WhatsApp", SYSTEM: "Update" };

export default async function FollowUps({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const s = await requireSession({ app: "crm" });
  const all = !!(await searchParams).all && canManage(s.role);
  const where: Prisma.ActivityWhereInput = { organizationId: s.org.id, doneAt: null, dueAt: { not: null }, ...(all ? {} : { assigneeId: s.user.id }) };
  const items = await db.activity.findMany({
    where, orderBy: { dueAt: "asc" }, take: 300,
    include: {
      assignee: { select: { name: true } }, lead: { select: { id: true, name: true } }, contact: { select: { id: true, name: true } },
      deal: { select: { id: true, title: true } }, company: { select: { id: true, name: true } },
    },
  });
  const now = new Date();
  const endToday = new Date(new Date().setHours(23, 59, 59, 999));
  const groups = [
    { key: "overdue", title: "Overdue", rows: items.filter((a) => a.dueAt! < now) },
    { key: "today", title: "Later today", rows: items.filter((a) => a.dueAt! >= now && a.dueAt! <= endToday) },
    { key: "upcoming", title: "Upcoming", rows: items.filter((a) => a.dueAt! > endToday) },
  ];
  const edit = canEdit(s.role);
  return (
    <>
      <PageHeader
        eyebrow={<><OS /> CRM</>}
        title={all ? "Everyone's follow-ups" : "My follow-ups"}
        subtitle={`${groups[0].rows.length} overdue · ${groups[1].rows.length} later today · ${groups[2].rows.length} upcoming`}
        actions={canManage(s.role) ? <Link className="btn-secondary" href={all ? "/crm/followups" : "/crm/followups?all=1"}>{all ? "Just mine" : "Everyone's"}</Link> : undefined}
      />
      {items.length === 0 && <Empty title="You're all caught up.">Schedule follow-ups from any lead, contact or deal.</Empty>}
      {groups.filter((g) => g.rows.length).map((g) => (
        <section key={g.key} className="mb-6" aria-labelledby={`g-${g.key}`}>
          <h2 id={`g-${g.key}`} className={`mb-3 text-xl ${g.key === "overdue" ? "text-bad" : ""}`}>{g.title}</h2>
          <ul className="space-y-2">
            {g.rows.map((a) => {
              const rec = a.deal ? { href: `/crm/deals/${a.deal.id}`, name: a.deal.title } : a.lead ? { href: `/crm/leads/${a.lead.id}`, name: a.lead.name }
                : a.contact ? { href: `/crm/contacts/${a.contact.id}`, name: a.contact.name } : a.company ? { href: `/crm/companies/${a.company.id}`, name: a.company.name } : null;
              return (
                <li key={a.id} className="card flex items-start gap-3 p-4">
                  {edit && (
                    <form action={toggleDone}><input type="hidden" name="id" value={a.id} />
                      <button className="mt-0.5 h-6 w-6 cursor-pointer rounded-full border border-line-2 hover:border-focus hover:bg-blue/20" aria-label={`Mark "${a.subject}" done`} /></form>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px] text-ink"><span className="text-link">{KIND[a.kind]}:</span> {a.subject}</p>
                    <p className="text-sm text-muted-2">
                      {dateTime(a.dueAt!)}{rec && <> · <Link className="link" href={rec.href}>{rec.name}</Link></>}{all && ` · ${a.assignee?.name ?? "Unassigned"}`}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
