# Research (Phase R1), 30/11/2026

"Verified" = the page was fetched. Everything else is marked **unverified** and must be checked in the ticket that uses it.

## 1. Agent UIs and licences
| Project | Licence | Use |
|---|---|---|
| [Hermes Agent](https://github.com/NousResearch/hermes-agent) | MIT (verified) | TUI plus messaging gateway, no web UI found. Ideas: search over past sessions, `/new` `/retry` `/undo`, slash completion. Code may be adapted with attribution. |
| [assistant-ui](https://github.com/assistant-ui/assistant-ui) | MIT (verified) | React library; best fit for our Next.js app: tool-call cards, approval cards, thread list/archive. Adaptable with attribution. |
| [LibreChat](https://github.com/danny-avila/LibreChat) | MIT (verified) | Sidebar with search and archive, responsive layout (unverified). |
| [Open WebUI](https://github.com/open-webui/open-webui) | Custom: bars changing/removing branding unless <= 50 users (verified) | **Ideas only.** No code. |
| LobeChat | Community licence, commercial licence for derivatives (verified) | **Avoid.** |
Rule: code only from MIT/Apache projects, with attribution. Mobile and command-palette behaviour of all four is **unverified**; no live UI was tried.

## 2. Dashboard patterns (general practice, not sourced)
Fixed 2-column grid at 390 px, sizes 1x1/2x1/2x2, position never reflows; one big number plus delta per tile; freshness label on every tile and a "stale" badge past the expected interval (FX daily, so stale after ~26 h); tap opens a bottom sheet; keep the last good value with an error dot on failure; show "market closed, last close" instead of a fake live price.

## 3. Free data sources
| Need | Source | Key | Limit / freshness | ToS | Verdict |
|---|---|---|---|---|---|
| FX, all 6 currencies | [Frankfurter v2](https://api.frankfurter.dev/v2/rates?base=USD&quotes=OMR,INR,AUD,AED,SGD) | none | no numeric limit, daily | free, caching OK | **Primary** (returned all 6, verified) |
| FX fallback | open.er-api.com `/v6/latest/USD` | none | 429 then 20 min lockout, daily | attribution link required | Fallback |
| FX fallback 2 | fawazahmed0 currency-api (jsDelivr) | none | daily | CC0 | Community, no SLA |
| USA policy | Federal Register API `/api/v1/documents.json` | none (secondhand) | unpublished | US gov work | Probably fine; **unverified** (bot-check blocked the fetch) |
| India policy + broker news | Economic Times Policy `economictimes.indiatimes.com/news/economy/policy/rssfeeds/1373380680.cms`; Business Standard `business-standard.com/rss/economy-102.rss`; Zerodha Z-Connect `zerodha.com/z-connect/feed` | none | 35-50 items, fresh (verified 30/11); Zerodha slower | headlines and links only; ToS not read | Use. PIB official RSS still unverified. Moneycontrol feeds are stale (2024): do not use |
| Oman | Times of Oman `timesofoman.com/feed`, `/feed/oman-government`, `/feed/business` | none | 30 items, fresh (verified) | headlines only | Use. No official feed found (ONA connection failed) |
| UAE | none working | | | | **GAP.** WAM, u.ae, FTA, Gulf News, Khaleej Times, Zawya: guessed URLs gave 404/HTML. Needs a manual find of real feed URLs or HTML newsroom polling |
| Singapore | Straits Times business/singapore RSS (`straitstimes.com/news/business/rss.xml`, `/news/singapore/rss.xml`); CNA `channelnewsasia.com/rssfeeds/8395954` | none | 12-31 items, fresh (verified) | headlines only; robots not read | Use. MOM/IRAS/ICA/MTI: no feed found |
| Australia | ABC `abc.net.au/news/feed/51120/rss.xml`; SMH business `smh.com.au/rss/business.xml`; Motley Fool AU `fool.com.au/feed/` | none | 20-25 items, fresh (verified) | headlines only | Use. Treasury feed is empty, ATO returned 403, Fair Work unreachable |
| BEL, TATASTEEL prices | **Owner chose the free option (30/11).** Primary: Yahoo chart endpoint `query1.finance.yahoo.com/v8/finance/chart/BEL.NS?interval=1d&range=1d` | none | ~15 min delayed; BEL.NS returned HTTP 200 live (verified), TATASTEEL.NS untested | **Grey area:** undocumented endpoint; Yahoo's terms bar automated access and sharing, and it can break or block any time. Single-user personal display only, cache, poll lightly | Fallback: Alpha Vantage `GLOBAL_QUOTE` with `BEL.BSE` (free key, 25 req/day, end of day; India coverage unverified until tested with a real key). Twelve Data free has no India (NSE needs the paid Grow plan). |
| Stock news | Economic Times / Business Standard feeds above, filtered by company name | none | fresh | headlines and links | Use |
| arXiv (quant-ph, astro-ph, cs.*) | `export.arxiv.org/api/query` | none | 1 request / 3 s, one connection | metadata CC0, no full text | Good (verified) |
| NASA | `nasa.gov/news-release/feed/`, `/technology/feed/`, `/missions/station/feed/` | none | n/a | gov | Good (verified) |
| ESA, ISRO | guessed URLs 404 | | | | **Unverified**; find feeds in the sites' footers |
| Industry topics (battery, hydrogen, LCA, ...) | candidates: arXiv categories, Google News topic RSS | | | | **Unverified** |

## What this means for the board
- Free and solid now: FX, NASA, arXiv, probably US policy.
- Decided (30/11): Indian prices use the free Yahoo `.NS` endpoint with Alpha Vantage fallback. If Yahoo blocks us, the tile falls back to "price unavailable" plus news. Nothing paid.
- Policy tiles are built from media and broker feeds, not government feeds: they show headlines, filtered by deterministic policy keywords (tax, visa, residency, labour, trade, business). The only real gap is UAE; official feeds (ATO, PIB, Federal Register) stay open to verify later.
- Show headline, source and link only. Do not store or republish full article text.
