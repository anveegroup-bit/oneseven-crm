import Link from "next/link";
import { notFound } from "next/navigation";
import { canEdit, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { membersFor } from "@/lib/crm-data";
import { date, inr } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { InfoForm } from "@/components/info-form";
import { LeadFields } from "@/components/lead-form-fields";
import { ActivityComposer, FollowUps, LeadBadge, ReachOut, Timeline } from "@/components/crm-ui";
import { OS, PageHeader } from "@/components/ui";
import { convertLead, saveLead, setLeadStatus } from "../../actions";

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession({ app: "crm" });
  const lead = await db.lead.findFirst({
    where: { id, organizationId: s.org.id },
    include: { owner: { select: { name: true } }, activities: { orderBy: { createdAt: "desc" }, include: { author: { select: { name: true } }, assignee: { select: { name: true } } } } },
  });
  if (!lead) notFound();
  const edit = canEdit(s.role);
  const members = edit ? await membersFor(s.org.id) : [];
  const converted = lead.status === "CONVERTED";
  const in30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  return (
    <>
      <PageHeader
        eyebrow={<><OS /> CRM · Lead</>}
        title={lead.name}
        subtitle={[lead.companyName, lead.city, lead.source && `via ${lead.source}`].filter(Boolean).join(" · ") || undefined}
        crumbs={[{ href: "/crm/leads", label: "Leads" }]}
        actions={<LeadBadge status={lead.status} />}
      />
      {converted && (
        <p role="status" className="mb-6 rounded-[10px] border border-ok/30 bg-ok/10 px-4 py-3 text-[15px] text-ok">
          Converted on {date(lead.convertedAt)}.{" "}
          {lead.convertedDealId && <Link className="link" href={`/crm/deals/${lead.convertedDealId}`}>Open the deal</Link>}
          {lead.convertedContactId && <> · <Link className="link" href={`/crm/contacts/${lead.convertedContactId}`}>Open the contact</Link></>}
        </p>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          <section className="card p-[22px]" aria-labelledby="sum-h">
            <h2 id="sum-h" className="text-xl">Details</h2>
            <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              {[["Mobile", lead.phone], ["Email", lead.email], ["Company", lead.companyName], ["City", lead.city], ["Source", lead.source],
                ["Estimated value", lead.estimatedValue ? inr(lead.estimatedValue) : null], ["Owner", lead.owner?.name], ["Added", date(lead.createdAt)]].map(([k, v]) => (
                <div key={k}><dt className="text-muted-2">{k}</dt><dd className="break-words text-ink">{v || "—"}</dd></div>
              ))}
            </dl>
            {lead.notes && <p className="mt-4 whitespace-pre-line rounded-[10px] bg-soft p-3 text-[15px] text-ink-2">{lead.notes}</p>}
            {lead.unqualifiedReason && <p className="mt-4 text-sm text-bad">Unqualified: {lead.unqualifiedReason}</p>}
            {edit && !converted && (
              <details className="mt-5 border-t border-line pt-4">
                <summary className="link cursor-pointer text-sm">Edit details</summary>
                <ActionForm action={saveLead} resetOnSuccess={false} className="mt-4 space-y-4">
                  <input type="hidden" name="id" value={lead.id} />
                  <LeadFields d={lead} members={members} me={s.user.id} />
                  <button className="btn-primary">Save changes</button>
                </ActionForm>
              </details>
            )}
          </section>

          {edit && !converted && (
            <section className="card p-[22px]" aria-labelledby="log-h">
              <h2 id="log-h" className="mb-3 text-xl">Log or schedule</h2>
              <ActivityComposer link={{ leadId: lead.id }} members={members} me={s.user.id} />
            </section>
          )}

          <section className="card p-[22px]" aria-labelledby="tl-h">
            <h2 id="tl-h" className="text-xl">Timeline</h2>
            <FollowUps items={lead.activities} canEdit={edit} />
            <Timeline items={lead.activities} />
          </section>
        </div>

        <aside className="order-first space-y-5 lg:order-last">
          {edit && !converted && (
            <section className="card p-[22px]" aria-labelledby="conv-h">
              <h2 id="conv-h" className="text-xl">Convert to deal</h2>
              <p className="mt-1 mb-3 text-sm text-muted">Creates a contact{lead.companyName ? ", company" : ""} and a deal, and moves this lead&apos;s history over.</p>
              <ActionForm action={convertLead} resetOnSuccess={false} className="space-y-3">
                <input type="hidden" name="id" value={lead.id} />
                <div><label className="label" htmlFor="dealTitle">Deal title</label><input className="input" id="dealTitle" name="dealTitle" required defaultValue={`${lead.companyName ?? lead.name} – new business`} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="label" htmlFor="dealValue">Value (₹)</label><input className="input" id="dealValue" name="dealValue" type="number" min="0" step="1" required defaultValue={lead.estimatedValue ? Number(lead.estimatedValue) : ""} /></div>
                  <div><label className="label" htmlFor="expectedCloseDate">Expected close</label><input className="input" id="expectedCloseDate" name="expectedCloseDate" type="date" defaultValue={in30} /></div>
                </div>
                <button className="btn-primary w-full">Convert</button>
              </ActionForm>
            </section>
          )}
          {edit && !converted && (
            <section className="card p-[22px]" aria-labelledby="st-h">
              <h2 id="st-h" className="mb-3 text-xl">Status</h2>
              <InfoForm action={setLeadStatus} reset={false} className="space-y-3">
                <input type="hidden" name="id" value={lead.id} />
                <div><label className="label" htmlFor="status">Status</label>
                  <select className="input" id="status" name="status" defaultValue={lead.status}>
                    <option value="NEW">New</option><option value="CONTACTED">Contacted</option><option value="QUALIFIED">Qualified</option><option value="UNQUALIFIED">Unqualified</option>
                  </select></div>
                <div><label className="label" htmlFor="reason">Reason (if unqualified)</label><input className="input" id="reason" name="reason" maxLength={200} defaultValue={lead.unqualifiedReason ?? ""} /></div>
                <button className="btn-secondary w-full">Update status</button>
              </InfoForm>
            </section>
          )}
          {edit && (
            <section className="card p-[22px]" aria-labelledby="ro-h">
              <h2 id="ro-h" className="mb-3 text-xl">Reach out</h2>
              <ReachOut to="lead" id={lead.id} name={lead.name} email={lead.email} phone={lead.phone} orgName={s.org.name} />
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
