# UI plan (owner's UI track, 2026-11-30)

Owner's list: chat page enhancement, overall UI cleanup, simplification, experience
improvement, iconization. Guiding test: Sunday should take work off the owner's plate.
Constraints that stay: dark mode only, mobile first at 390 px (Flip 8 main screen; the cover
screen is out of scope), the Next.js conventions in `apps/web/AGENTS.md`, no new dependencies.

Status: **draft for the owner's three decisions below.** Tickets are numbered from PS-34 and
live here until ClickUp's daily MCP limit allows creating them.

## What is actually wrong (verified)

A design audit read the code (it rendered nothing, so real-phone behaviour is still to be seen).
The claims below I re-checked against the code or by computing the numbers.

| # | Finding | Evidence |
|---|---|---|
| 1 | **Header sits under the status bar** on an installed PWA | `statusBarStyle: black-translucent` and `viewportFit: cover` are set (`layout.tsx`), but `safe-area-inset-top` is used nowhere; only the bottom inset is. Unconfirmed on the Flip 8 |
| 2 | **Inputs are 15 px**, which makes iOS Safari zoom on focus | `--text-md: 0.9375rem` is used for `.field` and the chat textarea |
| 3 | **Tap targets under 44 px** | Send buttons 36 px (chat, tasks), clear-chat icon about 22 px, task check 20 px, notification close 18 px |
| 4 | **Faint text fails contrast** | `--color-text-faint` `#5c5b5a` on `#121110` is **2.78:1** (needs 4.5). Used for timestamps, status, inactive tab labels, empty-state text |
| 5 | **White text on coloured fills fails** | white on primary 3.31, on success 2.81, on warning 3.39 (all under 4.5). On danger white is fine (4.65); the dark background colour there is worse (4.06). So the fix is per fill, not blanket |
| 6 | Body copy at 11 to 13 px; tab labels 10 px | about 160 hard-coded font sizes against a 5-step scale |
| 7 | **Two generations of UI** | `ThreadSheet` and `Tiles` use tokens, `.card`, `.btn`, `aria-label`; Today, Schedule, Travel, Approvals, Traces, Health, Settings are about 440 inline `style={{}}` objects |
| 8 | Icons are mixed: inline SVG, emoji (More, Health, Approvals, Traces, Schedule), text glyphs; no shared Icon | |
| 9 | Chat: no inline approval cards (a queued action leaves no trace in the thread), delete button beside the thread title, timestamps hidden behind an invisible tap, leftover `console.log` in the clear handler, a status label that reads "Waiting for user data…" | `chat/page.tsx` |
| 10 | Three separate bottom sheets (thread sheet, tile detail, notifications); page headers and padding differ page to page; Profile uses off-theme Tailwind zinc | |
| 11 | Approvals, the only thing that waits on the owner, is hidden in More | `NavBar.tsx` |

Not known until seen on the phone: real safe-area behaviour, whether the keyboard covers the
chat composer, and how Traces, Travel and the Schedule day strip fit at 390 px.

## Decisions (owner, 2026-11-30)
1. **Tab bar: five tabs**: Today, Chat, Travel, Board, More. Done in PS-36.
2. **Schedule stays under Today** (reached by "Full week"), **Traces moves into Settings**, **Health
   leaves the main navigation** (also under Settings). Done in PS-36.
3. **Approvals appear as cards in the chat thread**, better designed and easy to reach; the owner
   left "movable" open, so a short UX research pass was done first: see
   [approvals-ux.md](./approvals-ux.md). Built as PS-35b.

## Decisions that were needed (kept for the record)

1. **Tab bar.** Today: Today, Travel, Chat, Board, Tasks, More (six). *Recommended:* five:
   **Today, Chat, Travel, Board, More**, with Tasks reachable from Today and More, and a dot on
   More when something awaits approval. Travel stays a tab because the owner named it a priority.
2. **Merge duplicates?** *Recommended:* Schedule becomes a section of Today ("Full week"),
   Traces moves into Settings (it is a debugging view), Health leaves the main navigation until
   the health tool exists.
3. **Chat approvals.** *Recommended:* a pending approval appears as a card in the thread, with
   Approve and Deny on the card itself, not only on the Approvals page.

Everything not in these three can start now.

## Who does what

