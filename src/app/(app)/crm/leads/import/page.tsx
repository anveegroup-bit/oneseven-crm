import { requireSession } from "@/lib/auth";
import { membersFor } from "@/lib/crm-data";
import { InfoForm } from "@/components/info-form";
import { OS, PageHeader } from "@/components/ui";
import { importLeads } from "../../actions";

export const metadata = { title: "Import leads" };

export default async function ImportLeads() {
  const s = await requireSession({ app: "crm", roles: ["OWNER", "ADMIN", "MANAGER"] });
  const members = await membersFor(s.org.id);
  return (
    <>
      <PageHeader eyebrow={<><OS /> CRM</>} title="Import leads" subtitle="From a spreadsheet, IndiaMART or JustDial export, or a website form download." crumbs={[{ href: "/crm/leads", label: "Leads" }]} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <InfoForm action={importLeads} className="card space-y-4 p-[22px] sm:p-[30px]">
          <div>
            <label className="label" htmlFor="file">CSV file (up to 2 MB)</label>
            <input className="input py-2" id="file" name="file" type="file" accept=".csv,text/csv" />
          </div>
          <div>
            <label className="label" htmlFor="text">Or paste rows, with the column names in the first row</label>
            <textarea className="input min-h-40 font-mono text-sm" id="text" name="text" placeholder={"Name,Mobile,Email,Company,City\nAsha Patil,9822011111,asha@example.com,Patil Exports,Pune"} />
          </div>
          <div>
            <label className="label" htmlFor="ownerId">Give the new leads to</label>
            <select className="input" id="ownerId" name="ownerId" defaultValue={s.user.id}>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
          </div>
          <button className="btn-primary">Import leads</button>
        </InfoForm>
        <aside className="card self-start p-[22px] text-[15px] text-ink-2">
          <h2 className="mb-2 text-xl text-ink">Columns we recognise</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Name / Full name / Contact name</li><li>Mobile / Phone / WhatsApp</li><li>Email / E-mail</li>
            <li>Company / Organisation / Business</li><li>City / Location</li><li>Source</li>
            <li>Value / Budget / Amount</li><li>Notes / Remarks / Requirement</li>
          </ul>
          <p className="mt-3 text-sm text-muted">Rows with the same email or mobile number as an existing lead or contact are skipped, so importing the same file twice is safe.</p>
        </aside>
      </div>
    </>
  );
}
