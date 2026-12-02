import "server-only";
import { db } from "./db";
import { DEFAULT_STAGES } from "./crm";

/** Pipeline stages for an organisation, creating the default ones the first time. */
export async function stagesFor(orgId: string) {
  const existing = await db.stage.findMany({ where: { organizationId: orgId }, orderBy: { position: "asc" } });
  if (existing.length) return existing;
  await db.stage.createMany({
    data: DEFAULT_STAGES.map((s, i) => ({ organizationId: orgId, name: s.name, probability: s.probability, kind: s.kind, position: i })),
    skipDuplicates: true,
  });
  return db.stage.findMany({ where: { organizationId: orgId }, orderBy: { position: "asc" } });
}

export async function membersFor(orgId: string) {
  const m = await db.membership.findMany({ where: { organizationId: orgId, role: { not: "VIEWER" } }, include: { user: { select: { id: true, name: true } } } });
  return m.map((x) => x.user).sort((a, b) => a.name.localeCompare(b.name));
}
