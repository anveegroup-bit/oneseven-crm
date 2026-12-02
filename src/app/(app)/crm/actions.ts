"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActivityKind, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/auth";
import { crmCtx } from "@/lib/crm-actions-shared";
import { stagesFor } from "@/lib/crm-data";
import { dedupeKeys, leadsFromCsv, whatsappLink } from "@/lib/crm";
import { sendMail } from "@/lib/mailer";
import type { ActionState } from "@/components/action-form";

const fail = (e: unknown): ActionState => ({ error: e instanceof Error ? e.message : "Something went wrong." });
const opt = z.string().trim().max(500).optional().transform((v) => (v ? v : null));
const optEmail = z.string().trim().toLowerCase().email("Enter a valid email.").optional().or(z.literal("")).transform((v) => v || null);
const optPhone = z.string().trim().regex(/^[0-9+()\s-]{8,20}$/, "Enter a valid phone number.").optional().or(z.literal("")).transform((v) => v || null);
const optMoney = z.string().optional().transform((v) => (v && v.trim() ? Number(v.replace(/[₹,\s]/g, "")) : null))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v < 1e11), "Enter a valid amount.");
const optDate = z.string().optional().transform((v) => (v ? new Date(v + "T00:00:00") : null));

async function checkOwner(orgId: string, ownerId: string | null) {
  if (ownerId && !(await db.membership.findFirst({ where: { organizationId: orgId, userId: ownerId } }))) throw new Error("Unknown team member.");
}

async function logSystem(orgId: string, userId: string, subject: string, link: Partial<Record<"leadId" | "contactId" | "companyId" | "dealId", string>>) {
  await db.activity.create({ data: { organizationId: orgId, kind: "SYSTEM", subject, doneAt: new Date(), authorId: userId, ...link } });
}

// ───────────── Leads ─────────────

const leadSchema = z.object({
  name: z.string().trim().min(2, "Enter the lead's name.").max(120),
  companyName: opt, email: optEmail, phone: optPhone, city: opt, source: opt,
  estimatedValue: optMoney, notes: z.string().trim().max(2000).optional().transform((v) => v || null),
  ownerId: opt,
});

export async function saveLead(_: ActionState, fd: FormData): Promise<ActionState> {
  let id: string;
  try {
    const s = await crmCtx();
    const p = leadSchema.safeParse(Object.fromEntries(fd));
    if (!p.success) return { error: p.error.issues[0].message };
    await checkOwner(s.org.id, p.data.ownerId);
    const editId = fd.get("id") ? String(fd.get("id")) : null;
    if (editId) {
      const r = await db.lead.updateMany({ where: { id: editId, organizationId: s.org.id }, data: p.data });
      if (!r.count) return { error: "Lead not found." };
      revalidatePath(`/crm/leads/${editId}`);
      return { ok: Date.now(), info: "Lead updated." };
    }
    const keys = dedupeKeys(p.data.email, p.data.phone);
    if (keys.length && fd.get("force") !== "1") {
      const dup = await findDuplicate(s.org.id, p.data.email, p.data.phone);
      if (dup) return { error: `Looks like a duplicate of ${dup}. Tick "Add anyway" to save it.` };
    }
    const lead = await db.lead.create({ data: { ...p.data, organizationId: s.org.id, ownerId: p.data.ownerId ?? s.user.id } });
    await logSystem(s.org.id, s.user.id, "Lead created", { leadId: lead.id });
    await audit(s, "lead.create", "lead", lead.id);
    id = lead.id;
  } catch (e) { return fail(e); }
  redirect(`/crm/leads/${id}`);
}

/** Name of an existing lead or contact with the same email or phone (last 10 digits). */
async function findDuplicate(orgId: string, email: string | null, phone: string | null): Promise<string | null> {
  const digits = phone?.replace(/\D/g, "").slice(-10);
  const or: Prisma.LeadWhereInput[] = [];
  if (email) or.push({ email: { equals: email, mode: "insensitive" } });
  if (digits && digits.length === 10) or.push({ phone: { endsWith: digits.slice(-4) } });
  if (!or.length) return null;
  const leads = await db.lead.findMany({ where: { organizationId: orgId, OR: or }, select: { name: true, email: true, phone: true }, take: 50 });
  const contacts = await db.contact.findMany({ where: { organizationId: orgId, OR: or as Prisma.ContactWhereInput[] }, select: { name: true, email: true, phone: true }, take: 50 });
  const want = new Set(dedupeKeys(email, phone));
  const hit = [...leads.map((l) => ({ ...l, kind: "lead" })), ...contacts.map((c) => ({ ...c, kind: "contact" }))]
    .find((x) => dedupeKeys(x.email, x.phone).some((k) => want.has(k)));
  return hit ? `${hit.kind} "${hit.name}"` : null;
}

