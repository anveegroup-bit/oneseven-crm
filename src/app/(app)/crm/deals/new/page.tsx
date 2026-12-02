import { requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { membersFor, stagesFor } from "@/lib/crm-data";
import { ActionForm } from "@/components/action-form";
import { OS, PageHeader } from "@/components/ui";
import { saveDeal } from "../../actions";

export const metadata = { title: "New deal" };

export default async function NewDeal({ searchParams }: { searchParams: Promise<{ contact?: string; company?: string }> }) {
  const s = await requireSession({ app: "crm", roles: ["OWNER", "ADMIN", "MANAGER", "AGENT"] });
  const sp = await searchParams;
  const [stages, members, contacts, companies] = await Promise.all([
    stagesFor(s.org.id), membersFor(s.org.id),
    db.contact.findMany({ where: { organizationId: s.org.id }, orderBy: { name: "asc" }, select: { id: true, name: true, company: { select: { name: true } } }, take: 1000 }),
    db.company.findMany({ where: { organizationId: s.org.id }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 1000 }),
  ]);
  const in30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  return (
    <>
      <PageHeader eyebrow={<><OS /> CRM</>} title="New deal" crumbs={[{ href: "/crm/deals", label: "Deals" }]} />
      <ActionForm action={saveDeal} resetOnSuccess={false} className="card grid max-w-3xl grid-cols-1 gap-4 p-[22px] sm:grid-cols-2 sm:p-[30px]">
        <div className="sm:col-span-2"><label className="label" htmlFor="title">Deal title *</label><input className="input" id="title" name="title" required placeholder="e.g. Annual maintenance contract – 3 sites" /></div>
        <div><label className="label" htmlFor="value">Value (₹) *</label><input className="input" id="value" name="value" type="number" min="0" step="1" required /></div>
        <div><label className="label" htmlFor="expectedCloseDate">Expected close</label><input className="input" id="expectedCloseDate" name="expectedCloseDate" type="date" defaultValue={in30} /></div>
        <div><label className="label" htmlFor="stageId">Stage</label>
          <select className="input" id="stageId" name="stageId">{stages.filter((x) => x.kind === "OPEN").map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
        <div><label className="label" htmlFor="ownerId">Owner</label>
          <select className="input" id="ownerId" name="ownerId" defaultValue={s.user.id}>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
        <div><label className="label" htmlFor="contactId">Contact</label>
          <select className="input" id="contactId" name="contactId" defaultValue={sp.contact ?? ""}>
            <option value="">None</option>{contacts.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` · ${c.company.name}` : ""}</option>)}
          </select></div>
        <div><label className="label" htmlFor="companyId">Company</label>
          <select className="input" id="companyId" name="companyId" defaultValue={sp.company ?? ""}>
            <option value="">From the contact</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
        <button className="btn-primary sm:col-span-2">Create deal</button>
      </ActionForm>
    </>
  );
}
