# Design: the board (live boxes, pull not push)

Status: draft for owner approval. Replaces the "digest" idea in the handover.

## What it is
A page of tiles. The worker fills it on a schedule with no model; the web app reads it over Realtime
when the owner opens it. **No push notifications.** Each tile shows a "updated 12 min ago" label.

Boxes (owner's list, 30/11): 
1. **FX**: OMR, USD, INR, AUD, AED, SGD cross rates.
2. **Policy x 6**: Oman, USA, India, Australia, UAE, Singapore. Tax, visas, residency, labour, trade, business rules.
3. **Watchlist**: Bharat Electronics (BEL), Tata Steel (TATASTEEL): price, change, news. Plus **3 news-driven stock ideas a day** (owner, 30/11). Every tile carries "Information, not financial advice" and the source. Nothing trades.
4. **Tech**: quantum, semiconductors, embedded, AI/ML, automotive, batteries, hydrogen, biomass/biochar, sustainable tech, LCA.
5. **Space and science**: space research, quantum research, papers (arXiv, NASA, ESA, ISRO).

Prices: a 15-minute delay is accepted (owner).

## Pipeline
```
scheduler job (per box, local-time cron)  ->  fetcher (deterministic, no model)
  -> upsert board_items (dedupe on box,source,external_id)
  -> if items changed: ONE batched summary call per box-group per cycle, through budget_gate
  -> board_summaries row  ->  Realtime  ->  tiles
```
```sql
board_boxes(id, slug unique, title, kind, sort_order, config jsonb, user_id, project_id null)
board_items(id, box_id, source, external_id, title, url, published_at, fetched_at, payload jsonb,
            unique (box_id, source, external_id))
board_summaries(box_id, summary text, items_hash text, generated_at, model, primary key (box_id))
```
- Tile position is `sort_order` from the box row, never recency, so tiles do not jump.
- Fetchers: `apps/worker/board/<domain>.py`, one per data domain, each a pure `fetch() -> list[Item]`
  with fixtures for tests. Jobs follow the scheduler rules in CLAUDE.md (`_in_flight`, `finally`,
  local hours against `timezone`, `add_done_callback`).
- Summaries are skipped if `items_hash` is unchanged: a quiet day costs 0 requests.

## Budget (against ~250/day, owner share ~100)
| Item | Calls/day |
|---|---|
| Summary refresh, 3 cycles x 1 batched call (all boxes in one prompt) | 3 |
| Stock ideas (inside the Watchlist batch, not extra) | 0 |
| Manual "refresh now", capped | <= 2 |
| **Total** | **<= 5 (about 2% of 250)** |
Fetching costs 0 requests but must respect each source's rate limit and ToS; see `research.md`.

## Security: fetched text is data, never instructions
- Fetched items live only in `board_items`. They are **never** written to `brain_directives`,
  `user_profile`, `messages`, or `action_queue`. `brain_learn` already rejects any source but
  `user` or `inferred`; the board ticket adds a test that no board code path imports the brain executors.
- The summary prompt wraps items in a delimited data block, tells the model it is untrusted, and the
  call is made **with no tools declared**, so injected text cannot cause a tool call.
- Summaries and titles render as plain text (React escapes; links only `https:` and shown with their host).
- Stock ideas must cite the item they came from; a summary without a source is dropped.

## Caveats
Indian share prices may have no free, ToS-clean source (see `research.md`). If so the tile shows
"price unavailable" with the news only, rather than a scraped, ToS-breaking quote.
