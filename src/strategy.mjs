// Strategy core: pure decision function, no I/O. The live loop and the
// dry-run simulator both call decide() so what is tested is what trades.
//
// Design (3 NYSE sessions left: 2026-12-28/29/30, scored by annualised
// MPPM with gamma=10, must beat the cash line to be paid):
//  - gamma=10 punishes variance ~5x harder than log utility, so gross
//    exposure is capped at 20% of equity in 5 liquid ETFs, long only.
//    A 1% index day then moves equity ~0.2%; a -2% day ~-0.4%, which
//    the drawdown penalty tolerates far better than a full-size book.
//  - Entries are split into two tranches per symbol (2% + 2%) gated on
//    intraday trend (price not below session open), so a falling open
//    keeps most cash unspent instead of catching the knife at 09:30.
//  - 5 symbols x 2 tranches = 10 buy fills plus exits clears the
//    min_window_fills=10 gate even if one tranche is trend-skipped
//    (5 buys + 5 sells = 10). A fill-count rescue on the last morning
//    tops up with tiny round trips only if still short.
//  - Per-position stop -0.9%, portfolio kill-switch at -0.6% of starting
//    equity, everything flat by 15:30 ET on the last session so no
//    overnight gap can hit the score after the entry deadline.
//  - Limit orders with a small collar (buy +6bp / sell -6bp vs quote)
//    bound slippage; the loop cancels and retries once wider if an
//    order is still unfilled after 3 minutes.

export const SYMBOLS = ['SPY', 'QQQ', 'IWM', 'DIA', 'XLF'];
export const SESSIONS = ['2026-12-28', '2026-12-29', '2026-12-30'];
export const CFG = {
  tranchePct: 0.02,        // per symbol per tranche, fraction of equity
  maxGrossPct: 0.20,
  stopPct: -0.009,         // per position vs average entry
  trimGainPct: 0.012,      // trim half above +1.2%
  killPct: -0.006,         // portfolio vs starting equity
  collarBps: 6,
  trendTolerance: 0,       // dry-run showed a 0.1% tolerance lets the bot
                           // buy into steady down-days; require price>=open
  rescuePct: 0.005,
};

