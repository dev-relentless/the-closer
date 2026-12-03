import { q, one } from '@/lib/db';
import { logEvent } from '@/lib/engine';
import { validTwilioSignature } from '@/lib/sms';

export const dynamic = 'force-dynamic';

// Twilio delivery receipts: mark undelivered texts as failed so the rep sees it.
export async function POST(req) {
  const form = await req.formData();
  const params = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const url = process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL}/api/webhooks/sms-status` : req.url;
  if (!validTwilioSignature(url, params, req.headers.get('x-twilio-signature'))) return new Response('Bad signature', { status: 403 });
  if (['failed', 'undelivered'].includes(params.MessageStatus)) {
    const m = await one(`update cl_messages set status='failed', blocked_reason=$2 where provider_id=$1 returning deal_id`, [params.MessageSid, `Carrier: ${params.ErrorCode || params.MessageStatus}`]);
    if (m) {
      const d = await one(`select account_id, customer_name from cl_deals where id=$1`, [m.deal_id]);
      await logEvent(d.account_id, m.deal_id, 'Texter', 'error', `Text to ${d.customer_name} was not delivered (${params.ErrorCode || params.MessageStatus}).`);
    }
  }
  return new Response('ok');
}
