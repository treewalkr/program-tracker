import { blockAnchorDate, blockWeekOfLog, isSkippedCardio, logWeekIndex, type SignalLog, type SignalProgram } from "@pt/shared";

/**
 * Block weeks (1-indexed) of `program` that have at least one session done (a cardio noted "not done" isn't) —
 * the same week each log counts for in the week summary (`blockWeekOfLog`: a make-up
 * counts for its session's week). Log dates arrive as `YYYY-MM-DD` or as full
 * ISO timestamps (Eden revives date strings), so compare calendar days only;
 * unparseable dates are skipped rather than becoming NaN keys.
 */
export function loggedBlockWeeks(program: SignalProgram, logs: SignalLog[]): number[] {
  const anchorDay = blockAnchorDate(program, logs).slice(0, 10);
  const index = logWeekIndex(program, logs);
  const weeks = new Set<number>();
  for (const l of logs) {
    if (l.programId !== program.id || isSkippedCardio(l.cardio) || l.date.slice(0, 10) < anchorDay) continue;
    const week = blockWeekOfLog(program, logs, l, index);
    if (Number.isFinite(week)) weeks.add(week);
  }
  return [...weeks].sort((a, b) => a - b);
}

/** A drafted message open in the editor, with the trainer's edits. */
export interface OpenDraft<M> {
  msg: M;
  text: string;
}

/**
 * Switch the message editor from week `from` to `to`. A draft still awaiting
 * approval is set aside under its week (it cost an AI call and isn't in
 * history yet) and `to`'s own parked draft, if any, comes back.
 */
export function switchDraftWeek<M extends { status: string }>(
  parked: Record<number, OpenDraft<M>>,
  from: number | null,
  open: OpenDraft<M> | null,
  to: number
): { parked: Record<number, OpenDraft<M>>; open: OpenDraft<M> | null } {
  const { [to]: back, ...rest } = parked;
  const keep = open?.msg.status === "validated" && from != null;
  return { parked: keep ? { ...rest, [from]: open } : rest, open: back ?? null };
}