Freebuff is weakest at design, so the split follows the nature of the work.
* **Claude (design lead):** the foundation, the chat redesign and the navigation: anything
  that sets the look. Reviews every UI PR from its screenshots using the design critique and
  accessibility-review skills.
* **Freebuff (builder):** mechanical conversions against the finished primitives: icons, one page
  per PR. It does not invent layout; if a page needs a decision it stops and asks.
* **Freebuff's own sub-agents,** if it has them: one to build, one fresh reviewer to check the
  screenshots against the checklist below before the PR opens.
* **Codex (owner's Mac):** an optional second opinion on the screenshots later; not part of the
  critical path and not set up.

## Tickets

Sizes follow the project rule: one PR, under about 300 lines, testable alone.

| # | Ticket | Builder | Depends on |
|---|---|---|---|
| **PS-34** | **Foundation.** `globals.css`: `--safe-area-top` and a header that respects it; 16 px form controls; a 44 px minimum for `.tap`; faint text raised to at least 4.5:1 on page, card and `surface-2` while keeping a visible step below muted; `.btn-primary`/fills use dark text on primary, success and warning, white on danger; one `.page` and `.page-header` (with optional back link); one `.sheet` + `.scrim` replacing three; `.error-bar` with `role="alert"`; `.empty`; a single `.skeleton`. New `components/Icon.tsx`: about 24 inline SVGs (Lucide paths, ISC licence, attributed in the file), no dependency. Done when: contrast table in the PR proves every pair, build, tsc and eslint pass, 390 px screenshots of a sample page | Claude | none |
| **PS-35** | **Chat redesign.** Header (thread title, status dot not text, new-thread, overflow menu holding rename, archive, delete; the trash icon leaves the header), readable message layout, tap-to-reveal time with a visible affordance, 16 px composer with a 44 px send, keyboard-safe composer (`interactive-widget=resizes-content` and a real-device check), empty state with three one-tap starters ("Interview me", "Plan my day", "Where do I need to be?"), inline approval and tool cards (this absorbs PS-25), remove the `console.log`s and the wrong status string | Claude | PS-34, PS-9, PS-11 merged |
| **PS-36** | **Navigation.** The agreed tab set, approvals dot on More, header and bell on the new primitives | Claude | PS-34, owner decision 1 |
| **PS-37** | **Iconization.** Replace every emoji and text glyph (More, Health, Approvals, Traces, Schedule, chat, places) with `Icon`; every icon-only button gets an `aria-label` | Freebuff | PS-34 |
| **PS-38** | Convert **Today** to the primitives (remove its inline styles) | Freebuff | PS-34 |
| **PS-39** | Convert **Approvals** (and fix its white-on-fill pills) | Freebuff | PS-34 |
| **PS-40** | Convert **Tasks** (44 px check and send) | Freebuff | PS-34 |
| **PS-41** | Convert **Schedule** (or fold into Today per decision 2) | Freebuff | PS-34, decision 2 |
| **PS-42a, b** | Convert **Travel** and its option card and services, two PRs | Freebuff | PS-34 |
| **PS-43** | Convert **Traces** (or move into Settings per decision 2) | Freebuff | PS-34, decision 2 |
| **PS-44** | Convert **Health** (cards, buttons, no emoji) | Freebuff | PS-34, PS-37 |
| **PS-45** | Convert **Settings** and saved places; **Profile** off Tailwind zinc onto tokens | Freebuff | PS-34 |
| **PS-46** | **QA pass:** every page at 390 px in every state, contrast and tap-target sweep, loading/empty/error states present everywhere | Claude | all above |

Sequencing note: PS-9 and PS-11 (Freebuff, in flight) and PS-24 (command palette) touch the
chat page. They go first; **Freebuff skips PS-25 and PS-24 for now**: PS-25 is absorbed into
PS-35 and PS-24 follows it.

## Definition of done for every UI PR

Screenshots at 390 px of every state changed (empty, loaded, loading, error); nothing scrolls
sideways; every tap target at least 44 px; all body text at least 14 px (11 to 12 px only for
metadata); contrast at least 4.5:1 for anything read; every icon-only button has an `aria-label`;
no new inline `style={{}}` where a class exists; `next build`, `tsc` and `eslint` clean; the
Vercel deployment for the commit is READY. A reviewer (Claude, and Freebuff's reviewer agent if
it has one) checks the screenshots against this list before the owner merges.
