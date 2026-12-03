// The engine: every action the closer takes goes through here, so every action is logged.
import { q, one } from './db.js';
import { scout, writer, listener } from './agents.js';
import { canText, isStop, normalizePhone, withOptOutNotice } from './compliance.js';
import { sendSms } from './sms.js';

export async function logEvent(accountId, dealId, actor, kind, summary, detail = null) {
  await q(`insert into cl_events (account_id, deal_id, actor, kind, summary, detail) values ($1,$2,$3,$4,$5,$6)`,
    [accountId, dealId, actor, kind, summary, detail ? JSON.stringify(detail) : null]);
}

export async function getAccount() {
  const id = process.env.CLOSER_ACCOUNT_ID;
  const acct = id ? await one(`select * from cl_accounts where id=$1`, [id]) : await one(`select * from cl_accounts order by created_at limit 1`);
  if (acct) return acct;
  return one(`insert into cl_accounts (name) values ($1) returning *`, [process.env.CLOSER_COMPANY_NAME || 'My Company']);
}

const getRep = (id) => (id ? one(`select * from cl_reps where id=$1`, [id]) : null);
const thread = (dealId) => q(`select * from cl_messages where deal_id=$1 order by created_at`, [dealId]);

// ---------- import ----------
function parseCsv(text) {
  const rows = []; let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') inQ = false;
      else cell += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  return rows;
}

const ALIASES = {
  customer_name: ['name', 'customer', 'customer name', 'client', 'full name', 'contact', 'contact name'],
  phone: ['phone', 'mobile', 'cell', 'phone number', 'mobile phone'],
  email: ['email', 'e-mail', 'email address'],
  address: ['address', 'street', 'job address', 'property address'],
  project: ['project', 'job', 'service', 'product', 'scope', 'description', 'title', 'deal name'],
  amount: ['amount', 'quote', 'quote amount', 'price', 'total', 'value', 'estimate', 'deal value'],
  last_contact_at: ['last contact', 'last contacted', 'last activity', 'date', 'quote date', 'created', 'updated'],
  lost_reason: ['lost reason', 'reason', 'status reason', 'why lost', 'objection'],
  notes: ['notes', 'note', 'comments'],
  rep: ['rep', 'sales rep', 'owner', 'assigned to', 'salesperson'],
  external_id: ['id', 'external id', 'deal id', 'job id', 'quote id', 'estimate id'],
  consent: ['consent', 'opt in', 'opt-in', 'sms consent'],
};

function mapHeaders(headers) {
  const map = {};
  headers.forEach((h, i) => {
    const k = h.trim().toLowerCase();
    for (const [field, names] of Object.entries(ALIASES)) if (names.includes(k) && map[field] === undefined) map[field] = i;
  });
  return map;
}