// state: { tranchesDone:Set<'SYM:1'|'SYM:2'>, trimmed:Set, halted:bool,
//          fills:number, seq:number }
// ctx:   { date:'YYYY-MM-DD', minutesET:number, quotes:{SYM:{price,open}},
//          equity:number, startEquity:number,
//          positions:{SYM:{qty,avgPrice}} }
// returns array of intents {symbol, side, notional|qty, limitPrice, reason}
export function decide(state, ctx, cfg = CFG) {
  const intents = [];
  const { date, minutesET, quotes, equity, startEquity, positions } = ctx;
  const lastDay = date === SESSIONS[SESSIONS.length - 1];
  const pnlPct = equity / startEquity - 1;

  const sellAll = (reason) => {
    for (const sym of SYMBOLS) {
      const p = positions[sym];
      if (p && p.qty > 0 && quotes[sym]) {
        intents.push({ symbol: sym, side: 'sell', qty: p.qty,
          limitPrice: collar(quotes[sym].price, 'sell', cfg), reason });
      }
    }
  };

  // Kill switch first: capital preservation beats every other rule.
  if (pnlPct <= cfg.killPct && !state.halted) {
    state.halted = true;
    sellAll('kill-switch');
    return intents;
  }
  // Final flatten well before the 16:00 ET close / entry deadline.
  if (lastDay && minutesET >= 15 * 60 + 30) { sellAll('final-flatten'); return intents; }
  if (state.halted) return intents;

  // Stops and trims on open positions.
  for (const sym of SYMBOLS) {
    const p = positions[sym]; const q = quotes[sym];
    if (!p || p.qty <= 0 || !q) continue;
    const ret = q.price / p.avgPrice - 1;
    if (ret <= cfg.stopPct) {
      intents.push({ symbol: sym, side: 'sell', qty: p.qty,
        limitPrice: collar(q.price, 'sell', cfg), reason: 'stop' });
      state.tranchesDone.delete(sym + ':1'); state.tranchesDone.delete(sym + ':2');
      (state.stoppedOutOn ??= {})[sym] = date; // no same-day re-entry churn
    } else if (ret >= cfg.trimGainPct && !state.trimmed.has(sym)) {
      state.trimmed.add(sym);
      intents.push({ symbol: sym, side: 'sell', qty: p.qty / 2,
        limitPrice: collar(q.price, 'sell', cfg), reason: 'trim' });
    }
  }
  if (intents.length) return intents;

  // Entries: tranche 1 from 09:45 ET, tranche 2 from 11:00 ET, not on
  // the last afternoon. Each tranche fires once per symbol (state set),
  // retrying on later sessions if trend-gated out earlier.
  const gross = SYMBOLS.reduce((s, sym) =>
    s + (positions[sym]?.qty || 0) * (quotes[sym]?.price || 0), 0);
  const trancheDue = minutesET >= 11 * 60 ? 2 : minutesET >= 9 * 60 + 45 ? 1 : 0;
  if (trancheDue && !(lastDay && minutesET >= 12 * 60)) {
    for (const sym of SYMBOLS) {
      const q = quotes[sym]; if (!q) continue;
      if (state.stoppedOutOn?.[sym] === date) continue;
      for (let t = 1; t <= trancheDue; t++) {
        const key = sym + ':' + t;
        if (state.tranchesDone.has(key)) continue;
        if (q.price < q.open * (1 - cfg.trendTolerance)) continue; // falling: wait
        if (gross + intents.length * cfg.tranchePct * equity >= cfg.maxGrossPct * equity) break;
        state.tranchesDone.add(key);
        intents.push({ symbol: sym, side: 'buy',
          notional: cfg.tranchePct * equity,
          limitPrice: collar(q.price, 'buy', cfg), reason: 'tranche' + t });
      }
    }
  }
  if (intents.length) return intents;

  // Fill-count rescue: last morning, still short of 10 fills, flat-ish
  // book -> tiny SPY/QQQ round trips (buy now, the final flatten or a
  // later rescue sell closes them). Only fires when nothing else did.
  if (lastDay && minutesET >= 10 * 60 && minutesET < 14 * 60 && state.fills < 10) {
    for (const sym of ['SPY', 'QQQ']) {
      const q = quotes[sym]; if (!q) continue;
      const held = positions[sym]?.qty || 0;
      if (held > 0 && state.rescueOpen?.has(sym)) {
        state.rescueOpen.delete(sym);
        intents.push({ symbol: sym, side: 'sell', qty: held,
          limitPrice: collar(q.price, 'sell', cfg), reason: 'rescue-close' });
      } else if (!state.rescueOpen?.has(sym)) {
        (state.rescueOpen ??= new Set()).add(sym);
        intents.push({ symbol: sym, side: 'buy',
          notional: cfg.rescuePct * equity,
          limitPrice: collar(q.price, 'buy', cfg), reason: 'rescue-open' });
      }
    }
  }
  return intents;
}

export function collar(price, side, cfg = CFG) {
  const f = cfg.collarBps / 10000;
  const raw = side === 'buy' ? price * (1 + f) : price * (1 - f);
  return Math.round(raw * 100) / 100; // 1-cent price increment assumed
}

export function newState() {
  return { tranchesDone: new Set(), trimmed: new Set(), halted: false,
           fills: 0, seq: 0, rescueOpen: new Set() };
}

// client_order_id: official brief format mf1.<commit8>.<n> (verified
// 2026-12-26 on the bounty page: "tagging every race order with
// client_order_id mf1.<commit8>.<n>", >=80% of accepted orders tagged).
// COMMIT_TAG must be exactly "mf1.<first 8 hex of submitted commit>".
// The one bind order (mf1:<nonce>) is the only untagged accepted order;
// >=10 tagged keeps share >= 10/11 > 0.8.
export function clientOrderId(tag, date, seq, symbol, side) {
  if (!/^mf1\.[0-9a-f]{8}$/.test(tag)) {
    throw new Error(`COMMIT_TAG must be mf1.<commit8>, got ${tag}`);
  }
  return `${tag}.${seq}`;
}
