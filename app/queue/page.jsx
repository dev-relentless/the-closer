import { q } from '@/lib/db';
import { getAccount } from '@/lib/engine';
import { canText } from '@/lib/compliance';
import { approve, discard } from '../actions';

export default async function Queue({ searchParams }) {
  const sp = await searchParams;
  const account = await getAccount();
  const rows = await q(`select m.*, d.customer_name, d.project, d.score, d.stage, d.phone, d.consent_status, r.name rep_name
    from cl_messages m join cl_deals d on d.id=m.deal_id left join cl_reps r on r.id=d.rep_id
    where d.account_id=$1 and m.status='pending_approval'
    order by case d.stage when 'hot' then 0 when 'engaged' then 1 else 2 end, d.score desc nulls last, m.created_at`, [account.id]);
  return (
    <>
      <h1>Approve texts</h1>
      <p className="sub">Nothing goes to a customer until someone approves it. Hot and replying customers are at the top. {account.auto_send ? 'Auto-send is on for first texts.' : ''}</p>
      {sp.msg && <div className="notice ok">{sp.msg}</div>}
      {sp.err && <div className="notice bad">{sp.err}</div>}
      {rows.length === 0 && <div className="panel"><p className="sub" style={{ margin: 0 }}>All caught up.</p></div>}
      <div className="stack">
        {rows.map((m) => {
          const gate = canText(m, account);
          return (
            <div key={m.id} className="panel">
              <div className="row" style={{ marginBottom: 8 }}>
                <a href={`/deals/${m.deal_id}`} className="grow"><b>{m.customer_name}</b> <span className="sub">· {m.project || 'project not recorded'} · {m.rep_name || 'Unassigned'}</span></a>
                <span className={`stage ${m.stage}`}>{m.stage}</span>
                {m.score != null && <span className="score s-mid">{m.score}</span>}
              </div>
              {!gate.ok && <div className={`notice ${gate.hold ? 'warn' : 'bad'}`} style={{ marginBottom: 8 }}>{gate.reason}</div>}
              <form action={approve} className="stack">
                <input type="hidden" name="id" value={m.id} />
                <textarea name="body" defaultValue={m.body} />
                <div className="row">
                  <span className="sub grow" style={{ margin: 0 }}>{m.author === 'ai' ? `Drafted by ${m.agent}` : 'Written by rep'}</span>
                  <button className="btn ghost small" formAction={discard}>Discard</button>
                  <button className="btn primary small" disabled={!gate.ok}>Approve and send</button>
                </div>
              </form>
            </div>
          );
        })}
      </div>
    </>
  );
}
