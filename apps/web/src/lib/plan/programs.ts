import type { ProgramDto } from "$lib/api/types";
import type { SelectOption } from "$lib/ui/select/options";
import { weekTabDates, weekdayDayMonth } from "$lib/programEdit";

/**
 * A member's programs as the plan chat lists them: the header's Programs picker (every program,
 * live first, then drafts, then the archive) and the sidebar's archived rows under the open member.
 * Read from the one member read the page already makes (`api.client`), never one call per program.
 */

const ORDER: Record<ProgramDto["status"], number> = { active: 0, draft: 1, archived: 2 };
const GROUP: Record<ProgramDto["status"], string> = { active: "Live", draft: "Draft", archived: "Archived" };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Live, then drafts, then archived; newest first within each. */
export function sortPrograms(programs: readonly ProgramDto[]): ProgramDto[] {
  return [...programs].sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.createdAt.localeCompare(a.createdAt));
}

/** The week an archived block was under way in when it was archived (its calendar still spans today); null otherwise. */
export function stoppedWeek(p: ProgramDto, today: string): number | null {
  if (p.status !== "archived") return null;
  return weekTabDates(p, [], today)?.find((d) => d.stopped)?.week ?? null;
}

/** "Mon 3 Nov – Sun 14 Dec · 6 weeks", "no start date yet · 4 weeks", plus an archived block's stopped week. */
export function programLine(p: ProgramDto, today: string): string {
  const weeks = plural(p.weeks.length, "week");
  const dates = weekTabDates(p, [], today);
  const span = dates?.length ? `${weekdayDayMonth(dates[0].start)} – ${weekdayDayMonth(dates[dates.length - 1].end)}` : "no start date yet";
  const stopped = stoppedWeek(p, today);
  return [`v${p.version}`, span, weeks, stopped ? `stopped in W${stopped}` : null].filter(Boolean).join(" · ");
}

/** The Programs picker's options, grouped Live / Draft / Archived. */
export function programOptions(programs: readonly ProgramDto[], today: string): SelectOption<string>[] {
  return sortPrograms(programs).map((p) => ({ value: p.id, label: p.name, description: programLine(p, today), group: GROUP[p.status] }));
}

/** The sidebar's archived row under the member: "archived · 6 weeks · v2", and the week it stopped in. */
export function archivedLine(p: ProgramDto, today: string): string {
  const stopped = stoppedWeek(p, today);
  return ["archived", plural(p.weeks.length, "week"), `v${p.version}`, stopped ? `W${stopped} was under way` : null].filter(Boolean).join(" · ");
}
