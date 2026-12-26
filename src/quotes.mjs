// Quotes feed: predicted.gg serves no market data ("bring your own
// quotes"). Polls Yahoo Finance's public chart endpoint (free, no key)
// every 30s for the five ETFs and writes QUOTES_FILE atomically in the
// shape src/bot.mjs reads: {"SPY":{"price":..,"open":..},...}.
// price = latest 1m close (or regularMarketPrice), open = session open.
// Run beside the bot during NYSE hours; Ctrl-C to stop.
import { writeFileSync, renameSync } from 'node:fs';
import { SYMBOLS } from './strategy.mjs';

const OUT = process.env.QUOTES_FILE || 'quotes.json';
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; bright-harbor-bot/0.1)' };

async function quote(sym) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${sym}` +
    '?interval=1m&range=1d&includePrePost=false';
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${sym} HTTP ${res.status}`);
  const j = await res.json();
  const r = j?.chart?.result?.[0];
  if (!r) throw new Error(`${sym} empty chart`);
  const closes = (r.indicators?.quote?.[0]?.close || []).filter(v => v != null);
  const price = closes.length ? closes[closes.length - 1]
    : r.meta?.regularMarketPrice;
  const open = r.meta?.regularMarketOpen ??
    (r.indicators?.quote?.[0]?.open || []).find(v => v != null);
  if (!(price > 0) || !(open > 0)) throw new Error(`${sym} bad quote`);
  return { price, open };
}

async function tick() {
  const out = {};
  for (const sym of SYMBOLS) out[sym] = await quote(sym);
  writeFileSync(OUT + '.tmp', JSON.stringify(out));
  renameSync(OUT + '.tmp', OUT);
  console.log(new Date().toISOString(), JSON.stringify(out));
}

await tick().catch(e => { console.error('quotes tick failed:', e.message); });
setInterval(() => tick().catch(e =>
  console.error('quotes tick failed:', e.message)), 30000);
