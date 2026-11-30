# Design: chat threads

Status: draft for owner approval (Phase R). Builds on the traces fix.

## Decisions (owner, 30/11)
- **Hard cap of 3 active threads.** Opening a 4th archives the least recently used, after a confirm.
- Archived threads are searchable and reopenable. Rename, soft-delete, pin are in; nothing is hard-deleted.

## Schema
```sql
-- 0. traces first (own PR): agent_turns.message_id ON DELETE CASCADE -> SET NULL
create table threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),     -- team-ready
  project_id uuid null,                                -- null = private; FK added by team phase
  title text not null default 'New thread',
  status text not null default 'active' check (status in ('active','archived')),
  pinned boolean not null default false,
  summary text not null default '',                    -- rolling summary
  summary_through timestamptz,                         -- messages up to here are folded
  last_active_at timestamptz not null default now(),
  deleted_at timestamptz,                              -- soft delete
  created_at timestamptz not null default now()
);
alter table messages add column thread_id uuid references threads(id);
-- backfill: one "General" thread per user, all existing messages into it; then SET NOT NULL
```
- **The cap lives in the database, not the UI.** An RPC `open_thread(title)` archives the LRU active
  thread and inserts, in one transaction, so two tabs cannot make four. A partial index on
  `(user_id) where status='active' and deleted_at is null` backs it. The UI asks "archive X?"
  first; the RPC takes `confirm_archive_id` and refuses if it is not the true LRU.
- Pinned threads are never chosen as LRU; if all 3 are pinned the RPC returns an error the UI shows.
- Search: `to_tsvector('english', content)` GIN index on `messages`, filtered by `thread_id`
  membership of the user. No model call.
- RLS: `user_id = auth.uid()` now; the team phase adds `or is_project_member(project_id)`.

## Context per thread (no new model calls)
- Prompt = rolling `threads.summary` + last N messages **of that thread** (N stays 20, the existing
  `history[-20:]` window; do not raise it, see SKILL section 3).
- Folding: the existing `summariser.py` run (every 7 messages) also rewrites `threads.summary` from
  messages older than the window, in the same call, and advances `summary_through`. Nothing is
  deleted; the messages stay in the database.
- Summary has a character cap (proposal: 1200) because it rides every request.
- **Topic drift is deterministic:** token-set overlap (stop-words removed) between the new message
  and `summary` + last 3 messages; below a threshold, the chat shows "Start a new thread?". The
  owner decides. No model call. Threshold tuned on real history in the ticket.
- Facts still go to `update_profile`, rules to `brain_learn`. A thread never writes a directive.

## Loop constraints
`agent_loop.py` stays the only writer of `agent_turns`; `thread_id` is passed in, and only the
`final` row inserts into `messages` (with `thread_id`). `agent_turns` gets a nullable `thread_id`.
