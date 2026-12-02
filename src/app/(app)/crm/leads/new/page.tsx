import { requireSession } from "@/lib/auth";
import { membersFor } from "@/lib/crm-data";
import { ActionForm } from "@/components/action-form";
import { LeadFields } from "@/components/lead-form-fields";
import { OS, PageHeader } from "@/components/ui";
import { saveLead } from "../../actions";

export const metadata = { title: "New lead" };

export default async function NewLead() {
  const s = await requireSession({ app: "crm", roles: ["OWNER", "ADMIN", "MANAGER", "AGENT"] });
  const members = await membersFor(s.org.id);
  return (
    <>
      <PageHeader eyebrow={<><OS /> CRM</>} title="New lead" crumbs={[{ href: "/crm/leads", label: "Leads" }]} />
      <ActionForm action={saveLead} resetOnSuccess={false} className="card max-w-3xl space-y-5 p-[22px] sm:p-[30px]">
        <LeadFields members={members} me={s.user.id} />
        <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="force" value="1" className="h-4 w-4" /> Add anyway if it looks like a duplicate</label>
        <button className="btn-primary">Save lead</button>
      </ActionForm>
    </>
  );
}
