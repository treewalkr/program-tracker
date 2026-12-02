import { cloneProgramWeeks, placeWeeks, type PlacementDaysInput } from "@pt/shared";
import type { ClientDto, ProgramExampleDto, ProgramPhasingDto, ProgramWeekDto } from "./api/types";

export interface ReuseProgramInput {
  clientId: string;
  name: string;
  description: null;
  weeks: ProgramWeekDto[];
  phasing: ProgramPhasingDto | null;
  createdFromProgramId: string;
}

/** Build the createProgram input that reuses an example for a client:
 *  fresh-cloned weeks (new ids, same catalog refs/roles/sets), the example's
 *  name and phasing, no description (it references the source client), and
 *  provenance pointing back at the example's program. */
export function toReuseInput(
  e: ProgramExampleDto,
  clientId: string,
  /** This member's days: the sessions are placed on them (the placement rules), not left on the example member's. */
  place?: { days: PlacementDaysInput; patternOf?: PatternOf },
): ReuseProgramInput {
  const weeks = cloneProgramWeeks(e.program.weeks);
  return {
    clientId,
    name: e.program.name,
    description: null,
    weeks: place ? placeWeeks(weeks, place.days, place.patternOf) : weeks,
    phasing: e.program.phasing ?? null,
    createdFromProgramId: e.programId,
  };
}

type PatternOf = (exerciseId: string) => string | null | undefined;

/**
 * Sessions land on a member's own days (the placement rules), not the example member's, with the
 * catalogue's movement patterns so upper and lower days are spaced. A member with no training days
 * set keeps the example's own days (placing on none would leave every session unscheduled).
 */
export function memberPlacement(
  c: Pick<ClientDto, "trainingDays" | "cardioDays" | "longRunDay"> | null,
  patternOf?: PatternOf,
): { days: PlacementDaysInput; patternOf?: PatternOf } | undefined {
  if (!c?.trainingDays?.length) return undefined;
  return { days: { trainingDays: c.trainingDays, cardioDays: c.cardioDays ?? null, longRunDay: c.longRunDay ?? null }, ...(patternOf ? { patternOf } : {}) };
}

/** An exercise's first movement pattern, from the catalogue the page has loaded. */
export const catalogPatternOf =
  (catalog: ReadonlyMap<string, { movementPatterns?: readonly string[] | null }>): PatternOf =>
  (id) =>
    catalog.get(id)?.movementPatterns?.[0] ?? null;

export interface ExampleFilter {
  query?: string;
  level?: ProgramExampleDto["level"] | "";
  /** Days a week; "" = any. */
  days?: number | "";
}

/** The example library filtered by text (name, goal, note), level and days a week. */
export function filterExamples<T extends Pick<ProgramExampleDto, "goal" | "level" | "daysPerWeek" | "note"> & { program: { name: string } }>(
  list: readonly T[],
  f: ExampleFilter,
): T[] {
  const q = f.query?.trim().toLowerCase() ?? "";
  return list.filter((e) => {
    if (f.level && e.level !== f.level) return false;
    if (f.days !== undefined && f.days !== "" && e.daysPerWeek !== f.days) return false;
    if (q && !`${e.program.name} ${e.goal} ${e.note ?? ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}
