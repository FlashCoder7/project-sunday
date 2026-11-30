-- Chat threads (PS-6). Design: docs/design/threads.md.
--
-- * threads + messages.thread_id; every user's existing messages move into one
--   "General" thread.
-- * HARD CAP of 3 active threads per user, enforced here, not in the UI: a
--   trigger refuses a 4th, and open_thread()/reopen_thread() archive the least
--   recently used one first, in the same transaction, after the caller confirms
--   which one (so a stale tab cannot archive the wrong thread).
-- * Soft delete only (deleted_at). Nothing here deletes a message.
-- * messages.thread_id stays NULLABLE. The worker and the web app do not know
--   about threads until PS-7/PS-8; a trigger fills it from the user's General
--   thread so those inserts keep working. 126 of 169 production messages have
--   no user_id (RLS already hides them); they keep thread_id NULL.
-- * project_id is a plain nullable uuid: the team phase adds the FK and policy.

CREATE TABLE public.threads (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    project_id      uuid,
    title           text NOT NULL DEFAULT 'New thread'
                    CHECK (char_length(title) BETWEEN 1 AND 120),
    status          text NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'archived')),
    pinned          boolean NOT NULL DEFAULT false,
    is_general      boolean NOT NULL DEFAULT false,
    summary         text NOT NULL DEFAULT '',
    summary_through timestamptz,
    last_active_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at      timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX threads_one_general_per_user
    ON public.threads (user_id) WHERE is_general;
CREATE INDEX threads_user_active_idx
    ON public.threads (user_id, last_active_at)
    WHERE status = 'active' AND deleted_at IS NULL;

ALTER TABLE public.threads ENABLE ROW LEVEL SECURITY;
CREATE POLICY threads_owner ON public.threads
    FOR ALL TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.messages
    ADD COLUMN IF NOT EXISTS thread_id uuid REFERENCES public.threads(id);
CREATE INDEX IF NOT EXISTS messages_thread_created_idx
    ON public.messages (thread_id, created_at DESC);
CREATE INDEX IF NOT EXISTS messages_content_fts_idx
    ON public.messages USING gin (to_tsvector('english', content));

-- Traces can say which thread a run belonged to (PS-7 writes it).
ALTER TABLE public.agent_turns
    ADD COLUMN IF NOT EXISTS thread_id uuid REFERENCES public.threads(id) ON DELETE SET NULL;

-- ── the cap ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.threads_enforce_cap() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE n int;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('threads:' || NEW.user_id::text, 0));
    SELECT count(*) INTO n FROM public.threads
     WHERE user_id = NEW.user_id AND status = 'active'
       AND deleted_at IS NULL AND id <> NEW.id;
    IF n >= 3 THEN
        RAISE EXCEPTION 'thread_cap_exceeded' USING ERRCODE = '23514',
            HINT = 'Archive a thread first; use open_thread() or reopen_thread().';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER threads_cap
    BEFORE INSERT OR UPDATE OF status, deleted_at, user_id ON public.threads
    FOR EACH ROW WHEN (NEW.status = 'active' AND NEW.deleted_at IS NULL)
    EXECUTE FUNCTION public.threads_enforce_cap();

-- The thread open_thread() would archive: least recently used, never pinned.
CREATE OR REPLACE FUNCTION public.next_thread_to_archive() RETURNS uuid
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT id FROM public.threads
     WHERE user_id = auth.uid() AND status = 'active'
       AND deleted_at IS NULL AND NOT pinned
     ORDER BY last_active_at, created_at, id
     LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.make_thread_room(p_confirm uuid) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); n int; lru uuid;
BEGIN
    IF uid IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('threads:' || uid::text, 0));
    SELECT count(*) INTO n FROM public.threads
     WHERE user_id = uid AND status = 'active' AND deleted_at IS NULL;
    IF n < 3 THEN RETURN; END IF;
    lru := public.next_thread_to_archive();
    IF lru IS NULL THEN
        RAISE EXCEPTION 'all_threads_pinned' USING ERRCODE = 'P0001',
            HINT = 'Unpin or delete a thread first.';
    END IF;
    IF p_confirm IS DISTINCT FROM lru THEN
        -- DETAIL carries the id the caller must confirm.
        RAISE EXCEPTION 'archive_confirmation_required' USING ERRCODE = 'P0001', DETAIL = lru::text;
    END IF;
    UPDATE public.threads SET status = 'archived' WHERE id = lru;
END $$;

CREATE OR REPLACE FUNCTION public.open_thread(
    p_title text DEFAULT 'New thread', p_confirm_archive_id uuid DEFAULT NULL
) RETURNS public.threads
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE t public.threads;
BEGIN
    PERFORM public.make_thread_room(p_confirm_archive_id);
    INSERT INTO public.threads (user_id, title)
    VALUES (auth.uid(), left(coalesce(nullif(btrim(p_title), ''), 'New thread'), 120))
    RETURNING * INTO t;
    RETURN t;
END $$;

