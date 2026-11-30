# Design: UI direction (wireframe level)

Dark mode; 390 px baseline (Flip 8 main screen; cover screen out of scope). Sketches only.

## Mobile (390 px)
```
+------------------------+   bottom nav: Chat | Board | Approvals(badge) | More
| Sunday          [..]   |   Chat header: thread title v  (tap = thread sheet)
| Thread: Trip to Perth v|
|------------------------|   Thread sheet (bottom drawer):
| you: ...               |    * Trip to Perth       (active)
| sunday: ...            |    * Tasks tidy-up       (active)
|  [tool card: calendar] |    * General             (active)   3/3
|  [approval card]  >    |    ----- Archived (search) -----
|------------------------|    [ New thread ]  -> "Archive 'General'?" confirm
| message...        [>]  |
+------------------------+
Board: 2-column tile grid, fixed order. Tile: title, 2-3 lines, "12 min ago". Tap -> full-screen detail.
+------------+------------+
| FX         | Watchlist  |
| 1 USD=...  | BEL  +1.2% |
+------------+------------+
| Policy: IN | Policy: AU |   not financial advice (footer line on Watchlist)
```
## Desktop
```
+-------+----------------------------+-----------------+
| nav   | chat (selected thread)     | context panel:  |
| threads| messages, tool cards      | trace / board   |
| (3+arch)|                          | approvals       |
+-------+----------------------------+-----------------+
```
Command palette (Ctrl/Cmd-K): new thread, switch thread, search archive, jump to board box.
Tool and approval cards inline in chat; trace opens in the side panel, reading `agent_turns`.
Team phase adds a Projects switcher above the thread list; members see no Private section.
