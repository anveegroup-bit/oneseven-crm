import { LEAD_SOURCES } from "@/lib/crm";

type L = Partial<{ name: string; companyName: string | null; email: string | null; phone: string | null; city: string | null; source: string | null; estimatedValue: unknown; notes: string | null; ownerId: string | null }>;
const v = (x: unknown) => (x === null || x === undefined ? "" : String(x));

export function LeadFields({ d = {}, members, me }: { d?: L; members: { id: string; name: string }[]; me: string }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div><label className="label" htmlFor="name">Name *</label><input className="input" id="name" name="name" required defaultValue={v(d.name)} /></div>
      <div><label className="label" htmlFor="companyName">Company</label><input className="input" id="companyName" name="companyName" defaultValue={v(d.companyName)} /></div>
      <div><label className="label" htmlFor="phone">Mobile</label><input className="input" id="phone" name="phone" type="tel" placeholder="+91" defaultValue={v(d.phone)} /></div>
      <div><label className="label" htmlFor="email">Email</label><input className="input" id="email" name="email" type="email" defaultValue={v(d.email)} /></div>
      <div><label className="label" htmlFor="city">City</label><input className="input" id="city" name="city" defaultValue={v(d.city)} /></div>
      <div><label className="label" htmlFor="source">Source</label>
        <select className="input" id="source" name="source" defaultValue={v(d.source)}>
          <option value="">Not set</option>{LEAD_SOURCES.map((x) => <option key={x}>{x}</option>)}
          {d.source && !LEAD_SOURCES.includes(d.source) && <option>{d.source}</option>}
        </select></div>
      <div><label className="label" htmlFor="estimatedValue">Estimated value (₹)</label><input className="input" id="estimatedValue" name="estimatedValue" inputMode="numeric" defaultValue={v(d.estimatedValue === null || d.estimatedValue === undefined ? "" : Number(d.estimatedValue))} /></div>
      <div><label className="label" htmlFor="ownerId">Owner</label>
        <select className="input" id="ownerId" name="ownerId" defaultValue={d.ownerId ?? me}>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
      <div className="sm:col-span-2"><label className="label" htmlFor="notes">Requirement / notes</label><textarea className="input min-h-24" id="notes" name="notes" maxLength={2000} defaultValue={v(d.notes)} /></div>
    </div>
  );
}
