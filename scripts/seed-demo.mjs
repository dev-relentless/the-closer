// Seeds a DEMO account with fictional deals (555-01xx numbers are reserved for fiction). Local database only.
import fs from 'node:fs';
if (process.env.DATABASE_URL || process.env.POSTGRES_URL) { console.error('Refusing to seed demo data into a real database.'); process.exit(1); }
fs.rmSync('.localdb', { recursive: true, force: true });
const { q, one } = await import('../lib/db.js');
const E = await import('../lib/engine.js');

const acct = await one(`insert into cl_accounts (name, is_demo, crm_type) values ('Demo Pergola Co', true, 'webhook') returning *`);
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const rows = [
  ['Name','Phone','Project','Amount','Last Contact','Lost Reason','Notes','Rep','Consent'],
  ['Maria Delgado','801-555-0101','16x20 cedar pergola with louvered roof','28400',day(21),'Wanted to wait until spring','Loved the dark stain sample','Greg Brown','inquiry'],
  ['Tom Whitaker','801-555-0102','12x14 aluminum pergola','11900',day(45),'Price, said it was more than expected','Has a pool, wants shade','Alex Rivera','inquiry'],
  ['Priya Shah','801-555-0103','Attached patio cover','16750',day(12),'Needs to talk to husband','Husband travels for work','Greg Brown','written'],
  ['Kevin O\'Brien','801-555-0104','Freestanding pergola + lighting','19800',day(160),'Went quiet after quote','','Alex Rivera','inquiry'],
  ['Danielle Park','801-555-0105','10x12 pergola','8900',day(400),'Hired another company','','Greg Brown','inquiry'],
  ['Marcus Hill','801-555-0106','Louvered roof system','34500',day(30),'Timing, finishing basement first','Big backyard remodel planned','Greg Brown','written'],
  ['Hannah Cole','801-555-0107','Pergola with privacy wall','14200',day(75),'Budget','','Alex Rivera','inquiry'],
  ['Luis Romero','801-555-0108','Cedar pergola over hot tub','12600',day(8),'Waiting on HOA approval','HOA meets monthly','Alex Rivera','inquiry'],
  ['Sarah Jensen','801-555-0109','20x24 pavilion','41000',day(55),'Not ready yet, maybe next summer','','Greg Brown',''],
  ['Brian Tate','801-555-0110','Aluminum patio cover','9700',day(200),'Not interested anymore','','Alex Rivera','inquiry'],
  ['Emily Nguyen','801-555-0111','Pergola + outdoor kitchen cover','26300',day(18),'Comparing two bids','Liked our design better','Greg Brown','written'],
  ['Jacob Miller','','Small pergola','6400',day(90),'Went quiet','Email only lead','Alex Rivera','inquiry'],
];
const csv = rows.map((r) => r.map((c) => (/[",]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
const res = await E.importCsv(acct, csv, { source: 'housecall', consent: 'unknown' });
console.log('imported', res);
const run = await E.runAgents(acct, 50);
console.log('agents', run);
console.log((await q(`select customer_name, stage, score, consent_status from cl_deals order by score desc`)).map((d) => `${d.score}\t${d.stage}\t${d.consent_status}\t${d.customer_name}`).join('\n'));
process.exit(0);
