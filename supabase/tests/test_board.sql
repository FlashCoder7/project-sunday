-- Board: seeded boxes, the dedupe key, untrusted-text guards, cascades and RLS.
-- Runs after the threads suite, so auth.users already holds several users.

CREATE OR REPLACE FUNCTION assert(label text, cond boolean) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF cond THEN RAISE NOTICE '  ok  %', label;
    ELSE RAISE EXCEPTION 'FAIL: %', label;
    END IF;
END;
$$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION err_of(stmt text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE stmt; RETURN ''; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;

-- ── seeded boxes ───────────────────────────────────────────────────────────
SELECT assert('every existing user got the 10 boxes',
  (SELECT count(*) FROM auth.users) > 0
  AND NOT EXISTS (SELECT 1 FROM auth.users u
                   WHERE (SELECT count(*) FROM board_boxes b WHERE b.user_id = u.id) <> 10));
SELECT assert('policy boxes follow the owner''s country order',
  (SELECT string_agg(slug, ',' ORDER BY sort_order) FROM board_boxes
    WHERE user_id = 'aaaaaaaa-0000-0000-0000-000000000001' AND kind = 'policy')
  = 'policy-om,policy-us,policy-in,policy-au,policy-ae,policy-sg');
SELECT assert('tile order is fixed by sort_order and starts with FX',
  (SELECT slug FROM board_boxes WHERE user_id = 'aaaaaaaa-0000-0000-0000-000000000001'
    ORDER BY sort_order LIMIT 1) = 'fx');
SELECT assert('re-running the seed does not duplicate boxes',
  (SELECT count(*) FROM board_boxes WHERE user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 10);
SELECT assert('an unknown kind is rejected',
  err_of('UPDATE board_boxes SET kind = ''crypto'' WHERE slug = ''fx''') <> '');
SELECT assert('a duplicate slug for one user is rejected',
  err_of('INSERT INTO board_boxes (user_id, slug, title, kind, sort_order) VALUES (''aaaaaaaa-0000-0000-0000-000000000001'', ''fx'', ''x'', ''fx'', 1)') <> '');

-- ── items: the dedupe key a fetcher upserts on ─────────────────────────────
SELECT set_config('t.fx', (SELECT id::text FROM board_boxes
   WHERE user_id = 'aaaaaaaa-0000-0000-0000-000000000001' AND slug = 'fx'), false);
SELECT set_config('t.in', (SELECT id::text FROM board_boxes
   WHERE user_id = 'aaaaaaaa-0000-0000-0000-000000000001' AND slug = 'policy-in'), false);

INSERT INTO board_items (box_id, source, external_id, title, url)
VALUES (current_setting('t.in')::uuid, 'et-policy', 'story-1', 'Old title', 'https://example.com/1');
INSERT INTO board_items (box_id, source, external_id, title, url)
VALUES (current_setting('t.in')::uuid, 'et-policy', 'story-1', 'New title', 'https://example.com/1')
ON CONFLICT (box_id, source, external_id) DO UPDATE SET title = EXCLUDED.title, fetched_at = now();
SELECT assert('the client-shaped upsert updates in place rather than duplicating',
  (SELECT count(*) FROM board_items WHERE external_id = 'story-1') = 1
  AND (SELECT title FROM board_items WHERE external_id = 'story-1') = 'New title');
INSERT INTO board_items (box_id, source, external_id, title)
VALUES (current_setting('t.in')::uuid, 'bs-economy', 'story-1', 'Same id, other source');
SELECT assert('the same external id from another source is its own row',
  (SELECT count(*) FROM board_items WHERE external_id = 'story-1') = 2);

-- ── untrusted text guards ──────────────────────────────────────────────────
SELECT assert('a non-https url is rejected (no javascript:, http: or data: links)',
  err_of('INSERT INTO board_items (box_id, source, external_id, title, url) VALUES (current_setting(''t.in'')::uuid, ''s'', ''js'', ''t'', ''javascript:alert(1)'')') <> ''
  AND err_of('INSERT INTO board_items (box_id, source, external_id, title, url) VALUES (current_setting(''t.in'')::uuid, ''s'', ''h'', ''t'', ''http://example.com'')') <> '');
SELECT assert('a missing url is allowed',
  err_of('INSERT INTO board_items (box_id, source, external_id, title) VALUES (current_setting(''t.in'')::uuid, ''s'', ''nourl'', ''t'')') = '');
SELECT assert('an oversize title is rejected',
  err_of('INSERT INTO board_items (box_id, source, external_id, title) VALUES (current_setting(''t.in'')::uuid, ''s'', ''big'', repeat(''x'', 301))') <> '');
SELECT assert('an oversize payload is rejected',
  err_of('INSERT INTO board_items (box_id, source, external_id, title, payload) VALUES (current_setting(''t.in'')::uuid, ''s'', ''pl'', ''t'', jsonb_build_object(''a'', repeat(''x'', 20000)))') <> '');
SELECT assert('an oversize summary is rejected',
  err_of('INSERT INTO board_summaries (box_id, summary) VALUES (current_setting(''t.in'')::uuid, repeat(''x'', 4001))') <> '');

-- ── summaries: one per box ─────────────────────────────────────────────────
INSERT INTO board_summaries (box_id, summary, items_hash, generated_at, model)
VALUES (current_setting('t.in')::uuid, 'Policy digest', 'h1', now(), 'test');
SELECT assert('a second summary for the same box is rejected',
  err_of('INSERT INTO board_summaries (box_id) VALUES (current_setting(''t.in'')::uuid)') <> '');

-- ── RLS: read-only to the web, and only your own ───────────────────────────
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
SET ROLE authenticated;
SET request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
SELECT assert('the owner can read their boxes, items and summary',
  (SELECT count(*) FROM board_boxes) = 10
  AND (SELECT count(*) FROM board_items) >= 3
  AND (SELECT count(*) FROM board_summaries) = 1);
SELECT assert('the web cannot insert an item (no write policy)',
  err_of('INSERT INTO board_items (box_id, source, external_id, title) VALUES (current_setting(''t.in'')::uuid, ''web'', ''x'', ''t'')') <> '');
UPDATE board_items SET title = 'edited by web' WHERE external_id = 'story-1';
DELETE FROM board_items WHERE external_id = 'story-1';
UPDATE board_summaries SET summary = 'edited by web';
UPDATE board_boxes SET sort_order = 999;
SELECT assert('the web cannot edit or delete items, summaries or boxes',
  (SELECT count(*) FROM board_items WHERE external_id = 'story-1') = 2
  AND (SELECT count(*) FROM board_items WHERE title = 'edited by web') = 0
  AND (SELECT summary FROM board_summaries) = 'Policy digest'
  AND (SELECT max(sort_order) FROM board_boxes) = 100);

SET request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
SELECT assert('another user sees none of the owner''s items or summary',
  (SELECT count(*) FROM board_items WHERE box_id = current_setting('t.in')::uuid) = 0
  AND (SELECT count(*) FROM board_summaries WHERE box_id = current_setting('t.in')::uuid) = 0
  AND (SELECT count(*) FROM board_boxes WHERE user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0);
RESET ROLE;

-- ── cascade: removing a box removes its items and summary ──────────────────
DELETE FROM board_boxes WHERE id = current_setting('t.in')::uuid;
SELECT assert('deleting a box takes its items and summary with it',
  (SELECT count(*) FROM board_items WHERE box_id = current_setting('t.in')::uuid) = 0
  AND (SELECT count(*) FROM board_summaries WHERE box_id = current_setting('t.in')::uuid) = 0);
-- Production's messages.user_id cascades; the stub has no such FK, so mirror it.
DELETE FROM messages WHERE user_id = 'cccccccc-0000-0000-0000-000000000003';
DELETE FROM auth.users WHERE id = 'cccccccc-0000-0000-0000-000000000003';
SELECT assert('deleting a user takes their boxes',
  (SELECT count(*) FROM board_boxes WHERE user_id = 'cccccccc-0000-0000-0000-000000000003') = 0);

-- ── thumbs up/down (PS-52) ─────────────────────────────────────────────────
INSERT INTO board_items (box_id, source, external_id, title)
VALUES (current_setting('t.fx')::uuid, 'fb', 'fb-1', 'Feedback target');
SELECT set_config('t.item', (SELECT id::text FROM board_items WHERE external_id = 'fb-1'), false);
SET ROLE authenticated;
SET request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
INSERT INTO board_item_feedback (user_id, item_id, vote)
VALUES ('aaaaaaaa-0000-0000-0000-000000000001', current_setting('t.item')::uuid, 1);
UPDATE board_item_feedback SET vote = -1;
SELECT assert('a user can vote and change the vote',
  (SELECT vote FROM board_item_feedback) = -1);
SELECT assert('vote must be -1 or 1',
  err_of('UPDATE board_item_feedback SET vote = 5') <> '');
SELECT assert('a user cannot vote as someone else',
  err_of('INSERT INTO board_item_feedback (user_id, item_id, vote) VALUES (''bbbbbbbb-0000-0000-0000-000000000002'', ''' || current_setting('t.item') || ''', 1)') <> '');
SET request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
SELECT assert('another user sees no votes and cannot vote on items in boxes that are not theirs',
  (SELECT count(*) FROM board_item_feedback) = 0
  AND err_of('INSERT INTO board_item_feedback (user_id, item_id, vote) VALUES (''bbbbbbbb-0000-0000-0000-000000000002'', ''' || current_setting('t.item') || ''', 1)') <> '');
SET request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
DELETE FROM board_item_feedback;
SELECT assert('a user can clear their vote', (SELECT count(*) FROM board_item_feedback) = 0);
RESET ROLE;
