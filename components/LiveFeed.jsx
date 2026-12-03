'use client';
import { useEffect, useState } from 'react';

function ago(ts) {
  const s = Math.max(0, Math.floor((Date.now() - new Date(ts).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// "The closer at work": every agent action, live. Polls every 4 seconds.
export default function LiveFeed({ initial, dealId, rep }) {
  const [events, setEvents] = useState(initial || []);
  const [, tick] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const p = new URLSearchParams();
      if (dealId) p.set('deal', dealId);
      if (rep) p.set('rep', rep);
      try {
        const r = await fetch(`/api/feed?${p}`, { cache: 'no-store' });
        if (r.ok && alive) setEvents(await r.json());
      } catch {}
      tick((n) => n + 1);
    };
    const id = setInterval(load, 4000);
    return () => { alive = false; clearInterval(id); };
  }, [dealId, rep]);
  if (!events.length) return <p className="sub" style={{ margin: 0 }}>Nothing yet. Import deals and the agents start here.</p>;
  return (
    <div className="feed">
      {events.map((e) => (
        <div key={e.id} className={`ev ${e.kind === 'alert' ? 'alert' : ''}`}>
          <span className={`tag ${e.actor}`}>{e.actor}</span>
          <div>
            {e.deal_id && !dealId ? <a href={`/deals/${e.deal_id}`}>{e.summary}</a> : e.summary}
            <div className="t">{ago(e.created_at)}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
