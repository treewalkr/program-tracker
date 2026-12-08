import { refusedPermission, type PortalPermissionSet } from "@pt/shared";

/**
 * What the week page shows under the trainer's per-client permissions. The API
 * enforces them (403, or no next week in the DTO); the page only hides.
 */

export type WeekTab = "this" | "next" | "progress";

/** The page's tabs: next week only when planned and shared, Progress only with `history`. */
export const weekTabs = (hasNext: boolean, p: PortalPermissionSet): WeekTab[] => [
  "this",
  ...(hasNext && p.nextWeek ? (["next"] as const) : []),
  ...(p.history ? (["progress"] as const) : []),
];

/** The tab to show: the one picked, or this week when that tab is hidden. */
export const shownTab = (picked: WeekTab, tabs: readonly WeekTab[]): WeekTab => (tabs.includes(picked) ? picked : "this");

/** Where a session's "Log it" goes, or null (read-only) when logging is off or the week isn't loggable. */
export const logHrefOf = (sessionId: string, loggable: boolean, p: PortalPermissionSet): string | null =>
  p.log && loggable ? `/me/log/${sessionId}` : null;

/**
 * The portal line for a call the trainer's permissions refused (a 403 after a
 * switch was turned off while the page was open), or null for any other
 * failure — so a refusal never reads as "check your connection".
 */
export function refusalKey(err: unknown): "week.logOff" | "progress.off" | null {
  const perm = refusedPermission(err);
  return perm === "log" ? "week.logOff" : perm === "history" ? "progress.off" : null;
}
