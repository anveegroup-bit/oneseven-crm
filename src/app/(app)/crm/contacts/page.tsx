import Link from "next/link";
import { canEdit, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { InfoForm } from "@/components/info-form";
import { Empty, OS, PageHeader } from "@/components/ui";
import { saveContact } from "../actions";

export const metadata = { title: "Contacts" };

export default async function Contacts({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const s = await requireSession({ app: "crm" });
  const q = (await searchParams).q?.trim();
  const [contacts, companies] = await Promise.all([
    db.contact.findMany({
      where: { organizationId: s.org.id, ...(q && { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { company: { name: { contains: q, mode: "insensitive" } } }] }) },
      orderBy: { name: "asc" }, take: 300,
      include: { company: { select: { name: true } }, deals: { where: { closedAt: null }, select: { value: true } } },
    }),
    db.company.findMany({ where: { organizationId: s.org.id }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const edit = canEdit(s.role);
  return (
    <>
      <PageHeader eyebrow={<><OS /> CRM</>} title="Contacts" subtitle="People you do business with." />
      <div className={`grid grid-cols-1 gap-6 ${edit ? "lg:grid-cols-[1fr_340px]" : ""}`}>
        <div className="min-w-0">
          <form role="search" className="mb-4 flex gap-2"><label className="sr-only" htmlFor="q">Search contacts</label><input className="input" id="q" name="q" defaultValue={q} placeholder="Search name, email, phone or company" /><button className="btn-secondary">Search</button></form>
          {contacts.length ? (
            <ul className="space-y-3">
              {contacts.map((c) => (
                <li key={c.id}>
                  <Link href={`/crm/contacts/${c.id}`} className="card card-hover flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="text-[17px] text-ink">{c.name}{c.title && <span className="text-muted"> · {c.title}</span>}</p>
                      <p className="truncate text-sm text-muted-2">{[c.company?.name, c.phone, c.email].filter(Boolean).join(" · ") || "No details yet"}</p>
                    </div>
                    {c.deals.length > 0 && <span className="text-sm text-link">{c.deals.length} open deal{c.deals.length === 1 ? "" : "s"}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          ) : <Empty title={q ? "No contacts match." : "No contacts yet."}>Contacts are created when you convert a lead, or add one here.</Empty>}
        </div>
        {edit && (
          <section className="card self-start p-[22px]" aria-labelledby="add-h">
            <h2 id="add-h" className="mb-4 text-xl">Add contact</h2>
            <InfoForm action={saveContact} className="space-y-3">
              <div><label className="label" htmlFor="name">Name *</label><input className="input" id="name" name="name" required /></div>
              <div><label className="label" htmlFor="title">Job title</label><input className="input" id="title" name="title" /></div>
              <div><label className="label" htmlFor="companyId">Company</label>
                <select className="input" id="companyId" name="companyId" defaultValue=""><option value="">None</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
              <div><label className="label" htmlFor="phone">Mobile</label><input className="input" id="phone" name="phone" type="tel" placeholder="+91" /></div>
              <div><label className="label" htmlFor="email">Email</label><input className="input" id="email" name="email" type="email" /></div>
              <div><label className="label" htmlFor="city">City</label><input className="input" id="city" name="city" /></div>
              <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="force" value="1" className="h-4 w-4" /> Add anyway if it looks like a duplicate</label>
              <button className="btn-primary w-full">Add contact</button>
            </InfoForm>
          </section>
        )}
      </div>
    </>
  );
}
