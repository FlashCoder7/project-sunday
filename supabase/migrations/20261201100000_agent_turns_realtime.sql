-- Live steps under each answer (PS-49). Contract: docs/design/tickets.md.
--
-- The worker already writes one agent_turns row per step. Putting the table in
-- the Realtime publication lets the chat page watch them arrive. RLS already
-- limits every row to its owner (policy "Users can manage their own agent
-- turns"), and Realtime honours it, so one user never receives another's steps.
-- Guarded: the publication is Supabase's, absent in the local test database.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                        WHERE pubname = 'supabase_realtime'
                          AND schemaname = 'public' AND tablename = 'agent_turns') THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.agent_turns;
    END IF;
END $$;
