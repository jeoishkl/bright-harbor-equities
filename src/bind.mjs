// Bind-by-receipt skeleton. Computes the deterministic mf1: nonce and
// (only with PREDICTED_LIVE=1 plus explicit --place) sends ONE resting
// limit order carrying it, then writes PREDICTED.json {handle, order,
// receipt} for the repo. Default run is a pure dry print: no network
// order is sent. The resting order is 1 share of SPY at $1.00: it is
// accepted and signed but cannot fill at any sane price, so it adds no
// fill and no position. It is the one untagged accepted order; with
// >=10 tagged bot orders the tagged share stays >= 10/11 > 0.8.
//
// Required env: MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID,
// PREDICTED_HANDLE; live also CT_API_KEY.
import { writeFileSync } from 'node:fs';
import { bindNonce } from './nonce.mjs';
import { PredictedClient } from './client.mjs';

const slug = 'predicted-stocks-week-01';
const { MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID, PREDICTED_HANDLE } = process.env;
if (!MAKEFUN_ACCOUNT_ID || !PREDICTED_AGENT_ID || !PREDICTED_HANDLE) {
  console.error('Set MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID, PREDICTED_HANDLE');
  process.exit(1);
}
const nonce = bindNonce(slug, MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID);
const orderBody = { client_order_id: nonce, symbol: 'SPY',
  asset_class: 'stock', side: 'buy', qty: '1', type: 'limit',
  limit_price: '1.00', time_in_force: 'gtc' };
console.log(JSON.stringify({ handle: PREDICTED_HANDLE, nonce, orderBody }, null, 2));

if (process.env.PREDICTED_LIVE === '1' && process.argv.includes('--place')) {
  const client = new PredictedClient(process.env.CT_API_KEY);
  const accepted = await client.call('POST', '/v1/orders', orderBody);
  const out = { handle: PREDICTED_HANDLE,
                order: accepted.order, receipt: accepted.receipt };
  writeFileSync('PREDICTED.json', JSON.stringify(out, null, 2) + '\n');
  console.log('Wrote PREDICTED.json; order id', accepted.order.id,
              'status', accepted.order.status);
} else {
  console.log('Dry run: nothing sent. Live needs PREDICTED_LIVE=1 and --place.');
}
