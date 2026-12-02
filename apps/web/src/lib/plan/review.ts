import type { ProgramDto } from "$lib/api/types";
import { weekTabDates, weekdayDayMonth } from "$lib/programEdit";

/**
 * The review card's "Plans to start" lines: what Approve does to the member's programs. Approve
 * makes a block live at once (the live program moves to the archive then), with Week 1 on the
 * planned date. Pure, so the wording is tested.
 */

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY_MS;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** The hint under "Plans to start" on a block draft; null with no date. */
export function goLiveHint(startsOn: string, liveName: string | null): string | null {
  if (!startsOn) return null;
  return `Approve makes it live ${weekdayDayMonth(startsOn)}${liveName ? `; “${liveName}” moves to the archive then` : ""}. Save as draft keeps it with no date.`;
}

/** Days the live block still runs, today included; 0 once its last day is today or over, or with no calendar. */
export function liveDaysLeft(live: ProgramDto | null, today: string): number {
  if (!live || live.status !== "active") return 0;
  const end = weekTabDates(live, [], today)?.at(-1)?.end;
  return end && end > today ? dayNumber(end) - dayNumber(today) + 1 : 0;
}

/**
 * Approving cuts the live block short: the warning, or null when it has no days left. With Week 1
 * still ahead the member has a gap with nothing to log. Save as draft approves without going live.
 */
export function cutShortWarning(liveName: string | null, daysLeft: number, startsOn: string, today: string, member: string): string | null {
  if (!liveName || daysLeft <= 0) return null;
  const gap = startsOn && startsOn > today ? `, and ${member} has no sessions until ${weekdayDayMonth(startsOn)}` : "";
  return `“${liveName}” still has ${plural(daysLeft, "day")} left. Approving ends it now${gap}. To approve without going live, use Save as draft.`;
}

/** "Plans to start" in the past (the brief pre-fills it, so it can be stale): the warning, else null. */
export function pastStartWarning(startsOn: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || startsOn >= today) return null;
  return `${weekdayDayMonth(startsOn)} has passed: Week 1 would have started already. Pick today or later.`;
}
