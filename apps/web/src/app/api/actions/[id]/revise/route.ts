import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";
import { applyPatch } from "@/lib/approval-edit";

/** Correct a pending approval, then ask again. Body: { patch: { field: "new text" } }.
 *  The row stays 'awaiting_approval'; nothing runs until the owner approves it. */
export async function POST(
  request: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const { id } = await ctx.params;

  const supabase = await createClient();
  const { data: { user }, error: authErr } = await supabase.auth.getUser();
  if (authErr || !user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: { patch?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "bad request" }, { status: 400 }); }

  // Service role bypasses RLS: the ownership and status predicates are the boundary.
  const admin = createServiceRoleClient();
  const { data: row } = await admin
    .from("action_queue")
    .select("id, action_type, payload, original_payload")
    .eq("id", id).eq("user_id", user.id).eq("status", "awaiting_approval")
    .single();
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const r = applyPatch(row.action_type, (row.payload ?? {}) as Record<string, unknown>, body.patch);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });

  // The status predicate again: an approval that landed in between wins.
  const { data, error } = await admin
    .from("action_queue")
    .update({
      payload: r.payload,
      original_payload: row.original_payload ?? row.payload,
      revised_at: new Date().toISOString(),
    })
    .eq("id", id).eq("user_id", user.id).eq("status", "awaiting_approval")
    .select().single();
  if (error || !data) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ ok: true, action: data, changed: r.changed });
}
