-- Messages as production had them BEFORE threads: two users with history, and
-- rows with no user_id (126 of 169 in production). Applied before the threads
-- migration so the backfill is exercised against real-shaped data, not an empty table.
INSERT INTO auth.users (id) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001'),
  ('bbbbbbbb-0000-0000-0000-000000000002') ON CONFLICT DO NOTHING;
DELETE FROM public.messages;
INSERT INTO public.messages (role, content, user_id, created_at) VALUES
  ('user',      'plan my trip to Perth',          'aaaaaaaa-0000-0000-0000-000000000001', '2026-11-01 09:00+00'),
  ('assistant', 'Perth flights look good',        'aaaaaaaa-0000-0000-0000-000000000001', '2026-11-02 09:00+00'),
  ('user',      'remind me to buy milk',          'aaaaaaaa-0000-0000-0000-000000000001', '2026-11-03 09:00+00'),
  ('user',      'hello from user b',              'bbbbbbbb-0000-0000-0000-000000000002', '2026-11-04 09:00+00'),
  ('assistant', 'briefing with no owner row',     NULL,                                   '2026-11-05 09:00+00');
