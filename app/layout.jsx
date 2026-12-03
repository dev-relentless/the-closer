import './globals.css';
import { getAccount } from '@/lib/engine';
import { one } from '@/lib/db';
import { brainMode } from '@/lib/agents';
import { smsProvider } from '@/lib/sms';

export const metadata = { title: 'The Closer', description: 'Sales intelligence and closing for home improvement.' };
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }) {
  const account = await getAccount();
  const pending = await one(`select count(*)::int n from cl_messages m join cl_deals d on d.id=m.deal_id where d.account_id=$1 and m.status='pending_approval'`, [account.id]);
  const claude = brainMode() === 'claude';
  const sms = smsProvider();
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside className="side">
            <div className="brand">The Closer<small>{account.name}{account.is_demo ? ' · demo' : ''}</small></div>
            <nav className="nav">
              <a href="/">Dashboard</a>
              <a href="/queue">Approve texts {pending.n > 0 && <span className="pill">{pending.n}</span>}</a>
              <a href="/import">Import deals</a>
              <a href="/settings">Settings</a>
            </nav>
            <div className="foot">
              <div><span className={`dot ${claude ? 'on' : 'off'}`} />Agents: {claude ? 'Claude' : 'built-in rules'}</div>
              <div><span className={`dot ${sms ? 'on' : 'off'}`} />Texting: {sms ? `live (${sms === 'quo' ? 'Quo' : 'Twilio'})` : 'simulated'}</div>
              <div><span className={`dot ${account.crm_webhook_url ? 'on' : 'off'}`} />CRM handoff: {account.crm_webhook_url ? account.crm_type : 'not connected'}</div>
            </div>
          </aside>
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
