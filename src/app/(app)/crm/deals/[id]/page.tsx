import Link from "next/link";
import { notFound } from "next/navigation";
import { canEdit, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { membersFor, stagesFor } from "@/lib/crm-data";
import { date, inr } from "@/lib/format";
import { InfoForm } from "@/components/info-form";
import { ActivityComposer, FollowUps, ReachOut, StageChip, Timeline } from "@/components/crm-ui";
import { OS, PageHeader } from "@/components/ui";
import { moveDeal } from "../../actions";

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession({ app: "crm" });
  const deal = await db.deal.findFirst({
    where: { id, organizationId: s.org.id },
    include: {
      stage: true, contact: true, company: true, owner: { select: { name: true } },
      activities: { orderBy: { createdAt: "desc" }, include: { author: { select: { name: true } }, assignee: { select: { name: true } } } },
    },
  });
  if (!deal) notFound();
  const edit = canEdit(s.role);
  const [stages, members] = await Promise.all([stagesFor(s.org.id), edit ? membersFor(s.org.id) : Promise.resolve([])]);
  const idx = stages.findIndex((x) => x.id === deal.stageId);
  const openStages = stages.filter((x) => x.kind === "OPEN");
  return (
    <>
      <PageHeader
        eyebrow={<><OS /> CRM · Deal</>}
        title={deal.title}
        subtitle={`${inr(deal.value)}${deal.company ? ` · ${deal.company.name}` : ""}`}
        crumbs={[{ href: "/crm/deals", label: "Deals" }]}
        actions={<StageChip stage={deal.stage} />}
      />
      <ol className="mb-6 flex flex-wrap gap-1.5" aria-label="Pipeline progress">
        {openStages.map((st) => {
          const reached = deal.stage.kind === "WON" || stages.findIndex((x) => x.id === st.id) <= idx;
          return (
            <li key={st.id} aria-current={st.id === deal.stageId ? "step" : undefined}
              className={`rounded-full px-3 py-1 text-[13px] ${st.id === deal.stageId ? "bg-blue text-white" : reached && deal.stage.kind !== "LOST" ? "bg-blue/25 text-ink" : "bg-soft text-muted-2"}`}>
              {st.name}
            </li>
          );
        })}
      </ol>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          <section className="card p-[22px]">
            <h2 className="text-xl">Details</h2>
            <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
              <div><dt className="text-muted-2">Value</dt><dd>{inr(deal.value)}</dd></div>
              <div><dt className="text-muted-2">Weighted ({deal.stage.probability}%)</dt><dd>{inr((Number(deal.value) * deal.stage.probability) / 100)}</dd></div>
              <div><dt className="text-muted-2">Expected close</dt><dd>{date(deal.expectedCloseDate)}</dd></div>
              <div><dt className="text-muted-2">Contact</dt><dd>{deal.contact ? <Link className="link" href={`/crm/contacts/${deal.contact.id}`}>{deal.contact.name}</Link> : "—"}</dd></div>
              <div><dt className="text-muted-2">Company</dt><dd>{deal.company ? <Link className="link" href={`/crm/companies/${deal.company.id}`}>{deal.company.name}</Link> : "—"}</dd></div>
              <div><dt className="text-muted-2">Owner</dt><dd>{deal.owner?.name ?? "—"}</dd></div>
              {deal.closedAt && <div><dt className="text-muted-2">Closed</dt><dd>{date(deal.closedAt)}</dd></div>}
              {deal.source && <div><dt className="text-muted-2">Source</dt><dd>{deal.source}</dd></div>}
            </dl>
            {deal.lostReason && <p className="mt-4 text-sm text-bad">Lost: {deal.lostReason}</p>}
          </section>
          {edit && (
            <section className="card p-[22px]"><h2 className="mb-3 text-xl">Log or schedule</h2>
              <ActivityComposer link={{ dealId: deal.id, ...(deal.contactId ? { contactId: deal.contactId } : {}) }} members={members} me={s.user.id} />
            </section>
          )}
          <section className="card p-[22px]"><h2 className="text-xl">Timeline</h2>
            <FollowUps items={deal.activities} canEdit={edit} />
            <Timeline items={deal.activities} />
          </section>
        </div>
        <aside className="order-first space-y-5 lg:order-last">
          {edit && (
            <section className="card p-[22px]" aria-labelledby="mv-h">
              <h2 id="mv-h" className="mb-3 text-xl">Move deal</h2>
              <InfoForm action={moveDeal} reset={false} className="space-y-3">
                <input type="hidden" name="id" value={deal.id} />
                <div><label className="label" htmlFor="stageId">To stage</label>
                  <select className="input" id="stageId" name="stageId" defaultValue={stages[idx + 1]?.id ?? ""}>
                    {stages.filter((x) => x.id !== deal.stageId).map((x) => <option key={x.id} value={x.id}>{x.kind === "WON" ? "✓ " : x.kind === "LOST" ? "✕ " : ""}{x.name}</option>)}
                  </select></div>
                <div><label className="label" htmlFor="lostReason">Reason (needed when lost)</label><input className="input" id="lostReason" name="lostReason" maxLength={200} placeholder="e.g. Chose a cheaper vendor" /></div>
                <button className="btn-primary w-full">Move</button>
              </InfoForm>
            </section>
          )}
          {edit && deal.contact && (
            <section className="card p-[22px]"><h2 className="mb-3 text-xl">Reach {deal.contact.name.split(" ")[0]}</h2>
              <ReachOut to="contact" id={deal.contact.id} name={deal.contact.name} email={deal.contact.email} phone={deal.contact.phone} orgName={s.org.name} />
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
