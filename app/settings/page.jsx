import { q } from '@/lib/db';
import { getAccount } from '@/lib/engine';
import { brainMode } from '@/lib/agents';
import { smsProvider } from '@/lib/sms';
import { dbKind } from '@/lib/db';
import { saveSettings, addRep } from '../actions';

export default async function Settings({ searchParams }) {
  const sp = await searchParams;
  const a = await getAccount();
  const reps = await q(`select * from cl_reps where account_id=$1 order by role, name`, [a.id]);
  const db = await dbKind();
  return (
    <>
      <h1>Settings</h1>
      <p className="sub">Company rules, your team, and the connections that make it live.</p>
      {sp.msg && <div className="notice ok">{sp.msg}</div>}
      <div className="grid2">
        <div className="stack">
          <form action={saveSettings} className="panel stack">
            <h2>Company</h2>
            <div className="row">
              <div className="grow"><label>Company name (used in texts)</label><input name="name" defaultValue={a.name} style={{ width: '100%' }} /></div>
              <div><label>Time zone</label>
                <select name="timezone" defaultValue={a.timezone}>
                  {['America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Chicago', 'America/New_York'].map((t) => <option key={t}>{t}</option>)}
                </select></div>
            </div>
            <div className="row">
              <div><label>Texts start (hour)</label><input name="quiet_start" type="number" min="0" max="23" defaultValue={a.quiet_start} /></div>
              <div><label>Texts stop (hour)</label><input name="quiet_end" type="number" min="1" max="24" defaultValue={a.quiet_end} /></div>
            </div>
            <h2 style={{ marginTop: 8 }}>CRM handoff</h2>
            <p className="sub" style={{ margin: 0 }}>When a deal is won, the closer posts the customer, project, amount and full conversation to this link. Your CRM takes over contract and payment.</p>
            <div className="row">
              <div><label>CRM</label>
                <select name="crm_type" defaultValue={a.crm_type}>
                  <option value="ghl">GoHighLevel (inbound webhook)</option>
                  <option value="housecall">Housecall Pro (via Zapier/Make)</option>
                  <option value="jobber">Jobber (via Zapier/Make)</option>
                  <option value="webhook">Other (any webhook)</option>
                  <option value="none">None</option>
                </select></div>
              <div className="grow"><label>Webhook link</label><input name="crm_webhook_url" defaultValue={a.crm_webhook_url || ''} placeholder="https://…" style={{ width: '100%' }} /></div>
            </div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" name="auto_send" defaultChecked={a.auto_send} /> Auto-send first texts (still blocked without consent and during quiet hours). Off is safer while you start.</label>
            <div><button className="btn primary">Save</button></div>
          </form>
          <div className="panel">
            <h2>Team</h2>
            <table><thead><tr><th>Name</th><th>Role</th><th>Email</th></tr></thead>
              <tbody>{reps.map((r) => <tr key={r.id}><td><a href={`/?rep=${r.id}`}>{r.name}</a></td><td>{r.role}</td><td>{r.email || '—'}</td></tr>)}</tbody></table>
            <form action={addRep} className="row" style={{ marginTop: 12 }}>
              <input name="name" placeholder="Name" />
              <input name="email" placeholder="Email" />
              <select name="role"><option value="rep">Rep</option><option value="manager">Manager</option><option value="owner">Owner</option></select>
              <button className="btn small">Add</button>
            </form>
          </div>
        </div>
        <div className="panel">
          <h2>Connections</h2>
          <table><tbody>
            <tr><td>Agent brain</td><td>{brainMode() === 'claude' ? 'Claude' : <>Built-in rules. Set <code>ANTHROPIC_API_KEY</code></>}</td></tr>
            <tr><td>Texting</td><td>{smsProvider() === 'quo' ? 'Quo, live' : smsProvider() === 'twilio' ? 'Twilio, live' : <>Simulated. Set <code>QUO_API_KEY</code> and <code>QUO_FROM</code></>}</td></tr>
            <tr><td>Database</td><td>{db === 'postgres' ? 'Supabase' : 'Local (development)'}</td></tr>
            <tr><td>Inbound texts</td><td>Quo webhook (message.received, failed, undelivered) → <code>/api/webhooks/quo</code></td></tr>
          </tbody></table>
        </div>
      </div>
    </>
  );
}
