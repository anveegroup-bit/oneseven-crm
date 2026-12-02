/* oneSEVEN CRM demo data: run with `npm run db:seed`. Login: demo@oneseven.local / demo12345 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEFAULT_STAGES } from "../src/lib/crm";

const db = new PrismaClient();

async function main() {
  const email = "demo@oneseven.local";
  const existing = await db.user.findUnique({ where: { email } });
  if (existing && process.env.SEED_IF_MISSING === "1") {
    console.log("Demo data already present, skipping.");
    return;
  }
  if (existing) {
    const m = await db.membership.findFirst({ where: { userId: existing.id } });
    if (m) await db.organization.delete({ where: { id: m.organizationId } });
    await db.user.delete({ where: { id: existing.id } });
    await db.user.deleteMany({ where: { email: { in: ["priya@oneseven.local", "rahul@oneseven.local"] } } });
  }
  const hash = await bcrypt.hash("demo12345", 12);
  const org = await db.organization.create({ data: { name: "Demo Finserv (Pune)", city: "Pune" } });

  const owner = await db.user.create({ data: { name: "Anand Kulkarni", email, passwordHash: hash } });
  const priya = await db.user.create({ data: { name: "Priya Deshmukh", email: "priya@oneseven.local", passwordHash: hash } });
  const rahul = await db.user.create({ data: { name: "Rahul Patil", email: "rahul@oneseven.local", passwordHash: hash } });
  await db.membership.createMany({
    data: [
      { userId: owner.id, organizationId: org.id, role: "OWNER" },
      { userId: priya.id, organizationId: org.id, role: "MANAGER" },
      { userId: rahul.id, organizationId: org.id, role: "AGENT" },
    ],
  });

  await seedCrm(org.id, [owner, priya, rahul]);
  console.log("Seeded demo organisation. Sign in as demo@oneseven.local / demo12345");
}

/** CRM demo: pipeline, companies, contacts, leads from several sources, deals in every stage, follow-ups. */
async function seedCrm(orgId: string, team: { id: string }[]) {
  await db.subscription.create({ data: { organizationId: orgId, appKey: "crm", status: "ACTIVE", plan: "PROFESSIONAL" } });
  const stages = await Promise.all(DEFAULT_STAGES.map((st, i) => db.stage.create({ data: { organizationId: orgId, name: st.name, probability: st.probability, kind: st.kind, position: i } })));
  const today = new Date(new Date().setHours(10, 0, 0, 0));
  const day = (n: number) => new Date(today.getTime() + n * 864e5);
  const who = (i: number) => team[i % team.length].id;
  const companies = await Promise.all([
    ["Sahyadri Traders", "Wholesale", "Pune"], ["Deccan Foods LLP", "Food processing", "Bengaluru"], ["Kulkarni & Sons", "Retail", "Nashik"],
    ["Gujarat Polymers Ltd", "Manufacturing", "Ahmedabad"], ["Konkan Exports", "Export", "Ratnagiri"], ["Nagpur Logistics", "Logistics", "Nagpur"],
  ].map(([name, industry, city]) => db.company.create({ data: { organizationId: orgId, name, industry, city } })));
  const people = [
    ["Sanjay Pawar", "Owner", 0, "9822011111"], ["Meera Iyer", "Finance Head", 1, "9845022222"], ["Amit Kulkarni", "Director", 2, "9890033333"],
    ["Hetal Shah", "Purchase Manager", 3, "9879044444"], ["Ravi Sawant", "Partner", 4, "9822055555"], ["Farhan Qureshi", "Operations", 5, "9823066666"],
  ] as const;
  const contacts = await Promise.all(people.map(([name, title, c, phone], i) => db.contact.create({ data: {
    organizationId: orgId, name, title, phone, email: `${name.split(" ")[0].toLowerCase()}@${companies[c].name.split(" ")[0].toLowerCase()}.example`,
    companyId: companies[c].id, city: companies[c].city, ownerId: who(i),
  } })));
  const deals: [string, number, number, number, number][] = [ // title, value, stage index, contact index, close in days
    ["ERP rollout – 3 branches", 450000, 0, 0, 40], ["Annual support contract", 120000, 1, 1, 25], ["Warehouse automation pilot", 300000, 2, 3, 12],
    ["Export documentation package", 85000, 2, 4, 9], ["Fleet tracking – 40 vehicles", 220000, 3, 5, 5], ["Billing software upgrade", 60000, 3, 2, -3],
    ["Retail POS for 5 stores", 175000, 4, 2, -6], ["Accounts migration", 90000, 4, 1, -12], ["Payroll for 120 staff", 140000, 5, 0, -8],
  ];
  for (const [i, [title, value, st, c, close]] of deals.entries()) {
    const stage = stages[st];
    const d = await db.deal.create({ data: {
      organizationId: orgId, title, value, stageId: stage.id, contactId: contacts[c].id, companyId: contacts[c].companyId, ownerId: who(i),
      expectedCloseDate: day(close), closedAt: stage.kind === "OPEN" ? null : day(close), lostReason: stage.kind === "LOST" ? "Chose a cheaper local vendor" : null,
      source: ["Website", "Referral", "IndiaMART"][i % 3], createdAt: day(-30 + i),
    } });
    await db.activity.createMany({ data: [
      { organizationId: orgId, kind: "SYSTEM", subject: `Deal created in ${stages[0].name}`, doneAt: day(-30 + i), authorId: who(i), dealId: d.id, contactId: contacts[c].id },
      { organizationId: orgId, kind: "CALL", subject: "Discussed requirements and budget", doneAt: day(-20 + i), authorId: who(i), assigneeId: who(i), dealId: d.id, contactId: contacts[c].id },
      ...(stage.kind === "OPEN" ? [{ organizationId: orgId, kind: "TASK" as const, subject: i % 2 ? "Send revised proposal" : "Follow up on decision", dueAt: day(i % 3 === 0 ? -1 : i % 3), assigneeId: who(i), authorId: who(i), dealId: d.id, contactId: contacts[c].id }] : []),
    ] });
  }
  const leads: [string, string | null, string, string, string, number | null, string][] = [
    ["Asha Patil", "Patil Exports", "9822077777", "Pune", "Website", 150000, "NEW"],
    ["Vikram Shinde", "Shinde Builders", "9823088888", "Satara", "IndiaMART", 400000, "CONTACTED"],
    ["Neha Gokhale", null, "9890099999", "Kolhapur", "Referral", 50000, "QUALIFIED"],
    ["Imran Shaikh", "Shaikh Textiles", "9822100001", "Bhiwandi", "JustDial", 250000, "NEW"],
    ["Pooja Nair", "Nair Clinics", "9845100002", "Kochi", "Campaign", 180000, "CONTACTED"],
    ["Rohit Bhosale", "Bhosale Agro", "9822100003", "Baramati", "Walk-in", null, "UNQUALIFIED"],
    ["Sneha Kale", "Kale Interiors", "9823100004", "Mumbai", "Social media", 90000, "NEW"],
    ["Manoj Thakur", "Thakur Transport", "9890100005", "Nagpur", "Website", 320000, "QUALIFIED"],
  ];
  for (const [i, [name, companyName, phone, city, source, value, status]] of leads.entries()) {
    const l = await db.lead.create({ data: {
      organizationId: orgId, name, companyName, phone, city, source, estimatedValue: value, status: status as "NEW",
      email: `${name.split(" ")[0].toLowerCase()}@example.com`, ownerId: who(i), createdAt: day(-i * 2),
      unqualifiedReason: status === "UNQUALIFIED" ? "No budget this year" : null,
      notes: i % 2 ? "Wants a demo next week. Prefers WhatsApp." : null,
    } });
    await db.activity.create({ data: { organizationId: orgId, kind: "SYSTEM", subject: "Lead created", doneAt: day(-i * 2), authorId: who(i), leadId: l.id } });
    if (status !== "UNQUALIFIED") await db.activity.create({ data: { organizationId: orgId, kind: "CALL", subject: "Call back about requirement", dueAt: day(i % 2 ? 0 : 1), assigneeId: who(i), authorId: who(i), leadId: l.id } });
  }
}

main().finally(() => db.$disconnect());
