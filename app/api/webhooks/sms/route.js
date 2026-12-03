import { getAccount, handleInbound } from '@/lib/engine';
import { validTwilioSignature } from '@/lib/sms';

export const dynamic = 'force-dynamic';

// Twilio posts every incoming customer text here.
export async function POST(req) {
  const form = await req.formData();
  const params = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  const url = process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL}/api/webhooks/sms` : req.url;
  if (!validTwilioSignature(url, params, req.headers.get('x-twilio-signature')))
    return new Response('Bad signature', { status: 403 });
  const account = await getAccount();
  await handleInbound(account, params.From, params.Body || '', params.MessageSid || null);
  // Empty TwiML: replies go through the approval queue, never auto-fired from here.
  return new Response('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', { headers: { 'content-type': 'text/xml' } });
}
