# Design: assistant quality

Status: draft for owner approval.

## 1. The owner interview
One sitting, run in chat as a scripted flow, not free-form. The script is a static list of question
groups kept in the repo, so the order is deterministic and a group costs at most one model turn.
Groups: goals; routines and quiet hours; work and projects; people; places and travel habits; how
things should be sorted and reported.

Each answer is classified by a fixed rule, not by the model's mood:
- **Fact** ("I live in Sydney", "my partner is X") -> `update_profile` (approve-tier).
- **Standing preference** ("keep it short", "no news at night") -> `brain_learn` with
  `source = 'user'` (approve-tier). Subject to the 40-rule / 6000-char caps; the interview
  proposes at most about 15 rules and must supersede, not stack.
- Answers batch into one approval card per group so the owner taps once per group, not once per fact.
- The interview can be paused; progress is a `profile` marker, resumable in any thread.

## 2. Context map: what the model sees today vs what planning needs
To be verified in ticket PS-assistant-2 by reading `router.build_system_prompt`, `jobs.morning_briefing`
and `context/loader.py` (claims below are from the README and SKILL, not yet read in code):
| Planning input | Today | Gap to check |
|---|---|---|
| Profile (facts) | in system prompt via loader cache | interview fills it |
| Brain directives | in system prompt, capped | interview fills it |
| Calendar, tasks | tools (`calendar_query`, `task_list`) | does the briefing pre-load them? |
| Travel | tools plus saved places | quiet-hours / commute habits not captured |
| Board data | none | **do not** inject board items into the prompt (untrusted); the briefing may reference a board summary only as clearly delimited data |

Rule: fill gaps with deterministic context assembly before adding any model call. Every call stays
behind `budget_gate.py`.

## 3. Done when
The morning briefing quotes at least one interview fact and honours one stored rule, checked by a
test with a fake model, and the profile page shows what was learned.
