import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  DeloadSettings,
  Phasing,
  ProgramWeeksDocument,
  fillLockedWeeks,
  lockedExerciseSessions,
  programWeekToDraftWeek,
  type DraftWeek,
  type DraftWeekRules,
} from "@pt/shared";
import {
  buildFillMessages,
  buildGenerationMessages,
  type BlockShape,
  type CatalogEntry,
  type GenerationContext,
} from "../ai/prompt";

/**
 * Frozen eval:block cases (AI roadmap P1, slice 1a). Each case is the input a
 * block or fill draft call sees — the client context, the block's shape and,
 * for a fill, the program being filled — saved once from the local database
 * by `scripts/eval-freeze.ts` and scrubbed, so the eval no longer changes when
 * a client logs a workout. The prompt text is still rendered by the real
 * builders (`messagesFor`), so a prompt change shows up in the eval.
 *
 * Layout: `<dir>/catalog.json` (shared exercise catalog) and
 * `<dir>/cases/<id>.json` (one file per case).
 */

/** The only client names a fixture may carry — invented, never a real person. */
export const INVENTED_NAMES = ["Mara Quillon", "Tobin Arkwright", "Ilse Varga", "Oren Halloway", "Petra Lindqvist", "Caspian Dore"] as const;
/** Stand-in for any trainer named in free text. */
export const INVENTED_TRAINER = "Coach Ferrow";
/** Stand-in for any other client named in free text. */
export const INVENTED_OTHER = "another client";
/** Earliest date a fixture may hold: the scrub shifts the first log to 2026-01-05. */
export const FIXTURE_EPOCH = "2026-01-01";
export const FIRST_LOG_DATE = "2026-01-05";
/** Ids in a fixture are stable fakes of this shape, never real ones. */
export const FAKE_ID = /^00000000-0000-4000-8000-\d{12}$/;
export const fakeId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const CatalogEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  primaryMuscleGroup: z.string().min(1),
  equipment: z.string().min(1),
  movementPatterns: z.array(z.string()),
  functionalMovement: z.string().nullable(),
  note: z.string().nullable().optional(),
  /** Chain counts read these too (recomputed logs in overrides). */
  secondaryMuscleGroups: z.array(z.string()).optional(),
  /** A trainer-made exercise: the trainer key ("trainer-1") whose cases see it. Absent = library. */
  owner: z.string().optional(),
});
export type EvalCatalogEntry = z.infer<typeof CatalogEntrySchema>;

/** A trainer's kinetic chain as chain counts read it. */
export const EvalChain = z.object({ name: z.string().min(1), muscleGroups: z.array(z.string()) });
export type EvalChain = z.infer<typeof EvalChain>;

export const EvalCatalog = z.object({
  frozenFrom: z.string().min(1),
  exercises: z.array(CatalogEntrySchema).min(1),
  /** Each case trainer's kinetic chains ("trainer-1" → chains), for logs recomputed by overrides. Absent = the defaults. */
  chains: z.record(z.string(), z.array(EvalChain)).optional(),
});
export type EvalCatalog = z.infer<typeof EvalCatalog>;

const SessionSummary = z.looseObject({ name: z.string(), exercises: z.array(z.looseObject({ name: z.string(), sets: z.array(z.string()) })) });

const ClientSchema = z.looseObject({
  name: z.string().min(1),
  goals: z.string().nullable().optional(),
  limitations: z.string().nullable().optional(),
  sessionsPerWeek: z.number().int().nullable().optional(),
  trainingDays: z.array(z.number().int().min(1).max(7)).nullable().optional(),
  oneRepMaxes: z.array(z.object({ exerciseId: z.string(), name: z.string(), kg: z.number(), date: z.string() })).nullable().optional(),
  age: z.number().int().nullable().optional(),
  bodyweightKg: z.number().nullable().optional(),
  heightCm: z.number().nullable().optional(),
});

