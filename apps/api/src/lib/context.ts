import { MEMBER_NOT_FOUND } from "./messages";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import {
  db,
  clientHrProfiles,
  clients,
  exercises,
  programExamples,
  programs,
  sessionLogs,
  setLogs,
  trainerPreferences,
} from "@pt/db";
import {
  ageOn,
  localDateOf,
  profileOn,
  type HrZones,
  type HrZoneMethod,
  effectiveDeload,
  blockLength,
  blockPulse,
  chainBalanceText,
  chainSetCounts,
  combinePreferenceDocs,
  groupTag,
  isPrep,
  pulseSummary,
  selectExamples,
  sessionsInSeqOrder,
  weekDraftBasis,
  isAlternating,
  ROTATIONS,
  type ProgramWeek,
  weekOf,
} from "@pt/shared";
import { ContextError } from "../ai/runtime";
import { periodizationContext, type ExampleProgramSummary } from "../ai/prompt";
import { buildHistory, renderTrainingLog, sessionLabelsFor } from "./history";
import { ensureSeededChains } from "./chains";
import { ensureSessionTypes } from "./session-types";
import { loadLogPrograms, sessionKeysOf, timedIdsOf, timedSlotIdsOf, toSignalLog, toSignalProgram } from "./signals-service";
import { loadActiveRules } from "./coaching-rules";
import { loadRoleLabels } from "./role-labels";
import { trainerDeloadSettings } from "./deload";

export const HISTORY_WINDOW_DAYS = 56;

