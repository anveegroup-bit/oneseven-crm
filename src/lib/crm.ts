/** Pure CRM helpers (no database), unit-tested in tests/unit/crm.test.ts. */

export const DEFAULT_STAGES = [
  { name: "Qualification", probability: 10, kind: "OPEN" },
  { name: "Needs analysis", probability: 25, kind: "OPEN" },
  { name: "Proposal sent", probability: 50, kind: "OPEN" },
  { name: "Negotiation", probability: 75, kind: "OPEN" },
  { name: "Won", probability: 100, kind: "WON" },
  { name: "Lost", probability: 0, kind: "LOST" },
] as const;

export const LEAD_SOURCES = ["Website", "Referral", "Walk-in", "Phone call", "Campaign", "IndiaMART", "JustDial", "Social media", "Import", "Other"];

/**
 * Phone number in international digits for WhatsApp (wa.me). Indian numbers are assumed
 * when no country code is given: 98220 11111 → 919822011111, 09822011111 → 919822011111.
 * Returns null when it doesn't look like a mobile number.
 */
export function waNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const plus = phone.trim().startsWith("+");
  let d = phone.replace(/\D/g, "");
  if (plus) return d.length >= 8 && d.length <= 15 ? d : null;
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = "91" + d.slice(1);
  else if (d.length === 10) d = "91" + d;
  if (d.startsWith("91")) return d.length === 12 && /^91[6-9]/.test(d) ? d : null;
  return d.length >= 8 && d.length <= 15 ? d : null;
}

export function whatsappLink(phone: string | null | undefined, text: string): string | null {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}

/** Key for spotting duplicates: lower-case email, or the last 10 digits of a phone number. */
export function dedupeKeys(email?: string | null, phone?: string | null): string[] {
  const keys: string[] = [];
  if (email?.trim()) keys.push("e:" + email.trim().toLowerCase());
  const digits = phone?.replace(/\D/g, "") ?? "";
  if (digits.length >= 10) keys.push("p:" + digits.slice(-10));
  return keys;
}

/** RFC 4180-style CSV: quoted fields, escaped quotes, commas and newlines inside quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

const ALIASES: Record<string, string[]> = {
  name: ["name", "full name", "contact name", "lead name", "customer name"],
  companyName: ["company", "company name", "organisation", "organization", "business", "firm"],
  email: ["email", "e-mail", "email address", "mail"],
  phone: ["phone", "mobile", "phone number", "mobile number", "contact number", "whatsapp"],
  city: ["city", "location", "town"],
  source: ["source", "lead source"],
  estimatedValue: ["value", "estimated value", "deal value", "amount", "budget"],
  notes: ["notes", "note", "remarks", "comments", "requirement"],
};

export type ImportedLead = { name: string; companyName?: string; email?: string; phone?: string; city?: string; source?: string; estimatedValue?: number; notes?: string };

/** Map CSV rows to leads using common header names. Rows without a name, email or phone are skipped. */
export function leadsFromCsv(text: string): { leads: ImportedLead[]; skipped: number; columns: string[] } {
  const rows = parseCsv(text);
  if (rows.length < 2) return { leads: [], skipped: 0, columns: [] };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col: Record<string, number> = {};
  for (const [field, names] of Object.entries(ALIASES)) {
    const i = header.findIndex((h) => names.includes(h));
    if (i >= 0) col[field] = i;
  }
  const leads: ImportedLead[] = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const get = (f: string) => (col[f] !== undefined ? (r[col[f]] ?? "").trim() : "");
    const email = get("email"), phone = get("phone");
    const name = get("name") || get("companyName") || email;
    if (!name || (!email && !phone && !get("name"))) { skipped++; continue; }
    const v = Number(get("estimatedValue").replace(/[₹,\s]/g, ""));
    leads.push({
      name, companyName: get("companyName") || undefined, email: email || undefined, phone: phone || undefined,
      city: get("city") || undefined, source: get("source") || "Import", notes: get("notes") || undefined,
      estimatedValue: Number.isFinite(v) && v > 0 ? v : undefined,
    });
  }
  return { leads, skipped, columns: Object.keys(col) };
}

/** Weighted pipeline: each open deal's value × its stage probability. */
export function weightedForecast(deals: { value: number; probability: number }[]): number {
  return Math.round(deals.reduce((n, d) => n + d.value * (d.probability / 100), 0));
}

/** Share of closed deals that were won, as a whole percentage (null when nothing has closed). */
export function winRate(won: number, lost: number): number | null {
  return won + lost ? Math.round((won / (won + lost)) * 100) : null;
}
