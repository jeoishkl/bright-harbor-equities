// Live loop. DRY-RUN BY DEFAULT: without PREDICTED_LIVE=1 it only
// prints the orders it would place (using QUOTES_FILE if given, else a
// flat synthetic quote) and never touches the network order endpoint.
//
// Live requires ALL of: PREDICTED_LIVE=1, CT_API_KEY, COMMIT_TAG
// (the commit-linked tag embedded in every client_order_id).
// The venue serves no market data ("Bring your own quotes"), so quotes
// come from QUOTES_FILE: a JSON file an operator/feed keeps fresh,
// shape {"SPY":{"price":600.1,"open":598.0}, ...}. Stale quotes
// (file mtime > 120s) halt entries: trading blind is worse than cash.
import { readFileSync, statSync, appendFileSync } from 'node:fs';
import { decide, newState, clientOrderId, SYMBOLS, SESSIONS } from './strategy.mjs';
import { PredictedClient } from './client.mjs';

const LIVE = process.env.PREDICTED_LIVE === '1';
const TAG = process.env.COMMIT_TAG || 'mf1.00000000';
const LOG = process.env.BOT_LOG || 'bot-log.jsonl';
const log = (o) => { const line = JSON.stringify({ t: new Date().toISOString(), ...o });
  console.log(line); try { appendFileSync(LOG, line + '\n'); } catch {} };

function etNow() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const g = (t) => parts.find(p => p.type === t).value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`,
           minutesET: Number(g('hour')) * 60 + Number(g('minute')) };
}

function readQuotes() {
  const file = process.env.QUOTES_FILE;
  if (!file) return { quotes: Object.fromEntries(
    SYMBOLS.map(s => [s, { price: 100, open: 100 }])), fresh: false };
  const ageSec = (Date.now() - statSync(file).mtimeMs) / 1000;
  return { quotes: JSON.parse(readFileSync(file, 'utf8')), fresh: ageSec <= 120 };
}

async function main() {
  const state = newState();
  let client = null, startEquity = 100000;
  if (LIVE) {
    if (!process.env.COMMIT_TAG) throw new Error('COMMIT_TAG required in live mode');
    client = new PredictedClient(process.env.CT_API_KEY);
    const acct = await client.account();
    startEquity = Number(acct.equity);
    log({ event: 'live-start', equity: startEquity, cash: acct.cash });
  } else {
    log({ event: 'dry-run-start', note: 'no orders will be sent' });
  }

  const pending = new Map(); // orderId -> {intent, placedAt, retried}
  for (;;) {
    const { date, minutesET } = etNow();
    if (!SESSIONS.includes(date) || minutesET < 9 * 60 + 30 || minutesET >= 16 * 60) {
      if (LIVE && date > SESSIONS[SESSIONS.length - 1]) break;
      log({ event: 'outside-session', date, minutesET });
      if (!LIVE) break; // dry-run: one pass only
      await sleep(60000); continue;
    }
    const { quotes, fresh } = readQuotes();
    let equity = startEquity, positions = {};
    if (LIVE) {
      const acct = await client.account();
      equity = Number(acct.equity);
      const pos = await client.positions();
      for (const p of (pos.positions || pos || [])) {
        positions[p.symbol] = { qty: Number(p.qty),
          avgPrice: Number(p.avg_price ?? p.average_price ?? p.cost_basis / p.qty) };
      }
      // Poll pending orders; cancel+retry once wider after 3 minutes.
      for (const [id, rec] of pending) {
        const o = await client.order(id);
        if (o.status === 'filled') { state.fills++; pending.delete(id);
          log({ event: 'filled', id, symbol: o.symbol, qty: o.filled_qty }); }
        else if (['cancelled', 'rejected', 'expired'].includes(o.status)) pending.delete(id);
        else if (Date.now() - rec.placedAt > 180000 && !rec.retried) {
          await client.cancel(id); pending.delete(id);
          const retry = { ...rec.intent,
            limitPrice: Math.round(rec.intent.limitPrice *
              (rec.intent.side === 'buy' ? 1.0015 : 0.9985) * 100) / 100 };
          await place(retry, date, true);
        }
      }
    }
    if (fresh || !LIVE) {
      const intents = decide(state, { date, minutesET, quotes, equity,
                                      startEquity, positions });
      for (const intent of intents) await place(intent, date, false);
    } else log({ event: 'stale-quotes-halt' });
    if (!LIVE) break;
    await sleep(30000);
  }
  log({ event: 'exit', fills: state.fills });

  async function place(intent, date, retried) {
    const id = clientOrderId(TAG, date, ++state.seq, intent.symbol, intent.side);
    log({ event: LIVE ? 'placing' : 'would-place', id, ...intent });
    if (!LIVE) return;
    const { order } = await client.place(intent, id);
    pending.set(order.id, { intent, placedAt: Date.now(), retried });
    log({ event: 'accepted', orderId: order.id, status: order.status });
  }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
main().catch(e => { console.error(e.message); process.exit(1); });
