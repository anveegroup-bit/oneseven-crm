import Link from "next/link";
import { canEdit, requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { stagesFor } from "@/lib/crm-data";
import { weightedForecast, winRate } from "@/lib/crm";
import { inr } from "@/lib/format";
import { OS, PageHeader, Stat } from "@/components/ui";

export const metadata = { title: "CRM" };

export default async function CrmHome({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const s = await requireSession({ app: "crm" });
  const org = s.org.id;
  const { notice } = await searchParams;
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const stages = await stagesFor(org);
  const won = stages.find((x) => x.kind === "WON")!, lost = stages.find((x) => x.kind === "LOST")!;
  const [open, wonMonth, lostMonth, newLeads, leadSources, due, owners] = await Promise.all([
    db.deal.findMany({ where: { organizationId: org, closedAt: null }, select: { value: true, stageId: true, ownerId: true } }),
    db.deal.findMany({ where: { organizationId: org, stageId: won.id, closedAt: { gte: monthStart } }, select: { value: true, ownerId: true } }),
    db.deal.count({ where: { organizationId: org, stageId: lost.id, closedAt: { gte: monthStart } } }),
    db.lead.count({ where: { organizationId: org, createdAt: { gte: monthStart } } }),
    db.lead.groupBy({ by: ["source"], where: { organizationId: org, createdAt: { gte: monthStart } }, _count: true, orderBy: { _count: { source: "desc" } }, take: 6 }),
    db.activity.count({ where: { organizationId: org, assigneeId: s.user.id, doneAt: null, dueAt: { lte: new Date(new Date().setHours(23, 59, 59, 999)) } } }),
    db.membership.findMany({ where: { organizationId: org }, include: { user: { select: { id: true, name: true } } } }),
  ]);
  const prob = new Map(stages.map((x) => [x.id, x.probability]));
  const pipeline = open.reduce((n, d) => n + Number(d.value), 0);
  const forecast = weightedForecast(open.map((d) => ({ value: Number(d.value), probability: prob.get(d.stageId) ?? 0 })));
  const wonValue = wonMonth.reduce((n, d) => n + Number(d.value), 0);
  const rate = winRate(wonMonth.length, lostMonth);
  const byStage = stages.filter((x) => x.kind === "OPEN").map((st) => {
    const ds = open.filter((d) => d.stageId === st.id);
    return { name: st.name, count: ds.length, value: ds.reduce((n, d) => n + Number(d.value), 0) };
  });
  const maxStage = Math.max(1, ...byStage.map((x) => x.value));
  const board = owners.map((m) => ({
    name: m.user.name,
    won: wonMonth.filter((d) => d.ownerId === m.user.id).reduce((n, d) => n + Number(d.value), 0),
    open: open.filter((d) => d.ownerId === m.user.id).reduce((n, d) => n + Number(d.value), 0),
  })).filter((x) => x.won || x.open).sort((a, b) => b.won - a.won || b.open - a.open);
  const maxSrc = Math.max(1, ...leadSources.map((x) => x._count));
  return (
    <>
      <PageHeader eyebrow={<><OS /> CRM</>} title="Dashboard" subtitle="Pipeline, wins and follow-ups at a glance."
        actions={canEdit(s.role) ? <><Link href="/crm/leads/new" className="btn-secondary">New lead</Link><Link href="/crm/deals/new" className="btn-primary">New deal</Link></> : undefined} />
      {notice && (
        <p role="status" className={`mb-6 rounded-[10px] border px-4 py-3 text-[15px] ${notice === "denied" ? "border-amber-300/30 bg-amber-400/10 text-amber-200" : "border-ok/30 bg-ok/10 text-ok"}`}>
          {notice === "reset" ? "Your password has been changed." : notice === "welcome" ? `Welcome to ${s.org.name}!` : "Your role doesn't have access to that page."}
        </p>
      )}
      {due > 0 && (
        <Link href="/crm/followups" className="mb-6 block rounded-[14px] border border-amber-300/30 bg-amber-400/10 px-5 py-4 text-amber-100 hover:border-amber-300/60">
          You have {due} follow-up{due === 1 ? "" : "s"} due today or overdue →
        </Link>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Open pipeline" value={inr(pipeline, { compact: true })} hint={`${open.length} deals`} />
        <Stat label="Weighted forecast" value={inr(forecast, { compact: true })} hint="Value × stage probability" />
        <Stat label="Won this month" value={inr(wonValue, { compact: true })} hint={`${wonMonth.length} deals`} />
        <Stat label="Win rate this month" value={rate === null ? "—" : `${rate}%`} hint={`${newLeads} new leads this month`} />
      </div>
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="card p-[22px]" aria-labelledby="st-h">
          <h2 id="st-h" className="text-xl">Pipeline by stage</h2>
          <ul className="mt-4 space-y-3">
            {byStage.map((b) => (
              <li key={b.name} className="grid grid-cols-[120px_1fr_80px] items-center gap-3 text-sm">
                <span className="truncate text-ink-2">{b.name} <span className="text-muted-2">{b.count}</span></span>
                <span className="h-2 rounded-full bg-line"><span className="block h-2 rounded-full bg-focus" style={{ width: `${(b.value / maxStage) * 100}%` }} /></span>
                <span className="text-right">{inr(b.value, { compact: true })}</span>
              </li>
            ))}
          </ul>
          <Link href="/crm/deals" className="link mt-4 inline-block text-sm">Open the board →</Link>
        </section>
        <section className="card p-[22px]" aria-labelledby="lb-h">
          <h2 id="lb-h" className="text-xl">Team this month</h2>
          {board.length ? (
            <div className="relative mt-3 overflow-x-auto">
              <table className="w-full min-w-[320px] text-sm">
                <thead><tr className="text-left text-muted"><th className="pb-2 font-normal">Person</th><th className="pb-2 text-right font-normal">Won</th><th className="pb-2 text-right font-normal">Open</th></tr></thead>
                <tbody className="divide-y divide-line">{board.map((b) => <tr key={b.name}><td className="py-2">{b.name}</td><td className="py-2 text-right">{inr(b.won, { compact: true })}</td><td className="py-2 text-right text-muted">{inr(b.open, { compact: true })}</td></tr>)}</tbody>
              </table>
            </div>
          ) : <p className="mt-3 text-muted">No deals yet.</p>}
        </section>
      </div>
      <section className="card mt-6 p-[22px]" aria-labelledby="src-h">
        <h2 id="src-h" className="text-xl">Where this month&apos;s leads came from</h2>
        {leadSources.length ? (
          <ul className="mt-4 space-y-3">
            {leadSources.map((x) => (
              <li key={x.source ?? "none"} className="grid grid-cols-[120px_1fr_40px] items-center gap-3 text-sm">
                <span className="truncate text-ink-2">{x.source ?? "Not set"}</span>
                <span className="h-2 rounded-full bg-line"><span className="block h-2 rounded-full bg-focus" style={{ width: `${(x._count / maxSrc) * 100}%` }} /></span>
                <span className="text-right">{x._count}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-muted">No leads this month yet.</p>}
      </section>
    </>
  );
}