export async function loadContext(
  trainerId: string,
  clientId: string,
  basedOnProgramId: string | null,
  focus?: { focusWeek: number }
) {
  const [client] = await db.select().from(clients).where(eq(clients.id, clientId));
  if (!client) throw new ContextError(404, MEMBER_NOT_FOUND);

  const catalog = await db.select().from(exercises);
  const catalogByTrainer = catalog.filter((e) => e.trainerId === null || e.trainerId === trainerId);

  let previous = null;
  let basedOnProgram = null;
  if (basedOnProgramId) {
    const [p] = await db.select().from(programs).where(eq(programs.id, basedOnProgramId));
    if (p) {
      basedOnProgram = p;
      const nameById = new Map(catalogByTrainer.map((e) => [e.id, e.name]));
      const basis = focus?.focusWeek ? weekDraftBasis(p.sessions, focus.focusWeek) : null;
      const targetWeekObj = basis
        ? p.sessions.find((w) => w.week === basis) ?? p.sessions[p.sessions.length - 1]
        : p.sessions[p.sessions.length - 1];
      const summarize = (w: ProgramWeek | undefined) =>
        (w ? sessionsInSeqOrder(w.sessions) : []).map((s) => ({
          name: s.name,
          kind: s.kind,
          exercises: s.exercises.map((e, i) => ({
            name: nameById.get(e.exerciseId) ?? e.exerciseId,
            role: e.role,
            ...(e.group ? { group: groupTag(s.exercises, i) ?? undefined } : {}),
            ...(isPrep(e) ? { block: "prep" as const } : {}),
            sets: e.prescribedSets.map(
              (ps) =>
                `${ps.reps}${ps.amrap ? "+" : ""} reps${ps.targetRpe ? ` @ RPE ${ps.targetRpe}` : ""}`
            ),
          })),
        }));
      // Next block from an A/B program: the AI sees both routines (the latest week of each letter).
      const routines =
        !basis && isAlternating(p.sessions)
          ? ROTATIONS.flatMap((r) => {
              const w = p.sessions.filter((x) => x.rotation === r).at(-1);
              return w ? [{ week: w.week, rotation: r, sessions: summarize(w) }] : [];
            })
          : [];
      previous = {
        name: p.name,
        ...(basis && targetWeekObj ? { week: targetWeekObj.week } : {}),
        ...(basis && targetWeekObj?.rotation ? { rotation: targetWeekObj.rotation } : {}),
        sessions: summarize(targetWeekObj),
        ...(routines.length > 1 ? { routines } : {}),
      };
    }
  }

  const since = new Date(Date.now() - HISTORY_WINDOW_DAYS * 86400_000).toISOString().slice(0, 10);
  const logs = await db
    .select()
    .from(sessionLogs)
    .where(and(eq(sessionLogs.clientId, clientId), gte(sessionLogs.date, since)))
    .orderBy(desc(sessionLogs.date), desc(sessionLogs.createdAt));
  const sets = logs.length
    ? await db.select().from(setLogs).where(inArray(setLogs.sessionLogId, logs.map((l) => l.id)))
    : [];

  const chains = await ensureSeededChains(trainerId);
  const structuredLogs = logs.map((l) => ({
    date: l.date,
    sets: sets
      .filter((s) => s.sessionLogId === l.id)
      .map((s) => ({ exerciseId: s.exerciseId, type: s.type })),
  }));
  const counts = chainSetCounts(chains, structuredLogs, catalogByTrainer, since);
  const chainBalance = sets.length === 0 ? null : chainBalanceText(chains, counts);

  // Auto-injected periodization context — derived, never trainer-editable.
  let periodization: string | null = null;
  if (basedOnProgram?.phasing) {
    const ph = basedOnProgram.phasing;
    const signalLogs = logs.map((l) =>
      toSignalLog(l, sets.filter((s) => s.sessionLogId === l.id))
    );
    const program = toSignalProgram(basedOnProgram);
    const week = focus?.focusWeek ? focus.focusWeek + 1 : weekOf(program, signalLogs);
    const summary = pulseSummary(blockPulse(program, signalLogs));
    periodization = periodizationContext(ph, week, summary, blockLength(program));
  }

  const logPrograms = await loadLogPrograms(logs);
  const timedExerciseIds = timedIdsOf(logPrograms);
  const timedSlotIds = timedSlotIdsOf(logPrograms);
  const catalogForHistory = catalogByTrainer.map((e) => ({ id: e.id, name: e.name }));

  const prefRows = await db
    .select()
    .from(trainerPreferences)
    .where(eq(trainerPreferences.trainerId, trainerId));

  const trainerDoc = prefRows
    .filter((r) => r.clientId === null)
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0]?.document ?? null;
  const clientDoc = prefRows
    .filter((r) => r.clientId === clientId)
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0]?.document ?? null;

  // Gold-standard few-shot retrieval — the trainer's example library. An
  // example needs a shared goal word (stopwords ignored) and a level within one
  // step of the client's experience; it ranks by goal overlap, same level and
  // sessions/week proximity, capped at 2.
  const exampleRows = await db
    .select({ example: programExamples, program: programs })
    .from(programExamples)
    .innerJoin(programs, eq(programExamples.programId, programs.id))
    .where(eq(programExamples.trainerId, trainerId))
    .orderBy(desc(programExamples.createdAt));
  const matched = selectExamples(
    exampleRows.map(({ example, program }) => ({
      programId: program.id,
      goal: example.goal,
      level: example.level,
      daysPerWeek: example.daysPerWeek,
      createdAt: example.createdAt,
    })),
    { goals: client.goals, daysPerWeek: client.sessionsPerWeek, level: client.experience ?? null },
    { excludeProgramId: basedOnProgramId, limit: 2 },
  );
  const examples: ExampleProgramSummary[] = matched.flatMap((m) => {
    const row = exampleRows.find((r) => r.program.id === m.programId);
    if (!row) return [];
    const firstWeek = row.program.sessions[0];
    return [
      {
        programId: row.program.id,
        name: row.program.name,
        goal: m.goal,
        level: m.level,
        daysPerWeek: m.daysPerWeek,
        sessions: sessionsInSeqOrder(firstWeek.sessions).map((s) => ({
          name: s.name,
          kind: s.kind,
          exercises: s.exercises.map((e, i) => ({
            name: e.exerciseName ?? e.exerciseId,
            role: e.role,
            ...(e.group ? { group: groupTag(s.exercises, i) ?? undefined } : {}),
            ...(isPrep(e) ? { block: "prep" as const } : {}),
            sets: e.prescribedSets.map(
              (ps) => `${ps.reps}${ps.amrap ? "+" : ""} reps${ps.targetRpe ? ` @ RPE ${ps.targetRpe}` : ""}`
            ),
          })),
        })),
      },
    ];
  });

  return {
    client: {
      name: client.name,
      goals: client.goals,
      limitations: client.limitations,
      sessionsPerWeek: client.sessionsPerWeek,
      trainingDays: client.trainingDays ?? null,
      cardioDays: client.cardioDays ?? null,
      longRunDay: client.longRunDay ?? null,
      oneRepMaxes: Object.entries(client.oneRepMaxes ?? {}).map(([exerciseId, m]) => ({
        exerciseId,
        name: catalogByTrainer.find((e) => e.id === exerciseId)?.name ?? exerciseId,
        kg: m.kg,
        date: m.date,
      })),
      cardioTarget: client.cardioTarget ?? null,
      // Only the bpm bands of today's profile version reach the AI — never the inputs behind them.
      ...(await hrForAi(clientId)),
      // Basics for the AI. Phone and start date stay out of every prompt.
      experience: client.experience ?? null,
      age: client.birthDate ? ageOn(client.birthDate, new Date().toISOString().slice(0, 10)) : null,
      sex: client.sex ?? null,
      bodyweightKg: client.bodyweightKg ?? null,
      heightCm: client.heightCm ?? null,
    },
    previousProgram: previous,
    periodization,
    // The client's override, else the trainer's rule, else the default.
    deload: effectiveDeload(await trainerDeloadSettings(trainerId), client.deloadSettings),
    chainBalance,
    examples,
    programDirection: basedOnProgram?.direction ?? null,
    /** The based-on program's training goal, by name. A block draft may take another: the caller sets `goal`. */
    programGoal: basedOnProgram?.goalName ?? null,
    learnedPreferences: combinePreferenceDocs(trainerDoc, clientDoc),
    // Trainer-confirmed rules only (proposed/retired never reach a prompt).
    coachingRules: await loadActiveRules(trainerId, clientId),
    history: buildHistory({ logs, sets, catalog: catalogForHistory, timedExerciseIds, timedSlotIds }),
    // Dated, per-session, every set + cardio, with readiness and flags (pain, technique,
    // skipped) per line and a flag summary on top — what the prompts actually render (F11).
    trainingLog: renderTrainingLog({
      logs,
      sets,
      catalog: catalogForHistory,
      timedExerciseIds,
      timedSlotIds,
      sessionLabels: sessionLabelsFor(logPrograms),
      sessionKeys: sessionKeysOf(logPrograms, logs),
    }),
    // Archived types stay on old sessions but are never offered to the AI.
    sessionTypes: (await ensureSessionTypes(trainerId))
      .filter((t) => t.archivedAt === null)
      .map((t) => ({ name: t.name, format: t.format, presetKey: t.presetKey })),
    // Built-ins + the trainer's own labels; archived ones are kept so old roles resolve, the prompt drops them.
    roleLabels: await loadRoleLabels(trainerId),
    // Archived/hidden exercises stay resolvable by id but are never offered to the AI.
    catalog: catalogByTrainer.filter((e) => e.archivedAt === null).map((e) => ({
      id: e.id,
      name: e.name,
      primaryMuscleGroup: e.primaryMuscleGroup,
      equipment: e.equipment,
      movementPatterns: e.movementPatterns,
      functionalMovement: e.functionalMovement,
      note: e.note,
    })),
  };
}

/** Today's HR zones for the AI (bpm only), and whether they rest on an untested max HR. */
async function hrForAi(clientId: string): Promise<{ hrZones: HrZones | null; hrMaxUntested: boolean; hrZoneMethod: HrZoneMethod | null }> {
  const p = profileOn(await db.select().from(clientHrProfiles).where(eq(clientHrProfiles.clientId, clientId)), localDateOf(Date.now()));
  if (!p) return { hrZones: null, hrMaxUntested: false, hrZoneMethod: null };
  return {
    hrZones: p.zones,
    hrMaxUntested: !!p.maxHr && !p.maxHrTestedOn && (p.method === "hrmax" || p.method === "karvonen"),
    hrZoneMethod: p.method,
  };
}
