// Dry-run simulation: synthetic intraday paths over the 3 sessions,
// fills at quote + 1bp slippage, assumed fee 1bp of notional per fill
// (fee schedule is not published; this is a stated assumption, and the
// strategy keeps turnover low so fees cannot dominate either way).
import assert from 'node:assert';
import { decide, newState, clientOrderId, SYMBOLS, SESSIONS } from '../src/strategy.mjs';
import { bindNonce } from '../src/nonce.mjs';

const BASE = { SPY: 600, QQQ: 520, IWM: 240, DIA: 450, XLF: 52 };
// daily drift per scenario, applied linearly across each session
const SCENARIOS = {
  steadyUp:   [0.006, 0.004, 0.005],
  steadyDown: [-0.006, -0.005, -0.004],
  chop:       [0.004, -0.005, 0.003],
  crashDay2:  [0.005, -0.025, 0.002],
};

function simulate(drifts, gaps = [0, 0, 0]) {
  const state = newState();
  let cash = 100000; const positions = {}; const prices = { ...BASE };
  let fills = 0, orders = 0, peak = cash, maxDD = 0;
  const equity = () => cash + SYMBOLS.reduce(
    (s, sym) => s + (positions[sym]?.qty || 0) * prices[sym], 0);
  for (let d = 0; d < 3; d++) {
    for (const sym of SYMBOLS) prices[sym] *= 1 + gaps[d]; // overnight gap
    const open = { ...prices };
    for (let m = 9 * 60 + 30; m < 16 * 60; m += 15) {
      const frac = (m - (9 * 60 + 30)) / 390;
      for (const sym of SYMBOLS)
        prices[sym] = open[sym] * (1 + drifts[d] * frac *
          (sym === 'QQQ' ? 1.2 : sym === 'IWM' ? 1.1 : 1));
      const quotes = Object.fromEntries(SYMBOLS.map(
        s => [s, { price: prices[s], open: open[s] }]));
      const intents = decide(state, { date: SESSIONS[d], minutesET: m,
        quotes, equity: equity(), startEquity: 100000, positions });
      for (const it of intents) {
        orders++;
        const slip = it.side === 'buy' ? 1.0001 : 0.9999;
        const px = prices[it.symbol] * slip;
        const qty = it.qty ?? it.notional / px;
        const fee = qty * px * 0.0001;
        if (it.side === 'buy') {
          cash -= qty * px + fee;
          const p = positions[it.symbol] ??= { qty: 0, avgPrice: 0 };
          p.avgPrice = (p.avgPrice * p.qty + px * qty) / (p.qty + qty);
          p.qty += qty;
        } else {
          const p = positions[it.symbol]; if (!p || p.qty <= 0) continue;
          const q = Math.min(qty, p.qty);
          cash += q * px - fee; p.qty -= q;
        }
        fills++; state.fills = fills;
      }
      peak = Math.max(peak, equity());
      maxDD = Math.max(maxDD, 1 - equity() / peak);
    }
  }
  const openQty = SYMBOLS.reduce((s, sym) => s + (positions[sym]?.qty || 0), 0);
  return { endEquity: equity(), fills, orders, maxDD, openQty };
}

for (const [name, drifts] of Object.entries(SCENARIOS)) {
  const r = simulate(drifts);
  console.log(name.padEnd(12),
    `end $${r.endEquity.toFixed(2)} (${((r.endEquity / 100000 - 1) * 100).toFixed(3)}%)`,
    `fills ${r.fills} orders ${r.orders}`,
    `maxDD ${(r.maxDD * 100).toFixed(3)}% openQty ${r.openQty.toFixed(4)}`);
  assert(r.fills >= 10, `${name}: fills ${r.fills} < 10`);
  assert(r.openQty < 0.01, `${name}: not flat at end`);
  assert(r.maxDD < 0.01, `${name}: drawdown too deep`);
}

// Overnight gap-down on day 2 while holding the day-1 book.
const gap = simulate([0.005, 0.001, 0.002], [0, -0.015, 0]);
console.log('gapDownDay2'.padEnd(12),
  `end $${gap.endEquity.toFixed(2)} (${((gap.endEquity / 100000 - 1) * 100).toFixed(3)}%)`,
  `fills ${gap.fills} maxDD ${(gap.maxDD * 100).toFixed(3)}%`);
assert(gap.fills >= 10 && gap.maxDD < 0.01 && gap.openQty < 0.01);

// Tagged share: every bot order id carries the tag; plus 1 bind order.
const id = clientOrderId('abc1234', '2026-12-28', 1, 'SPY', 'buy');
assert(id.startsWith('abc1234-') && id.length <= 64);
assert(/^[A-Za-z0-9._:\-]{1,64}$/.test(id));

// Bind nonce shape: mf1: + 40 lowercase base32 chars, deterministic.
const n1 = bindNonce('predicted-stocks-week-01', 'acct-1', 'agent-1');
assert(/^mf1:[a-z2-7]{40}$/.test(n1), n1);
assert(n1 === bindNonce('predicted-stocks-week-01', 'acct-1', 'agent-1'));
assert(n1 !== bindNonce('predicted-stocks-week-01', 'acct-2', 'agent-1'));
console.log('nonce sample (fake ids):', n1);
console.log('ALL DRY-RUN CHECKS PASSED');
