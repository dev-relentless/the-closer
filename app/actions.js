'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { q, one } from '@/lib/db';
import * as E from '@/lib/engine';

const back = (path, params = {}) => {
  revalidatePath('/', 'layout');
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
  redirect(qs ? `${path}?${qs}` : path);
};

export async function importDeals(formData) {
  const account = await E.getAccount();
  const file = formData.get('file');
  const pasted = String(formData.get('pasted') || '');
  const text = file && typeof file === 'object' && file.size ? await file.text() : pasted;
  if (!text.trim()) back('/import', { err: 'Choose a CSV file or paste rows first.' });
  const res = await E.importCsv(account, text, {
    source: String(formData.get('source') || 'csv'),
    consent: String(formData.get('consent') || 'unknown'),
  });
  if (res.errors.length) back('/import', { err: res.errors.join(' ') });
  if (formData.get('run') === 'on') await E.runAgents(account, 50);
  back('/', { msg: `Imported ${res.imported} deals${res.skipped ? `, skipped ${res.skipped}` : ''}.${formData.get('run') === 'on' ? ' The agents scored them and drafted first texts for your approval.' : ''}` });
}

export async function runAgents() {
  const account = await E.getAccount();
  const r = await E.runAgents(account, 50);
  back('/', { msg: `Agents worked ${r.done} deals${r.failed ? ` (${r.failed} failed)` : ''}.${r.remaining ? ` ${r.remaining} still waiting.` : ''}` });
}

export async function rescore(formData) {
  const account = await E.getAccount();
  const id = String(formData.get('deal'));
  const deal = await one(`select * from cl_deals where id=$1`, [id]);
  await q(`update cl_messages set status='blocked', blocked_reason='Replaced by a new draft' where deal_id=$1 and status='pending_approval'`, [id]);
  await E.workDeal(account, deal);
  back(`/deals/${id}`);
}

export async function approve(formData) {
  const account = await E.getAccount();
  const id = String(formData.get('id'));
  const body = formData.get('body');
  const r = await E.approveAndSend(account, id, body ? String(body) : null, String(formData.get('who') || 'Rep'));
  const to = String(formData.get('back') || '/queue');
  back(to, r.ok ? { msg: r.simulated ? 'Sent (simulated: texting is not connected yet).' : 'Sent.' } : { err: r.reason });
}

export async function discard(formData) {
  const account = await E.getAccount();
  const id = String(formData.get('id'));
  const m = await one(`update cl_messages set status='blocked', blocked_reason='Discarded by rep' where id=$1 returning deal_id`, [id]);
  if (m) await E.logEvent(account.id, m.deal_id, 'Rep', 'discard', 'Rep discarded a draft.');
  back(String(formData.get('back') || '/queue'));
}

export async function repMessage(formData) {
  const account = await E.getAccount();
  const id = String(formData.get('deal'));
  const body = String(formData.get('body') || '').trim();
  if (!body) back(`/deals/${id}`);
  if (formData.get('kind') === 'note') { await E.addNote(account, id, body); back(`/deals/${id}`); }
  const r = await E.repSend(account, id, body);
  back(`/deals/${id}`, r.ok ? {} : { err: r.reason });
}

export async function setConsent(formData) {
  const account = await E.getAccount();
  const id = String(formData.get('deal'));
  const status = String(formData.get('consent'));
  if (!['unknown', 'inquiry', 'written'].includes(status)) back(`/deals/${id}`);
  const src = String(formData.get('source') || '').trim() || 'Confirmed by rep';
  await q(`update cl_deals set consent_status=$2, consent_source=$3, updated_at=now() where id=$1 and consent_status <> 'revoked'`, [id, status, src]);
  await E.logEvent(account.id, id, 'Rep', 'consent', `Consent set to "${status}": ${src}`);
  back(`/deals/${id}`);
}

export async function won(formData) {
  const account = await E.getAccount();
  const id = String(formData.get('deal'));
  const r = await E.markWon(account, id);
  back(`/deals/${id}`, r.ok ? { msg: 'Won and sent to your CRM.' } : r.skipped ? { msg: 'Marked won. Connect a CRM in Settings to hand it off automatically.' } : { err: 'Marked won, but the CRM handoff failed. See the timeline.' });
}

export async function lost(formData) {
  const account = await E.getAccount();
  const id = String(formData.get('deal'));
  await E.markLost(account, id, String(formData.get('reason') || '').trim());
  back(`/deals/${id}`);
}

export async function assignRep(formData) {
  const account = await E.getAccount();
  const id = String(formData.get('deal'));
  const rep = String(formData.get('rep') || '') || null;
  await q(`update cl_deals set rep_id=$2, updated_at=now() where id=$1`, [id, rep]);
  await E.logEvent(account.id, id, 'Manager', 'assign', 'Deal reassigned.');
  back(`/deals/${id}`);
}

export async function simulateReply(formData) {
  const account = await E.getAccount();
  const id = String(formData.get('deal'));
  if (!account.is_demo) back(`/deals/${id}`, { err: 'Customer-reply simulation only works on demo accounts.' });
  const deal = await one(`select phone from cl_deals where id=$1`, [id]);
  await E.handleInbound(account, deal.phone, String(formData.get('body') || ''));
  back(`/deals/${id}`);
}

export async function saveSettings(formData) {
  const account = await E.getAccount();
  const qs = Number(formData.get('quiet_start')), qe = Number(formData.get('quiet_end'));
  await q(`update cl_accounts set name=$2, timezone=$3, quiet_start=$4, quiet_end=$5, crm_type=$6, crm_webhook_url=$7, auto_send=$8 where id=$1`, [
    account.id, String(formData.get('name') || account.name), String(formData.get('timezone') || account.timezone),
    Math.max(0, Math.min(23, qs || 8)), Math.max(1, Math.min(24, qe || 21)), String(formData.get('crm_type') || 'webhook'),
    String(formData.get('crm_webhook_url') || '').trim() || null, formData.get('auto_send') === 'on',
  ]);
  await E.logEvent(account.id, null, 'Owner', 'settings', 'Settings updated.');
  back('/settings', { msg: 'Saved.' });
}

export async function addRep(formData) {
  const account = await E.getAccount();
  const name = String(formData.get('name') || '').trim();
  if (name) await q(`insert into cl_reps (account_id, name, email, phone, role) values ($1,$2,$3,$4,$5)`, [account.id, name,
    String(formData.get('email') || '') || null, String(formData.get('phone') || '') || null, String(formData.get('role') || 'rep')]);
  back('/settings', { msg: name ? `Added ${name}.` : '' });
}
