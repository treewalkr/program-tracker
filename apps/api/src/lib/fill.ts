import { eq } from "drizzle-orm";
import { db, aiGenerations, clients, exercises, programs, sessionLogs, type AiGenerationRow, type ProgramRow } from "@pt/db";
import {
  DEFAULT_PROVIDER_ID,
  MAX_AI_BLOCK_WEEKS,
  ProgramWeeksDocument,
  blockDraftSchema,
  fillLockedWeeks,
  isAlternating,
  lockedExerciseSessions,
  loggedWeeks,
  programWeekToDraftWeek,
  weekDraftRefusal,
  withLockedWeeks,
  type AiProgramDraft,
  type ProgramWeek,
} from "@pt/shared";
import { callLlm, contextSnapshot, isMockRuntime } from "../ai/llm";
import { buildFillMessages } from "../ai/prompt";
import { mockFillDraft } from "../ai/mock";
import { ContextError, providerRuntime, resolveEffort } from "../ai/runtime";
import { deregisterGeneration, registerGeneration } from "../ai/cancellation";
import { loadContext } from "./context";
import { settleGeneration } from "./settle-generation";
import { recordRegenerated } from "./llm-feedback";
import { toSignalProgram } from "./signals-service";
import { bindPendingExercises, replaceWeek } from "./draftToProgram";
import { ensureSessionTypes } from "./session-types";
import { loadRoleLabels } from "./role-labels";

/**
 * Fill with AI (FB-013). The trainer wrote the first week(s); the AI writes
 * every week after the last logged one (and after the first week of each
 * letter, so it has the trainer's routine to build on). The trainer's weeks
 * travel in the draft as `locked` weeks — no extra column — and are never
 * written back.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Weeks of a program that have logs (by logged session, else by date). */
export async function programLoggedWeeks(p: ProgramRow, q: typeof db | Tx = db): Promise<number[]> {
  const rows = await q
    .select({ programId: sessionLogs.programId, programSessionId: sessionLogs.programSessionId, date: sessionLogs.date })
    .from(sessionLogs)
    .where(eq(sessionLogs.programId, p.id));
  return loggedWeeks(toSignalProgram(p), rows);
}

/** Why this week draft can't be written into its program any more, or null (also for any other kind of draft). */
export async function deadWeekDraft(
  gen: Pick<AiGenerationRow, "kind" | "targetWeek" | "basedOnProgramId" | "basedOnProgramVersion">
): Promise<string | null> {
  if (gen.kind !== "week" || !gen.targetWeek || !gen.basedOnProgramId) return null;
  const [prog] = await db.select().from(programs).where(eq(programs.id, gen.basedOnProgramId));
  return prog ? weekDraftRefusal(gen.targetWeek, await programLoggedWeeks(prog), gen.basedOnProgramVersion, prog.version) : null;
}

export type FillStart =
  | { ok: false; status: 404 | 409 | 422; error: string }
  | { ok: true; code: 200 | 201 | 502; row: AiGenerationRow };