export async function setLeadStatus(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const s = await crmCtx();
    const id = String(fd.get("id"));
    const status = z.enum(["NEW", "CONTACTED", "QUALIFIED", "UNQUALIFIED"]).parse(fd.get("status"));
    const reason = String(fd.get("reason") ?? "").trim();
    if (status === "UNQUALIFIED" && !reason) return { error: "Say why the lead is unqualified." };
    const lead = await db.lead.findFirst({ where: { id, organizationId: s.org.id } });
    if (!lead || lead.status === "CONVERTED") return { error: "This lead can't be changed." };
    await db.lead.update({ where: { id }, data: { status, unqualifiedReason: status === "UNQUALIFIED" ? reason : null } });
    await logSystem(s.org.id, s.user.id, `Status changed to ${status.toLowerCase()}${reason ? ` · ${reason}` : ""}`, { leadId: id });
    revalidatePath(`/crm/leads/${id}`);
    return { ok: Date.now() };
  } catch (e) { return fail(e); }
}

const convertSchema = z.object({
  id: z.string(),
  dealTitle: z.string().trim().min(2, "Give the deal a title.").max(160),
  dealValue: z.coerce.number().min(0, "Value can't be negative.").max(1e11),
  expectedCloseDate: optDate,
});

/** Lead → contact (reusing one with the same email/phone), company (by name) and a deal in the first stage. */
export async function convertLead(_: ActionState, fd: FormData): Promise<ActionState> {
  let dealId: string;
  try {
    const s = await crmCtx();
    const p = convertSchema.safeParse(Object.fromEntries(fd));
    if (!p.success) return { error: p.error.issues[0].message };
    const lead = await db.lead.findFirst({ where: { id: p.data.id, organizationId: s.org.id } });
    if (!lead || lead.status === "CONVERTED") return { error: "This lead was already converted." };
    const first = (await stagesFor(s.org.id)).find((x) => x.kind === "OPEN");
    if (!first) return { error: "Add an open stage to the pipeline first." };
    dealId = await db.$transaction(async (tx) => {
      let companyId: string | null = null;
      if (lead.companyName) {
        const c = await tx.company.findFirst({ where: { organizationId: s.org.id, name: { equals: lead.companyName, mode: "insensitive" } } })
          ?? await tx.company.create({ data: { organizationId: s.org.id, name: lead.companyName, city: lead.city } });
        companyId = c.id;
      }
      const keys = new Set(dedupeKeys(lead.email, lead.phone));
      const candidates = keys.size ? await tx.contact.findMany({
        where: { organizationId: s.org.id, OR: [...(lead.email ? [{ email: { equals: lead.email, mode: "insensitive" as const } }] : []), ...(lead.phone ? [{ phone: { endsWith: lead.phone.replace(/\D/g, "").slice(-4) } }] : [])] },
      }) : [];
      const existing = candidates.find((c) => dedupeKeys(c.email, c.phone).some((k) => keys.has(k)));
      const contact = existing ?? await tx.contact.create({
        data: { organizationId: s.org.id, name: lead.name, email: lead.email, phone: lead.phone, city: lead.city, companyId, ownerId: lead.ownerId ?? s.user.id },
      });
      const deal = await tx.deal.create({
        data: {
          organizationId: s.org.id, stageId: first.id, title: p.data.dealTitle, value: p.data.dealValue, expectedCloseDate: p.data.expectedCloseDate,
          contactId: contact.id, companyId: companyId ?? contact.companyId, ownerId: lead.ownerId ?? s.user.id, source: lead.source,
        },
      });
      await tx.lead.update({ where: { id: lead.id }, data: { status: "CONVERTED", convertedAt: new Date(), convertedContactId: contact.id, convertedDealId: deal.id } });
      // Carry the lead's history over to the new contact and deal.
      await tx.activity.updateMany({ where: { leadId: lead.id }, data: { contactId: contact.id, dealId: deal.id } });
      await tx.activity.create({ data: { organizationId: s.org.id, kind: "SYSTEM", subject: `Converted from lead "${lead.name}"`, doneAt: new Date(), authorId: s.user.id, leadId: lead.id, contactId: contact.id, dealId: deal.id } });
      return deal.id;
    });
    await audit(s, "lead.convert", "lead", lead.id, { dealId });
  } catch (e) { return fail(e); }
  redirect(`/crm/deals/${dealId}`);
}

