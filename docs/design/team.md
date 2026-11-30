# Design: collaborative workspace (owner + up to 5 members)

Status: draft for owner approval. **Sequenced last**, but threads and board are `user_id` / `project_id`-ready now.

## Owner's model (30/11), as I understood it
- Sunday is the owner's **private AI first**, with admin access to everything.
- Members are assigned a **role and project access**. They can work only inside those projects.
- Project data is **shared among that project's members**. The owner's private data is never shared.
- **No per-member brain for now.** The owner's Windows-hosted brain stays the one brain; per-member brains can be planned later.
- Budget: stay on free tiers, owner gets priority.
**To confirm:** may members *chat with Sunday* inside a project (my assumption: yes, project threads only)?

## The critical decision: a member's prompt never contains the owner's private context
There is one brain, so a member's request must not read `user_profile` or `brain_directives` of the
owner. Member turns use a **scoped prompt**: the constitution (`brain_growth.md`) + the project's
context (name, description, shared tasks, shared board boxes) + the member's role. No owner profile,
no owner directives, no private threads.

**RLS is not enough.** The worker uses the service-role key, which bypasses RLS entirely. So the
scope must be enforced in worker code:
- `build_system_prompt(scope)` where `scope = Private(owner) | Project(project_id, member_id)`;
  the Project branch has no code path that loads the owner profile or directives.
- Every executor takes the scope and filters by `project_id`; tools that read private data
  (Gmail, calendar, health, saved places) are **not offered** to member scope.
- Test: a member-scope prompt, built against a database seeded with an owner secret, must not
  contain it. This test is the gate for the whole team phase.

## Schema (additive; threads/board already carry `user_id` and nullable `project_id`)
```sql
projects(id, name, description, created_by, archived_at)
project_members(project_id, user_id, role check (role in ('lead','contributor','viewer')), primary key (project_id,user_id))
members(user_id pk, display_name, app_role check (app_role in ('admin','member')), invited_at, disabled_at)
-- project_id (nullable) added to: tasks, threads, board_boxes. null = private to user_id.
-- helper: is_project_member(pid) security definer; policy: user_id = auth.uid() OR is_project_member(project_id)
```
Admin sees private rows only as `user_id = auth.uid()`; "admin sees everything" is by project
membership of every project, not a blanket bypass, so a bug cannot widen private data.

## Approvals
Write-tier actions from members queue to `action_queue` with `requested_by = member`, and appear in
the **owner's** Approvals. Members cannot approve. Email stays draft-only, calendar suggest-only.

## Notifications
Per-member ntfy topic with an unguessable random suffix, stored on `members`. (Known issue 3: today's single topic is public.)

## Invites and auth
Supabase invite by email; `proxy.ts` guard unchanged; members land on a Projects-only shell.

## Budget split (free tiers, about 250/day total)
| Who | Daily requests |
|---|---|
| Owner (private use, board, briefing) | ~100 |
| 5 members, ~30 each | ~150 |
Enforced per user in `budget_gate` using the existing per-user `user_llm_ledger`; today the limits are global constants (`DAILY_FLASH_LIMIT` etc.), so the ticket adds a per-user share. When a member runs out, they get the deterministic "limit reached" reply, never the owner's share. Revisit if members hit the cap in the first week.

## Open risks
- Free-tier Gemini terms for multiple human users: check before inviting anyone.
- The service-role key is unrotated (ROADMAP: deferred). Rotation should precede inviting others.
