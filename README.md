# The Closer

Sales intelligence and closing for home-improvement companies. It sits beside the contractor's own system
(Housecall Pro, Jobber, GoHighLevel), works every open or dead deal by text with a crew of agents, shows owners
and reps everything live, and hands won deals back to their system for contract and payment.

## What works today (v0.1)
- **Import** dead, stalled or open deals from a CSV export (Housecall Pro, Jobber, GHL, spreadsheet). Column names auto-matched; duplicates skipped.
- **Scout** scores every deal 0–100 with the reason and the next move.
- **Writer** drafts the first text in the rep's voice. **Listener** reads every reply, spots buying signals, flags hot deals, drafts the answer.
- **Approve-before-send** queue. Nothing reaches a customer without a human OK (optional auto-send for first texts).
- **Deal room**: one thread per deal with the customer, the rep, AI drafts and team notes.
- **Live dashboard**: board by stage, owner/rep filter, and "the closer at work" feed of every agent move.
- **Guard**: no texts without consent on file, quiet hours in the company's time zone, opt-out notice on the first text, STOP stops everything instantly.
- **Handoff**: "Won" posts the customer, project, amount and the full conversation to the CRM webhook.

Agents use Claude when `ANTHROPIC_API_KEY` is set and built-in sales rules otherwise. Texting runs through Quo (formerly OpenPhone) when its keys are set; Twilio also works; otherwise it is simulated.

## Run locally
```
npm install
npm run seed:demo   # fictional demo deals in a local database
npm run build && npm start   # http://localhost:3100
```

## Go live (Vercel + Supabase)
Tables `cl_*` already exist in Supabase project `sgmoqvnbsnltblzedibr` with row protection on.
Set these on Vercel:

| Variable | What |
|---|---|
| `DATABASE_URL` | Supabase connection string (pooler, port 6543), from Project Settings → Database |
| `APP_PASSWORD` | Password for the dashboard (temporary until real logins) |
| `CLOSER_COMPANY_NAME` | Used for the first account |
| `ANTHROPIC_API_KEY` | Turns the agents' brain on |
| `QUO_API_KEY` | Quo → Settings → API → Generate key |
| `QUO_FROM` | The Quo number to text from, e.g. `+18015550100` |
| `QUO_WEBHOOK_SECRET` | Signing secret of the Quo webhook below (`whsec_…`) |
| `PUBLIC_URL` | e.g. https://the-closer.vercel.app |

In Quo, add a webhook to `PUBLIC_URL/api/webhooks/quo` for `message.received`, `message.failed` and `message.undelivered`.
Twilio is supported as an alternative (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID`, webhook `/api/webhooks/sms`).

## Next
Real logins per rep and manager · call tracking and voice agent · meeting recorder (mic → transcript → objections) ·
email channel · native Jobber / Housecall Pro / GHL connectors that pull deals automatically · multi-company accounts.