export async function importLeads(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const s = await crmCtx("manage");
    const file = fd.get("file");
    let text = String(fd.get("text") ?? "");
    if (file instanceof File && file.size > 0) {
      if (file.size > 2 * 1024 * 1024) return { error: "CSV files can be up to 2 MB." };
      text = await file.text();
    }
    if (!text.trim()) return { error: "Choose a CSV file or paste rows." };
    const { leads, skipped, columns } = leadsFromCsv(text);
    if (!columns.includes("name") && !columns.includes("email") && !columns.includes("phone")) {
      return { error: "Couldn't find a Name, Email or Phone column. Check the first row has column names." };
    }
    if (!leads.length) return { error: "No rows to import." };
    if (leads.length > 5000) return { error: "Import up to 5,000 rows at a time." };
    const [existingLeads, existingContacts] = await Promise.all([
      db.lead.findMany({ where: { organizationId: s.org.id }, select: { email: true, phone: true } }),
      db.contact.findMany({ where: { organizationId: s.org.id }, select: { email: true, phone: true } }),
    ]);
    const seen = new Set([...existingLeads, ...existingContacts].flatMap((x) => dedupeKeys(x.email, x.phone)));
    const fresh: typeof leads = [];
    let dupes = 0;
    for (const l of leads) {
      const keys = dedupeKeys(l.email, l.phone);
      if (keys.some((k) => seen.has(k))) { dupes++; continue; }
      keys.forEach((k) => seen.add(k));
      fresh.push(l);
    }
    const ownerId = String(fd.get("ownerId") || s.user.id);
    await checkOwner(s.org.id, ownerId);
    await db.lead.createMany({
      data: fresh.map((l) => ({
        organizationId: s.org.id, ownerId, name: l.name.slice(0, 120), companyName: l.companyName?.slice(0, 160) ?? null,
        email: l.email?.toLowerCase().slice(0, 190) ?? null, phone: l.phone?.slice(0, 20) ?? null, city: l.city?.slice(0, 80) ?? null,
        source: l.source?.slice(0, 40) ?? "Import", estimatedValue: l.estimatedValue ?? null, notes: l.notes?.slice(0, 2000) ?? null,
      })),
    });
    await audit(s, "lead.import", "lead", undefined, { imported: fresh.length, duplicates: dupes, skipped });
    revalidatePath("/crm/leads");
    return { ok: Date.now(), info: `Imported ${fresh.length} lead${fresh.length === 1 ? "" : "s"}. Skipped ${dupes} duplicate${dupes === 1 ? "" : "s"}${skipped ? ` and ${skipped} empty row${skipped === 1 ? "" : "s"}` : ""}.` };
  } catch (e) { return fail(e); }
}

// ───────────── Contacts & companies ─────────────

const contactSchema = z.object({
  name: z.string().trim().min(2, "Enter the contact's name.").max(120),
  title: opt, email: optEmail, phone: optPhone, city: opt, companyId: opt,
});

export async function saveContact(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const s = await crmCtx();
    const p = contactSchema.safeParse(Object.fromEntries(fd));
    if (!p.success) return { error: p.error.issues[0].message };
    if (p.data.companyId && !(await db.company.findFirst({ where: { id: p.data.companyId, organizationId: s.org.id } }))) return { error: "Company not found." };
    const editId = fd.get("id") ? String(fd.get("id")) : null;
    if (editId) {
      const r = await db.contact.updateMany({ where: { id: editId, organizationId: s.org.id }, data: p.data });
      if (!r.count) return { error: "Contact not found." };
      revalidatePath(`/crm/contacts/${editId}`);
      return { ok: Date.now(), info: "Contact updated." };
    }
    const dup = fd.get("force") !== "1" ? await findDuplicate(s.org.id, p.data.email, p.data.phone) : null;
    if (dup) return { error: `Looks like a duplicate of ${dup}. Tick "Add anyway" to save it.` };
    const c = await db.contact.create({ data: { ...p.data, organizationId: s.org.id, ownerId: s.user.id } });
    await logSystem(s.org.id, s.user.id, "Contact created", { contactId: c.id });
    revalidatePath("/crm/contacts");
    return { ok: Date.now(), info: `${c.name} added.` };
  } catch (e) { return fail(e); }
}

