/* Pure date logic for the Schedule page. Kept out of the component so it can be
   tested without a browser, and so the week strip cannot disagree with the day
   it opens: both use `dayKey` on local dates.

   Every function takes the date it works on. Nothing here reads the clock. */

/** A local calendar day as `YYYY-MM-DD`.
 *
 * `Date#toISOString()` is UTC, so it reports the previous day for anyone east of
 * UTC in the evening — which put a day's events under the wrong day on the week
 * strip. Local parts have no such offset. */
export function dayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Monday of the week containing `d`, at local midnight. Sunday belongs to the
 * week that started six days earlier, not to the next one. */
export function getMonday(d: Date): Date {
  const date = new Date(d);
  date.setHours(0, 0, 0, 0);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  return new Date(date.setDate(diff));
}

/** The seven days of `d`'s week, Monday first, each at local midnight. */
export function getWeekDates(d: Date): Date[] {
  const monday = getMonday(d);
  const days: Date[] = [];
  for (let i = 0; i < 7; i++) {
    const next = new Date(monday);
    next.setDate(monday.getDate() + i);
    days.push(next);
  }
  return days;
}

/** The worker stores all-day events as midnight UTC. */
export function isAllDay(iso: string): boolean {
  const d = new Date(iso);
  return d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
}

/** How a task's due date should read next to a selected day: "Today", "Late ·
 * 27 Nov", or "27 Nov". Built from the DATE string, so no clock is involved and
 * a task due earlier in the same view is not mislabelled as today's. */
export function dueLabel(due: string | null, todayKey: string): string {
  if (!due) return "";
  const datePart = due.slice(0, 10);
  if (datePart === todayKey) return "Today";
  const [y, m, d] = datePart.split("-").map(Number);
  if (!y || !m || !d) return datePart;
  const short = new Date(y, m - 1, d).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
  });
  // ISO date strings sort lexicographically, which is cheaper than another Date.
  return datePart < todayKey ? `Late · ${short}` : short;
}
