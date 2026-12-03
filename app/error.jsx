'use client';
export default function Error({ error, reset }) {
  const setup = String(error?.message || '').includes('SETUP') || String(error?.digest || '') === '';
  return (
    <div style={{ maxWidth: 560, margin: '80px auto', fontFamily: 'system-ui', lineHeight: 1.5 }}>
      <h1 style={{ fontSize: 22 }}>The Closer needs one more setting</h1>
      <p>The app is deployed but can't reach its database yet. Add <code>DATABASE_URL</code> (the Supabase connection string) in Vercel → Project → Settings → Environment Variables, then redeploy.</p>
      <p style={{ color: '#666', fontSize: 13 }}>If that's already set, this is a different error. Check the Vercel logs.</p>
      <button onClick={() => reset()} style={{ padding: '8px 14px' }}>Try again</button>
    </div>
  );
}
