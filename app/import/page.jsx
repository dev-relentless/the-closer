import { importDeals } from '../actions';

export default async function ImportPage({ searchParams }) {
  const sp = await searchParams;
  return (
    <>
      <h1>Import deals</h1>
      <p className="sub">Drop in an export of dead, stalled or open deals from Housecall Pro, Jobber, GoHighLevel or a spreadsheet. The agents read every one, score it, and draft a first text for your approval.</p>
      {sp.err && <div className="notice bad">{sp.err}</div>}
      <div className="grid2">
        <form action={importDeals} className="panel stack">
          <div><label>CSV file</label><input type="file" name="file" accept=".csv,text/csv" /></div>
          <div><label>…or paste rows (first line = column names)</label><textarea name="pasted" rows={6} placeholder={'Name,Phone,Project,Amount,Last Contact,Lost Reason,Rep\nJane Example,801-555-0100,Cedar pergola,14500,2026-09-15,Waiting for spring,Greg'} /></div>
          <div className="row">
            <div><label>Where are these from?</label>
              <select name="source"><option value="housecall">Housecall Pro</option><option value="jobber">Jobber</option><option value="ghl">GoHighLevel</option><option value="csv">Spreadsheet</option></select></div>
            <div className="grow"><label>Texting consent for these customers</label>
              <select name="consent" defaultValue="unknown">
                <option value="unknown">Not sure: hold texts until a rep confirms each one</option>
                <option value="inquiry">They all reached out to us about their project</option>
                <option value="written">They all gave written opt-in to texts</option>
              </select></div>
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" name="run" defaultChecked /> Put the agents to work right away</label>
          <div><button className="btn primary">Import</button></div>
        </form>
        <div className="panel">
          <h2>Columns it understands</h2>
          <p className="sub" style={{ marginBottom: 8 }}>Only a name column is required. Common export names are matched automatically.</p>
          <table><tbody>
            <tr><td>Name / Customer</td><td>required</td></tr>
            <tr><td>Phone / Mobile</td><td>needed to text</td></tr>
            <tr><td>Project / Job / Description</td><td></td></tr>
            <tr><td>Amount / Quote / Total</td><td></td></tr>
            <tr><td>Last Contact / Date</td><td>for scoring</td></tr>
            <tr><td>Lost Reason / Notes</td><td>for scoring</td></tr>
            <tr><td>Rep / Owner</td><td>assigns the deal</td></tr>
            <tr><td>Consent (yes / inquiry)</td><td>per-row consent</td></tr>
          </tbody></table>
          <p style={{ marginTop: 12 }}><a className="btn small" href="/sample.csv">Download a sample file</a></p>
          <p className="sub" style={{ fontSize: 12.5 }}>Duplicate phone numbers already in play are skipped.</p>
        </div>
      </div>
    </>
  );
}
