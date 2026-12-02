import { requireSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { stagesFor } from "@/lib/crm-data";
import { InfoForm } from "@/components/info-form";
import { OS, PageHeader } from "@/components/ui";
import { saveStages, stageCommand } from "../actions";

export const metadata = { title: "Pipeline settings" };

export default async function Pipeline() {
  const s = await requireSession({ app: "crm", roles: ["OWNER", "ADMIN"] });
  const stages = await stagesFor(s.org.id);
  const counts = await db.deal.groupBy({ by: ["stageId"], where: { organizationId: s.org.id }, _count: true });
  const n = (id: string) => counts.find((c) => c.stageId === id)?._count ?? 0;
  return (
    <>
      <PageHeader eyebrow={<><OS /> CRM</>} title="Pipeline settings" subtitle="The stages a deal moves through, and how likely each stage is to close (used for the forecast)." />
      <div className="max-w-3xl space-y-6">
        <section className="card p-[22px]" aria-label="Order and remove stages">
          <h2 className="mb-3 text-xl">Order</h2>
          <ul className="divide-y divide-line">
            {stages.map((st, i) => (
              <li key={st.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <span className="text-ink">{i + 1}. {st.name} <span className="text-sm text-muted-2">· {n(st.id)} deal{n(st.id) === 1 ? "" : "s"}{st.kind !== "OPEN" ? " · closing stage" : ""}</span></span>
                {st.kind === "OPEN" && (
                  <form action={stageCommand} className="flex gap-3 text-sm">
                    <input type="hidden" name="id" value={st.id} />
                    <button name="cmd" value="up" className="link cursor-pointer" aria-label={`Move ${st.name} up`}>↑ Up</button>
                    <button name="cmd" value="down" className="link cursor-pointer" aria-label={`Move ${st.name} down`}>↓ Down</button>
                    {n(st.id) === 0 && <button name="cmd" value="delete" className="cursor-pointer text-bad hover:underline" aria-label={`Delete ${st.name}`}>Delete</button>}
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
        <InfoForm action={saveStages} reset={false} className="card space-y-4 p-[22px]">
          <h2 className="text-xl">Names and probabilities</h2>
          {stages.map((st) => (
            <div key={st.id} className="grid grid-cols-[1fr_110px] gap-3">
              <div><label className="label" htmlFor={`name-${st.id}`}>Stage name</label><input className="input" id={`name-${st.id}`} name={`name-${st.id}`} defaultValue={st.name} required maxLength={40} /></div>
              <div><label className="label" htmlFor={`prob-${st.id}`}>Likely %</label><input className="input" id={`prob-${st.id}`} name={`prob-${st.id}`} type="number" min="0" max="100" defaultValue={st.probability} disabled={st.kind !== "OPEN"} /></div>
            </div>
          ))}
          <div className="grid grid-cols-[1fr_110px] gap-3 border-t border-line pt-4">
            <div><label className="label" htmlFor="newName">Add a stage (before Won/Lost)</label><input className="input" id="newName" name="newName" maxLength={40} placeholder="e.g. Site visit" /></div>
            <div><label className="label" htmlFor="newProb">Likely %</label><input className="input" id="newProb" name="newProb" type="number" min="0" max="100" defaultValue={50} /></div>
          </div>
          <button className="btn-primary">Save pipeline</button>
        </InfoForm>
      </div>
    </>
  );
}
