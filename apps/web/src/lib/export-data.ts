// PS-54: shape one JSON export of the signed-in user's own rows. Pure so the
// table order, counts and soft-delete marking can be tested without Supabase.

// One registry per table: the route queries exactly these tables in this order
// column, and the shaper puts every one of them in the file.
export const EXPORT_TABLES = [
  { name: "messages", orderBy: "created_at" },
  { name: "tasks", orderBy: "created_at" },
  { name: "notifications", orderBy: "created_at" },
  { name: "brain_directives", orderBy: "created_at" },
  { name: "user_profile", orderBy: "updated_at" },
  { name: "board_item_feedback", orderBy: "created_at" },
] as const;

export type ExportTable = (typeof EXPORT_TABLES)[number]["name"];
export type ExportRow = Record<string, unknown>;
export type ExportRows = Record<ExportTable, ExportRow[]>;

export type ExportFile = {
  format: "sunday-export";
  version: 1;
  exported_at: string;
  user_id: string;
  tables: ExportRows;
  counts: Record<ExportTable, number>;
};

/**
 * Soft delete is a flag on the row, not a missing row. The export keeps those
 * rows and says which ones they are. `brain_directives.active = false` is a
 * retired (soft-deleted) rule; messages use `is_deleted`; tasks use
 * `is_archived`.
 */
export function isSoftDeleted(table: ExportTable, row: ExportRow): boolean {
  switch (table) {
    case "messages":
      return row.is_deleted === true;
    case "tasks":
      return row.is_archived === true;
    case "brain_directives":
      return row.active === false;
    default:
      return false;
  }
}

/** Put every table in the export, mark soft-deleted rows, and leave the input untouched. */
export function shapeExport(
  userId: string,
  rows: Partial<ExportRows>,
  exportedAt: string = new Date().toISOString(),
): ExportFile {
  const tables = {} as ExportRows;
  const counts = {} as Record<ExportTable, number>;

  for (const { name: table } of EXPORT_TABLES) {
    const source = rows[table];
    const list = Array.isArray(source) ? source : [];
    tables[table] = list.map((row) => ({
      ...row,
      soft_deleted: isSoftDeleted(table, row),
    }));
    counts[table] = tables[table].length;
  }

  return {
    format: "sunday-export",
    version: 1,
    exported_at: exportedAt,
    user_id: userId,
    tables,
    counts,
  };
}

/** `sunday-export-YYYY-MM-DD.json` from an ISO timestamp. */
export function exportFileName(exportedAt: string): string {
  const date = new Date(exportedAt);
  const day = Number.isNaN(date.getTime()) ? "unknown-date" : date.toISOString().slice(0, 10);
  return `sunday-export-${day}.json`;
}
