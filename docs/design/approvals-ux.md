# Approval cards in the chat (PS-35b)

Owner, 2026-11-30: approvals belong inside the conversation, but "a little better and easy to
access, move around maybe". A short research pass (web sources, mostly practitioner guidance
and W3C text; weak evidence marked) fed these decisions.

## What the evidence supports
1. **Show the concrete payload, not a verb** (time, place, recipient, rule text), built from the
   queued payload, never from the model's own wording. Practitioner consensus; no studies.
2. **Plain Approve / Deny, structured buttons**, the pattern MUI's chat and Novu both ship.
3. **Approval fatigue is real.** Anthropic reports users accept about 93 to 97% of manual prompts
   (their own figures). Sunday already tiers by risk: reads and task create/update never ask.
4. **Undo beats confirm for reversible actions** (UXmatters, LogRocket; practitioner, no trials).
5. **Dragging and swiping need a button alternative** (WCAG 2.2: 2.5.1 pointer gestures, 2.5.7
   dragging movements), and may clash with screen readers and voice control.
6. **Targets**: WCAG 2.2 AA is 24 px, AAA 44 px; we use 44 to 48.
7. **Announce without stealing focus**: `role="status"` / `aria-live="polite"` (WCAG 4.1.3), not
   `assertive`.
8. **Collapse after the decision** to a one-line result. (A synthesis, not a cited finding.)

## What I found no evidence for
"Movable" cards. Nothing shows draggable approval cards help, and every drag needs a non-drag
alternative anyway. A **pinned tray** is the better answer to "easy to access".

## Decisions
* Each approval appears **in the thread, directly under the message that caused it** (the queued
  row carries `thread_id` since PS-33), with 2 to 4 real values, long text behind a disclosure.
* **Approve** is the large primary button (60% of the row), **Deny** is quieter and not red.
  Both 48 px, set apart.
* A **"N waiting for your OK" pill** above the composer, always visible, opens a tray that lists
  every pending approval from any thread. This is the "easy to access" part.
* Decided cards collapse to one line: "Done: Dentist, Tue 15:30", "Denied: ...", "Failed: ... (why)".
* Hold-tier actions keep the existing 5-second **Undo** window; everything else is immediate.
* One source of truth: the `action_queue` row. The Approvals page and the cards read the same row;
  Realtime asks the page to reload and nothing patches state by hand.
* No dragging, no swipe, no "approve all".

## Not built, and why
* **Undo after every approval.** Real undo means delaying execution for all actions; the owner
  asked for easy, and the worker executes immediately. Candidate for later for reversible types.
* **Batch approve.** Only practitioner opinion supports it, and it is how rubber-stamping starts.
* **Editing the draft inside the card.** A later step; "Deny and ask me to change it" works today.
* **Approvals queued before PS-33** (no `thread_id`) appear only in the tray, not in a thread.
