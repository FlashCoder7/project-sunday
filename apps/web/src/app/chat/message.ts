// Message-action helpers (PS-59). Pure so the task title rule is testable.

export const TASK_TITLE_MAX = 120;

/**
 * A short, plain task title from a chat message: whitespace collapsed to one
 * line, cut at 120 characters with an ellipsis. An empty message still produces
 * a usable title rather than a NOT NULL failure on tasks.title.
 */
export function taskTitleFrom(content: string): string {
  const flat = content.replace(/\s+/g, " ").trim();
  if (!flat) return "Task from chat";
  if (flat.length <= TASK_TITLE_MAX) return flat;
  return flat.slice(0, TASK_TITLE_MAX - 1).trimEnd() + "…";
}
