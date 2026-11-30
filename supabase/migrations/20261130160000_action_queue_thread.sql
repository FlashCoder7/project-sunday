-- PS-33: remember which thread an approval came from, so the confirmation goes
-- back there instead of landing in General. A column, deliberately not part of
-- `payload`: the payload must stand alone when execute_action runs it later.
ALTER TABLE public.action_queue
    ADD COLUMN IF NOT EXISTS thread_id uuid REFERENCES public.threads(id) ON DELETE SET NULL;
