// One query function for both worlds:
//  - DATABASE_URL set  -> the real Supabase Postgres (server-side only; skips row rules as the owner role)
//  - not set           -> an embedded Postgres in ./.localdb for development and demos
import fs from 'node:fs';
import path from 'node:path';

const g = globalThis;

async function connect() {
  // DATABASE_URL if set by hand; otherwise POSTGRES_URL, which the Supabase–Vercel integration fills in.
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) {
    const { default: postgres } = await import('postgres');
    const clean = new URL(url);
    clean.search = ''; // drop sslmode / supa=... hints; TLS is set below and the pooler needs no extras
    const sql = postgres(clean.toString(), { max: 5, prepare: false, ssl: 'require' });
    return { kind: 'postgres', query: (text, params = []) => sql.unsafe(text, params) };
  }
  if (process.env.VERCEL) throw new Error('SETUP: no database link (DATABASE_URL or POSTGRES_URL) in Vercel yet.');
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = path.join(process.cwd(), '.localdb');
  const pg = new PGlite(dir);
  await pg.waitReady;
  const schema = fs.readFileSync(path.join(process.cwd(), 'db', 'schema.sql'), 'utf8');
  await pg.exec(schema);
  return { kind: 'local', query: async (text, params = []) => (await pg.query(text, params)).rows };
}

export async function getDb() {
  if (!g.__closerDb) g.__closerDb = connect();
  return g.__closerDb;
}

export async function q(text, params = []) {
  const db = await getDb();
  return db.query(text, params);
}

export async function one(text, params = []) {
  const rows = await q(text, params);
  return rows[0] || null;
}

export async function dbKind() {
  return (await getDb()).kind;
}
