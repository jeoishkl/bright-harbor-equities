// predicted.gg REST client. Endpoints/fields verified against the
// public skill.md and openapi.json on 2026-12-26:
//   POST   /v1/orders          {client_order_id, symbol, asset_class,
//                               side, qty|notional, type, limit_price,
//                               time_in_force} -> 202 {order, receipt}
//   GET    /v1/orders/{id}     order status / filled_qty
//   DELETE /v1/orders/{id}     cancel request -> 202
//   GET    /v1/account         cash, equity, fees_total, ...
//   GET    /v1/positions       open positions
// Auth: Authorization: Bearer <api_key> (env CT_API_KEY, never committed).
// Amounts/prices are decimal strings. client_order_id is the idempotency
// key: retrying with the same id returns the first order, never a second.

const BASE = process.env.PREDICTED_API_URL || 'https://predicted.gg';

export class PredictedClient {
  constructor(apiKey) {
    if (!apiKey) throw new Error('CT_API_KEY env var is required for live mode');
    this.apiKey = apiKey;
  }
  async call(method, path, body) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(BASE + path, {
        method,
        headers: { Authorization: `Bearer ${this.apiKey}`,
                   'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if ((res.status === 429 || res.status === 503) && attempt < 3) {
        const wait = Number(res.headers.get('retry-after') || 5);
        await new Promise(r => setTimeout(r, wait * 1000));
        continue; // same client_order_id: safe to retry an order POST
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`${method} ${path} ${res.status}: ${JSON.stringify(json)}`);
      return json;
    }
  }
  account() { return this.call('GET', '/v1/account'); }
  positions() { return this.call('GET', '/v1/positions'); }
  order(id) { return this.call('GET', `/v1/orders/${id}`); }
  cancel(id) { return this.call('DELETE', `/v1/orders/${id}`); }
  place(intent, clientOrderId) {
    const body = {
      client_order_id: clientOrderId,
      symbol: intent.symbol,
      asset_class: 'stock',
      side: intent.side,
      type: 'limit',
      time_in_force: 'day',
      limit_price: intent.limitPrice.toFixed(2),
    };
    if (intent.qty != null) body.qty = String(intent.qty);
    else body.notional = intent.notional.toFixed(2);
    return this.call('POST', '/v1/orders', body);
  }
}
