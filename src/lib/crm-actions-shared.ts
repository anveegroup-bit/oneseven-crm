import "server-only";
import { canEdit, canManage, canAdmin, requireSession, type SessionCtx } from "./auth";

export async function crmCtx(level: "edit" | "manage" | "admin" = "edit"): Promise<SessionCtx> {
  const s = await requireSession({ app: "crm" });
  const ok = level === "admin" ? canAdmin(s.role) : level === "manage" ? canManage(s.role) : canEdit(s.role);
  if (!ok) throw new Error("Your role cannot make this change.");
  return s;
}
