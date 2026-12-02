import "server-only";
import nodemailer from "nodemailer";
import { db } from "./db";

/**
 * Sends email through SMTP when SMTP_URL is set (e.g. smtps://user:pass@smtp.example.com:465).
 * Without it, emails are only recorded in the OutboundEmail table and printed to the server log,
 * which is what development and tests use.
 */
const transport = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;
const FROM = process.env.MAIL_FROM ?? "oneSEVEN <no-reply@oneseventech.in>";

export async function sendMail(to: string, subject: string, text: string) {
  if (!transport) {
    await db.outboundEmail.create({ data: { to, subject, text, status: "logged" } });
    console.log(`[mail] to=${to} subject="${subject}"\n${text}\n`);
    return;
  }
  try {
    await transport.sendMail({ from: FROM, to, subject, text });
    await db.outboundEmail.create({ data: { to, subject, text: redact(text), status: "sent" } });
  } catch (e) {
    await db.outboundEmail.create({ data: { to, subject, text: redact(text), status: "failed", error: String(e).slice(0, 500) } });
    throw new Error("We couldn't send the email. Please try again in a minute.");
  }
}

/** Don't keep live links or codes in the log once real email delivery is on. */
const redact = (t: string) => t.replace(/https?:\/\/\S+\/(invite|reset-password)\/\S+/g, "[link removed]").replace(/\b\d{6}\b/g, "[code]");