export async function importCsv(account, text, { source = 'csv', consent = 'unknown', defaultRepId = null } = {}) {
  const rows = parseCsv(text.replace(/^﻿/, ''));
  if (rows.length < 2) return { imported: 0, skipped: 0, errors: ['The file has no data rows.'] };
  const map = mapHeaders(rows[0]);
  if (map.customer_name === undefined) return { imported: 0, skipped: rows.length - 1, errors: ['No customer name column found (try a header called "Name").'] };
  const reps = await q(`select * from cl_reps where account_id=$1`, [account.id]);
  let imported = 0, skipped = 0;
  const get = (r, f) => (map[f] === undefined ? null : (r[map[f]] || '').trim() || null);
  for (const r of rows.slice(1)) {
    const name = get(r, 'customer_name');
    if (!name) { skipped++; continue; }
    const phone = normalizePhone(get(r, 'phone'));
    if (phone) {
      const dup = await one(`select id from cl_deals where account_id=$1 and phone=$2 and stage not in ('won','lost','opted_out')`, [account.id, phone]);
      if (dup) { skipped++; continue; }
    }
    const repName = get(r, 'rep');
    let repId = defaultRepId;
    if (repName) {
      let rep = reps.find((x) => x.name.toLowerCase() === repName.toLowerCase());
      if (!rep) { rep = await one(`insert into cl_reps (account_id, name) values ($1,$2) returning *`, [account.id, repName]); reps.push(rep); }
      repId = rep.id;
    }
    const amt = get(r, 'amount') ? Number(String(get(r, 'amount')).replace(/[^0-9.]/g, '')) || null : null;
    const lc = get(r, 'last_contact_at'); const lcDate = lc && !isNaN(Date.parse(lc)) ? new Date(lc).toISOString() : null;
    const rowConsent = (get(r, 'consent') || '').toLowerCase();
    const cons = ['yes', 'y', 'true', 'written'].includes(rowConsent) ? 'written' : ['inquiry', 'inquired'].includes(rowConsent) ? 'inquiry' : consent;
    await q(`insert into cl_deals (account_id, rep_id, external_id, source, customer_name, phone, email, address, project, amount, last_contact_at, lost_reason, notes, consent_status, consent_source)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [account.id, repId, get(r, 'external_id'), source, name, phone, get(r, 'email'), get(r, 'address'), get(r, 'project'), amt, lcDate,
       get(r, 'lost_reason'), get(r, 'notes'), cons, cons === 'unknown' ? null : `Imported from ${source}`]);
    imported++;
  }
  await logEvent(account.id, null, 'Importer', 'import', `Imported ${imported} deals from ${source}${skipped ? `, skipped ${skipped} (blank or duplicate)` : ''}.`);
  return { imported, skipped, errors: [] };
}

// ---------- agents at work ----------
export async function workDeal(account, deal) {
  const rep = await getRep(deal.rep_id);
  const msgs = await thread(deal.id);
  const s = await scout(deal, rep, account, msgs);
  await q(`update cl_deals set score=$2, score_reason=$3, next_move=$4, stage=case when stage='imported' then 'working' else stage end, updated_at=now() where id=$1`,
    [deal.id, s.score, s.reason, s.nextMove]);
  await logEvent(account.id, deal.id, 'Scout', 'score', `Scored ${deal.customer_name} ${s.score}/100: ${s.reason}`, { mode: s.mode });
  const fresh = await one(`select * from cl_deals where id=$1`, [deal.id]);
  const pending = await one(`select id from cl_messages where deal_id=$1 and status='pending_approval'`, [deal.id]);
  if (!fresh.phone) {
    await q(`update cl_deals set next_move=$2 where id=$1`, [deal.id, `No mobile number on file. Call or email instead. ${s.nextMove}`]);
    await logEvent(account.id, deal.id, 'Writer', 'skip', `No mobile number for ${deal.customer_name}; flagged for a call or email instead of a text.`);
  } else if (!pending && fresh.stage !== 'won' && fresh.stage !== 'lost' && fresh.stage !== 'opted_out') {
    const d = await writer(fresh, rep, account, msgs, s.angle);
    await q(`insert into cl_messages (deal_id, direction, author, agent, channel, body, status) values ($1,'out','ai','Writer','sms',$2,'pending_approval')`, [deal.id, d.body]);
    await logEvent(account.id, deal.id, 'Writer', 'draft', `Drafted a text to ${deal.customer_name}, waiting for approval.`, { mode: d.mode });
    if (account.auto_send) {
      const m = await one(`select id from cl_messages where deal_id=$1 and status='pending_approval' order by created_at desc limit 1`, [deal.id]);
      await approveAndSend(account, m.id, null, 'Auto-send');
    }
  }
  return s;
}

export async function runAgents(account, limit = 25) {
  const deals = await q(`select * from cl_deals where account_id=$1 and stage='imported' order by created_at limit $2`, [account.id, limit]);
  let done = 0, failed = 0;
  for (const d of deals) {
    try { await workDeal(account, d); done++; }
    catch (e) { failed++; await logEvent(account.id, d.id, 'Scout', 'error', `Could not work ${d.customer_name}: ${e.message}`); }
  }
  return { done, failed, remaining: (await one(`select count(*)::int n from cl_deals where account_id=$1 and stage='imported'`, [account.id])).n };
}

// ---------- sending ----------
export async function approveAndSend(account, messageId, editedBody, approver = 'Rep') {
  const m = await one(`select * from cl_messages where id=$1`, [messageId]);
  if (!m || m.status !== 'pending_approval') return { ok: false, reason: 'This draft was already handled.' };
  const deal = await one(`select * from cl_deals where id=$1`, [m.deal_id]);
  const gate = canText(deal, account);
  if (!gate.ok) {
    if (!gate.hold) {
      await q(`update cl_messages set status='blocked', blocked_reason=$2 where id=$1`, [messageId, gate.reason]);
      await logEvent(account.id, deal.id, 'Guard', 'blocked', `Blocked a text to ${deal.customer_name}: ${gate.reason}`);
    } else await logEvent(account.id, deal.id, 'Guard', 'held', `Held a text to ${deal.customer_name}: ${gate.reason}`);
    return { ok: false, reason: gate.reason, hold: gate.hold };
  }
  const prior = await one(`select count(*)::int n from cl_messages where deal_id=$1 and direction='out' and status='sent'`, [deal.id]);
  const body = withOptOutNotice((editedBody ?? m.body).trim(), prior.n === 0);
  const res = await sendSms(deal.phone, body);
  if (!res.ok) {
    await q(`update cl_messages set status='failed', blocked_reason=$2, body=$3 where id=$1`, [messageId, res.error, body]);
    await logEvent(account.id, deal.id, 'Texter', 'error', `Text to ${deal.customer_name} failed: ${res.error}`);
    return { ok: false, reason: res.error };
  }
  await q(`update cl_messages set status='sent', body=$2, sent_at=now(), provider_id=$3 where id=$1`, [messageId, body, res.id]);
  await q(`update cl_deals set last_contact_at=now(), updated_at=now() where id=$1`, [deal.id]);
  await logEvent(account.id, deal.id, approver, 'sent', `${res.simulated ? 'Simulated text' : 'Texted'} ${deal.customer_name}${editedBody && editedBody !== m.body ? ' (edited by rep)' : ''}.`, { simulated: !!res.simulated });
  return { ok: true, simulated: !!res.simulated };
}

export async function repSend(account, dealId, body, repName = 'Rep') {
  const m = await one(`insert into cl_messages (deal_id, direction, author, channel, body, status) values ($1,'out','rep','sms',$2,'pending_approval') returning id`, [dealId, body]);
  return approveAndSend(account, m.id, null, repName);
}

export async function addNote(account, dealId, body, who = 'Rep') {
  await q(`insert into cl_messages (deal_id, direction, author, channel, body, status) values ($1,'internal','rep','note',$2,'note')`, [dealId, body]);
  await logEvent(account.id, dealId, who, 'note', `${who} added a note.`);
}

// ---------- inbound ----------
export async function handleInbound(account, fromPhone, body, providerId = null) {
  const phone = normalizePhone(fromPhone);
  const deal = await one(`select * from cl_deals where account_id=$1 and phone=$2 order by updated_at desc limit 1`, [account.id, phone]);
  if (!deal) { await logEvent(account.id, null, 'Listener', 'unmatched', `Text from an unknown number (${phone}).`, { body }); return { matched: false }; }
  await q(`insert into cl_messages (deal_id, direction, author, channel, body, status, provider_id) values ($1,'in','client','sms',$2,'received',$3)`, [deal.id, body, providerId]);
  await q(`update cl_deals set last_contact_at=now(), updated_at=now() where id=$1`, [deal.id]);

  if (isStop(body)) {
    await q(`update cl_deals set stage='opted_out', consent_status='revoked', updated_at=now() where id=$1`, [deal.id]);
    await q(`update cl_messages set status='blocked', blocked_reason='Customer opted out' where deal_id=$1 and status='pending_approval'`, [deal.id]);
    await logEvent(account.id, deal.id, 'Guard', 'opt_out', `${deal.customer_name} opted out. All texting stopped for this number.`);
    return { matched: true, optedOut: true };
  }

  const rep = await getRep(deal.rep_id);
  const msgs = await thread(deal.id);
  const l = await listener(deal, rep, account, msgs, body);
  const stage = { hot: 'hot', lost: 'lost', engaged: 'engaged' }[l.stage] || 'engaged';
  await q(`update cl_deals set stage=$2, updated_at=now() where id=$1 and stage not in ('won','opted_out')`, [deal.id, stage]);
  await q(`update cl_messages set status='blocked', blocked_reason='Replaced: customer replied' where deal_id=$1 and status='pending_approval'`, [deal.id]);
  await logEvent(account.id, deal.id, 'Listener', l.intent === 'hot' ? 'alert' : 'reply', `${deal.customer_name}: ${l.summary}`, { intent: l.intent, mode: l.mode });
  if (l.reply) {
    await q(`insert into cl_messages (deal_id, direction, author, agent, channel, body, status) values ($1,'out','ai','Listener','sms',$2,'pending_approval')`, [deal.id, l.reply]);
    await logEvent(account.id, deal.id, 'Listener', 'draft', `Drafted a reply to ${deal.customer_name}.`);
  }
  return { matched: true, intent: l.intent };
}

// ---------- outcome + handoff ----------
export async function markWon(account, dealId, who = 'Rep') {
  const deal = await one(`update cl_deals set stage='won', updated_at=now() where id=$1 returning *`, [dealId]);
  await q(`update cl_messages set status='blocked', blocked_reason='Deal won' where deal_id=$1 and status='pending_approval'`, [dealId]);
  await logEvent(account.id, dealId, who, 'won', `Closed ${deal.customer_name}${deal.amount ? ` for $${Math.round(deal.amount).toLocaleString('en-US')}` : ''}.`);
  return handoff(account, deal);
}

export async function markLost(account, dealId, reason, who = 'Rep') {
  const deal = await one(`update cl_deals set stage='lost', lost_reason=coalesce($2, lost_reason), updated_at=now() where id=$1 returning *`, [dealId, reason || null]);
  await q(`update cl_messages set status='blocked', blocked_reason='Deal closed out' where deal_id=$1 and status='pending_approval'`, [dealId]);
  await logEvent(account.id, dealId, who, 'lost', `Closed out ${deal.customer_name}${reason ? `: ${reason}` : ''}.`);
}

export async function handoff(account, deal) {
  if (!account.crm_webhook_url) {
    await q(`insert into cl_handoffs (deal_id, target, status, response) values ($1,'none','skipped','No CRM connected')`, [deal.id]);
    await logEvent(account.id, deal.id, 'Handoff', 'handoff', `No CRM connected yet, so ${deal.customer_name} was not sent anywhere. Add a CRM link in Settings.`);
    return { ok: false, skipped: true };
  }
  const msgs = await thread(deal.id);
  const payload = {
    event: 'deal_won', source: 'the-closer',
    deal: { id: deal.id, external_id: deal.external_id, customer_name: deal.customer_name, phone: deal.phone, email: deal.email,
      address: deal.address, project: deal.project, amount: deal.amount ? Number(deal.amount) : null },
    conversation: msgs.filter((m) => m.status === 'sent' || m.status === 'received').map((m) => ({ from: m.author, body: m.body, at: m.created_at })),
  };
  try {
    const res = await fetch(account.crm_webhook_url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    const text = (await res.text()).slice(0, 500);
    const status = res.ok ? 'sent' : 'failed';
    await q(`insert into cl_handoffs (deal_id, target, status, response) values ($1,$2,$3,$4)`, [deal.id, account.crm_type, status, `${res.status} ${text}`]);
    if (res.ok) await q(`update cl_deals set handed_off_at=now() where id=$1`, [deal.id]);
    await logEvent(account.id, deal.id, 'Handoff', 'handoff', res.ok ? `Sent ${deal.customer_name} to ${account.crm_type} for contract and payment.` : `Handoff to ${account.crm_type} failed (${res.status}).`);
    return { ok: res.ok };
  } catch (e) {
    await q(`insert into cl_handoffs (deal_id, target, status, response) values ($1,$2,'failed',$3)`, [deal.id, account.crm_type, e.message]);
    await logEvent(account.id, deal.id, 'Handoff', 'error', `Handoff failed: ${e.message}`);
    return { ok: false };
  }
}