/** GenerationContext as `loadContext` returns it, minus the catalog (shared) and the block (its own field). */
const ContextSchema = z
  .looseObject({
    client: ClientSchema,
    previousProgram: z.looseObject({ name: z.string(), sessions: z.array(SessionSummary) }).nullable(),
    periodization: z.string().nullable(),
    chainBalance: z.string().nullable(),
    examples: z.array(z.looseObject({ programId: z.string(), name: z.string(), sessions: z.array(SessionSummary) })).optional(),
    history: z.array(z.looseObject({ exerciseName: z.string(), recentSets: z.array(z.string()), bestE1rm: z.number() })),
    /** Stored already rendered, as loadContext builds it. */
    trainingLog: z.string().nullable().optional(),
    sessionTypes: z.array(z.looseObject({ name: z.string(), format: z.string() })).optional(),
    roleLabels: z.array(z.looseObject({ key: z.string(), name: z.string() })).optional(),
    trainerInstructions: z.string(),
    direction: z.string().nullable().optional(),
    learnedPreferences: z.string().nullable().optional(),
    coachingRules: z.array(z.object({ id: z.string(), text: z.string(), scope: z.enum(["client", "always"]) })).optional(),
    deload: DeloadSettings.optional(),
  })
  .refine((c) => !("catalog" in c) && !("block" in c), { message: "context holds no catalog or block (they have their own fields)" });

export const EvalFixture = z
  .object({
    /** Case name, also the key in results ("b6-ab"). */
    id: z.string().regex(/^[a-z0-9-]+$/),
    kind: z.enum(["block", "fill"]),
    /** The case's trainer key: its catalog is the library plus that trainer's own exercises, as in loadContext. */
    owner: z.string().optional(),
    about: z.string().min(1),
    frozenFrom: z.string().min(1),
    block: z.object({
      weeks: z.number().int().min(1).max(26),
      alternate: z.boolean(),
      /** Fill: the trainer's weeks (never written by the AI). */
      lockedWeeks: z.array(z.number().int().min(1)).optional(),
    }),
    context: ContextSchema,
    fill: z
      .object({
        programName: z.string().min(1),
        plan: Phasing.nullable(),
        program: z.object({ sessions: ProgramWeeksDocument }),
      })
      .nullable(),
  })
  .superRefine((f, ctx) => {
    if ((f.kind === "fill") !== (f.fill !== null)) ctx.addIssue({ code: "custom", message: "a fill case has `fill`, a block case has fill: null", path: ["fill"] });
    if (f.kind === "fill" && !f.block.lockedWeeks?.length) ctx.addIssue({ code: "custom", message: "a fill case lists its locked weeks", path: ["block", "lockedWeeks"] });
    if (f.fill && f.fill.program.sessions.length !== f.block.weeks) ctx.addIssue({ code: "custom", message: "block.weeks must match the program's weeks", path: ["block", "weeks"] });
  });
export type EvalFixture = z.infer<typeof EvalFixture>;

export interface EvalSuite {
  dir: string;
  /** Every frozen exercise; a case sees `catalogFor(case, catalog)`. */
  catalog: EvalCatalogEntry[];
  /** catalog.json's chains per trainer key, when frozen. */
  chains?: Record<string, EvalChain[]>;
  fixtures: EvalFixture[];
}

/** The catalog a case's trainer sees: the library plus their own exercises (loadContext's catalogByTrainer). */
export const catalogFor = (f: EvalFixture, catalog: readonly EvalCatalogEntry[]): EvalCatalogEntry[] =>
  catalog.filter((e) => !e.owner || e.owner === f.owner);

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`${file}: ${(err as Error).message}`);
  }
};

const parseOrThrow = <S extends z.ZodType>(schema: S, value: unknown, file: string): z.infer<S> => {
  const out = schema.safeParse(value);
  if (!out.success) throw new Error(`${file}: ${z.prettifyError(out.error)}`);
  return out.data;
};

