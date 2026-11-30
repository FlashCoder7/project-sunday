-- Threads: backfill, the hard cap of 3, LRU archiving with confirmation,
-- pinning, soft delete, search and RLS.

CREATE OR REPLACE FUNCTION assert(label text, cond boolean) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF cond THEN RAISE NOTICE '  ok  %', label;
    ELSE RAISE EXCEPTION 'FAIL: %', label;
    END IF;
END;
$$;

-- Real Supabase reads the caller from the JWT claim; the stub returned NULL.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

-- Run a statement expecting an error; returns its message ('' if none).
CREATE OR REPLACE FUNCTION err_of(stmt text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE stmt; RETURN ''; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;

-- ── backfill (seeded before the migration ran) ─────────────────────────────
SELECT assert('each seeded user got exactly one General thread',
  (SELECT count(*) FROM threads WHERE is_general AND user_id IN
    ('aaaaaaaa-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000002')) = 2);
SELECT assert('users with no messages got one too (every auth user)',
  (SELECT count(*) FROM threads WHERE is_general) = (SELECT count(*) FROM auth.users));
SELECT assert('user A messages moved into A''s General',
  (SELECT count(*) FROM messages m JOIN threads t ON t.id = m.thread_id
    WHERE t.user_id = 'aaaaaaaa-0000-0000-0000-000000000001' AND t.is_general) = 3);
SELECT assert('user B messages stay with B',
  (SELECT count(*) FROM messages m JOIN threads t ON t.id = m.thread_id
    WHERE t.user_id = 'bbbbbbbb-0000-0000-0000-000000000002') = 1);
SELECT assert('a message with no user keeps thread_id NULL (nothing lost)',
  (SELECT count(*) FROM messages WHERE user_id IS NULL AND thread_id IS NULL) = 1);
SELECT assert('no message was deleted', (SELECT count(*) FROM messages) = 5);
SELECT assert('General last_active_at is its newest message',
  (SELECT last_active_at FROM threads WHERE user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
   = '2026-11-03 09:00+00');

-- ── pre-PS-7 inserts keep working: thread_id is filled in ──────────────────
INSERT INTO messages (role, content, user_id)
VALUES ('user', 'sent by the old worker', 'aaaaaaaa-0000-0000-0000-000000000001');
SELECT assert('an insert with no thread_id lands in General',
  (SELECT t.is_general FROM messages m JOIN threads t ON t.id = m.thread_id
    WHERE m.content = 'sent by the old worker'));
SELECT assert('an insert bumps the thread''s last_active_at',
  (SELECT last_active_at > '2026-11-03' FROM threads
    WHERE user_id = 'aaaaaaaa-0000-0000-0000-000000000001'));

-- A brand-new user gets a General on their first message.
INSERT INTO auth.users (id) VALUES ('cccccccc-0000-0000-0000-000000000003');
INSERT INTO messages (role, content, user_id)
VALUES ('user', 'first ever message', 'cccccccc-0000-0000-0000-000000000003');
SELECT assert('first message creates General for a new user',
  (SELECT count(*) FROM threads WHERE user_id = 'cccccccc-0000-0000-0000-000000000003' AND is_general) = 1);

-- ── the cap and LRU (as user A, through the RPCs) ──────────────────────────
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

SET ROLE authenticated;
SET request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

SELECT open_thread('Trip to Perth');
SELECT open_thread('Tasks tidy-up');   -- General + 2 = 3 active
SELECT assert('three active threads', (SELECT count(*) FROM threads WHERE status='active') = 3);

SELECT assert('a 4th without confirmation is refused with the LRU id',
  err_of('SELECT open_thread(''Fourth'')') = 'archive_confirmation_required');
SELECT assert('still three active after the refusal',
  (SELECT count(*) FROM threads WHERE status='active') = 3);

SELECT assert('the LRU is General (oldest activity)',
  (SELECT is_general FROM threads WHERE id = next_thread_to_archive()));
SELECT assert('a wrong confirmation id is refused',
  err_of('SELECT open_thread(''Fourth'', ''' || gen_random_uuid() || ''')') = 'archive_confirmation_required');

SELECT open_thread('Fourth', next_thread_to_archive());
SELECT assert('confirming the LRU archives it and opens the new one',
  (SELECT count(*) FROM threads WHERE status='active') = 3
  AND (SELECT status FROM threads WHERE is_general) = 'archived');

-- Direct inserts and un-archives cannot exceed the cap either.
SELECT assert('a direct 4th active INSERT is blocked by the trigger',
  err_of('INSERT INTO threads (user_id, title) VALUES (auth.uid(), ''sneaky'')') = 'thread_cap_exceeded');
SELECT assert('a direct un-archive past the cap is blocked',
  err_of('UPDATE threads SET status=''active'' WHERE is_general') = 'thread_cap_exceeded');

-- Pinned threads are never the LRU.
UPDATE threads SET pinned = true WHERE title = 'Trip to Perth';
SELECT assert('pinned thread is skipped as LRU',
  (SELECT title FROM threads WHERE id = next_thread_to_archive()) <> 'Trip to Perth');
UPDATE threads SET pinned = true WHERE status = 'active';
SELECT assert('all pinned: opening a new thread errors clearly',
  err_of('SELECT open_thread(''Nope'')') = 'all_threads_pinned');
UPDATE threads SET pinned = false WHERE status = 'active';

-- Reopen archived General (needs the same confirmation).
SELECT assert('reopen without confirmation is refused',
  err_of('SELECT reopen_thread((SELECT id FROM threads WHERE is_general))') = 'archive_confirmation_required');
SELECT reopen_thread((SELECT id FROM threads WHERE is_general), next_thread_to_archive());
SELECT assert('reopened General is active, cap still 3',
  (SELECT status FROM threads WHERE is_general) = 'active'
  AND (SELECT count(*) FROM threads WHERE status='active') = 3);

-- Soft delete frees a slot and hides the thread.
UPDATE threads SET deleted_at = now() WHERE title = 'Fourth';
SELECT assert('soft-deleted thread no longer counts toward the cap',
  (SELECT count(*) FROM threads WHERE status='active' AND deleted_at IS NULL) = 2);
SELECT open_thread('Fits now');
SELECT assert('opening works without confirmation when under the cap',
  (SELECT count(*) FROM threads WHERE status='active' AND deleted_at IS NULL) = 3);
SELECT assert('soft-deleted rows are kept, not removed',
  (SELECT count(*) FROM threads WHERE deleted_at IS NOT NULL) = 1);

-- ── search ─────────────────────────────────────────────────────────────────
SELECT assert('search finds a phrase in a message',
  (SELECT count(*) FROM search_threads('Perth flights')) >= 1);
SELECT assert('search finds a thread by title',
  (SELECT count(*) FROM search_threads('tidy')) = 1);
SELECT assert('search with an empty query returns nothing',
  (SELECT count(*) FROM search_threads('')) = 0);
SELECT assert('search never returns soft-deleted threads',
  (SELECT count(*) FROM search_threads('Fourth')) = 0);

SELECT set_config('t.a_id', (SELECT id::text FROM threads WHERE title = 'Trip to Perth'), false);

-- ── RLS: user B sees none of A's threads or search hits ─────────────────────
SET request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
SELECT assert('B sees only B''s thread rows',
  (SELECT count(*) FROM threads) = 1 AND (SELECT user_id FROM threads) = 'bbbbbbbb-0000-0000-0000-000000000002');
SELECT assert('B''s search cannot reach A''s messages',
  (SELECT count(*) FROM search_threads('Perth')) = 0);
SELECT assert('B cannot see or reopen A''s real thread',
  (SELECT count(*) FROM threads WHERE title = 'Trip to Perth') = 0
  AND err_of('SELECT reopen_thread(current_setting(''t.a_id'')::uuid)') = 'thread_not_found');
UPDATE threads SET title = 'hijacked' WHERE id = current_setting('t.a_id')::uuid;
RESET ROLE;
SELECT assert('B cannot change A''s thread (title unchanged)',
  (SELECT title FROM threads WHERE id = current_setting('t.a_id')::uuid) = 'Trip to Perth');
SET ROLE authenticated;
SELECT assert('B cannot insert a thread for A',
  err_of('INSERT INTO threads (user_id, title) VALUES (''aaaaaaaa-0000-0000-0000-000000000001'', ''x'')') <> '');
RESET ROLE;
SELECT assert('threads suite finished', true);
