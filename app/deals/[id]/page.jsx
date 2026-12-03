import { notFound } from 'next/navigation';
import { q, one } from '@/lib/db';
import { getAccount } from '@/lib/engine';
import { canText } from '@/lib/compliance';
import LiveFeed from '@/components/LiveFeed';
import { approve, discard, repMessage, setConsent, won, lost, rescore, simulateReply, assignRep } from '../../actions';

const money = (n) => (n ? `$${Math.round(Number(n)).toLocaleString('en-US')}` : 'Not recorded');
const when = (d) => (d ? new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const CONSENT = { unknown: 'Not confirmed', inquiry: 'Customer inquired (contact about their request)', written: 'Written opt-in on file', revoked: 'Opted out' };

export default async function DealRoom({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const account = await getAccount();
  const deal = await one(`select d.*, r.name rep_name from cl_deals d left join cl_reps r on r.id=d.rep_id where d.id=$1 and d.account_id=$2`, [id, account.id]);
  if (!deal) notFound();
  const msgs = await q(`select * from cl_messages where deal_id=$1 order by created_at`, [id]);
  const reps = await q(`select * from cl_reps where account_id=$1 order by name`, [account.id]);
  const events = await q(`select id, deal_id, actor, kind, summary, created_at from cl_events where deal_id=$1 order by created_at desc limit 60`, [id]);
  const handoffs = await q(`select * from cl_handoffs where deal_id=$1 order by created_at desc limit 3`, [id]);
  const drafts = msgs.filter((m) => m.status === 'pending_approval');
  const shown = msgs.filter((m) => m.status !== 'pending_approval');
  const gate = canText(deal, account);
  const closed = ['won', 'lost', 'opted_out'].includes(deal.stage);

  return (
    <>
      <div className="row" style={{ marginBottom: 4 }}>
        <div className="grow"><a href="/" className="sub">← Dashboard</a><h1>{deal.customer_name}</h1></div>
        <span className={`stage ${deal.stage}`}>{deal.stage.replace('_', ' ')}</span>
      </div>
      <p className="sub">{deal.project || 'Project not recorded'} · {money(deal.amount)} · {deal.rep_name || 'Unassigned'}</p>
      {sp.msg && <div className="notice ok">{sp.msg}</div>}
      {sp.err && <div className="notice bad">{sp.err}</div>}

      <div className="room">
        {/* left: what the closer knows */}
        <div className="stack">
          <div className="panel">
            <h2>Closer's read</h2>
            {deal.score != null ? (
              <>
                <div style={{ fontSize: 30, fontWeight: 700 }}>{deal.score}<span className="sub" style={{ fontSize: 14 }}> / 100 to close</span></div>
                <p style={{ margin: '6px 0' }}>{deal.score_reason}</p>
                <p style={{ margin: 0 }}><b>Next move:</b> {deal.next_move}</p>
              </>
            ) : <p className="sub">Not scored yet.</p>}
            {!closed && <form action={rescore} style={{ marginTop: 10 }}><input type="hidden" name="deal" value={deal.id} /><button className="btn small">Re-read the deal and redraft</button></form>}
          </div>
          <div className="panel facts">
            <h2>Deal</h2>
            <div><b>Phone</b>{deal.phone || '—'}</div>
            <div><b>Email</b>{deal.email || '—'}</div>
            <div><b>Address</b>{deal.address || '—'}</div>
            <div><b>Why it stalled</b>{deal.lost_reason || '—'}</div>
            <div><b>Notes</b>{deal.notes || '—'}</div>
            <div><b>Source</b>{deal.source || '—'}{deal.external_id ? ` · #${deal.external_id}` : ''}</div>
            <div>
              <b>Owner</b>
              <form action={assignRep} className="row" style={{ marginTop: 4 }}>
                <input type="hidden" name="deal" value={deal.id} />
                <select name="rep" defaultValue={deal.rep_id || ''}><option value="">Unassigned</option>{reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
                <button className="btn small">Save</button>
              </form>
            </div>
          </div>
          <div className="panel">
            <h2>Texting consent</h2>
            <p style={{ margin: '0 0 8px' }}>{CONSENT[deal.consent_status]}{deal.consent_source ? <span className="sub"> · {deal.consent_source}</span> : null}</p>
            {deal.consent_status !== 'revoked' && (
              <form action={setConsent} className="stack">
                <input type="hidden" name="deal" value={deal.id} />
                <select name="consent" defaultValue={deal.consent_status}>
                  <option value="unknown">Not confirmed</option>
                  <option value="inquiry">Customer inquired about this project</option>
                  <option value="written">Written opt-in on file</option>
                </select>
                <input name="source" placeholder="How? e.g. web form 9/14, signed estimate" style={{ width: '100%' }} />
                <button className="btn small">Save consent</button>
              </form>
            )}
          </div>
        </div>

        {/* center: the deal room thread */}
        <div className="panel">
          <h2>Deal room</h2>
          {!gate.ok && !closed && <div className={`notice ${gate.hold ? 'warn' : 'bad'}`}>Texting {gate.hold ? 'paused' : 'blocked'}: {gate.reason}</div>}
          <div className="thread">
            {shown.length === 0 && <p className="sub">No messages yet.</p>}
            {shown.map((m) => (
              <div key={m.id} className={`bub ${m.status === 'blocked' || m.status === 'failed' ? 'blocked' : m.direction === 'internal' ? 'note' : m.direction}`}>
                <div className="who">{m.direction === 'internal' ? 'Team note' : m.author === 'client' ? deal.customer_name : m.author === 'ai' ? `AI (${m.agent})` : deal.rep_name || 'Rep'} · {when(m.sent_at || m.created_at)}{m.status === 'blocked' || m.status === 'failed' ? ` · not sent: ${m.blocked_reason}` : ''}</div>
                {m.body}
              </div>
            ))}
            {drafts.map((d) => (
              <div key={d.id} className="draft">
                <div className="h">{d.author === 'ai' ? `${d.agent} drafted this. Edit if you like, then approve.` : 'Waiting to send'}</div>
                <form action={approve} className="stack">
                  <input type="hidden" name="id" value={d.id} />
                  <input type="hidden" name="back" value={`/deals/${deal.id}`} />
                  <textarea name="body" defaultValue={d.body} />
                  <div className="row">
                    <button className="btn primary">Approve and send</button>
                    <button className="btn ghost" formAction={discard}>Discard</button>
                  </div>
                </form>
              </div>
            ))}
          </div>
          {!closed && (
            <form action={repMessage} className="stack" style={{ marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
              <input type="hidden" name="deal" value={deal.id} />
              <textarea name="body" placeholder={`Text ${deal.customer_name.split(' ')[0]} yourself, or leave a note for the team`} />
              <div className="row">
                <button className="btn primary" name="kind" value="sms">Send text</button>
                <button className="btn" name="kind" value="note">Save as team note</button>
              </div>
            </form>
          )}
          {account.is_demo && !closed && (
            <form action={simulateReply} className="row" style={{ marginTop: 14, padding: 10, background: '#f3f0fb', borderRadius: 8 }}>
              <input type="hidden" name="deal" value={deal.id} />
              <span className="sub" style={{ margin: 0 }}>Demo: reply as the customer</span>
              <input name="body" className="grow" placeholder='e.g. "Yes, can you come out Saturday?" or "STOP"' />
              <button className="btn small">Send as customer</button>
            </form>
          )}
        </div>

        {/* right: outcome + timeline */}
        <div className="stack">
          <div className="panel">
            <h2>Close it</h2>
            {deal.stage === 'won' ? (
              <p style={{ margin: 0 }}>Won. {deal.handed_off_at ? `Sent to ${account.crm_type} ${when(deal.handed_off_at)} for contract and payment.` : 'Not handed off yet.'}</p>
            ) : closed ? <p className="sub" style={{ margin: 0 }}>Closed out.</p> : (
              <div className="stack">
                <form action={won}><input type="hidden" name="deal" value={deal.id} /><button className="btn hot" style={{ width: '100%' }}>Won: send to {account.crm_webhook_url ? account.crm_type : 'CRM'}</button></form>
                <form action={lost} className="row"><input type="hidden" name="deal" value={deal.id} /><input name="reason" placeholder="Reason (optional)" className="grow" /><button className="btn small">Close out</button></form>
              </div>
            )}
            {handoffs.map((h) => <p key={h.id} className="sub" style={{ margin: '8px 0 0', fontSize: 12 }}>Handoff {h.status}: {h.response}</p>)}
          </div>
          <div className="panel">
            <h2>Everything on this deal</h2>
            <LiveFeed dealId={deal.id} initial={events.map((e) => ({ ...e, created_at: new Date(e.created_at).toISOString() }))} />
          </div>
        </div>
      </div>
    </>
  );
}
