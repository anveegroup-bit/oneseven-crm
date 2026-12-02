/* oneSEVEN CRM: leads, duplicates, import, follow-ups, WhatsApp/email, convert, pipeline, permissions. */
const { chromium, devices } = require('playwright');
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();
const B = process.env.BASE_URL || 'http://localhost:3000';
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };

async function signIn(page, email, pw = 'demo12345') {
  await page.goto(B + '/login'); await page.fill('#email', email); await page.fill('#password', pw);
  await page.click('form button:has-text("Sign in")'); await page.waitForURL(B + '/crm');
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await signIn(p, 'demo@oneseven.local');
  ok(await p.getByRole('heading', { name: 'Pipeline by stage' }).isVisible(), 'dashboard shows the pipeline');
  ok(await p.getByText(/follow-ups? due today or overdue/).isVisible(), 'dashboard flags due follow-ups');

  // ── New lead + duplicate detection (same mobile written differently)
  const stamp = Date.now();
  await p.goto(B + '/crm/leads/new');
  await p.fill('#name', 'Duplicate Check'); await p.fill('#phone', '+91 98220-77777');
  await p.click('button:has-text("Save lead")');
  await p.getByText(/Looks like a duplicate of lead "Asha Patil"/).waitFor();
  ok(true, 'duplicate mobile number is caught');
  await p.fill('#name', `Kiran Deshpande ${stamp}`); await p.fill('#phone', '9811' + String(stamp).slice(-6));
  await p.fill('#email', `kiran.${stamp}@example.com`); await p.fill('#companyName', `Deshpande Labs ${stamp}`); await p.fill('#estimatedValue', '275000');
  await p.selectOption('#source', 'Referral');
  await p.click('button:has-text("Save lead")'); await p.waitForURL((u) => /\/crm\/leads\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith('/new'));
  const leadUrl = p.url(); const leadId = leadUrl.split('/').pop();
  ok(await p.getByRole('heading', { name: `Kiran Deshpande ${stamp}` }).isVisible(), 'lead created');

  // ── Log a call and schedule a follow-up
  await p.selectOption('#kind', 'CALL'); await p.fill('#subject', 'Intro call – needs CRM for 12 users');
  await p.locator('form:has(#subject) button:has-text("Save")').click(); await p.getByText('Saved to the timeline.').waitFor();
  const due = new Date(Date.now() + 2 * 3600e3); const pad = (n) => String(n).padStart(2, '0');
  const local = `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T${pad(due.getHours())}:${pad(due.getMinutes())}`;
  await p.selectOption('#kind', 'TASK'); await p.fill('#subject', `Send pricing ${stamp}`); await p.fill('#dueAt', local);
  await p.locator('form:has(#subject) button:has-text("Save")').click(); await p.getByText('Follow-up scheduled.').waitFor();
  ok(await p.getByText('Intro call – needs CRM for 12 users').isVisible(), 'call is on the timeline');
  await p.goto(B + '/crm/followups');
  ok(await p.getByText(`Send pricing ${stamp}`).isVisible(), 'follow-up appears in My follow-ups');
  await p.getByRole('button', { name: `Mark "Send pricing ${stamp}" done` }).click();
  await p.getByText(`Send pricing ${stamp}`).waitFor({ state: 'detached' });
  ok(true, 'follow-up can be marked done');

  // ── WhatsApp opens wa.me with the message and logs it
  await p.goto(leadUrl);
  let waUrl = null;
  await ctx.route('https://wa.me/**', (route) => { waUrl = route.request().url(); route.fulfill({ status: 200, body: 'whatsapp' }); });
  await p.fill('#wa-text', `Hi Kiran, sharing the brochure ${stamp}`);
  await p.click('button:has-text("Open in WhatsApp")');
  await p.waitForURL(/wa\.me/);
  ok(waUrl && waUrl.startsWith('https://wa.me/919811') && decodeURIComponent(waUrl).includes(`brochure ${stamp}`), 'WhatsApp opens with the number and message');
  ok(await db.activity.count({ where: { leadId, kind: 'WHATSAPP' } }) === 1, 'WhatsApp message is logged');

  // ── Email
  await p.goto(leadUrl);
  await p.click('summary:has-text("Send an email")');
  await p.fill('#em-subject', `Proposal ${stamp}`); await p.fill('#em-body', 'Dear Kiran,\n\nPlease find our proposal.');
  await p.click('button:has-text("Send email")'); await p.getByText(`Email sent to kiran.${stamp}@example.com.`).waitFor();
  ok(!!(await db.outboundEmail.findFirst({ where: { to: `kiran.${stamp}@example.com`, subject: `Proposal ${stamp}` } })), 'email is sent and logged');

  // ── Convert lead → contact + company + deal, history carried over
  await p.fill('#dealValue', '275000');
  await p.click('button:has-text("Convert")'); await p.waitForURL(/\/crm\/deals\//);
  const dealId = p.url().split('/').pop();
  const deal = await db.deal.findUnique({ where: { id: dealId }, include: { contact: true, company: true, stage: true } });
  ok(deal.contact.name === `Kiran Deshpande ${stamp}` && deal.company.name === `Deshpande Labs ${stamp}` && Number(deal.value) === 275000, 'conversion creates contact, company and deal');
  ok(await db.activity.count({ where: { dealId, kind: { in: ['CALL', 'EMAIL', 'WHATSAPP'] } } }) === 3, "the lead's history moves to the deal");
  ok((await db.lead.findUnique({ where: { id: leadId } })).status === 'CONVERTED', 'lead is marked converted');

  // ── Move deal: Lost needs a reason, then Won
  const stages = await db.stage.findMany({ where: { organizationId: deal.organizationId }, orderBy: { position: 'asc' } });
  const lost = stages.find((x) => x.kind === 'LOST'), won = stages.find((x) => x.kind === 'WON');
  await p.selectOption('#stageId', lost.id); await p.click('button:has-text("Move")');
  await p.getByText('Say why the deal was lost.').waitFor();
  ok(true, 'losing a deal needs a reason');
  await p.selectOption('#stageId', won.id); await p.click('button:has-text("Move")');
  await p.waitForTimeout(800);
  const wonDeal = await db.deal.findUnique({ where: { id: dealId } });
  ok(wonDeal.stageId === won.id && wonDeal.closedAt, 'deal moves to Won and is closed');

  // ── CSV import with duplicates
  await p.goto(B + '/crm/leads/import');
  const csv = `Full Name,Mobile Number,E-mail,Company,Budget\nNew Person ${stamp},97${String(stamp).slice(-8)},np.${stamp}@example.com,NP Co,"₹1,00,000"\nAsha Again,+91 98220 77777,,,\n,,,,`;
  await p.fill('#text', csv); await p.click('button:has-text("Import leads")');
  await p.getByText('Imported 1 lead. Skipped 1 duplicate.').waitFor();
  ok(true, 'import adds new rows and skips duplicates');
  await p.fill('#text', csv); await p.click('button:has-text("Import leads")');
  await p.getByText('Imported 0 leads. Skipped 2 duplicates.').waitFor();
  ok(true, 'importing the same file twice adds nothing');
  ok(Number((await db.lead.findFirst({ where: { name: `New Person ${stamp}` } })).estimatedValue) === 100000, 'imported budget is parsed (₹1,00,000)');

  // ── Pipeline settings
  await p.goto(B + '/crm/pipeline');
  await p.fill('#newName', `Site visit ${String(stamp).slice(-4)}`); await p.fill('#newProb', '40');
  await p.click('button:has-text("Save pipeline")'); await p.getByText('Pipeline saved.').waitFor();
  const st2 = await db.stage.findMany({ where: { organizationId: deal.organizationId }, orderBy: { position: 'asc' } });
  ok(st2.length === stages.length + 1 && st2.at(-3).name.startsWith('Site visit') && st2.at(-1).kind === 'LOST', 'new stage is added before Won and Lost');
  await p.locator(`#prob-${st2[0].id}`).fill('150'); await p.click('button:has-text("Save pipeline")');
  ok(await p.locator(`#prob-${st2[0].id}:invalid`).count() === 1, 'probability must be 0–100');

  // ── Companies: duplicate name rejected
  await p.goto(B + '/crm/companies');
  await p.fill('#name', 'sahyadri traders'); await p.click('button:has-text("Add company")');
  await p.getByText('Sahyadri Traders is already in your companies.').waitFor();
  ok(true, 'duplicate company name is rejected');

  // ── Permissions and isolation
  const agent = await (await browser.newContext()).newPage();
  await signIn(agent, 'rahul@oneseven.local');
  await agent.goto(B + '/crm/pipeline');
  ok(agent.url().includes('/crm?notice=denied'), 'agents cannot change the pipeline');
  await agent.goto(B + '/crm/leads/import');
  ok(agent.url().includes('notice=denied'), 'agents cannot import leads');
  const other = await (await browser.newContext()).newPage();
  await other.goto(B + '/signup');
  await other.fill('#name', 'Other Owner'); await other.fill('#organisation', 'Other Co');
  await other.fill('#email', `other${stamp}@example.com`); await other.fill('#password', 'password123');
  await other.click('button:has-text("Create account")'); await other.waitForURL(B + '/crm');
  ok((await other.goto(leadUrl)).status() === 404, "another organisation gets 404 on this lead");
  await other.goto(B + '/crm/deals');
  ok(await other.getByRole('region', { name: 'Qualification' }).isVisible(), 'a new organisation gets the default pipeline');

  // ── Phone widths
  const ph = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  await signIn(ph, 'demo@oneseven.local');
  const wide = [];
  for (const u of ['/crm', '/crm/followups', '/crm/leads', '/crm/leads/new', '/crm/leads/import', leadUrl.replace(B, ''), '/crm/deals', '/crm/deals/new', `/crm/deals/${dealId}`, '/crm/contacts', `/crm/contacts/${deal.contactId}`, '/crm/companies', `/crm/companies/${deal.companyId}`, '/crm/pipeline']) {
    await ph.goto(B + u);
    const over = await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 0) wide.push(`${u} (+${over}px)`);
  }
  ok(wide.length === 0, 'no sideways scrolling on any CRM phone screen' + (wide.length ? ': ' + wide.join(', ') : ''));

  ok(errors.length === 0, 'no browser errors' + (errors.length ? ': ' + errors.join('; ') : ''));
  await browser.close(); await db.$disconnect();
})().catch(async (e) => { console.error(e.message); await db.$disconnect(); process.exit(1); });
