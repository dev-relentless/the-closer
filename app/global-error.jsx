'use client';
export default function GlobalError() {
  return (
    <html lang="en"><body style={{ maxWidth: 560, margin: '80px auto', fontFamily: 'system-ui', lineHeight: 1.5 }}>
      <h1 style={{ fontSize: 22 }}>The Closer needs one more setting</h1>
      <p>The app is deployed but can't reach its database yet. Add <code>DATABASE_URL</code> (the Supabase connection string) in Vercel → Project → Settings → Environment Variables, then redeploy. If it's already set, check the Vercel logs.</p>
    </body></html>
  );
}
