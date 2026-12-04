import { asc, eq, inArray, isNull, or } from "drizzle-orm";
import { db, exercises, roleLabels, type RoleLabelRow } from "@pt/db";
import { mergeRoleLabels, primaryPattern, type Equipment, type MovementPattern, type MuscleGroup, type RoleLabel } from "@pt/shared";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The trainer's rows plus the global ones (none yet) — globals first, so a personal row wins. */
export async function roleLabelRows(trainerId: string, q: typeof db | Tx = db): Promise<RoleLabelRow[]> {
  const rows = await q
    .select()
    .from(roleLabels)
    .where(or(eq(roleLabels.trainerId, trainerId), isNull(roleLabels.trainerId)))
    .orderBy(asc(roleLabels.createdAt));
  return [...rows.filter((r) => r.trainerId === null), ...rows.filter((r) => r.trainerId !== null)];
}

/** Built-ins (with the trainer's overrides) + the trainer's own labels, by rank; archived flagged. */
export async function loadRoleLabels(trainerId: string, q: typeof db | Tx = db): Promise<RoleLabel[]> {
  return mergeRoleLabels(await roleLabelRows(trainerId, q));
}

/** The catalog fields suggestRole reads, per exercise. */
export interface RoleHintRow {
  id: string;
  movementPatterns: readonly string[] | null;
  primaryMuscleGroup: string;
  equipment: string;
}

export type RoleHints = (id: string | undefined) => { movementPattern: MovementPattern | null; primaryMuscleGroup: MuscleGroup; equipment: Equipment } | undefined;

/** exerciseId → the fields suggestRole reads, from catalog rows already in hand (no database). */
export function roleHintsFrom(rows: readonly RoleHintRow[]): RoleHints {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return (id) => {
    const r = id ? byId.get(id) : undefined;
    return r ? { movementPattern: primaryPattern(r) as MovementPattern | null, primaryMuscleGroup: r.primaryMuscleGroup as MuscleGroup, equipment: r.equipment as Equipment } : undefined;
  };
}

/** exerciseId → the catalog fields suggestRole reads, for the ids a draft names. */
export async function roleHintsFor(ids: string[]): Promise<RoleHints> {
  const uuids = [...new Set(ids)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const rows = uuids.length
    ? await db
        .select({
          id: exercises.id,
          movementPatterns: exercises.movementPatterns,
          primaryMuscleGroup: exercises.primaryMuscleGroup,
          equipment: exercises.equipment,
        })
        .from(exercises)
        .where(inArray(exercises.id, uuids))
    : [];
  return roleHintsFrom(rows);
}
