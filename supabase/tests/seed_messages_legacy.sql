-- The stub `messages` has only an id. The threads migration reads these
-- columns, so give the stub the shape production has (20260429183724 and the
-- migrations after it), with defaults so older suites that insert just an id
-- keep working. Test-only; applied before the threads migration.
ALTER TABLE public.messages
    ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user',
    ADD COLUMN IF NOT EXISTS content text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS user_id uuid,
    ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
