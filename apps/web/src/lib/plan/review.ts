import { weekdayDayMonth } from "$lib/programEdit";

/**
 * The review card's "Plans to start" lines: what Approve does to the member's programs. Pure, so
 * the wording is tested.
 */

/** The hint under "Plans to start" on a block draft; null with no date. */
export function goLiveHint(startsOn: string, liveName: string | null): string | null {
  if (!startsOn) return null;
  return `Approve makes it live ${weekdayDayMonth(startsOn)}${liveName ? `; “${liveName}” moves to the archive then` : ""}. Save as draft keeps it with no date.`;
}