const companySchema = z.object({
  name: z.string().trim().min(2, "Enter the company name.").max(160),
  industry: opt, website: opt, phone: optPhone, city: opt,
  gstin: z.string().trim().toUpperCase().optional().transform((v) => v || null).refine((v) => v === null || /^[0-9]{2}[A-Z0-9]{13}$/.test(v), "GSTIN is 15 characters."),
});

export async function saveCompany(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const s = await crmCtx();
    const p = companySchema.safeParse(Object.fromEntries(fd));
    if (!p.success) return { error: p.error.issues[0].message };
    const dup = await db.company.findFirst({ where: { organizationId: s.org.id, name: { equals: p.data.name, mode: "insensitive" } } });
    if (dup) return { error: `${dup.name} is already in your companies.` };
    await db.company.create({ data: { ...p.data, organizationId: s.org.id } });
    revalidatePath("/crm/companies");
    return { ok: Date.now(), info: `${p.data.name} added.` };
  } catch (e) { return fail(e); }
}

// ───────────── Deals ─────────────

const dealSchema = z.object({
  title: z.string().trim().min(2, "Give the deal a title.").max(160),
  value: z.coerce.number({ message: "Enter the deal value." }).min(0).max(1e11),
  stageId: z.string().min(1),
  contactId: opt, companyId: opt, ownerId: opt, expectedCloseDate: optDate,
});

export async function saveDeal(_: ActionState, fd: FormData): Promise<ActionState> {
  let id: string;
  try {
    const s = await crmCtx();
    const p = dealSchema.safeParse(Object.fromEntries(fd));
    if (!p.success) return { error: p.error.issues[0].message };
    const stage = await db.stage.findFirst({ where: { id: p.data.stageId, organizationId: s.org.id } });
    if (!stage) return { error: "Choose a stage." };
    if (stage.kind !== "OPEN") return { error: "New deals start in an open stage." };
    if (p.data.contactId && !(await db.contact.findFirst({ where: { id: p.data.contactId, organizationId: s.org.id } }))) return { error: "Contact not found." };
    if (p.data.companyId && !(await db.company.findFirst({ where: { id: p.data.companyId, organizationId: s.org.id } }))) return { error: "Company not found." };
    await checkOwner(s.org.id, p.data.ownerId);
    const contact = p.data.contactId ? await db.contact.findUnique({ where: { id: p.data.contactId } }) : null;
    const deal = await db.deal.create({
      data: { ...p.data, companyId: p.data.companyId ?? contact?.companyId ?? null, organizationId: s.org.id, ownerId: p.data.ownerId ?? s.user.id },
    });
    await logSystem(s.org.id, s.user.id, `Deal created in ${stage.name}`, { dealId: deal.id, contactId: deal.contactId ?? undefined });
    await audit(s, "deal.create", "deal", deal.id);
    id = deal.id;
  } catch (e) { return fail(e); }
  redirect(`/crm/deals/${id}`);
}

export async function moveDeal(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const s = await crmCtx();
    const id = String(fd.get("id"));
    const reason = String(fd.get("lostReason") ?? "").trim();
    const deal = await db.deal.findFirst({ where: { id, organizationId: s.org.id }, include: { stage: true } });
    if (!deal) return { error: "Deal not found." };
    const to = await db.stage.findFirst({ where: { id: String(fd.get("stageId")), organizationId: s.org.id } });
    if (!to || to.id === deal.stageId) return { error: "Choose a different stage." };
    if (to.kind === "LOST" && !reason) return { error: "Say why the deal was lost." };
    await db.deal.update({
      where: { id },
      data: { stageId: to.id, closedAt: to.kind === "OPEN" ? null : new Date(), lostReason: to.kind === "LOST" ? reason : null },
    });
    await logSystem(s.org.id, s.user.id, `Moved from ${deal.stage.name} to ${to.name}${reason ? ` · ${reason}` : ""}`, { dealId: id, contactId: deal.contactId ?? undefined });
    await audit(s, "deal.stage", "deal", id, { from: deal.stage.name, to: to.name });
    revalidatePath("/crm", "layout");
    return { ok: Date.now() };
  } catch (e) { return fail(e); }
}

