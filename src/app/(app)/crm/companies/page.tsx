import Link from "next/link";
import { canEdit, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { inr } from "@/lib/format";
import { InfoForm } from "@/components/info-form";
import { Empty, OS, PageHeader } from "@/components/ui";
import { saveCompany } from "../actions";

export const metadata = { title: "Companies" };

export default async function Companies() {
  const s = await requireSession({ app: "crm" });
  const companies = await db.company.findMany({
    where: { organizationId: s.org.id }, orderBy: { name: "asc" }, take: 500,
    include: { _count: { select: { contacts: true } }, deals: { where: { closedAt: null }, select: { value: true } } },
  });
  const edit = canEdit(s.role);
  return (
    <>
      <PageHeader eyebrow={<><OS /> CRM</>} title="Companies" subtitle="Businesses your contacts work for." />
      <div className={`grid grid-cols-1 gap-6 ${edit ? "lg:grid-cols-[1fr_340px]" : ""}`}>
        {companies.length ? (
          <ul className="min-w-0 space-y-3">
            {companies.map((c) => {
              const pipe = c.deals.reduce((n, d) => n + Number(d.value), 0);
              return (
                <li key={c.id}>
                  <Link href={`/crm/companies/${c.id}`} className="card card-hover flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="text-[17px] text-ink">{c.name}</p>
                      <p className="truncate text-sm text-muted-2">{[c.industry, c.city, `${c._count.contacts} contact${c._count.contacts === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</p>
                    </div>
                    {pipe > 0 && <span className="text-sm text-ink">{inr(pipe, { compact: true })} open</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <Empty title="No companies yet." />}
        {edit && (
          <section className="card self-start p-[22px]" aria-labelledby="add-h">
            <h2 id="add-h" className="mb-4 text-xl">Add company</h2>
            <InfoForm action={saveCompany} className="space-y-3">
              <div><label className="label" htmlFor="name">Name *</label><input className="input" id="name" name="name" required /></div>
              <div><label className="label" htmlFor="industry">Industry</label><input className="input" id="industry" name="industry" /></div>
              <div><label className="label" htmlFor="city">City</label><input className="input" id="city" name="city" /></div>
              <div><label className="label" htmlFor="phone">Phone</label><input className="input" id="phone" name="phone" type="tel" /></div>
              <div><label className="label" htmlFor="website">Website</label><input className="input" id="website" name="website" /></div>
              <div><label className="label" htmlFor="gstin">GSTIN</label><input className="input uppercase" id="gstin" name="gstin" maxLength={15} /></div>
              <button className="btn-primary w-full">Add company</button>
            </InfoForm>
          </section>
        )}
      </div>
    </>
  );
}
