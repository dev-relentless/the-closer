// The agent crew. Each agent has one job, and everything it does is logged as an event.
//  Scout    — reads a deal and scores how likely it is to close, with the reason and the next move
//  Writer   — drafts the next text in the rep's voice
//  Listener — reads every customer reply, sorts it (hot, question, objection, not now, no) and drafts the answer
// With ANTHROPIC_API_KEY set they think with Claude; without it they run on built-in sales rules.

const MODEL = process.env.CLOSER_MODEL || 'claude-sonnet-5-5';

export function brainMode() {
  return process.env.ANTHROPIC_API_KEY ? 'claude' : 'rules';
}

const RULES = `You work for a home-improvement company's sales team, reviving and closing deals by text.
Hard rules:
- Never invent prices, discounts, financing terms, dates, availability, warranties or promises. If a fact is not in the deal record, don't state it; offer to find out.
- Sound like a real person: short, warm, plain words, no emojis, no exclamation stacks, under 280 characters.
- Write as the rep, first name only. One clear question or next step per message.
- No pressure tactics, no fake urgency. If the customer says no, thank them and stop.`;

async function claude(system, user, maxTokens = 700) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
  });
  if (!res.ok) throw new Error(`Claude API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  return json.content.map((c) => c.text || '').join('');
}

function parseJson(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Agent returned no JSON');
  return JSON.parse(m[0]);
}

const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';
const daysSince = (d) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 864e5) : null);
const money = (n) => (n ? `$${Math.round(Number(n)).toLocaleString('en-US')}` : 'unknown');

function dealBrief(deal, rep, account, thread = []) {
  const lines = [
    `Company: ${account.name}`,
    `Rep: ${rep?.name || 'the team'}`,
    `Customer: ${deal.customer_name}`,
    `Project: ${deal.project || 'not recorded'}`,
    `Quoted amount: ${money(deal.amount)}`,
    `Stage: ${deal.stage}`,
    `Last contact: ${deal.last_contact_at ? `${daysSince(deal.last_contact_at)} days ago` : 'unknown'}`,
    `Why it stalled: ${deal.lost_reason || 'not recorded'}`,
    `Notes: ${deal.notes || 'none'}`,
  ];
  if (thread.length) {
    lines.push('Conversation so far (oldest first):');
    for (const m of thread.slice(-15)) lines.push(`- ${m.author}${m.status === 'pending_approval' ? ' (unsent draft)' : ''}: ${m.body}`);
  }
  return lines.join('\n');
}

// ---------- rule-based fallback brain ----------
function classifyReason(text) {
  const t = String(text || '').toLowerCase();
  if (/(competit|went with|hired|someone else|another company|other company|already (got|did|built|have))/.test(t)) return 'competitor';
  if (/(price|budget|expensive|cost|afford|money|too much|cheaper)/.test(t)) return 'price';
  if (/(timing|later|spring|next year|summer|fall|wait|not ready|after|season)/.test(t)) return 'timing';
  if (/(compar|bids|quotes|shopping around|other quote)/.test(t)) return 'shopping';
  if (/(spouse|wife|husband|partner|hoa|permit|think about)/.test(t)) return 'decision';
  if (/(ghost|no response|no answer|went dark|stopped responding|never heard)/.test(t)) return 'ghosted';
  if (/(not interested|no longer|cancel)/.test(t)) return 'not_interested';
  return 'unknown';
}

function rulesScore(deal) {
  let s = 40;
  const why = [];
  const reason = classifyReason(`${deal.lost_reason || ''} ${deal.notes || ''}`);
  const days = daysSince(deal.last_contact_at);
  const amt = Number(deal.amount || 0);
  if (!deal.phone) { s -= 30; why.push('no phone number'); } else s += 5;
  if (days !== null) {
    if (days <= 30) { s += 20; why.push(`talked ${days} days ago`); }
    else if (days <= 90) { s += 10; why.push(`talked ${days} days ago`); }
    else if (days > 365) { s -= 15; why.push('cold for over a year'); }
  }
  const adj = { shopping: 12, timing: 18, price: 10, decision: 12, ghosted: 5, competitor: -25, not_interested: -25, unknown: 0 }[reason];
  s += adj;
  why.push({ shopping: 'still comparing bids, so the deal is open', timing: 'stalled on timing, not on us', price: 'price objection, budget angle can reopen it', decision: 'waiting on another decision-maker', ghosted: 'went quiet, never said no', competitor: 'may have hired someone else', not_interested: 'said not interested', unknown: 'stall reason not recorded' }[reason]);
  if (amt >= 15000) { s += 5; why.push(`high ticket (${money(amt)})`); }
  s = Math.max(1, Math.min(99, s));
  const next = {
    shopping: 'Ask what would make the decision easy and offer to walk through the differences.',
    timing: 'Reopen on timing: ask if the season works now and offer to hold an install spot.',
    price: 'Reopen on budget: ask if seeing a couple of ways to make the numbers work would help.',
    decision: 'Offer to walk the other decision-maker through it, short call or quick video.',
    ghosted: 'Soft check-in: are they still thinking about the project?',
    competitor: 'Friendly check-in on how the project went; ask for a referral if they are set.',
    not_interested: 'One respectful check-in only, then close it out.',
    unknown: 'Soft check-in to learn where they landed.',
  }[reason];
  return { score: s, reason: why.join('; '), nextMove: next, angle: reason };
}

function rulesDraft(deal, rep, account, angle) {
  const f = first(deal.customer_name);
  const who = rep ? `it's ${first(rep.name)} with ${account.name}` : `it's the team at ${account.name}`;
  const proj = deal.project ? `the ${deal.project}` : 'your project';
  switch (angle) {
    case 'timing': return `Hi ${f}, ${who}. You'd mentioned timing on ${proj}. Is now a better season to look at it again? Happy to send fresh options.`;
    case 'price': return `Hi ${f}, ${who}. Still thinking about ${proj}? If budget was the sticking point, I can send a couple of ways to make the numbers work. Want them?`;
    case 'shopping': return `Hi ${f}, ${who}. Still weighing options on ${proj}? Happy to answer anything that would make the decision easier.`;
    case 'decision': return `Hi ${f}, ${who}. Checking in on ${proj}. Would a quick call or short video for everyone deciding make it easier?`;
    case 'competitor': return `Hi ${f}, ${who}. Hope ${proj} turned out great. If anything is still on your list, I'm happy to help.`;
    case 'not_interested': return `Hi ${f}, ${who}. Just closing the loop on ${proj}. If anything changes, I'm here. Thanks either way.`;
    default: return `Hi ${f}, ${who}. Are you still thinking about ${proj}? Happy to answer questions or send an updated quote.`;
  }
}