// ───────────── Activities: notes, calls, meetings, tasks ─────────────

const activitySchema = z.object({
  kind: z.enum(["NOTE", "CALL", "MEETING", "TASK"]),
  subject: z.string().trim().min(1, "Write a subject or note.").max(200),
  body: z.string().trim().max(4000).optional().transform((v) => v || null),
  dueAt: z.string().optional().transform((v) => (v ? new Date(v) : null)),
  assigneeId: opt,
  leadId: opt, contactId: opt, companyId: opt, dealId: opt,
});

export async function addActivity(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const s = await crmCtx();
    const p = activitySchema.safeParse(Object.fromEntries(fd));
    if (!p.success) return { error: p.error.issues[0].message };
    const d = p.data;
    if (!d.leadId && !d.contactId && !d.companyId && !d.dealId) return { error: "Link the activity to a record." };
    // Every linked record must belong to this organisation.
    const checks = await Promise.all([
      d.leadId ? db.lead.count({ where: { id: d.leadId, organizationId: s.org.id } }) : 1,
      d.contactId ? db.contact.count({ where: { id: d.contactId, organizationId: s.org.id } }) : 1,
      d.companyId ? db.company.count({ where: { id: d.companyId, organizationId: s.org.id } }) : 1,
      d.dealId ? db.deal.count({ where: { id: d.dealId, organizationId: s.org.id } }) : 1,
    ]);
    if (checks.some((c) => c === 0)) return { error: "Record not found." };
    await checkOwner(s.org.id, d.assigneeId);
    const isFollowUp = !!d.dueAt;
    if (isFollowUp && d.dueAt!.getTime() < Date.now() - 864e5) return { error: "The follow-up date is in the past." };
    await db.activity.create({
      data: {
        organizationId: s.org.id, kind: d.kind as ActivityKind, subject: d.subject, body: d.body, dueAt: d.dueAt,
        doneAt: isFollowUp ? null : new Date(), assigneeId: d.assigneeId ?? s.user.id, authorId: s.user.id,
        leadId: d.leadId, contactId: d.contactId, companyId: d.companyId, dealId: d.dealId,
      },
    });
    revalidatePath("/crm", "layout");
    return { ok: Date.now(), info: isFollowUp ? "Follow-up scheduled." : "Saved to the timeline." };
  } catch (e) { return fail(e); }
}

export async function toggleDone(fd: FormData) {
  const s = await crmCtx();
  const a = await db.activity.findFirst({ where: { id: String(fd.get("id")), organizationId: s.org.id } });
  if (!a || !a.dueAt) return;
  await db.activity.update({ where: { id: a.id }, data: { doneAt: a.doneAt ? null : new Date() } });
  revalidatePath("/crm", "layout");
}

// ───────────── Email & WhatsApp ─────────────

const emailSchema = z.object({
  to: z.enum(["lead", "contact"]), id: z.string(),
  subject: z.string().trim().min(2, "Add a subject.").max(200),
  body: z.string().trim().min(2, "Write the message.").max(10000),
});

export async function sendCrmEmail(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const s = await crmCtx();
    const p = emailSchema.safeParse(Object.fromEntries(fd));
    if (!p.success) return { error: p.error.issues[0].message };
    const rec = p.data.to === "lead"
      ? await db.lead.findFirst({ where: { id: p.data.id, organizationId: s.org.id } })
      : await db.contact.findFirst({ where: { id: p.data.id, organizationId: s.org.id } });
    if (!rec?.email) return { error: "This record has no email address." };
    const me = await db.user.findUniqueOrThrow({ where: { id: s.user.id } });
    await sendMail(rec.email, p.data.subject, `${p.data.body}\n\n—\n${me.name}\n${s.org.name}${me.phone ? `\n${me.phone}` : ""}`);
    await db.activity.create({
      data: {
        organizationId: s.org.id, kind: "EMAIL", subject: `Email: ${p.data.subject}`, body: p.data.body, doneAt: new Date(), authorId: s.user.id, assigneeId: s.user.id,
        ...(p.data.to === "lead" ? { leadId: rec.id } : { contactId: rec.id }),
      },
    });
    revalidatePath("/crm", "layout");
    return { ok: Date.now(), info: `Email sent to ${rec.email}.` };
  } catch (e) { return fail(e); }
}