/** `<dir>/catalog.json` + every `<dir>/cases/*.json`, sorted by file name. Throws naming the file that doesn't parse. */
export function loadFixtures(dir: string): EvalSuite {
  const catalogFile = join(dir, "catalog.json");
  const { exercises: catalog, chains } = parseOrThrow(EvalCatalog, readJson(catalogFile), catalogFile);
  const casesDir = join(dir, "cases");
  const files = existsSync(casesDir) ? readdirSync(casesDir).filter((f) => f.endsWith(".json")).sort() : [];
  const fixtures = files.map((f) => parseOrThrow(EvalFixture, readJson(join(casesDir, f)), join(casesDir, f)));
  const ids = fixtures.map((f) => f.id);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) throw new Error(`${casesDir}: case id "${dup}" appears twice`);
  return { dir, catalog, ...(chains ? { chains } : {}), fixtures };
}

/** The trainer's weeks of a fill case, as the draft carries them (locked). */
export function lockedDraftWeeks(f: EvalFixture): DraftWeek[] {
  if (!f.fill) return [];
  const locked = new Set(f.block.lockedWeeks ?? []);
  return f.fill.program.sessions.filter((w) => locked.has(w.week)).map((w) => programWeekToDraftWeek(w, { locked: true }));
}

/** The fill's locked weeks as `startFill` works them out (no week of a fresh program is logged). */
export const expectedLockedWeeks = (f: EvalFixture): number[] => (f.fill ? fillLockedWeeks(f.fill.program.sessions, []) : []);

/** The block shape the prompt sees — what startBlock / startFill build. */
export function blockShapeOf(f: EvalFixture): BlockShape {
  if (f.kind === "block") return { weeks: f.block.weeks, alternate: f.block.alternate };
  return {
    weeks: f.block.weeks,
    alternate: f.block.alternate,
    lockedWeeks: f.block.lockedWeeks ?? [],
    exerciseSessions: lockedExerciseSessions(lockedDraftWeeks(f), f.block.alternate),
  };
}

/** blockDraftSchema's rules for a case, as the routes set them (the mock skips the session count). */
export function draftRulesOf(f: EvalFixture, opts: { mock: boolean }): DraftWeekRules {
  const shape = blockShapeOf(f);
  if (f.kind === "block") {
    return { plannedWeeks: shape.weeks, alternate: shape.alternate, exerciseSessions: opts.mock ? null : f.context.client.sessionsPerWeek ?? null };
  }
  return { plannedWeeks: shape.weeks, alternate: shape.alternate, lockedWeeks: shape.lockedWeeks, exerciseSessions: opts.mock ? null : shape.exerciseSessions };
}

export interface EvalMessages {
  builder: "buildGenerationMessages" | "buildFillMessages";
  purpose: "block_generate" | "fill_generate";
  system: string;
  user: string;
}

/** The exact system and user text the real builders render for this case (same as startBlock / startFill). `catalog`: the whole frozen one. */
export function messagesFor(f: EvalFixture, catalog: readonly EvalCatalogEntry[]): EvalMessages {
  const ctx = {
    ...(f.context as unknown as Omit<GenerationContext, "catalog">),
    catalog: catalogFor(f, catalog) as CatalogEntry[],
    block: blockShapeOf(f),
    direction: f.context.direction ?? null,
    trainerInstructions: f.context.trainerInstructions,
  };
  if (f.kind === "block") {
    const m = buildGenerationMessages(ctx);
    return { builder: "buildGenerationMessages", purpose: "block_generate", ...m };
  }
  const fill = f.fill!;
  const m = buildFillMessages({
    ...ctx,
    block: { ...blockShapeOf(f), lockedWeeks: f.block.lockedWeeks ?? [] },
    programName: fill.programName,
    plan: fill.plan,
    lockedWeeks: lockedDraftWeeks(f),
  });
  return { builder: "buildFillMessages", purpose: "fill_generate", ...m };
}
