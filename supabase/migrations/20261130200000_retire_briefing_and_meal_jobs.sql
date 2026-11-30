-- Switch off morning_briefing and meal_checkin (owner decision, 2026-11-30).
--
-- Neither was ever seen to fire. meal_checkin also upserts a `meal_checkin_retry`
-- row that has no registered handler, so the scheduler logged "no handler for
-- job" whenever it matched. They come back once the owner interview has taught
-- Sunday the owner's routines.
--
-- Disabled, not deleted, exactly as news_fetch was (20260901120000): the row is
-- the record of what the job was, and turning it back on is one UPDATE.
-- `daily_brief` is a different job and is untouched.
UPDATE public.scheduled_jobs
   SET enabled = false
 WHERE job_name IN ('morning_briefing', 'meal_checkin', 'meal_checkin_retry');
