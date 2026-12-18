import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  EXPORT_TABLES,
  exportFileName,
  shapeExport,
  type ExportRows,
} from "@/lib/export-data";

export const dynamic = "force-dynamic";

const EXPORT_PAGE = 1000;

/**
 * GET /api/export — one JSON file of the signed-in user's own rows.
 *
 * Uses the user-session client only (anon key + request cookies), so RLS is
 * the read boundary. Never the service role. Soft-deleted rows stay in the
 * result and carry `soft_deleted` in the shaped file.
 */
export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const results = await Promise.all(
    EXPORT_TABLES.map(async ({ name, orderBy }) => {
      // PostgREST returns at most 1000 rows per request; page until a short page
      // so a long chat history is never silently cut off.
      const data: Record<string, unknown>[] = [];
      for (let from = 0; ; from += EXPORT_PAGE) {
        const { data: page, error } = await supabase
          .from(name)
          .select("*")
          .eq("user_id", user.id)
          .order(orderBy, { ascending: true })
          .range(from, from + EXPORT_PAGE - 1);
        if (error) return { table: name, data: null, error };
        data.push(...((page ?? []) as Record<string, unknown>[]));
        if (!page || page.length < EXPORT_PAGE) break;
      }
      return { table: name, data, error: null };
    }),
  );

  const rows: Partial<ExportRows> = {};
  for (const result of results) {
    if (result.error) {
      return NextResponse.json(
        { error: `Could not export ${result.table}: ${result.error.message}` },
        { status: 500 },
      );
    }
    rows[result.table] = (result.data ?? []) as Record<string, unknown>[];
  }

  const exportedAt = new Date().toISOString();
  const payload = shapeExport(user.id, rows, exportedAt);

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFileName(exportedAt)}"`,
      "Cache-Control": "no-store",
    },
  });
}