/** Logs the WhatsApp message on the timeline, then opens WhatsApp with it ready to send. */
export async function openWhatsapp(fd: FormData) {
  const s = await crmCtx();
  const to = fd.get("to") === "lead" ? "lead" : "contact";
  const id = String(fd.get("id"));
  const text = String(fd.get("text") ?? "").trim().slice(0, 1000);
  const rec = to === "lead"
    ? await db.lead.findFirst({ where: { id, organizationId: s.org.id } })
    : await db.contact.findFirst({ where: { id, organizationId: s.org.id } });
  const link = rec ? whatsappLink(rec.phone, text) : null;
  if (!rec || !link || !text) return;
  await db.activity.create({
    data: {
      organizationId: s.org.id, kind: "WHATSAPP", subject: "WhatsApp message", body: text, doneAt: new Date(), authorId: s.user.id, assigneeId: s.user.id,
      ...(to === "lead" ? { leadId: rec.id } : { contactId: rec.id }),
    },
  });
  redirect(link);
}

// ───────────── Pipeline settings ─────────────

export async function saveStages(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const s = await crmCtx("admin");
    const stages = await stagesFor(s.org.id);
    const updates = stages.map((st) => ({
      id: st.id,
      name: String(fd.get(`name-${st.id}`) ?? st.name).trim(),
      probability: st.kind === "OPEN" ? Number(fd.get(`prob-${st.id}`) ?? st.probability) : st.probability,
    }));
    for (const u of updates) {
      if (u.name.length < 2 || u.name.length > 40) return { error: "Stage names need 2 to 40 characters." };
      if (!Number.isInteger(u.probability) || u.probability < 0 || u.probability > 100) return { error: "Probability is a whole number from 0 to 100." };
    }
    if (new Set(updates.map((u) => u.name.toLowerCase())).size !== updates.length) return { error: "Stage names must be different." };
    await db.$transaction(updates.map((u) => db.stage.update({ where: { id: u.id }, data: { name: u.name, probability: u.probability } })));
    const newName = String(fd.get("newName") ?? "").trim();
    if (newName) {
      if (updates.some((u) => u.name.toLowerCase() === newName.toLowerCase())) return { error: "That stage already exists." };
      const lastOpen = Math.max(...stages.filter((x) => x.kind === "OPEN").map((x) => x.position));
      await db.$transaction([
        db.stage.updateMany({ where: { organizationId: s.org.id, position: { gt: lastOpen } }, data: { position: { increment: 1 } } }),
        db.stage.create({ data: { organizationId: s.org.id, name: newName.slice(0, 40), probability: Math.min(100, Math.max(0, Number(fd.get("newProb") || 50))), position: lastOpen + 1 } }),
      ]);
    }
    await audit(s, "pipeline.update", "stage");
    revalidatePath("/crm", "layout");
    return { ok: Date.now(), info: "Pipeline saved." };
  } catch (e) { return fail(e); }
}

export async function stageCommand(fd: FormData) {
  const s = await crmCtx("admin");
  const stages = await stagesFor(s.org.id);
  const i = stages.findIndex((x) => x.id === String(fd.get("id")));
  if (i < 0 || stages[i].kind !== "OPEN") return;
  const cmd = fd.get("cmd");
  if (cmd === "delete") {
    if (stages.filter((x) => x.kind === "OPEN").length <= 1) throw new Error("Keep at least one open stage.");
    if (await db.deal.count({ where: { stageId: stages[i].id } })) throw new Error("Move this stage's deals before deleting it.");
    await db.stage.delete({ where: { id: stages[i].id } });
  } else {
    const j = cmd === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= stages.length || stages[j].kind !== "OPEN") return;
    await db.$transaction([
      db.stage.update({ where: { id: stages[i].id }, data: { position: stages[j].position } }),
      db.stage.update({ where: { id: stages[j].id }, data: { position: stages[i].position } }),
    ]);
  }
  revalidatePath("/crm", "layout");
}
