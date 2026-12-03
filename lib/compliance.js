// Guardrails every outbound text passes through. Not legal advice; built to keep the account
// on the safe side of carrier rules (A2P 10DLC) and the TCPA: consent, quiet hours, instant opt-out.

const STOP_WORDS = ['stop', 'stopall', 'unsubscribe', 'cancel', 'end', 'quit', 'revoke', 'optout', 'opt out', 'opt-out'];

export function isStop(body) {
  const t = String(body || '').trim().toLowerCase().replace(/[.!]+$/, '');
  return STOP_WORDS.includes(t);
}

export const OPT_OUT_NOTICE = 'Reply STOP to opt out.';

export function localHour(timezone, now = new Date()) {
  const h = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: timezone || 'America/Denver' }).format(now);
  return Number(h);
}

// Returns { ok: true } or { ok: false, reason, hold } — hold=true means "try again later", not "never".
export function canText(deal, account, now = new Date()) {
  if (deal.stage === 'opted_out' || deal.consent_status === 'revoked')
    return { ok: false, reason: 'Customer opted out. No more texts.' };
  if (!deal.phone) return { ok: false, reason: 'No phone number on this deal.' };
  if (deal.consent_status === 'unknown')
    return { ok: false, reason: 'No consent on file. Confirm how this customer reached you before texting.' };
  const h = localHour(account.timezone, now);
  if (h < account.quiet_start || h >= account.quiet_end)
    return { ok: false, hold: true, reason: `Quiet hours (texts go out ${account.quiet_start}:00 to ${account.quiet_end}:00 ${account.timezone}).` };
  return { ok: true };
}

export function withOptOutNotice(body, isFirstText) {
  if (!isFirstText || /reply stop/i.test(body)) return body;
  return `${body.trim()} ${OPT_OUT_NOTICE}`;
}

export function normalizePhone(p) {
  if (!p) return null;
  const d = String(p).replace(/\D/g, '');
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith('1')) return `+${d}`;
  return d.length >= 10 ? `+${d}` : null;
}
