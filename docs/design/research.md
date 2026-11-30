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
| India policy | PIB RSS (`pib.gov.in/ViewRss.aspx`) | none | n/a | n/a | Exists per search; fetch got 403; **unverified** |
| Singapore, UAE, Oman, Australia policy | no confirmed official RSS | | | | **GAP.** Options: HTML scrape of newsroom pages (ToS unchecked), a regional newspaper feed (e.g. Oman Observer), or manual links. Not picking one without you. |
| BEL, TATASTEEL prices | none confirmed | | | | **GAP, flagged.** NSE needs a data agreement; Yahoo forbids automated access in its ToS (works, grey area for personal use); Alpha Vantage and Stooq NSE coverage unverified; Twelve Data free is 800 req/day and personal-display OK, NSE on free plan **unverified**. Paid example: EODHD. |
| Stock news | none confirmed | | | | Google News RSS is the usual route, ToS unchecked |
| arXiv (quant-ph, astro-ph, cs.*) | `export.arxiv.org/api/query` | none | 1 request / 3 s, one connection | metadata CC0, no full text | Good (verified) |
| NASA | `nasa.gov/news-release/feed/`, `/technology/feed/`, `/missions/station/feed/` | none | n/a | gov | Good (verified) |
| ESA, ISRO | guessed URLs 404 | | | | **Unverified**; find feeds in the sites' footers |
| Industry topics (battery, hydrogen, LCA, ...) | candidates: arXiv categories, Google News topic RSS | | | | **Unverified** |

## What this means for the board
- Free and solid now: FX, NASA, arXiv, probably US policy.
- Needs your decision: Indian prices (Twelve Data check, Yahoo grey area, paid, or news-only tile) and policy sources for Oman, UAE, Singapore, Australia.
- Until decided, the Watchlist tile shows news only with "price unavailable".
