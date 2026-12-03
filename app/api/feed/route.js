import { NextResponse } from 'next/server';
import { q } from '@/lib/db';
import { getAccount } from '@/lib/engine';

export const dynamic = 'force-dynamic';

export async function GET(req) {
  const account = await getAccount();
  const deal = req.nextUrl.searchParams.get('deal');
  const rep = req.nextUrl.searchParams.get('rep');
  const rows = deal
    ? await q(`select id, deal_id, actor, kind, summary, created_at from cl_events where account_id=$1 and deal_id=$2 order by created_at desc limit 60`, [account.id, deal])
    : rep
      ? await q(`select e.id, e.deal_id, e.actor, e.kind, e.summary, e.created_at from cl_events e join cl_deals d on d.id=e.deal_id
                 where e.account_id=$1 and d.rep_id=$2 order by e.created_at desc limit 60`, [account.id, rep])
      : await q(`select id, deal_id, actor, kind, summary, created_at from cl_events where account_id=$1 order by created_at desc limit 60`, [account.id]);
  return NextResponse.json(rows);
}