CREATE OR REPLACE FUNCTION public.reopen_thread(
    p_id uuid, p_confirm_archive_id uuid DEFAULT NULL
) RETURNS public.threads
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE t public.threads;
BEGIN
    SELECT * INTO t FROM public.threads
     WHERE id = p_id AND user_id = auth.uid() AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'thread_not_found' USING ERRCODE = 'P0002'; END IF;
    IF t.status = 'active' THEN RETURN t; END IF;
    PERFORM public.make_thread_room(p_confirm_archive_id);
    UPDATE public.threads SET status = 'active', last_active_at = now()
     WHERE id = p_id RETURNING * INTO t;
    RETURN t;
END $$;

-- Full-text search over a user's threads (titles and messages). No model call.
CREATE OR REPLACE FUNCTION public.search_threads(p_query text, p_limit int DEFAULT 20)
RETURNS TABLE (thread_id uuid, title text, status text, last_active_at timestamptz, snippet text)
LANGUAGE sql STABLE SET search_path = public AS $$
    WITH q AS (SELECT websearch_to_tsquery('english', coalesce(p_query, '')) AS tsq),
    hits AS (
        SELECT DISTINCT ON (t.id) t.id, t.title, t.status, t.last_active_at,
               ts_headline('english', m.content, q.tsq,
                           'MaxFragments=1,MaxWords=18,MinWords=8') AS snippet
          FROM q, public.threads t
          JOIN public.messages m ON m.thread_id = t.id
         WHERE t.user_id = auth.uid() AND t.deleted_at IS NULL AND m.is_deleted = false
           AND to_tsvector('english', m.content) @@ q.tsq
         ORDER BY t.id, ts_rank(to_tsvector('english', m.content), q.tsq) DESC
    ), titles AS (
        SELECT t.id, t.title, t.status, t.last_active_at, t.title AS snippet
          FROM public.threads t
         WHERE t.user_id = auth.uid() AND t.deleted_at IS NULL
           AND length(btrim(coalesce(p_query, ''))) > 0
           AND t.title ILIKE '%' || replace(replace(p_query, '%', '\%'), '_', '\_') || '%'
           AND t.id NOT IN (SELECT id FROM hits)
    )
    SELECT * FROM (SELECT * FROM hits UNION ALL SELECT * FROM titles) r
     ORDER BY r.last_active_at DESC
     LIMIT least(greatest(p_limit, 1), 50)
$$;

-- ── keep messages and threads in step ──────────────────────────────────────
-- A message with a user but no thread (every pre-PS-7 insert) goes to that
-- user's General thread, created on first use. A soft-deleted General is left
-- alone: the message stays unthreaded rather than resurrecting it.
CREATE OR REPLACE FUNCTION public.messages_assign_thread() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE gid uuid; gdel timestamptz;
BEGIN
    IF NEW.thread_id IS NULL AND NEW.user_id IS NOT NULL THEN
        SELECT id, deleted_at INTO gid, gdel FROM public.threads
         WHERE user_id = NEW.user_id AND is_general;
        IF NOT FOUND THEN
            INSERT INTO public.threads (user_id, title, is_general)
            VALUES (NEW.user_id, 'General', true)
            ON CONFLICT (user_id) WHERE is_general DO NOTHING;
            SELECT id, deleted_at INTO gid, gdel FROM public.threads
             WHERE user_id = NEW.user_id AND is_general;
        END IF;
        IF gid IS NOT NULL AND gdel IS NULL THEN NEW.thread_id := gid; END IF;
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.messages_touch_thread() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    UPDATE public.threads
       SET last_active_at = greatest(last_active_at, coalesce(NEW.created_at, now()))
     WHERE id = NEW.thread_id;
    RETURN NULL;
END $$;

-- ── backfill ───────────────────────────────────────────────────────────────
INSERT INTO public.threads (user_id, title, is_general, last_active_at)
SELECT u.id, 'General', true,
       coalesce((SELECT max(m.created_at) FROM public.messages m WHERE m.user_id = u.id), now())
  FROM auth.users u
ON CONFLICT DO NOTHING;

UPDATE public.messages m SET thread_id = t.id
  FROM public.threads t
 WHERE t.user_id = m.user_id AND t.is_general AND m.thread_id IS NULL;

-- Triggers last, so the backfill does not run them row by row.
CREATE TRIGGER messages_assign_thread BEFORE INSERT ON public.messages
    FOR EACH ROW EXECUTE FUNCTION public.messages_assign_thread();
CREATE TRIGGER messages_touch_thread AFTER INSERT ON public.messages
    FOR EACH ROW WHEN (NEW.thread_id IS NOT NULL)
    EXECUTE FUNCTION public.messages_touch_thread();

-- The thread list updates live (PS-8). Guarded: the publication is Supabase's.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.threads;
    END IF;
END $$;

GRANT EXECUTE ON FUNCTION public.open_thread(text, uuid), public.reopen_thread(uuid, uuid),
    public.search_threads(text, int), public.next_thread_to_archive(),
    public.make_thread_room(uuid) TO authenticated;
