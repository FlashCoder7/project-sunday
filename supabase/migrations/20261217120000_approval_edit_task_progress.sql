-- 1. Edit an approval before approving it. The queued payload is what runs, so
--    a correction rewrites the payload in place and the row stays
--    'awaiting_approval' until the owner approves the corrected version. The
--    first payload is kept once, for the audit trail.
ALTER TABLE public.action_queue
    ADD COLUMN IF NOT EXISTS revised_at       timestamptz,
    ADD COLUMN IF NOT EXISTS original_payload jsonb;

-- 2. Tasks remember how far along they are, so the assistant can see it without
--    a model call (a deterministic digest reads these columns).
ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS progress_pct     smallint NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS next_step        text,
    ADD COLUMN IF NOT EXISTS last_reviewed_at timestamptz;
ALTER TABLE public.tasks
    ADD CONSTRAINT tasks_progress_range CHECK (progress_pct BETWEEN 0 AND 100),
    ADD CONSTRAINT tasks_next_step_len  CHECK (next_step IS NULL OR char_length(next_step) <= 200);
