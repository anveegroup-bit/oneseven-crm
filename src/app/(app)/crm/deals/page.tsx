import Link from "next/link";
import { canEdit, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { stagesFor } from "@/lib/crm-data";
import { weightedForecast } from "@/lib/crm";
import { date, inr } from "@/lib/format";
import { OS, PageHeader } from "@/components/ui";

export const metadata = { title: "Deals" };

export default async function Deals({ searchParams }: { searchParams: Promise<{ mine?: string }> }) {
  const s = await requireSession({ app: "crm" });
  const { mine } = await searchParams;
  const stages = await stagesFor(s.org.id);
  const since = new Date(Date.now() - 30 * 864e5);
  const deals = await db.deal.findMany({
    where: { organizationId: s.org.id, ...(mine && { ownerId: s.user.id }), OR: [{ closedAt: null }, { closedAt: { gte: since } }] },
    orderBy: [{ expectedCloseDate: "asc" }, { createdAt: "desc" }],
    include: { contact: { select: { name: true } }, company: { select: { name: true } }, owner: { select: { name: true } } },
  });
  const open = deals.filter((d) => !d.closedAt);
  const prob = new Map(stages.map((x) => [x.id, x.probability]));
  const forecast = weightedForecast(open.map((d) => ({ value: Number(d.value), probability: prob.get(d.stageId) ?? 0 })));
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  return (
    <>
      <PageHeader
        eyebrow={<><OS /> CRM</>}
        title="Deals"
        subtitle={`${open.length} open · ${inr(open.reduce((n, d) => n + Number(d.value), 0), { compact: true })} in pipeline · ${inr(forecast, { compact: true })} weighted`}
        actions={<>
          <Link href={mine ? "/crm/deals" : "/crm/deals?mine=1"} className="btn-secondary">{mine ? "Everyone's deals" : "My deals"}</Link>
          {canEdit(s.role) && <Link href="/crm/deals/new" className="btn-primary">New deal</Link>}
        </>}
      />
      <p className="mb-3 text-sm text-muted-2 sm:hidden">Swipe sideways to see every stage.</p>
      <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
        {stages.map((st) => {
          const items = deals.filter((d) => d.stageId === st.id);
          const total = items.reduce((n, d) => n + Number(d.value), 0);
          return (
            <section key={st.id} className="w-[78vw] max-w-72 shrink-0 snap-start sm:w-64" aria-label={st.name}>
              <div className="mb-2 px-1">
                <h2 className="flex items-baseline justify-between text-[15px]">
                  <span>{st.name} <span className="text-muted-2">{items.length}</span></span>
                  <span className="text-xs text-muted-2">{inr(total, { compact: true })}</span>
                </h2>
                <p className="text-xs text-muted-2">{st.kind === "OPEN" ? `${st.probability}% likely` : "Last 30 days"}</p>
              </div>
              <ul className="space-y-2">
                {items.map((d) => (
                  <li key={d.id}>
                    <Link href={`/crm/deals/${d.id}`} className="card card-hover block p-3.5">
                      <p className="text-[15px] text-ink">{d.title}</p>
                      <p className="mt-0.5 truncate text-xs text-muted-2">{[d.company?.name, d.contact?.name].filter(Boolean).join(" · ") || "No contact"}</p>
                      <div className="mt-2 flex items-baseline justify-between">
                        <span className="text-[15px]">{inr(d.value, { compact: true })}</span>
                        {d.expectedCloseDate && !d.closedAt && (
                          <span className={`text-xs ${d.expectedCloseDate < today ? "text-bad" : "text-muted-2"}`}>{d.expectedCloseDate < today ? "Late · " : ""}{date(d.expectedCloseDate)}</span>
                        )}
                      </div>
                    </Link>
                  </li>
                ))}
                {!items.length && <li className="rounded-[14px] border border-dashed border-line-2 p-4 text-center text-xs text-muted-2">No deals</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
