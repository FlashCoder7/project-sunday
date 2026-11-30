-- The board (PS-15). Design: docs/design/board.md.
--
-- The worker fetches on a schedule, with no model, and writes board_items; one
-- batched summary per cycle is written to board_summaries. The web app only
-- READS these tables (Realtime). Everything in board_items is untrusted text
-- from the internet: it is data to be displayed, never instructions. That is
-- enforced three ways here: the web roles have no write policy at all, urls
-- must be https, and text columns are length-capped. The worker-side half (no
-- board code touching the brain, profile, messages or action_queue) is
-- apps/worker/tests/test_board_isolation.py.
--
-- Boxes are seeded for the users that exist today. Members added in the team
-- phase get their own rows then (PS-26); project_id is a plain nullable uuid
-- until that phase adds the FK.

CREATE TABLE public.board_boxes (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    project_id          uuid,
    slug                text NOT NULL CHECK (slug ~ '^[a-z0-9-]{1,40}$'),
    title               text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
    kind                text NOT NULL
                        CHECK (kind IN ('fx', 'policy', 'watchlist', 'tech', 'space')),
    sort_order          integer NOT NULL,       -- tile position; never recency
    enabled             boolean NOT NULL DEFAULT true,
    config              jsonb NOT NULL DEFAULT '{}'::jsonb,
    stale_after_minutes integer NOT NULL DEFAULT 1560 CHECK (stale_after_minutes > 0),
    last_fetched_at     timestamptz,            -- freshness label
    last_error          text CHECK (char_length(last_error) <= 500),
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, slug)
);

CREATE TABLE public.board_items (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    box_id       uuid NOT NULL REFERENCES public.board_boxes(id) ON DELETE CASCADE,
    source       text NOT NULL CHECK (char_length(source) BETWEEN 1 AND 80),
    external_id  text NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 500),
    title        text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
    url          text CHECK (url IS NULL OR (url ~* '^https://' AND char_length(url) <= 1000)),
    published_at timestamptz,
    fetched_at   timestamptz NOT NULL DEFAULT now(),
    payload      jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_column_size(payload) <= 16384),
    -- The dedupe key every fetcher upserts on: a plain-column constraint, since
    -- an expression index cannot be an ON CONFLICT target (ROADMAP known issue 5).
    UNIQUE (box_id, source, external_id)
);
CREATE INDEX board_items_box_recent_idx
    ON public.board_items (box_id, published_at DESC NULLS LAST, fetched_at DESC);

CREATE TABLE public.board_summaries (
    box_id       uuid PRIMARY KEY REFERENCES public.board_boxes(id) ON DELETE CASCADE,
    summary      text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 4000),
    items_hash   text,                           -- unchanged hash = skip the model call
    generated_at timestamptz,
    model        text
);

-- Read-only to the web: no INSERT/UPDATE/DELETE policy exists for any of these.
-- The worker writes with the service role, which bypasses RLS by design.
ALTER TABLE public.board_boxes     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.board_items     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.board_summaries ENABLE ROW LEVEL SECURITY;

CREATE POLICY board_boxes_read ON public.board_boxes
    FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY board_items_read ON public.board_items
    FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.board_boxes b
                    WHERE b.id = board_items.box_id AND b.user_id = auth.uid()));
CREATE POLICY board_summaries_read ON public.board_summaries
    FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.board_boxes b
                    WHERE b.id = board_summaries.box_id AND b.user_id = auth.uid()));

-- Owner's list (30/11). Countries in his order: Oman, USA, India, Australia, UAE, Singapore.
INSERT INTO public.board_boxes (user_id, slug, title, kind, sort_order, stale_after_minutes)
SELECT u.id, v.slug, v.title, v.kind, v.sort_order, v.stale
  FROM auth.users u
 CROSS JOIN (VALUES
    ('fx',           'Currency rates',          'fx',        10, 1560),
    ('watchlist',    'Watchlist',               'watchlist', 20,   60),
    ('policy-om',    'Oman: new policies',      'policy',    30, 1560),
    ('policy-us',    'USA: new policies',       'policy',    40, 1560),
    ('policy-in',    'India: new policies',     'policy',    50, 1560),
    ('policy-au',    'Australia: new policies', 'policy',    60, 1560),
    ('policy-ae',    'UAE: new policies',       'policy',    70, 1560),
    ('policy-sg',    'Singapore: new policies', 'policy',    80, 1560),
    ('tech',         'Tech',                    'tech',      90, 1560),
    ('space',        'Space and science',       'space',    100, 1560)
 ) AS v(slug, title, kind, sort_order, stale)
ON CONFLICT (user_id, slug) DO NOTHING;

-- The board updates live (PS-23). Guarded: the publication is Supabase's.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        ALTER PUBLICATION supabase_realtime
            ADD TABLE public.board_boxes, public.board_items, public.board_summaries;
    END IF;
END $$;
