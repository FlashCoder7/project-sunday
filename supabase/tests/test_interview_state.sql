-- Interview progress: one row per user, read-only to the web, bounded.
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

INSERT INTO auth.users (id) VALUES ('dddddddd-0000-0000-0000-000000000004') ON CONFLICT DO NOTHING;
INSERT INTO interview_state (user_id) VALUES ('aaaaaaaa-0000-0000-0000-000000000001');
INSERT INTO interview_state (user_id, status, group_idx, q_idx, answers)
VALUES ('bbbbbbbb-0000-0000-0000-000000000002', 'paused', 2, 1, '{"role": "designer"}');

SELECT assert('a new row starts active at the first question',
  (SELECT status = 'active' AND group_idx = 0 AND q_idx = 0 AND answers = '{}'::jsonb
     FROM interview_state WHERE user_id = 'aaaaaaaa-0000-0000-0000-000000000001'));
SELECT assert('there is one row per user',
  err_of('INSERT INTO interview_state (user_id) VALUES (''aaaaaaaa-0000-0000-0000-000000000001'')') <> '');
SELECT assert('an unknown status is rejected',
  err_of('UPDATE interview_state SET status = ''finished''') <> '');
SELECT assert('a negative position is rejected',
  err_of('UPDATE interview_state SET group_idx = -1') <> '');
SELECT assert('an oversize answers blob is rejected',
  err_of('UPDATE interview_state SET answers = jsonb_build_object(''a'', repeat(''x'', 40000))') <> '');

GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
SET ROLE authenticated;
SET request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
SELECT assert('a user reads only their own progress',
  (SELECT count(*) FROM interview_state) = 1 AND (SELECT status FROM interview_state) = 'paused');
UPDATE interview_state SET status = 'done', answers = '{"hacked": true}';
DELETE FROM interview_state;
SELECT set_config('t.insert_err', err_of('INSERT INTO interview_state (user_id) VALUES (''dddddddd-0000-0000-0000-000000000004'')'), false);
RESET ROLE;
SELECT assert('the web cannot update, delete or insert progress (no write policy)',
  (SELECT status FROM interview_state WHERE user_id = 'bbbbbbbb-0000-0000-0000-000000000002') = 'paused'
  AND (SELECT answers FROM interview_state WHERE user_id = 'bbbbbbbb-0000-0000-0000-000000000002') = '{"role": "designer"}'
  AND current_setting('t.insert_err') <> ''
  AND (SELECT count(*) FROM interview_state WHERE user_id = 'dddddddd-0000-0000-0000-000000000004') = 0);

DELETE FROM messages WHERE user_id = 'dddddddd-0000-0000-0000-000000000004';
INSERT INTO interview_state (user_id) VALUES ('dddddddd-0000-0000-0000-000000000004');
DELETE FROM auth.users WHERE id = 'dddddddd-0000-0000-0000-000000000004';
SELECT assert('deleting a user removes their progress',
  (SELECT count(*) FROM interview_state WHERE user_id = 'dddddddd-0000-0000-0000-000000000004') = 0);
