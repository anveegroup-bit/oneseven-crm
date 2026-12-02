# oneSEVEN CRM

A CRM for Indian sales teams: leads, contacts, companies, a deal pipeline, follow-ups, and WhatsApp and email from every record. A standalone oneSEVEN app with its own login, team and database.

## What it does

- **Leads:**
  - Capture leads with their source (Website, IndiaMART, JustDial, Referral and more).
  - Duplicates are spotted by email or mobile number, however the number is written.
  - Import from CSV with common column names recognised. Re-importing the same file adds nothing.
  - Statuses: New, Contacted, Qualified, Unqualified (with a reason).
  - **Convert to deal** creates the contact, company and deal in one step and carries the lead's history over.
- **Deals:**
  - A pipeline board with value, expected close date and owner. Late deals are flagged.
  - Won, or lost with a reason.
  - A weighted forecast (value × stage probability).
  - Stages are editable: rename, reorder, add and set probabilities.
- **Contacts and companies:** each has its deals and a combined timeline.
- **Follow-ups:** calls, meetings and tasks with a due date and assignee. "My follow-ups" shows overdue, later today and upcoming; managers can see everyone's.
- **WhatsApp and email:**
  - "Open in WhatsApp" opens a chat with the message ready to send and logs it on the timeline. Indian mobile numbers are normalised for this.
  - Emails are sent from the CRM and logged.
  - Phone numbers are click-to-call.
- **Dashboard:** open pipeline, weighted forecast, won this month, win rate, pipeline by stage, a team leaderboard and lead sources.
- **Accounts:** password or emailed-code sign-in, password reset, email invites, roles (Owner, Admin, Manager, Agent, Viewer) and an activity log.
  - Only managers and above can import leads.
  - Only admins and owners can change the pipeline.

## Run it locally

Requires Node 22 and PostgreSQL 16.

```bash
cp .env.example .env          # set DATABASE_URL
npm install
npm run db:migrate
npm run db:seed               # optional demo data
npm run dev                   # http://localhost:3000
```

Demo login: `demo@oneseven.local` / `demo12345` (owner). The demo also has `priya@oneseven.local` (manager) and `rahul@oneseven.local` (agent), each with the same password.

## Settings (`.env`)

| Variable | What it does |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection |
| `APP_URL` | Public address used in email links |
| `SMTP_URL`, `MAIL_FROM` | Email delivery. If `SMTP_URL` is empty, emails are logged and stored in the `OutboundEmail` table instead of being sent |

## Tests

```bash
npm run test:unit   # WhatsApp number rules, duplicate keys, CSV parsing and import mapping, forecast, win rate
npm run test:e2e    # browser tests; app running on :3000 with demo data seeded
```

## Deploy

`render.yaml` deploys a Singapore web service and a PostgreSQL 16 database on Render (**New → Blueprint**). `npm run start:prod` applies migrations, loads demo data once if `SEED_DEMO=1`, and starts the app. A `Dockerfile` is included for other hosts. See `docs/DEPLOY.md`.

## Not included yet

- WhatsApp Business API (automatic sending and receiving), which needs a provider such as Gupshup, Interakt or Meta Cloud API.
- Two-way email sync with Gmail/Outlook.
- Automatic lead capture from website forms, IndiaMART and JustDial (their lead APIs).
- Quotes and orders; use oneSEVEN Billing for these.
- A mobile app. The web app works on phones.