function rulesListen(body) {
  const t = String(body || '').toLowerCase();
  if (/(not interested|no thanks|no thank you|already (hired|went|did|got)|went with|leave me alone|don'?t (text|contact))/.test(t))
    return { intent: 'no', stage: 'lost', summary: 'Customer declined.' };
  if (/(yes|yeah|yep|interested|let'?s do|call me|send (it|them|me)|sounds good|ready|book|schedule|when can|how soon)/.test(t))
    return { intent: 'hot', stage: 'hot', summary: 'Buying signal: customer wants to move forward.' };
  if (/(price|cost|how much|budget|expensive|payment|financ)/.test(t))
    return { intent: 'objection', stage: 'engaged', summary: 'Price question or objection.' };
  if (/(later|next (month|year|spring|summer)|not (yet|now|right now)|busy)/.test(t))
    return { intent: 'not_now', stage: 'engaged', summary: 'Interested but not ready yet.' };
  if (t.includes('?')) return { intent: 'question', stage: 'engaged', summary: 'Customer asked a question.' };
  return { intent: 'reply', stage: 'engaged', summary: 'Customer replied.' };
}

function rulesReply(deal, rep, intent) {
  const f = first(deal.customer_name);
  switch (intent) {
    case 'hot': return `Great, ${f}. I'll give you a call to set it up. What time works best today?`;
    case 'objection': return `Fair question, ${f}. Let me get you exact numbers rather than guess. Is a quick call today or tomorrow better?`;
    case 'not_now': return `No problem, ${f}. When would be a better time for me to check back in?`;
    case 'no': return `Understood, ${f}. Thanks for letting me know, and best of luck with the project.`;
    case 'question': return `Good question, ${f}. Let me get you the right answer. Is a quick call okay, or would you prefer it by text?`;
    default: return `Thanks, ${f}. What would be most helpful for you right now?`;
  }
}

// ---------- public agent API ----------
export async function scout(deal, rep, account, thread = []) {
  if (brainMode() === 'rules') return { ...rulesScore(deal), mode: 'rules' };
  const out = parseJson(await claude(
    `You are Scout, a sales analyst for a home-improvement closing team. You judge how likely a stalled or open deal is to close in the next 60 days. Be calibrated and specific.`,
    `${dealBrief(deal, rep, account, thread)}\n\nReturn only JSON: {"score": 0-100, "reason": "one sentence with the evidence", "nextMove": "the single best next action, one sentence", "angle": "shopping|timing|price|decision|ghosted|competitor|not_interested|unknown"}`,
    400));
  return { score: Math.max(0, Math.min(100, Math.round(out.score))), reason: out.reason, nextMove: out.nextMove, angle: out.angle || 'unknown', mode: 'claude' };
}

export async function writer(deal, rep, account, thread = [], angle) {
  if (brainMode() === 'rules') return { body: rulesDraft(deal, rep, account, angle || rulesScore(deal).angle), mode: 'rules' };
  const out = parseJson(await claude(
    `You are Writer. ${RULES}`,
    `${dealBrief(deal, rep, account, thread)}\nScout's next move: ${deal.next_move || 'check in'}\n\nDraft the next text message to the customer. Return only JSON: {"body": "the text"}`,
    400));
  return { body: String(out.body).trim(), mode: 'claude' };
}

export async function listener(deal, rep, account, thread, inboundBody) {
  if (brainMode() === 'rules') {
    const c = rulesListen(inboundBody);
    return { ...c, reply: rulesReply(deal, rep, c.intent), mode: 'rules' };
  }
  const out = parseJson(await claude(
    `You are Listener. You read a customer's text, judge intent, and draft the rep's reply. ${RULES}`,
    `${dealBrief(deal, rep, account, thread)}\n\nNew text from the customer: "${inboundBody}"\n\nReturn only JSON: {"intent": "hot|question|objection|not_now|no|reply", "stage": "hot|engaged|lost", "summary": "one short line for the rep", "reply": "the reply text, or empty if a human should answer"}`,
    500));
  return { intent: out.intent, stage: out.stage, summary: out.summary, reply: String(out.reply || '').trim(), mode: 'claude' };
}
