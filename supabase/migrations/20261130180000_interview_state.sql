-- Owner interview progress (PS-12). Design: docs/design/assistant.md.
--
-- One row per user: where they are in the scripted interview, and the answers
-- so far. The worker reads and writes it with the service role; the web app
-- may only read it (the Profile page shows progress), so there is no write
-- policy. Answers are the user's own typed words and nothing else.
CREATE TABLE public.interview_state (
    user_id        uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'done')),
    group_idx      integer NOT NULL DEFAULT 0 CHECK (group_idx >= 0),
    q_idx          integer NOT NULL DEFAULT 0 CHECK (q_idx >= 0),
    answers        jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(answers) <= 32768),
    script_version integer NOT NULL DEFAULT 1,
    started_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.interview_state ENABLE ROW LEVEL SECURITY;
CREATE POLICY interview_state_read ON public.interview_state
    FOR SELECT TO authenticated USING (auth.uid() = user_id);
