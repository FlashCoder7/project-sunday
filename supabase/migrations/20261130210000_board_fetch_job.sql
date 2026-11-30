-- The scheduled job that fills the board (PS-16 registers the handler).
--
-- APPLY ONLY AFTER the worker is running the PS-16 code. An enabled row with no
-- registered handler makes the scheduler log "no handler for job" on every tick.
--
-- Every 15 minutes is a tick, not a fetch rate: each fetcher declares its own
-- MIN_INTERVAL_SECONDS and a source still cooling down is skipped, so FX (daily)
-- and prices (15 minutes) share one job. No model call is made here, so it costs
-- nothing against the 250/day budget. Until a fetcher exists the job only reports
-- "no fetcher yet" for each box.
INSERT INTO public.scheduled_jobs (job_name, cron_expr, timezone, enabled, config)
VALUES ('board_fetch', '*/15 * * * *', 'Australia/Sydney', true,
        '{"description": "Fetch the board boxes on a schedule, with no model call"}'::jsonb)
ON CONFLICT (job_name) DO UPDATE
   SET cron_expr = EXCLUDED.cron_expr,
       timezone  = EXCLUDED.timezone,
       enabled   = true;
