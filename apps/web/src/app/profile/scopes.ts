// Scope chip classes for brain directives (PS-75). Keys must match
// VALID_SCOPES in apps/worker/executors/brain_ops.py (scopes.test.ts checks it).
export const SCOPE_CHIP: Record<string, string> = {
  general: "chip-scope chip-scope-general",
  code: "chip-primary",
  calendar: "chip-scope chip-scope-calendar",
  email: "chip-warning",
  tasks: "chip-success",
  news: "chip-scope chip-scope-news",
  health: "chip-danger",
  travel: "chip-scope chip-scope-travel",
};

export function scopeChip(scope: string): string {
  return SCOPE_CHIP[scope] ?? SCOPE_CHIP.general;
}
