import { q, one } from '@/lib/db';
import { getAccount, handleInbound, logEvent } from '@/lib/engine';
import { verifyQuoWebhook, parseQuoEvent } from '@/lib/sms';

export const dynamic = 'force-dynamic';

// Quo posts customer texts (message.received) and delivery problems (message.failed / message.undelivered) here.
export async function POST(req) {
  const raw = await req.text();
  const v = verifyQuoWebhook(req.headers, raw);
  if (!v.ok) return new Response(`Rejected: ${v.reason}`, { status: 401 });
  let json;
  try { json = JSON.parse(raw); } catch { return new Response('Bad JSON', { status: 400 }); }
  const ev = parseQuoEvent(json);
  const account = await getAccount();

  if (ev.type === 'message.received' && ev.from) {
    await handleInbound(account, ev.from, ev.text || '', ev.id || null);
  } else if ((ev.type === 'message.failed' || ev.type === 'message.undelivered') && ev.id) {
    const m = await one(`update cl_messages set status='failed', blocked_reason=$2 where provider_id=$1 returning deal_id`,
      [ev.id, `Not delivered${ev.errorCode ? ` (carrier code ${ev.errorCode})` : ''}`]);
    if (m) {
      const d = await one(`select customer_name from cl_deals where id=$1`, [m.deal_id]);
      await logEvent(account.id, m.deal_id, 'Texter', 'error', `Text to ${d.customer_name} was not delivered${ev.errorCode ? ` (code ${ev.errorCode})` : ''}.`);
    }
  }
  return Response.json({ ok: true });
}