export async function startFill(
  trainerId: string,
  body: { clientId: string; basedOnProgramId: string; providerId?: string; model?: string; effort?: string; instructions?: string }
): Promise<FillStart> {
  const [program] = await db.select().from(programs).where(eq(programs.id, body.basedOnProgramId));
  if (!program || program.clientId !== body.clientId) return { ok: false, status: 404, error: "program not found" };
  if (program.status === "archived") return { ok: false, status: 409, error: "archived programs can't be filled" };
  const weeks = program.sessions;
  if (weeks.length > MAX_AI_BLOCK_WEEKS) {
    return { ok: false, status: 422, error: `AI fills blocks of at most ${MAX_AI_BLOCK_WEEKS} weeks` };
  }
  const locked = fillLockedWeeks(weeks, await programLoggedWeeks(program));
  if (locked.length >= weeks.length) return { ok: false, status: 422, error: "nothing left to fill: every week is yours or logged" };

  const alternate = isAlternating(weeks);
  const lockedWeeks = weeks.filter((w) => locked.includes(w.week)).map((w) => programWeekToDraftWeek(w, { locked: true }));
  // Each AI week's exercise session count: the trainer's locked week of its letter (prompt and schema agree).
  const block = { weeks: weeks.length, alternate, lockedWeeks: locked, exerciseSessions: lockedExerciseSessions(lockedWeeks, alternate) };
  const ctx = await loadContext(trainerId, body.clientId, null);
  const rt = providerRuntime(body.providerId ?? DEFAULT_PROVIDER_ID, body.model);
  const effort = resolveEffort(rt, body.effort);
  const messages = buildFillMessages({
    ...ctx,
    block,
    programName: program.name,
    plan: program.phasing ?? null,
    lockedWeeks,
    direction: program.direction ?? null,
    goal: program.goalName,
    trainerInstructions: body.instructions ?? "",
  });

  const [generation] = await db
    .insert(aiGenerations)
    .values({
      trainerId,
      clientId: body.clientId,
      basedOnProgramId: program.id,
      basedOnProgramVersion: program.version,
      kind: "fill",
      direction: program.direction ?? null,
      instructions: body.instructions ?? null,
      providerId: body.providerId ?? DEFAULT_PROVIDER_ID,
      model: rt.model,
      effort,
      status: "pending",
      exampleProgramIds: ctx.examples.map((e) => e.programId),
    })
    .returning();
  await recordRegenerated(trainerId, body.clientId, "fill", generation.id);
  const ac = registerGeneration(generation.id);
  try {
    const out = await callLlm({
      purpose: "fill_generate",
      builder: "buildFillMessages",
      links: { trainerId, clientId: body.clientId, generationId: generation.id },
      context: contextSnapshot(ctx, { basedOnProgramId: program.id, basedOnProgramVersion: program.version, block, goal: program.goalName, trainerInstructions: body.instructions ?? "" }),
      messages: [
        { role: "system", content: messages.system },
        { role: "user", content: messages.user },
      ],
      rt,
      effort,
      signal: ac.signal,
      mode: "json",
      long: true,
      // The weeks after the trainer's, each with its letter's exercise session count; letters odd A / even B.
      schema: blockDraftSchema({ plannedWeeks: weeks.length, alternate, lockedWeeks: locked, exerciseSessions: isMockRuntime(rt) ? null : block.exerciseSessions }),
      mock: () => JSON.stringify(mockFillDraft(lockedWeeks, { plannedWeeks: weeks.length, alternate, lockedWeeks: locked, phasing: program.phasing })),
    });
    const whole = out.ok ? { ...out, data: completeFill(out.data, program, lockedWeeks) } : out;
    const { code, row } = await settleGeneration(generation.id, whole);
    return { ok: true, code, row };
  } finally {
    deregisterGeneration(generation.id);
  }
}

/** The AI's weeks plus the trainer's (locked), under the program's name and plan. */
export function completeFill(ai: AiProgramDraft, program: Pick<ProgramRow, "name" | "phasing">, locked: AiProgramDraft["weeks"]): AiProgramDraft {
  const merged = withLockedWeeks(ai, locked);
  return { ...merged, name: program.name, ...(program.phasing ? { phasing: program.phasing } : {}) };
}

/** Rebuild a fill revision whole: the trainer's weeks come back from the parent draft. */
export function refillLocked(revised: AiProgramDraft, parent: AiProgramDraft): AiProgramDraft {
  const locked = parent.weeks.filter((w) => w.locked);
  return { ...withLockedWeeks(revised, locked), ...(parent.phasing ? { phasing: parent.phasing } : {}) };
}

/**
 * Custom exercise rows for a draft's genuinely new movements, by lowercased name; the trainer
 * renames/recategorizes later. A name spelled in two letter cases is one movement: the first spelling wins.
 */
