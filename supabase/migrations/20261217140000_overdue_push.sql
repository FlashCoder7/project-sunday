-- Push when a task goes overdue (owner's choice, 2026-12-17).
-- overdue_alerted_for = the due date we last alerted on, so each task rings
-- once per due date; moving the due date makes it eligible again.
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS overdue_alerted_for date;

-- Daily at 08:45 local: after quiet hours, before the day starts. No model
-- call, so it costs nothing against the 250/day budget.
INSERT INTO public.scheduled_jobs (job_name, cron_expr, timezone, enabled, config)
VALUES ('overdue_check', '45 8 * * *', 'Australia/Sydney', true,
        '{"description": "Bell + push when a task goes overdue (no model call)"}'::jsonb)
ON CONFLICT (job_name) DO UPDATE
   SET cron_expr = EXCLUDED.cron_expr,
       timezone  = EXCLUDED.timezone,
       enabled   = true;
