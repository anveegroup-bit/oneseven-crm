import Link from "next/link";
import type { Activity, LeadStatus, Stage } from "@prisma/client";
import { dateTime, date } from "@/lib/format";
import { whatsappLink } from "@/lib/crm";
import { InfoForm } from "./info-form";
import { addActivity, openWhatsapp, sendCrmEmail, toggleDone } from "@/app/(app)/crm/actions";

export function Chip({ label, dot }: { label: string; dot: string }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-line bg-[rgba(127,140,170,0.08)] px-3 py-1 text-[13px] whitespace-nowrap text-ink">
      <i aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: dot }} />
      {label}
    </span>
  );
}

export const LEAD_STATUS: Record<LeadStatus, { label: string; dot: string }> = {
  NEW: { label: "New", dot: "#9AA7BC" },
  CONTACTED: { label: "Contacted", dot: "#82A8FF" },
  QUALIFIED: { label: "Qualified", dot: "#2DD4BF" },
  UNQUALIFIED: { label: "Unqualified", dot: "#FF9A8A" },
  CONVERTED: { label: "Converted", dot: "#4FD1A5" },
};
export const LeadBadge = ({ status }: { status: LeadStatus }) => <Chip {...LEAD_STATUS[status]} />;

export function StageChip({ stage }: { stage: Pick<Stage, "name" | "kind"> }) {
  return <Chip label={stage.name} dot={stage.kind === "WON" ? "#4FD1A5" : stage.kind === "LOST" ? "#FF9A8A" : "#82A8FF"} />;
}

const KIND_LABEL: Record<string, string> = { NOTE: "Note", CALL: "Call", MEETING: "Meeting", TASK: "Task", EMAIL: "Email", WHATSAPP: "WhatsApp", SYSTEM: "Update" };

type TimelineItem = Activity & { author: { name: string } | null; assignee: { name: string } | null };

/** Everything that happened on a record, newest first. Open follow-ups are shown separately. */
export function Timeline({ items }: { items: TimelineItem[] }) {
  const done = items.filter((a) => a.doneAt);
  if (!done.length) return <p className="mt-3 text-muted">Nothing here yet.</p>;
  return (
    <ol className="mt-3 space-y-3">
      {done.map((a) => (
        <li key={a.id} className="border-l-2 border-line pl-3.5 text-[15px]">
          <p className="text-ink">
            {a.kind !== "SYSTEM" && <span className="mr-1.5 text-link">{KIND_LABEL[a.kind]}:</span>}
            {a.subject}
          </p>
          {a.body && <p className="mt-0.5 whitespace-pre-line text-sm text-ink-2">{a.body}</p>}
          <p className="text-xs text-muted-2">{a.author?.name ?? "System"} · {dateTime(a.doneAt!)}</p>
        </li>
      ))}
    </ol>
  );
}

