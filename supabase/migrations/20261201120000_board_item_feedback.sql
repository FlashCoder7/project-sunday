-- Thumbs up/down on board items (PS-52). Plain preference rows: no model ever
-- ranks from them in this phase, and the worker never reads them as instructions.
-- One vote per user per item; changing or clearing a vote is allowed (it is a
-- preference, not a message or task, so the soft-delete rule does not apply).
-- Voting is only allowed on items in the voter's own boxes.

CREATE TABLE public.board_item_feedback (
    user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    item_id    uuid NOT NULL REFERENCES public.board_items(id) ON DELETE CASCADE,
    vote       smallint NOT NULL CHECK (vote IN (-1, 1)),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, item_id)
);

ALTER TABLE public.board_item_feedback ENABLE ROW LEVEL SECURITY;

CREATE POLICY board_feedback_read ON public.board_item_feedback
    FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY board_feedback_write ON public.board_item_feedback
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id
        AND EXISTS (SELECT 1 FROM public.board_items i
                      JOIN public.board_boxes b ON b.id = i.box_id
                     WHERE i.id = item_id AND b.user_id = auth.uid()));
CREATE POLICY board_feedback_change ON public.board_item_feedback
    FOR UPDATE TO authenticated
    USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY board_feedback_clear ON public.board_item_feedback
    FOR DELETE TO authenticated USING (auth.uid() = user_id);
