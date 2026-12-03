import { q, one } from '@/lib/db';
import { getAccount } from '@/lib/engine';
import { runAgents } from './actions';
import LiveFeed from '@/components/LiveFeed';

const money = (n) => `$${Math.round(Number(n || 0)).toLocaleString('en-US')}`;
const scoreClass = (s) => (s >= 65 ? 's-hi' : s >= 40 ? 's-mid' : 's-lo');
const COLS = [
  ['working', 'Working', 'Agents reaching out'],
  ['engaged', 'Engaged', 'Customer is talking'],
  ['hot', 'Hot', 'Ready to close: call now'],
  ['won', 'Won', 'Handed off to CRM'],
];

export default async function Dashboard({ searchParams }) {
  const sp = await searchParams;
  const account = await getAccount();
  const rep = sp.rep || '';
  const reps = await q(`select * from cl_reps where account_id=$1 order by name`, [account.id]);
  const repFilter = rep ? ' and d.rep_id = $2' : '';
  const args = rep ? [account.id, rep] : [account.id];

  const s = await one(`select
      count(*) filter (where d.stage not in ('won','lost','opted_out'))::int as in_play,
      count(*) filter (where d.stage='imported')::int as unworked,
      count(*) filter (where d.stage='hot')::int as hot,
      count(*) filter (where d.stage='won')::int as won,
      coalesce(sum(d.amount) filter (where d.stage='won'),0) as won_amt,
      coalesce(sum(d.amount) filter (where d.stage not in ('won','lost','opted_out')),0) as pipe_amt
    from cl_deals d where d.account_id=$1${repFilter}`, args);
  const m = await one(`select
      count(*) filter (where m.status='pending_approval')::int as pending,
      count(*) filter (where m.status='sent' and m.sent_at > now() - interval '24 hours')::int as sent_today,
      count(*) filter (where m.direction='in' and m.created_at > now() - interval '24 hours')::int as replies_today
    from cl_messages m join cl_deals d on d.id=m.deal_id where d.account_id=$1${repFilter}`, args);

  const deals = await q(`select d.*, r.name as rep_name,
      (select count(*)::int from cl_messages x where x.deal_id=d.id and x.status='pending_approval') as drafts
    from cl_deals d left join cl_reps r on r.id=d.rep_id
    where d.account_id=$1${repFilter} and d.stage in ('working','engaged','hot','won')
    order by case d.stage when 'hot' then 0 else 1 end, d.score desc nulls last, d.updated_at desc`, args);
  const events = rep
    ? await q(`select e.id, e.deal_id, e.actor, e.kind, e.summary, e.created_at from cl_events e join cl_deals d on d.id=e.deal_id where e.account_id=$1 and d.rep_id=$2 order by e.created_at desc limit 60`, args)
    : await q(`select id, deal_id, actor, kind, summary, created_at from cl_events where account_id=$1 order by created_at desc limit 60`, [account.id]);

  return (
    <>
      <div className="row" style={{ marginBottom: 4 }}>
        <div className="grow"><h1>Dashboard</h1></div>
        <form method="get" className="row">
          <select name="rep" defaultValue={rep}>
            <option value="">Everyone (manager view)</option>
            {reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <button className="btn small">View</button>
        </form>
        {s.unworked > 0 && <form action={runAgents}><button className="btn primary">Put agents to work on {s.unworked} new deals</button></form>}
      </div>
      <p className="sub">{money(s.pipe_amt)} in play across {s.in_play} deals. Every text, reply and agent move shows up on the right as it happens.</p>
      {sp.msg && <div className="notice ok">{sp.msg}</div>}
      {sp.err && <div className="notice bad">{sp.err}</div>}

      <div className="tiles">
        <div className="tile"><div className="k">Deals in play</div><div className="v">{s.in_play}</div></div>
        <div className="tile hot"><div className="k">Hot right now</div><div className="v">{s.hot}</div></div>
        <a className="tile" href="/queue"><div className="k">Texts to approve</div><div className="v">{m.pending}</div></a>
        <div className="tile"><div className="k">Texts sent (24h)</div><div className="v">{m.sent_today}</div></div>
        <div className="tile"><div className="k">Replies (24h)</div><div className="v">{m.replies_today}</div></div>
        <div className="tile good"><div className="k">Closed ({s.won})</div><div className="v">{money(s.won_amt)}</div></div>
      </div>

      <div className="grid2">
        <div className="board">
          {COLS.map(([key, label, hint]) => {
            const list = deals.filter((d) => d.stage === key);
            return (
              <div className="col" key={key}>
                <h3><span>{label}</span><span>{list.length}</span></h3>
                <div className="sub" style={{ margin: '-6px 4px 10px', fontSize: 12 }}>{hint}</div>
                {list.slice(0, 25).map((d) => (
                  <a className="card" key={d.id} href={`/deals/${d.id}`}>
                    <div className="row"><span className="n grow">{d.customer_name}</span>{d.score != null && <span className={`score ${scoreClass(d.score)}`}>{d.score}</span>}</div>
                    <div className="p">{d.project || 'Project not recorded'}{d.amount ? ` · ${money(d.amount)}` : ''}</div>
                    <div className="m"><span>{d.rep_name || 'Unassigned'}</span><span>{d.drafts ? `${d.drafts} draft to approve` : ''}</span></div>
                  </a>
                ))}
              </div>
            );
          })}
        </div>
        <div className="panel">
          <h2>The closer at work</h2>
          <LiveFeed initial={events.map((e) => ({ ...e, created_at: new Date(e.created_at).toISOString() }))} rep={rep || undefined} />
        </div>
      </div>
    </>
  );
}