export function FollowUps({ items, canEdit }: { items: TimelineItem[]; canEdit: boolean }) {
  const open = items.filter((a) => a.dueAt && !a.doneAt).sort((a, b) => a.dueAt!.getTime() - b.dueAt!.getTime());
  if (!open.length) return null;
  const now = new Date();
  return (
    <ul className="mt-3 space-y-2" aria-label="Open follow-ups">
      {open.map((a) => (
        <li key={a.id} className="flex items-start gap-3 rounded-[10px] bg-soft px-3 py-2.5">
          {canEdit && (
            <form action={toggleDone}>
              <input type="hidden" name="id" value={a.id} />
              <button className="mt-0.5 h-5 w-5 cursor-pointer rounded-full border border-line-2 hover:border-focus" aria-label={`Mark "${a.subject}" done`} />
            </form>
          )}
          <div className="min-w-0">
            <p className="text-[15px] text-ink">{KIND_LABEL[a.kind]}: {a.subject}</p>
            <p className={`text-xs ${a.dueAt! < now ? "text-bad" : "text-muted-2"}`}>{a.dueAt! < now ? "Overdue · " : ""}Due {dateTime(a.dueAt!)} · {a.assignee?.name ?? "Unassigned"}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Log a note/call/meeting, or schedule a follow-up by giving it a date. */
export function ActivityComposer({ link, members, me }: { link: Partial<Record<"leadId" | "contactId" | "companyId" | "dealId", string>>; members: { id: string; name: string }[]; me: string }) {
  return (
    <InfoForm action={addActivity} className="space-y-3">
      {Object.entries(link).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[150px_1fr]">
        <div>
          <label className="label" htmlFor="kind">Type</label>
          <select className="input" id="kind" name="kind" defaultValue="CALL">
            <option value="CALL">Call</option><option value="MEETING">Meeting</option><option value="NOTE">Note</option><option value="TASK">Task</option>
          </select>
        </div>
        <div><label className="label" htmlFor="subject">What happened, or what to do</label><input className="input" id="subject" name="subject" required maxLength={200} placeholder="e.g. Discussed pricing, wants a demo" /></div>
      </div>
      <div><label className="label" htmlFor="body">Details (optional)</label><textarea className="input min-h-20" id="body" name="body" maxLength={4000} /></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="dueAt">Follow-up on (leave empty to just log it)</label>
          <input className="input" id="dueAt" name="dueAt" type="datetime-local" />
        </div>
        <div>
          <label className="label" htmlFor="assigneeId">Assigned to</label>
          <select className="input" id="assigneeId" name="assigneeId" defaultValue={me}>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        </div>
      </div>
      <button className="btn-primary">Save</button>
    </InfoForm>
  );
}

/** Email, WhatsApp and phone for a lead or contact. */
export function ReachOut({ to, id, name, email, phone, orgName }: { to: "lead" | "contact"; id: string; name: string; email: string | null; phone: string | null; orgName: string }) {
  const first = name.split(" ")[0];
  const greeting = `Hi ${first}, this is regarding your enquiry with ${orgName}. `;
  const wa = whatsappLink(phone, greeting);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {phone && <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="btn-secondary min-h-10 px-4 text-sm">Call {phone}</a>}
      </div>
      {wa ? (
        <form action={openWhatsapp} className="space-y-2">
          <input type="hidden" name="to" value={to} /><input type="hidden" name="id" value={id} />
          <label className="label" htmlFor="wa-text">WhatsApp message</label>
          <textarea className="input min-h-20" id="wa-text" name="text" defaultValue={greeting} maxLength={1000} required />
          <button className="btn min-h-10 w-full bg-[#0E7A3F] px-4 text-sm text-white hover:bg-[#0A6634]">Open in WhatsApp</button>
          <p className="text-xs text-muted-2">Opens WhatsApp with this message ready to send, and saves it to the timeline.</p>
        </form>
      ) : phone ? <p className="text-sm text-muted-2">{phone} doesn&apos;t look like a mobile number, so WhatsApp isn&apos;t available.</p> : null}
      {email ? (
        <details>
          <summary className="link cursor-pointer text-sm">Send an email to {email}</summary>
          <InfoForm action={sendCrmEmail} className="mt-3 space-y-2">
            <input type="hidden" name="to" value={to} /><input type="hidden" name="id" value={id} />
            <div><label className="label" htmlFor="em-subject">Subject</label><input className="input" id="em-subject" name="subject" required maxLength={200} /></div>
            <div><label className="label" htmlFor="em-body">Message</label><textarea className="input min-h-28" id="em-body" name="body" required defaultValue={`Dear ${first},\n\n`} /></div>
            <button className="btn-primary w-full">Send email</button>
          </InfoForm>
        </details>
      ) : <p className="text-sm text-muted-2">No email address.</p>}
    </div>
  );
}

export function RecordLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="text-ink hover:text-link">{children}</Link>;
}

export const fmtDate = date;