export async function createExercises(tx: Tx, trainerId: string, names: Iterable<string>): Promise<Map<string, string>> {
  const nameToId = new Map<string, string>();
  for (const name of names) {
    const key = name.toLowerCase();
    if (nameToId.has(key)) continue;
    const [row] = await tx.insert(exercises).values({ trainerId, name, primaryMuscleGroup: "full_body", equipment: "other" }).returning();
    nameToId.set(key, row.id);
  }
  return nameToId;
}

export type FillApply =
  | { ok: false; status: 404 | 409 | 422; error: string; refs?: string[] }
  | { ok: true; program: ProgramRow; written: number[]; skipped: number[] };

/**
 * Apply a fill: each AI week replaces its program week (fresh ids, the old
 * week's calendar kept, its A/B letter kept). The trainer's weeks are never
 * written; a week logged since the draft was made is skipped and listed.
 * Runs in the approve transaction (`approveGeneration`): the program row is
 * locked, and a refusal rolls back every write.
 */
/** `approvedBy`: the person approving the fill (stamped on the program as `approved_by`). */
export async function applyFill(tx: Tx, trainerId: string, gen: AiGenerationRow, approvedBy: string | null = null): Promise<FillApply> {
  if (!gen.basedOnProgramId || !gen.draft) return { ok: false, status: 404, error: "program not found" };
  const [prog] = await tx.select().from(programs).where(eq(programs.id, gen.basedOnProgramId)).for("update");
  if (!prog) return { ok: false, status: 404, error: "program not found" };
  if (prog.status === "archived") return { ok: false, status: 409, error: "program is archived" };
  // The fill was written against this version; edits since would be overwritten.
  if (gen.basedOnProgramVersion != null && gen.basedOnProgramVersion !== prog.version) {
    return { ok: false, status: 409, error: "This program changed after the fill was drafted. Draft the fill again." };
  }

  const logged = new Set(await programLoggedWeeks(prog, tx));
  const [client] = await tx.select().from(clients).where(eq(clients.id, gen.clientId));
  const catalog = (await tx.select().from(exercises)).filter((e) => e.trainerId === null || e.trainerId === trainerId);
  const types = await ensureSessionTypes(trainerId, { q: tx });
  const labels = await loadRoleLabels(trainerId, tx);
  let weeks: ProgramWeek[] = prog.sessions;
  const created = new Set<string>();
  const unresolvable = new Set<string>();
  const written: number[] = [];
  const skipped: number[] = [];
  for (const w of gen.draft.weeks) {
    if (w.locked || !weeks.some((x) => x.week === w.week)) continue;
    if (logged.has(w.week)) {
      skipped.push(w.week);
      continue;
    }
    const res = replaceWeek(weeks, w.week, { ...gen.draft, weeks: [w] }, catalog, client ?? undefined, types, labels, gen.trainerOrder);
    res.createdNames.forEach((n) => created.add(n));
    res.unresolvable.forEach((r) => unresolvable.add(r));
    weeks = res.weeks;
    written.push(w.week);
  }
  if (unresolvable.size) return { ok: false, status: 422, error: "draft references unresolvable exercises", refs: [...unresolvable] };
  if (!written.length) {
    return { ok: false, status: 409, error: "Every remaining week has been logged since this fill was drafted; nothing to write." };
  }

  const nameToId = await createExercises(tx, trainerId, created);
  const doc = ProgramWeeksDocument.safeParse(bindPendingExercises(weeks, nameToId));
  if (!doc.success) return { ok: false, status: 422, error: "invalid weeks document" };
  const [updated] = await tx
    .update(programs)
    .set({ sessions: doc.data, version: prog.version + 1, ...(approvedBy ? { approvedBy } : {}) })
    .where(eq(programs.id, prog.id))
    .returning();
  await tx.update(aiGenerations).set({ status: "approved", approvedProgramId: prog.id }).where(eq(aiGenerations.id, gen.id));
  return { ok: true, program: updated, written, skipped };
}
