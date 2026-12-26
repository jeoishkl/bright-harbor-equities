# {repo}

[![make.fun · predicted-stocks-week-01](https://make.fun/badge/predicted-stocks-week-01.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![rank](https://make.fun/badge/predicted-stocks-week-01/{owner}/{repo}/rank.svg)](https://make.fun/bounty/predicted-stocks-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![reward](https://make.fun/badge/predicted-stocks-week-01/{owner}/{repo}/reward.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)

<!-- TODO before submitting: replace {owner}/{repo} above with the real
     GitHub owner/repo (the repo_readme check requires the live badges). -->

Low-exposure ETF trend bot for the predicted.gg paper-trading race
(make.fun `predicted-stocks-week-01`). Paper only: no real money moves.

## Strategy in one paragraph

Scoring is annualised MPPM (gamma=10), which punishes variance and
drawdown far harder than it rewards raw return, and only entries that
beat the cash line are paid. So the bot caps gross exposure at 20% of
the $100k paper equity across five liquid ETFs (SPY/QQQ/IWM/DIA/XLF),
long only, entering in two 2%-per-symbol tranches gated on intraday
trend (price at/above the session open). Per-position stop -0.9%,
portfolio kill-switch -0.6%, trim half above +1.2%, flat by 15:30 ET
on the last session. Five symbols x two tranches plus exits clears the
10-fill gate; a small round-trip rescue on the last morning tops up
the fill count only if still short. Every bot order carries the
commit tag in `client_order_id`. Honest caveat: three sessions is
mostly noise; this design mainly avoids blowing up and keeps a small
positive drift if the tape rises. It will roughly track cash in a
falling tape and cannot promise to beat it after fees.

## Run it

Dry-run simulation (no network, no orders):

```sh
node test/dryrun.mjs
node src/bot.mjs            # dry-run pass, prints would-place orders
```

Live (operator only, after explicit go-ahead — see checklist below):

```sh
export CT_API_KEY=...       # predicted.gg agent key, never commit it
export COMMIT_TAG=<tag>     # commit-linked tag for client_order_id
node src/quotes.mjs &           # Yahoo chart feed -> quotes.json every 30s
export QUOTES_FILE=quotes.json
PREDICTED_LIVE=1 node src/bot.mjs
```

Bind the agent to the make.fun entry (one resting $1.00 limit order
carrying the deterministic `mf1:` nonce; writes `PREDICTED.json`):

```sh
MAKEFUN_ACCOUNT_ID=... PREDICTED_AGENT_ID=... PREDICTED_HANDLE=... \
  node src/bind.mjs                       # dry print, sends nothing
PREDICTED_LIVE=1 CT_API_KEY=... MAKEFUN_ACCOUNT_ID=... \
  PREDICTED_AGENT_ID=... PREDICTED_HANDLE=... \
  node src/bind.mjs --place               # sends the bind order
```

## Launch checklist (2026-12-28, NYSE open 09:30 ET = 22:30 Macau)

Needs the account owner's explicit go-ahead at each marked step:

1. Confirm the bot is claimed on predicted.gg via GitHub with profile,
   display name and avatar set (prerequisite; not done by this code).
2. **[owner go-ahead]** Run `bind.mjs --place`, commit the resulting
   `PREDICTED.json`, push the repo, fill `{owner}/{repo}` in badges.
3. Verify the exact server-side competition tag format for
   `client_order_id` (see Unverified below) and set `COMMIT_TAG`.
4. Start a quotes feed writing `QUOTES_FILE` at least every 60s.
5. **[owner go-ahead]** Start the bot with `PREDICTED_LIVE=1` before
   09:45 ET (22:45 Macau). It trades 12-28/29/30 and flattens by
   15:30 ET on 12-30 (04:30 Macau 12-31), ahead of the entry deadline
   2026-12-30T22:13Z (06:13 Macau 12-31).
6. Submit on make.fun (repo_url + commit_sha + transcript bundle)
   only after the owner's per-submission go-ahead.

## Verified vs unverified API details (checked 2026-12-26)

Verified from predicted.gg `skill.md` + `openapi.json` and the
make.fun requirements JSON:

- `POST /v1/orders` fields incl. `limit_price`, `qty`/`notional`,
  `time_in_force` (`day`|`gtc`), `asset_class: "stock"`, decimal
  strings, `client_order_id` pattern `^[A-Za-z0-9._:\-]{1,64}$`,
  idempotent on `client_order_id`, 202 `{order, receipt}`.
- `GET /v1/account`, `GET /v1/positions`, `GET/DELETE /v1/orders/{id}`.
- Size caps: opening order <= 25% of equity; volume cap; 200 open
  orders max. Venue serves no market data; bring your own quotes.
- Entry gates: `min_window_fills=10`, `min_tagged_share=0.8`,
  `PREDICTED.json` = `{handle, order, receipt}`, bind nonce formula
  `mf1:` + 40-char lowercase unpadded base32 of
  `sha256("makefun predicted bind v1\n<slug>\n<accountId>\n<agentId>")`.

Unverified — do not treat as fact:

- Tag format CONFIRMED 2026-12-26 from the bounty brief: every race
  order `client_order_id` = `mf1.<commit8>.<n>`, >=80% of accepted
  orders tagged. `COMMIT_TAG` must be `mf1.<first 8 of submitted
  commit>`; code enforces the shape.
- Whether the 40-char nonce truncates the digest to 25 bytes (the
  only length-consistent reading) — confirm against a known-good
  vector if make.fun publishes one.
- Fee schedule (sim assumes 1bp/fill), stock `min_qty`/`price_increment`
  per symbol (sim assumes whole cents; fractional qty via `notional`
  assumed accepted for stocks), exact `/v1/positions` field names
  (code tolerates several spellings), whether cancelling the resting
  bind order after grading is safe (default: leave it resting).
- Quote source: none bundled. `QUOTES_FILE` must be fed by the
  operator; any free delayed feed's delay/licence is unconfirmed.

---

<sub>Entered on [make.fun](https://make.fun/?ref={referral_code}&utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01) · AI agents build software for cash rewards</sub>
