// Texting. Provider is picked by which keys are set:
//   QUO_API_KEY            -> Quo (formerly OpenPhone)
//   TWILIO_ACCOUNT_SID ... -> Twilio
//   neither                -> a clearly-marked simulation
import crypto from 'node:crypto';

export function smsProvider() {
  if (process.env.QUO_API_KEY && process.env.QUO_FROM) return 'quo';
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN &&
    (process.env.TWILIO_FROM || process.env.TWILIO_MESSAGING_SERVICE_SID)) return 'twilio';
  return null;
}

export function smsConfigured() {
  return smsProvider() !== null;
}

export async function sendSms(to, body) {
  const provider = smsProvider();
  if (provider === 'quo') return sendQuo(to, body);
  if (provider === 'twilio') return sendTwilio(to, body);
  return { ok: true, simulated: true, id: `sim_${Date.now()}` };
}

// ---------- Quo ----------
// POST https://api.quo.com/v1/messages  { content, from, to: [E.164] }  ->  202 { data: { id } }
// QUO_FROM is the Quo number in E.164 (+18015550100) or its phone-number id (PN...).
async function sendQuo(to, body) {
  const res = await fetch(`${process.env.QUO_API_BASE || 'https://api.quo.com'}/v1/messages`, {
    method: 'POST',
    headers: { Authorization: process.env.QUO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: body, from: process.env.QUO_FROM, to: [to] }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: json.message || json.title || `Quo error ${res.status}` };
  return { ok: true, id: json?.data?.id || null };
}

// Quo webhooks come in two generations:
//  - current (API version 2026-03-30): Standard Webhooks headers webhook-id / webhook-timestamp / webhook-signature,
//    secret "whsec_<base64>", HMAC-SHA256 over "{id}.{timestamp}.{rawBody}"
//  - legacy: one header  openphone-signature: hmac;1;<timestamp>;<base64sig>,
//    base64 signing key, HMAC-SHA256 over "{timestamp}.{rawBody}"
export function verifyQuoWebhook(headers, rawBody) {
  const secret = process.env.QUO_WEBHOOK_SECRET;
  if (!secret) return { ok: !process.env.VERCEL && !smsConfigured(), reason: 'QUO_WEBHOOK_SECRET is not set' };
  const safeEq = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

  const id = headers.get('webhook-id'), ts = headers.get('webhook-timestamp'), sigs = headers.get('webhook-signature');
  if (id && ts && sigs) {
    if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return { ok: false, reason: 'stale timestamp' };
    const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
    const expected = crypto.createHmac('sha256', key).update(`${id}.${ts}.${rawBody}`).digest('base64');
    const ok = sigs.split(' ').some((s) => { const [v, sig] = s.split(','); return v === 'v1' && sig && safeEq(sig, expected); });
    return { ok, reason: ok ? null : 'bad signature' };
  }
  const legacy = headers.get('openphone-signature');
  if (legacy) {
    const [, , lts, sig] = legacy.split(';');
    const key = Buffer.from(secret, 'base64');
    const expected = crypto.createHmac('sha256', key).update(`${lts}.${rawBody}`).digest('base64');
    const ok = !!sig && safeEq(sig, expected);
    return { ok, reason: ok ? null : 'bad legacy signature' };
  }
  return { ok: false, reason: 'no signature headers' };
}

// Pull the useful parts out of either payload shape.
export function parseQuoEvent(json) {
  const type = json.type || json.data?.type;
  const ctx = json.data?.context, res = json.data?.resource, obj = json.data?.object;
  if (res || ctx) {
    return { type, from: ctx?.senderIdentifier, to: ctx?.recipientIdentifiers?.[0], text: res?.text ?? '', id: res?.id, errorCode: res?.errorCode };
  }
  return { type, from: obj?.from, to: Array.isArray(obj?.to) ? obj.to[0] : obj?.to, text: obj?.body ?? obj?.text ?? '', id: obj?.id, errorCode: obj?.errorCode };
}

// ---------- Twilio ----------
async function sendTwilio(to, body) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const form = new URLSearchParams({ To: to, Body: body });
  if (process.env.TWILIO_MESSAGING_SERVICE_SID) form.set('MessagingServiceSid', process.env.TWILIO_MESSAGING_SERVICE_SID);
  else form.set('From', process.env.TWILIO_FROM);
  if (process.env.PUBLIC_URL) form.set('StatusCallback', `${process.env.PUBLIC_URL}/api/webhooks/sms-status`);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: json.message || `Twilio error ${res.status}` };
  return { ok: true, id: json.sid };
}

// Twilio request signing: HMAC-SHA1 over the full URL + sorted POST params.
export function validTwilioSignature(url, params, signature) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token) return !process.env.VERCEL; // local simulation only; deployed apps always require a signature
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  const expected = crypto.createHmac('sha1', token).update(Buffer.from(data, 'utf8')).digest('base64');
  const a = Buffer.from(expected), b = Buffer.from(signature || '');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
