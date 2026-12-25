import { z } from "zod";
import { blockOf, mainWork, MAX_MAIN_EXERCISES, MAX_PREP_EXERCISES, orderByBlock, SessionBlock } from "./blocks";
import { exerciseUnits, groupIssues, normalizeGroups } from "./groups";
import { normalizeKind } from "./sessionKind";
import { LOG_SECONDS_MAX } from "./logLimits";

// ---------------------------------------------------------------------------
// Core enums / vocabularies
// ---------------------------------------------------------------------------

export const MUSCLE_GROUPS = [
  "chest",
  "back",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "quads",
  "hamstrings",
  "glutes",
  "adductors",
  "calves",
  "core",
  "obliques",
  "traps",
  "cardio",
  "full_body",
] as const;
export const MuscleGroup = z.enum(MUSCLE_GROUPS);
export type MuscleGroup = z.infer<typeof MuscleGroup>;

export const CHAIN_MUSCLE_GROUPS = [
  "chest",
  "back",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "quads",
  "hamstrings",
  "glutes",
  "adductors",
  "calves",
  "core",
  "obliques",
  "traps",
] as const; // MUSCLE_GROUPS minus "cardio" | "full_body"
export const ChainMuscleGroup = z.enum(CHAIN_MUSCLE_GROUPS);
export type ChainMuscleGroup = z.infer<typeof ChainMuscleGroup>;

export const KineticChainInput = z.object({
  muscleGroups: z
    .array(ChainMuscleGroup)
    .min(1)
    .max(CHAIN_MUSCLE_GROUPS.length)
    .refine((gs) => new Set(gs).size === gs.length, {
      message: "muscleGroups must be unique",
    }),
});
export type KineticChainInput = z.infer<typeof KineticChainInput>;

/**
 * Seed defaults — the fixed five, in the trainer's order. Groups follow the
 * sling anatomy (Vleeming; Myers): the inner unit is the deep core, the
 * anterior oblique sling is the obliques with the contralateral adductors,
 * the lateral sling is glute med/min with the adductors and QL, the posterior
 * oblique sling is glute max with the contralateral lat. Muscle groups are
 * coarse, so these are approximations; counts are descriptive, not a score.
 */
export const KINETIC_CHAIN_DEFAULTS: {
  name: string;
  muscleGroups: ChainMuscleGroup[];
  sortOrder: number;
}[] = [
  { name: "Intrinsic", muscleGroups: ["core"], sortOrder: 1 },
  { name: "Deep Longitudinal", muscleGroups: ["back", "hamstrings", "calves"], sortOrder: 2 },
  { name: "Lateral", muscleGroups: ["glutes", "adductors", "core"], sortOrder: 3 },
  { name: "Posterior Oblique", muscleGroups: ["glutes", "back"], sortOrder: 4 },
  { name: "Anterior Oblique", muscleGroups: ["obliques", "adductors"], sortOrder: 5 },
];

export const EQUIPMENT = [
  "barbell",
  "dumbbell",
  "machine",
  "cable",
  "bodyweight",
  "kettlebell",
  "band",
  "plate_loaded",
  "other",
] as const;
export const Equipment = z.enum(EQUIPMENT);
export type Equipment = z.infer<typeof Equipment>;

export const MOVEMENT_PATTERNS = [
  "vertical_push",
  "vertical_pull",
  "horizontal_push",
  "horizontal_pull",
  "knee_dominant",
  "hip_dominant",
  "rotation",
  "anti_rotation",
  "lateral_flexion",
  "anti_lateral_flexion",
  "trunk_flexion",
  "anti_trunk_flexion",
  "anti_extension",
  "carry",
  "isolation",
  "multi_movement",
  "no_pattern",
] as const;
export const MovementPattern = z.enum(MOVEMENT_PATTERNS);
export type MovementPattern = z.infer<typeof MovementPattern>;

export const FUNCTIONAL_MOVEMENTS = [
  "push",
  "pull",
  "bend_lift",
  "squat",
  "single_leg",
  "rotation",
  "locomotion",
] as const;
export const FunctionalMovement = z.enum(FUNCTIONAL_MOVEMENTS);
export type FunctionalMovement = z.infer<typeof FunctionalMovement>;

export const MOVEMENT_PATTERN_INFO: Record<
  MovementPattern,
  { label: string; name: string; description: string; core: boolean }
> = {
  vertical_push: {
    label: "v push",
    name: "Vertical push",
    description: "Pressing overhead — overhead/push press, jerks, handstand work.",
    core: false,
  },
  vertical_pull: {
    label: "v pull",
    name: "Vertical pull",
    description: "Pulling from above — pull-ups, chin-ups, pulldowns.",
    core: false,
  },
  horizontal_push: {
    label: "h push",
    name: "Horizontal push",
    description: "Pressing forward — bench press, push-up and fly variations.",
    core: false,
  },
  horizontal_pull: {
    label: "h pull",
    name: "Horizontal pull",
    description: "Pulling toward the torso — rows, face pulls, rear-delt work.",
    core: false,
  },
  knee_dominant: {
    label: "knee",
    name: "Knee-dominant",
    description: "Knee-driven leg work — squats, lunges, leg press, Nordic curls.",
    core: false,
  },
  hip_dominant: {
    label: "hip",
    name: "Hip-dominant",
    description: "Hinging patterns — deadlifts, good mornings, hip thrusts, glute-ham raises.",
    core: false,
  },
  rotation: {
    label: "rot",
    name: "Rotation",
    description: "Rotating the trunk under load — twists, chops.",
    core: true,
  },
  anti_rotation: {
    label: "anti-rot",
    name: "Anti-rotation",
    description: "Resisting trunk rotation — Pallof press and friends.",
    core: true,
  },
  lateral_flexion: {
    label: "lat flex",
    name: "Lateral flexion",
    description: "Bending the trunk sideways — side bends.",
    core: true,
  },
  anti_lateral_flexion: {
    label: "anti-lat",
    name: "Anti-lateral flexion",
    description: "Resisting sideways bend — side planks, Copenhagen planks.",
    core: true,
  },
  trunk_flexion: {
    label: "trunk flex",
    name: "Trunk flexion",
    description: "Flexing the trunk — crunches, leg raises.",
    core: true,
  },
  anti_trunk_flexion: {
    label: "anti-flex",
    name: "Anti-trunk flexion",
    description: "Resisting trunk flexion — holding a neutral spine against a forward pull, e.g. back-extension holds.",
    core: true,
  },
  anti_extension: {
    label: "anti-ext",
    name: "Anti-extension",
    description: "Resisting trunk extension — planks, rollouts, dead bugs, hollow holds.",
    core: true,
  },
  carry: {
    label: "carry",
    name: "Carry",
    description: "Loaded carries — farmer's, suitcase, overhead and yoke walks.",
    core: false,
  },
  isolation: {
    label: "iso",
    name: "Isolation",
    description: "Single-joint work — curls, lateral raises, triceps extensions, calf raises.",
    core: false,
  },
  multi_movement: {
    label: "multi",
    name: "Multi-movement",
    description: "Covers more patterns than listed — complexes, flows, full-body drills.",
    core: false,
  },
  no_pattern: {
    label: "no pattern",
    name: "No pattern",
    description: "Mobility, drills and warm-ups. Not counted in balance.",
    core: false,
  },
};

/** The exclusive "No pattern" tag: tagged on purpose, never combined with other tags. */
export const NO_PATTERN = "no_pattern" satisfies MovementPattern;

/**
 * The "Multi-movement" marker: the exercise covers more patterns than its list
 * shows. Picked alongside specific tags (it counts toward the cap), always
 * stored last, never the primary, and exclusive with "No pattern".
 */
export const MULTI_MOVEMENT = "multi_movement" satisfies MovementPattern;

/** Put "Multi-movement" last in a pattern list, keeping the rest in order. */
export function orderPatterns<P extends string>(list: readonly P[]): P[] {
  return list.includes(MULTI_MOVEMENT as P) ? [...list.filter((p) => p !== MULTI_MOVEMENT), MULTI_MOVEMENT as P] : [...list];
}

export const FUNCTIONAL_MOVEMENT_INFO: Record<
  FunctionalMovement,
  { label: string; description: string }
> = {
  push: { label: "Push", description: "Pushing things away from you." },
  pull: { label: "Pull", description: "Pulling things toward you." },
  bend_lift: {
    label: "Bend & lift",
    description: "Bending and lifting from the floor — hinges, deadlifts.",
  },
  squat: { label: "Squat", description: "Squatting down and standing up." },
  single_leg: { label: "Single leg", description: "Split-stance and one-leg work." },
  rotation: { label: "Rotation", description: "Rotating and resisting rotation." },
  locomotion: {
    label: "Locomotion",
    description: "Carries, drags, gait, jumping — getting from A to B.",
  },
};

// ---------------------------------------------------------------------------
// Trainer / Client
// ---------------------------------------------------------------------------

/** Client status drives what they can see and do. */
export const CLIENT_STATUSES = ["active", "paused", "archived"] as const;
export const ClientStatus = z.enum(CLIENT_STATUSES);
export type ClientStatus = z.infer<typeof ClientStatus>;

/** Client training experience — fed to the AI as context. */
export const CLIENT_EXPERIENCES = ["beginner", "intermediate", "advanced"] as const;
export const ClientExperience = z.enum(CLIENT_EXPERIENCES);
export type ClientExperience = z.infer<typeof ClientExperience>;

/** Client sex — null/absent = not specified. */
export const CLIENT_SEXES = ["female", "male"] as const;
export const ClientSex = z.enum(CLIENT_SEXES);
export type ClientSex = z.infer<typeof ClientSex>;

/** Weekly cardio target units — one fixed progress formula per unit (cardio.ts).
 *  `session_load` (RPE × min, AU) replaced `zone_minutes`, which is still accepted
 *  for one release (never offered) so a rollback's writes still parse. */
export const CARDIO_TARGET_UNITS = ["minutes", "sessions", "session_load", "zone_minutes"] as const;
export const CardioTargetUnit = z.enum(CARDIO_TARGET_UNITS);
export type CardioTargetUnit = z.infer<typeof CardioTargetUnit>;
export const CardioTarget = z.object({
  unit: CardioTargetUnit,
  value: z.number().int().min(1).max(10000),
});
export type CardioTarget = z.infer<typeof CardioTarget>;

/** A client's tested or trusted 1RM for one exercise, with the day it was set. */
export const OneRepMax = z.object({
  kg: z.number().positive().max(600),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD"),
});
export type OneRepMax = z.infer<typeof OneRepMax>;
/** exerciseId → 1RM. Drives %1RM prescriptions (load.ts `resolveLoadKg`). */
export const OneRepMaxes = z.record(z.string().min(1), OneRepMax);
export type OneRepMaxes = z.infer<typeof OneRepMaxes>;

export const Client = z.object({
  id: z.string().uuid(),
  trainerId: z.string().uuid(),
  name: z.string().min(1).max(120),
  email: z.string().email(),
  status: ClientStatus.default("active"),
  /** Free-text training goal, fed to the AI as context. */
  goals: z.string().max(2000).optional(),
  /** Injuries / limitations. MUST reach the AI prompt — safety signal. */
  limitations: z.string().max(2000).optional(),
  /** Exercise sessions per week the client can commit to (cardio does not count). */
  sessionsPerWeek: z.number().int().min(1).max(7).optional(),
  /** Planned training weekdays, ISO: 1=Mon … 7=Sun. Drives the week strip. */
  trainingDays: z
    .array(z.number().int().min(1).max(7))
    .max(7)
    .refine((days) => new Set(days).size === days.length, {
      message: "trainingDays must be unique",
    })
    .optional(),
  /** Standing weekly cardio target — resets every ISO week (cardio.ts math). */
  cardioTarget: CardioTarget.nullable().optional(),
  /** ISO weekdays the client can run / do cardio; null/absent = trainingDays.
   *  Cardio may go on these or on trainingDays (placement.ts). */
  cardioDays: z
    .array(z.number().int().min(1).max(7))
    .max(7)
    .refine((days) => new Set(days).size === days.length, {
      message: "cardioDays must be unique",
    })
    .nullable()
    .optional(),
  /** ISO weekday the long run is pinned to; null/absent = placer decides. */
  longRunDay: z.number().int().min(1).max(7).nullable().optional(),
  /** Current 1RMs per exercise; null/absent = none recorded. */
  oneRepMaxes: OneRepMaxes.nullable().optional(),
  createdAt: z.string(),
});
export type Client = z.infer<typeof Client>;

// ---------------------------------------------------------------------------
// Exercise library
// ---------------------------------------------------------------------------

/** Most movement patterns an exercise can carry. */
export const MAX_MOVEMENT_PATTERNS = 5;

export const Exercise = z.object({
  id: z.string().uuid(),
  /** null on the global seed library; set for trainer-defined custom exercises. */
  trainerId: z.string().uuid().nullable(),
  name: z.string().min(1).max(160),
  primaryMuscleGroup: MuscleGroup,
  secondaryMuscleGroups: z.array(MuscleGroup).max(4).default([]),
  equipment: Equipment,
  /** Ordered movement patterns; the first is the primary. Empty = untagged. */
  movementPatterns: z.array(MovementPattern).max(MAX_MOVEMENT_PATTERNS).default([]),
  functionalMovement: FunctionalMovement.nullable().optional(),
});
export type Exercise = z.infer<typeof Exercise>;

/**
 * The primary movement pattern: the first tag that isn't "Multi-movement", or
 * null when there is none (untagged, or only the marker). Balance, roles and
 * placement read only this; the rest are for search, filters and AI context.
 */
export function primaryPattern<P extends string>(e: { movementPatterns?: readonly P[] | null }): P | null {
  return e.movementPatterns?.find((p) => p !== MULTI_MOVEMENT) ?? null;
}

// ---------------------------------------------------------------------------
// Program prescription
// ---------------------------------------------------------------------------

export const PROGRAM_STATUSES = ["draft", "active", "archived"] as const;
export const ProgramStatus = z.enum(PROGRAM_STATUSES);
export type ProgramStatus = z.infer<typeof ProgramStatus>;

export const SET_TYPES = ["working", "backoff"] as const;
export const SetType = z.enum(SET_TYPES);
export type SetType = z.infer<typeof SetType>;

/**
 * The label on a program exercise: what the trainer emphasizes with it in the
 * session. Built-in keys, in their default order. Labels come from four
 * categories — priority (Primary, Secondary, Auxiliary), training quality
 * (Plyometric, Power, Strength, Strength / Supplemental, Conditioning), body
 * region (Core) and prep & recovery (Movement Prep, Mobility / Recovery).
 * Secondary, Strength and Strength / Supplemental are different labels. "core"
 * here is the body-region label, not the `core` muscle group. Trainers add
 * their own labels (`label:<uuid>`, roles.ts).
 */
export const EXERCISE_ROLES = [
  "movement_prep",
  "plyometric",
  "power",
  "primary",
  "secondary",
  "strength",
  "supplemental",
  "accessory",
  "core",
  "conditioning",
  "mobility",
] as const;
export const BuiltinRole = z.enum(EXERCISE_ROLES);
export type BuiltinRole = z.infer<typeof BuiltinRole>;

/** Prefix of a trainer label's role value: `label:<uuid>`. */
export const CUSTOM_ROLE_PREFIX = "label:";
export const CustomRole = z.templateLiteral([CUSTOM_ROLE_PREFIX, z.uuid()]);
export type CustomRole = z.infer<typeof CustomRole>;
/** A built-in key or `label:<uuid>` (a trainer's own label). */
export const ExerciseRole = z.union([BuiltinRole, CustomRole]);
export type ExerciseRole = z.infer<typeof ExerciseRole>;
export const isBuiltinRole = (r: unknown): r is BuiltinRole =>
  typeof r === "string" && (EXERCISE_ROLES as readonly string[]).includes(r);
export const customRoleKey = (id: string): CustomRole => `${CUSTOM_ROLE_PREFIX}${id}` as CustomRole;

export const ROLE_CATEGORIES = ["priority", "quality", "region", "prep"] as const;
export type RoleCategory = (typeof ROLE_CATEGORIES)[number];
export const ROLE_CATEGORY_NAMES: Record<RoleCategory, string> = {
  priority: "Priority",
  quality: "Training quality",
  region: "Body region",
  prep: "Prep & recovery",
};

/**
 * Name (pickers), chip (the trainer's shorthand), category, default rank and
 * meaning per built-in label; the meaning is also fed to the AI prompt.
 * Ranks of the labels added later (Plyometric 70, Supplemental 440,
 * Conditioning 640, Mobility 740) sit at a non-dyadic fraction of the 100 gap,
 * so they never tie with a trainer label placed by `rankAfter` (midpoints:
 * 450, 425, 650, 700 …).
 */
export const EXERCISE_ROLE_INFO: Record<
  BuiltinRole,
  { name: string; chip: string; category: RoleCategory; rank: number; description: string }
> = {
  movement_prep: {
    name: "Movement Prep",
    chip: "Prep",
    category: "prep",
    rank: 50,
    description: "Prepare the body for training — activation, dynamic warm-up, ramp-up drills.",
  },
  plyometric: {
    name: "Plyometric",
    chip: "Plyo",
    category: "quality",
    rank: 70,
    description: "Reactive jumps, hops and bounds — stretch-shortening work, low contacts, done fresh.",
  },
  power: {
    name: "Power",
    chip: "Power",
    category: "quality",
    rank: 100,
    description:
      "Develop explosive force and rate of force development — jumps, throws, Olympic lift variations, done fresh.",
  },
  primary: {
    name: "Primary",
    chip: "Primary",
    category: "priority",
    rank: 200,
    description: "The main exercise around which the session is structured.",
  },
  secondary: {
    name: "Secondary",
    chip: "Secondary",
    category: "priority",
    rank: 300,
    description: "Secondary compound movement supporting the primary objective.",
  },
  strength: {
    name: "Strength",
    chip: "Str",
    category: "quality",
    rank: 400,
    description: "Work for maximal force — heavy loads, low to moderate reps.",
  },
  supplemental: {
    name: "Strength / Supplemental",
    chip: "Supp",
    category: "quality",
    rank: 440,
    description: "Additional force-development work — close variations of the main lifts, extra compound sets, moderate loads.",
  },
  accessory: {
    name: "Auxiliary",
    chip: "Aux",
    category: "priority",
    rank: 500,
    description:
      "Targeted assistance, unilateral and isolation work — weak points, balance, usually higher reps.",
  },
  core: {
    name: "Core",
    chip: "Core",
    category: "region",
    rank: 600,
    description: "Trunk stability and anti-movement capacity — planks, Pallof presses, carries, rollouts.",
  },
  conditioning: {
    name: "Conditioning",
    chip: "Cond",
    category: "quality",
    rank: 640,
    description: "Energy system development and work capacity — intervals, bike, rower, sleds.",
  },
  mobility: {
    name: "Mobility / Recovery",
    chip: "Mob",
    category: "prep",
    rank: 740,
    description: "Restore movement quality and support recovery — stretching, foam rolling, breathing.",
  },
};

/** Rank lookup for sorting — a merged label list (roles.ts) or the built-in defaults. */
export interface RoleRank {
  key: string;
  rank: number;
  archived?: boolean;
  /** The label's name, where the list has it (a merged label list does): wording reads it. */
  name?: string;
}

/**
 * Stable sort by session block (prep first), then by label rank (built-ins +
 * the trainer's labels) inside each block. Exercises without a role, with an
 * unknown label or an archived one keep their relative order at the end of
 * their block.
 */
export function sortExercisesByRole<T extends { role?: string | null; group?: string | null; block?: string | null }>(
  list: readonly T[],
  labels?: readonly RoleRank[]
): T[] {
  const ranks = new Map<string, number>(
    labels
      ? labels.filter((l) => !l.archived).map((l) => [l.key, l.rank])
      : EXERCISE_ROLES.map((r) => [r, EXERCISE_ROLE_INFO[r].rank])
  );
  const rank = (r: string | null | undefined) => (r ? (ranks.get(r) ?? Infinity) : Infinity);
  // A superset sorts as one unit, ranked by its best-ranked member; its inside order is kept.
  const units = exerciseUnits(list).map((u) => ({
    items: u.items,
    block: blockOf(u.items[0]) === "prep" ? 0 : 1,
    rank: Math.min(...u.items.map((e) => rank(e.role))),
  }));
  return units
    .sort((a, b) => a.block - b.block || (a.rank === b.rank ? 0 : a.rank - b.rank))
    .flatMap((u) => u.items);
}

/**
 * Hard sets per movement-pattern bucket. Buckets don't overlap, so they sum to
 * the session's set total; unclassified = untagged exercises, noPattern =
 * exercises tagged "No pattern" (mobility, drills) — tagged, but in no bucket.
 */
export interface PatternBalance {
  push: number;
  pull: number;
  knee: number;
  hip: number;
  iso: number;
  carry: number;
  core: number;
  noPattern: number;
  unclassified: number;
}

/**
 * Hard sets in a prescription: every prescribed set. Set types are only
 * working and back-off (warm-ups are handled in the room), so all count.
 */
export function hardSetCount(sets: readonly { type?: SetType }[] | null | undefined): number {
  return sets?.length ?? 0;
}

/** Hard sets per movement pattern — the one balance count for the program page and draft review. */
export function patternBalance(
  list: readonly { /** The primary pattern only. */ movementPattern: string | null | undefined; sets: readonly { type?: SetType }[] | null | undefined }[]
): PatternBalance {
  const result: PatternBalance = {
    push: 0,
    pull: 0,
    knee: 0,
    hip: 0,
    iso: 0,
    carry: 0,
    core: 0,
    noPattern: 0,
    unclassified: 0,
  };
  for (const item of list) {
    const n = hardSetCount(item.sets);
    const p = item.movementPattern;
    // "Multi-movement" is never a primary; on its own it counts as untagged.
    if (!p || p === MULTI_MOVEMENT) {
      result.unclassified += n;
      continue;
    }
    if (p === NO_PATTERN) {
      result.noPattern += n;
      continue;
    }
    if (p === "vertical_push" || p === "horizontal_push") {
      result.push += n;
    } else if (p === "vertical_pull" || p === "horizontal_pull") {
      result.pull += n;
    } else if (p === "knee_dominant") {
      result.knee += n;
    } else if (p === "hip_dominant") {
      result.hip += n;
    } else if (p === "isolation") {
      result.iso += n;
    } else if (p === "carry") {
      result.carry += n;
    }
    if (MOVEMENT_PATTERN_INFO[p as MovementPattern]?.core) {
      result.core += n;
    }
  }
  return result;
}

/** Pattern balance over sessions whose exercises are catalog refs (a program week, an AI draft). Main work only. */
export function sessionsPatternBalance(
  sessions: readonly {
    exercises: readonly {
      exerciseId?: string | null;
      prescribedSets: readonly { type?: SetType }[];
      block?: string | null;
      role?: string | null;
    }[];
  }[],
  patternOf: (exerciseId: string) => string | null | undefined
): PatternBalance {
  return patternBalance(
    sessions.flatMap((s) =>
      mainWork(s.exercises).map((e) => ({
        movementPattern: e.exerciseId ? patternOf(e.exerciseId) : null,
        sets: e.prescribedSets,
      }))
    )
  );
}

/** "18 sets — push 6 · pull 5 · iso 4 · core 2 · 2 no pattern · 1 untagged" — total first, so every set is accounted for. */
export function formatPatternBalance(b: PatternBalance): string {
  const parts = (["push", "pull", "knee", "hip", "iso", "carry", "core"] as const).filter((k) => b[k] > 0).map((k) => `${k} ${b[k]}`);
  if (b.noPattern > 0) parts.push(`${b.noPattern} no pattern`);
  if (b.unclassified > 0) parts.push(`${b.unclassified} untagged`);
  const total = b.push + b.pull + b.knee + b.hip + b.iso + b.carry + b.core + b.noPattern + b.unclassified;
  return total > 0 ? `${total} ${total === 1 ? "set" : "sets"} — ${parts.join(" · ")}` : "no exercises";
}

/** Four tempo phases, each a digit (seconds) or X (explosive): "3-1-1-0" or "31X0". */
export const TEMPO_PATTERN = /^(?:[0-9xX](?:-[0-9xX]){3}|[0-9xX]{4})$/;

/** A single prescribed set within a program exercise. */
export const PrescribedSet = z
  .object({
    /** 1-indexed order within the exercise. */
    setNumber: z.number().int().min(1).max(20),
    type: SetType.default("working"),
    /** Target rep count. 0 = not rep-based (timed or failure set).
     *  When `amrap` is true this is the *minimum*. */
    reps: z.number().int().min(0).max(100),
    amrap: z.boolean().default(false),
    /** Lower bound of a rep range — `reps` holds the upper bound (e.g. 6–10). */
    repsMin: z.number().int().min(0).max(100).optional(),
    /** Time-based prescription (planks, timed holds) — replaces reps. */
    durationSeconds: z.number().int().min(1).max(3600).optional(),
    /** Load target. Absent/null = auto-regulate by RPE (or bodyweight). */
    targetWeightKg: z.number().min(0).max(600).nullable().optional(),
    /** Load as a % of the client's 1RM for this exercise (resolved by `resolveLoadKg`).
     *  When the client has that 1RM it wins over `targetWeightKg` (the fallback). */
    percent1rm: z.number().min(1).max(110).optional(),
    /** Target rate of perceived exertion, 1–10. With `targetRpeMin`, the range's upper bound. */
    targetRpe: z.number().min(1).max(10).optional(),
    /** Lower bound of an RPE range (e.g. 7–8). */
    targetRpeMin: z.number().min(1).max(10).optional(),
    /** Reps in reserve, 0–10. */
    targetRir: z.number().min(0).max(10).optional(),
    /** Tempo: eccentric, bottom pause, concentric, top pause — "3-1-1-0" or "31X0" (X = explosive). */
    tempo: z.string().regex(TEMPO_PATTERN, "tempo must be 4 phases, e.g. 3-1-1-0 or 31X0").optional(),
    /** AMRAP only: stop the set at this RPE instead of going to failure. */
    stopRpe: z.number().min(1).max(10).optional(),
    /** Planned rest after this set, in seconds. */
    restSeconds: z.number().int().min(0).max(600).optional(),
  })
  .refine((s) => s.reps > 0 || s.amrap || s.durationSeconds !== undefined, {
    message: "reps 0 requires amrap (failure set) or durationSeconds (timed set)",
  })
  .refine((s) => s.repsMin === undefined || s.repsMin <= s.reps, {
    message: "repsMin must be ≤ reps (reps is the range's upper bound)",
  })
  .refine((s) => s.targetRpeMin === undefined || (s.targetRpe !== undefined && s.targetRpeMin <= s.targetRpe), {
    message: "targetRpeMin needs targetRpe and must be ≤ it (targetRpe is the range's upper bound)",
    path: ["targetRpeMin"],
  })
  .refine((s) => s.stopRpe === undefined || s.amrap, {
    message: "stopRpe is for AMRAP sets only",
    path: ["stopRpe"],
  });
export type PrescribedSet = z.infer<typeof PrescribedSet>;

export const ProgramExercise = z.object({
  id: z.string().min(1),
  exerciseId: z.string().min(1),
  /**
   * Display name captured at write time (catalog name, custom-exercise name,
   * or draft name). Programs render it directly — no catalog join on read.
   */
  exerciseName: z.string().min(1).max(200).optional(),
  /** Label: a built-in key or `label:<uuid>`. Absent on programs written before roles existed. */
  role: ExerciseRole.optional(),
  /** 0-indexed order within the session. */
  order: z.number().int().min(0),
  prescribedSets: z.array(PrescribedSet).min(1).max(20),
  /** Coach cue for this exercise in this program, e.g. "2s pause at bottom". */
  notes: z.string().max(1000).optional(),
  /** Superset / circuit letter; members share it, sit adjacent and have equal set counts (= rounds). */
  group: z.string().regex(/^[A-Z]$/).optional(),
  /** Session block, separate from the role label. Absent = main (or prep for the legacy movement_prep role, see blockOf). */
  block: SessionBlock.optional(),
});
export type ProgramExercise = z.infer<typeof ProgramExercise>;

/**
 * Block rules for an exercise session: at most MAX_PREP_EXERCISES prep and
 * MAX_MAIN_EXERCISES main, and at least one main exercise. A legacy session
 * whose only exercises read as prep through the old movement_prep role (no
 * explicit block anywhere) is let through, so an old program still saves.
 */
export function blockIssues(list: readonly { block?: string | null; role?: string | null }[]): string[] {
  const issues: string[] = [];
  const prep = list.filter((e) => blockOf(e) === "prep").length;
  const main = list.length - prep;
  if (prep > MAX_PREP_EXERCISES) issues.push(`movement prep holds at most ${MAX_PREP_EXERCISES} exercises`);
  if (main > MAX_MAIN_EXERCISES) issues.push(`main work holds at most ${MAX_MAIN_EXERCISES} exercises`);
  if (list.length > 0 && main === 0 && list.some((e) => e.block === "prep")) {
    issues.push("exercise session requires at least one main-work exercise");
  }
  return issues;
}

export const SESSION_KINDS = ["exercises", "cardio"] as const;
/** Reads through the kind alias (sessionKind.ts): "lifting" (release 1 data) parses as "exercises". */
export const SessionKind = z.preprocess(normalizeKind, z.enum(SESSION_KINDS));
export type SessionKind = z.infer<typeof SessionKind>;

/** Who entered a session log: the trainer, or the client in the portal. */
export const LOGGED_BY = ["trainer", "client"] as const;
export const LoggedBy = z.enum(LOGGED_BY);
export type LoggedBy = z.infer<typeof LoggedBy>;

/** How a modality shows speed: pace per km (run, walk), split per 500 m (row, ski), km/h (bike), or not at all. */
export const CARDIO_METRICS = ["pace", "split", "speed", "none"] as const;
export const CardioMetric = z.enum(CARDIO_METRICS);
export type CardioMetric = z.infer<typeof CardioMetric>;

/** A target heart-rate band in bpm; overrides the zone when both are set. */
export const HrBpmRange = z
  .object({
    min: z.number().int().min(30).max(240),
    max: z.number().int().min(30).max(240),
  })
  .refine((r) => r.min <= r.max, { message: "hrBpm min must be ≤ max", path: ["min"] });
export type HrBpmRange = z.infer<typeof HrBpmRange>;

/** Seconds per km a prescription or interval can target: 1:00/km to 30:00/km. */
export const PaceSecPerKm = z.number().int().min(60).max(1800);

export const CARDIO_INTERVAL_TYPES = ["warmup", "work", "active_recovery", "passive_recovery", "cooldown"] as const;
export const CardioIntervalType = z.enum(CARDIO_INTERVAL_TYPES);
export type CardioIntervalType = z.infer<typeof CardioIntervalType>;

/** The rest between reps of a work interval, with an optional easy target (an active jog at Z1, 7:00/km). */
export const CardioRecovery = z.object({
  type: z.enum(["active_recovery", "passive_recovery"]).default("passive_recovery"),
  durationSec: z.number().int().min(1).max(3600).optional(),
  distanceM: z.number().int().min(1).max(10000).optional(),
  hrZone: z.number().int().min(1).max(5).optional(),
  paceSecPerKm: PaceSecPerKm.optional(),
});
export type CardioRecovery = z.infer<typeof CardioRecovery>;

/** Most intervals one cardio session holds. */
export const MAX_CARDIO_INTERVALS = 20;

/**
 * One line of a structured cardio session. Never name a key `kind` or
 * `format`: normalizeKinds rewrites those everywhere in a document.
 */
export const CardioInterval = z.object({
  id: z.string().min(1).max(64),
  type: CardioIntervalType,
  repeat: z.number().int().min(1).max(50).default(1),
  durationSec: z.number().int().min(1).max(4 * 3600).optional(),
  distanceM: z.number().int().min(1).max(100_000).optional(),
  hrZone: z.number().int().min(1).max(5).optional(),
  hrBpm: HrBpmRange.optional(),
  paceSecPerKm: PaceSecPerKm.optional(),
  rpe: z.number().min(1).max(10).optional(),
  notes: z.string().max(280).optional(),
  /** Work intervals only: rest between reps, counted repeat − 1 times (or repeat with recoveryAfterLast). */
  recovery: CardioRecovery.optional(),
  recoveryAfterLast: z.boolean().optional(),
});
export type CardioInterval = z.infer<typeof CardioInterval>;

export const CardioPrescription = z.object({
  modality: z.string().min(1).max(80), // "Bike", "Run", "Rower"…
  durationMin: z.number().int().min(1).max(300).nullable().optional(), // null = unspecified (legacy)
  hrZone: z.number().int().min(1).max(5).nullable().optional(),
  intensity: z.string().max(60).optional(), // labelled intensity ("easy", "85% FTP")
  distanceKm: z.number().min(0).max(300).optional(),
  targetRpe: z.number().min(1).max(10).optional(),
  /** Target pace for the whole session. */
  paceSecPerKm: PaceSecPerKm.optional(),
  /** Target HR band in bpm; overrides hrZone when set. */
  hrBpm: HrBpmRange.optional(),
  /** The trainer's modality row (or a preset key) the name was captured from. */
  modalityId: z.string().min(1).max(64).optional(),
  /** The template (preset key or saved template id) this was started from. */
  templateId: z.string().min(1).max(64).optional(),
  intervals: z.array(CardioInterval).max(MAX_CARDIO_INTERVALS).optional(),
});
export type CardioPrescription = z.infer<typeof CardioPrescription>;

export const ProgramSession = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(160),
    /** Position on its track ("Session N" / "Cardio N"), 1-based, unique per kind
     *  within a week and stable across weeks — the session's identity. */
    seq: z.number().int().min(1).max(14),
    /** Calendar placement, ISO 1=Mon…7=Sun; null/absent = unscheduled ("any day"). */
    weekday: z.number().int().min(1).max(7).nullable().optional(),
    /** 0-indexed order among the sessions placed on the same weekday. */
    order: z.number().int().min(0),
    kind: SessionKind.default("exercises"),
    /** Trainer's session type (see sessionTypes.ts); the name is captured at write time like exerciseName. */
    typeId: z.string().min(1).max(64).optional(),
    typeName: z.string().min(1).max(40).optional(),
    notes: z.string().max(2000).optional(),
    /** Prep sorted before main, then groups tidied (re-lettered, split at the block
     *  boundary, singletons dropped, rounds evened) so a lopsided edit never 422s. */
    exercises: z
      .preprocess(
        (v) => (Array.isArray(v) && v.every((e) => e !== null && typeof e === "object") ? normalizeGroups(orderByBlock(v)) : v),
        z.array(ProgramExercise).max(MAX_PREP_EXERCISES + MAX_MAIN_EXERCISES)
      )
      .default([]),
    cardio: CardioPrescription.nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.kind === "exercises") {
      if (val.exercises.length < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "exercise session requires at least one exercise",
          path: ["exercises"],
        });
      }
      if (val.cardio != null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "exercise session must not have a cardio prescription",
          path: ["cardio"],
        });
      }
      for (const message of groupIssues(val.exercises)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: ["exercises"] });
      }
      for (const message of blockIssues(val.exercises)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: ["exercises"] });
      }
    } else if (val.kind === "cardio") {
      if (val.cardio == null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "cardio session requires cardio prescription",
          path: ["cardio"],
        });
      }
      if (val.exercises.length !== 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "cardio session must not have exercises",
          path: ["exercises"],
        });
      }
    }
  });
export type ProgramSession = z.infer<typeof ProgramSession>;

export const MAX_SESSIONS_PER_WEEKDAY = 4;

/** Week letters for alternating blocks (FB-013): odd weeks are A, even weeks B. */
export const ROTATIONS = ["A", "B"] as const;
export const Rotation = z.enum(ROTATIONS);
export type Rotation = z.infer<typeof Rotation>;

/** A week = a set of sessions, each placed on a weekday (or unscheduled). */
export const ProgramWeek = z
  .object({
    week: z.number().int().min(1).max(26),
    /** A/B letter when the block alternates; absent = same every week. Always odd = A, even = B. */
    rotation: Rotation.optional(),
    sessions: z.array(ProgramSession).min(1).max(14),
  })
  .superRefine((w, ctx) => {
    const keys = new Set<string>();
    const perDay = new Map<number, number>();
    w.sessions.forEach((s, i) => {
      const key = sessionKey(s);
      if (keys.has(key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `duplicate session ${key}`, path: ["sessions", i, "seq"] });
      }
      keys.add(key);
      if (s.weekday != null) perDay.set(s.weekday, (perDay.get(s.weekday) ?? 0) + 1);
    });
    for (const [d, n] of perDay) {
      if (n > MAX_SESSIONS_PER_WEEKDAY) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `weekday ${d} has ${n} sessions (max ${MAX_SESSIONS_PER_WEEKDAY})`, path: ["sessions"] });
      }
    }
  });
export type ProgramWeek = z.infer<typeof ProgramWeek>;

/** Whole-document write boundary shared by the API and tests. */
export const ProgramWeeksDocument = z
  .array(ProgramWeek)
  .min(1)
  .max(26)
  .refine((ws) => ws.every((w, i) => w.week === i + 1), {
    message: "weeks must be contiguous, starting at week 1",
  });
export type ProgramWeeksDocument = z.infer<typeof ProgramWeeksDocument>;

/** Identity of a session within a week, stable across weeks: "exercises:2", "cardio:1". */
export function sessionKey(s: Pick<ProgramSession, "kind" | "seq">): string {
  return `${s.kind}:${s.seq}`;
}

/** Track label: "Session 2" / "Cardio 1". */
export function sessionTag(s: Pick<ProgramSession, "kind" | "seq">): string {
  return `${s.kind === "cardio" ? "Cardio" : "Session"} ${s.seq}`;
}

/** Programming order: exercise track then cardio track, each by seq. */
export function sessionsInSeqOrder<T extends Pick<ProgramSession, "kind" | "seq">>(sessions: readonly T[]): T[] {
  const rank = (s: T) => (s.kind === "cardio" ? 100 : 0) + s.seq;
  return [...sessions].sort((a, b) => rank(a) - rank(b));
}

/** Sessions grouped by weekday (1–7) in within-day order; key 0 = unscheduled. */
export function sessionsByWeekday<T extends Pick<ProgramSession, "weekday" | "order" | "kind" | "seq">>(
  sessions: readonly T[]
): Map<number, T[]> {
  const out = new Map<number, T[]>();
  for (let d = 0; d <= 7; d++) out.set(d, []);
  for (const s of sessionsInSeqOrder(sessions)) out.get(s.weekday ?? 0)!.push(s);
  for (const list of out.values()) list.sort((a, b) => a.order - b.order);
  return out;
}

/** Distinct weekdays with at least one session placed. */
export function placedWeekdays(sessions: readonly Pick<ProgramSession, "weekday">[]): number[] {
  return [...new Set(sessions.flatMap((s) => (s.weekday != null ? [s.weekday] : [])))].sort((a, b) => a - b);
}

/** Copy a one-week session template into every week 1..plannedWeeks, fresh
 *  session/exercise ids per week (seq, placement and catalog refs kept). */
export function stampWeeks(template: ProgramSession[], plannedWeeks: number): ProgramWeek[] {
  const weeks: ProgramWeek[] = [];
  for (let w = 1; w <= plannedWeeks; w++) {
    weeks.push({
      week: w,
      sessions: template.map((s) => ({
        ...s,
        id: crypto.randomUUID(),
        exercises: s.exercises.map((e) => ({ ...e, id: crypto.randomUUID() })),
      })),
    });
  }
  return weeks;
}

/** Copy two templates into weeks 1..plannedWeeks: odd weeks from `a` tagged "A",
 *  even weeks from `b` tagged "B"; fresh ids per week, like `stampWeeks`. */
export function stampAlternating(a: ProgramSession[], b: ProgramSession[], plannedWeeks: number): ProgramWeek[] {
  const odd = stampWeeks(a, plannedWeeks);
  const even = stampWeeks(b, plannedWeeks);
  return odd.map((w, i) => {
    const rotation = rotationOfWeek(w.week);
    return { week: w.week, rotation, sessions: rotation === "A" ? w.sessions : even[i].sessions };
  });
}

/** The letter week `week` gets in an alternating block: odd = A, even = B. */
export function rotationOfWeek(week: number): Rotation {
  return week % 2 === 1 ? "A" : "B";
}

/** True when any week carries an A/B letter. */
export function isAlternating(weeks: readonly Pick<ProgramWeek, "rotation">[]): boolean {
  return weeks.some((w) => w.rotation != null);
}

/** Tag every week odd A / even B (`on`), or drop the tags. Content untouched. Pure. */
export function setAlternating(weeks: ProgramWeek[], on: boolean): ProgramWeek[] {
  return weeks.map(({ rotation: _r, ...w }) => (on ? { ...w, rotation: rotationOfWeek(w.week) } : w));
}

/**
 * The week a later week builds on: the last earlier week with the same letter
 * (W5 → W3 when alternating), else the week before. null for week 1, or for
 * the first week of a letter (W2 in an A/B block). `skip` drops candidates
 * (e.g. deload weeks).
 */
export function basisWeek(
  weeks: readonly Pick<ProgramWeek, "week" | "rotation">[],
  week: number,
  skip: (week: number) => boolean = () => false
): number | null {
  const letter = weeks.find((w) => w.week === week)?.rotation;
  for (let n = week - 1; n >= 1; n--) {
    if (skip(n)) continue;
    const w = weeks.find((x) => x.week === n);
    if (!letter || w?.rotation === letter) return n;
  }
  return null;
}

/**
 * The week a weekly AI re-draft of week `currentWeek + 1` builds on. Without
 * letters it is the current week; in an A/B block it is the last earlier week
 * with the target's letter (W5 from W3), or the target itself when it is the
 * first week of its letter (W2 is the B routine as written).
 */
export function weekDraftBasis(weeks: readonly Pick<ProgramWeek, "week" | "rotation">[], currentWeek: number): number {
  const target = currentWeek + 1;
  if (!weeks.find((w) => w.week === target)?.rotation) return currentWeek;
  return basisWeek(weeks, target) ?? target;
}

/** First week of the block with `week`'s letter (W2 for a B week); 1 when the block doesn't alternate. */
export function firstWeekOfLetter(weeks: readonly Pick<ProgramWeek, "week" | "rotation">[], week: number): number {
  const letter = weeks.find((w) => w.week === week)?.rotation;
  if (!letter) return 1;
  return weeks.filter((w) => w.rotation === letter).reduce((m, w) => Math.min(m, w.week), week);
}

/** Targets for "Copy this week to…": every same-letter week (alternating only),
 *  every week, then each single week. `weeks` lists the target week numbers. */
export type CopyTarget =
  | { kind: "letter"; letter: Rotation; weeks: number[] }
  | { kind: "all"; weeks: number[] }
  | { kind: "week"; weeks: [number] };

export function copyWeekTargets(weeks: readonly Pick<ProgramWeek, "week" | "rotation">[], from: number): CopyTarget[] {
  const others = weeks.filter((w) => w.week !== from);
  const out: CopyTarget[] = [];
  const letter = weeks.find((w) => w.week === from)?.rotation;
  if (letter) {
    const same = others.filter((w) => w.rotation === letter).map((w) => w.week);
    if (same.length > 0) out.push({ kind: "letter", letter, weeks: same });
  }
  if (others.length > 0) out.push({ kind: "all", weeks: others.map((w) => w.week) });
  for (const w of others) out.push({ kind: "week", weeks: [w.week] });
  return out;
}

/**
 * Copy week `from`'s sessions onto each target week with fresh session and
 * exercise ids (seq, placement and catalog refs kept, each target keeps its
 * own week number and letter). Weeks where `hasLogs` is true are left alone
 * and returned in `skipped`: new ids would orphan their logged sets. Pure.
 */
export function copyWeekTo(
  weeks: ProgramWeek[],
  from: number,
  targets: readonly number[],
  hasLogs: (week: number) => boolean
): { weeks: ProgramWeek[]; skipped: number[] } {
  const src = weeks.find((w) => w.week === from);
  if (!src) return { weeks, skipped: [] };
  const want = new Set(targets.filter((t) => t !== from));
  const skipped: number[] = [];
  const out = weeks.map((w) => {
    if (!want.has(w.week)) return w;
    if (hasLogs(w.week)) {
      skipped.push(w.week);
      return w;
    }
    const { rotation: _r, ...copy } = cloneProgramWeeks([src])[0];
    return w.rotation ? { ...copy, week: w.week, rotation: w.rotation } : { ...copy, week: w.week };
  });
  return { weeks: out, skipped };
}

/** A week's routine for A/B comparison: each session's track and its
 *  exercises (or cardio modality) in order. Names, sets and loads are left out:
 *  progression changes those from week to week. */
function routineShape(w: ProgramWeek): string {
  return JSON.stringify(
    sessionsInSeqOrder(w.sessions).map((s) => [
      s.kind,
      s.seq,
      s.kind === "cardio"
        ? (s.cardio?.modality ?? "")
        : [...s.exercises].sort((a, b) => a.order - b.order).map((e) => e.exerciseId),
    ])
  );
}

/** True when some B week runs a different routine than the A week before it
 *  (W2 vs W1, W4 vs W3…): other sessions or other exercises. Pure. */
export function alternatingWeeksDiffer(weeks: readonly ProgramWeek[]): boolean {
  return weeks.some((w) => {
    if (w.rotation !== "B") return false;
    const a = weeks.find((x) => x.week === w.week - 1);
    return a != null && routineShape(a) !== routineShape(w);
  });
}

/**
 * Turn A/B weeks off and make every week follow letter `use`: each week of
 * the other letter becomes a copy (fresh ids) of its pair, so per-letter
 * progression is kept. With A, B week n copies week n-1; with B, A week n
 * copies week n+1 (a trailing A week copies the week before it). A deload
 * source falls back to the nearest same-letter week that isn't one. Logged
 * and deload targets are left alone and listed. Letters are dropped from every
 * week. Pure.
 */
export function matchAlternatingWeeks(
  weeks: ProgramWeek[],
  use: Rotation,
  hasLogs: (week: number) => boolean,
  isDeload: (week: number) => boolean
): { weeks: ProgramWeek[]; skipped: { logged: number[]; deload: number[] } } {
  const skipped = { logged: [] as number[], deload: [] as number[] };
  const ofLetter = (n: number) => weeks.some((w) => w.week === n && w.rotation === use);
  const usable = (n: number) => ofLetter(n) && !isDeload(n);
  let out = weeks;
  for (const w of weeks) {
    if (!w.rotation || w.rotation === use) continue;
    const pair = use === "A" ? w.week - 1 : ofLetter(w.week + 1) ? w.week + 1 : w.week - 1;
    let src: number | undefined = usable(pair) ? pair : undefined;
    for (let d = 2; src == null && d <= weeks.length; d += 2) {
      src = [pair - d, pair + d].find(usable);
    }
    if (src == null) continue;
    if (hasLogs(w.week)) skipped.logged.push(w.week);
    else if (isDeload(w.week)) skipped.deload.push(w.week);
    else out = copyWeekTo(out, src, [w.week], () => false).weeks;
  }
  return { weeks: setAlternating(out, false), skipped };
}

/** Deep-copy program weeks with fresh session/exercise ids; catalog
 *  exerciseId refs, seq, placement, roles, sets and week numbers are kept. Pure. */
export function cloneProgramWeeks(weeks: ProgramWeek[]): ProgramWeek[] {
  return weeks.map((w) => ({
    ...w,
    sessions: w.sessions.map((s) => ({
      ...s,
      id: crypto.randomUUID(),
      exercises: s.exercises.map((e) => ({
        ...e,
        id: crypto.randomUUID(),
        prescribedSets: e.prescribedSets.map((ps) => ({ ...ps })),
      })),
    })),
  }));
}

const isUuid = (id: string) => z.string().uuid().safeParse(id).success;

/**
 * The weeks as saved: a session or exercise id the log API can't take (`valid`: a UUID), or one
 * already used earlier in the document, gets a fresh UUID. The first occurrence keeps its id, so
 * logs stay linked to it. A repeated session id in `logged` stays everywhere: its logs count for
 * the week of their date (`sessionWeeks`), and a fresh id would move them all to the first week.
 */
export function withSoundIds<W extends ProgramWeek>(
  weeks: readonly W[],
  valid: (id: string) => boolean = isUuid,
  logged: ReadonlySet<string> = new Set()
): W[] {
  const taken = { session: new Set<string>(), exercise: new Set<string>() };
  const sound = (id: string, of: "session" | "exercise") => {
    const next = valid(id) && (!taken[of].has(id) || (of === "session" && logged.has(id))) ? id : crypto.randomUUID();
    taken[of].add(next);
    return next;
  };
  return weeks.map((w) => ({
    ...w,
    sessions: w.sessions.map((s) => ({ ...s, id: sound(s.id, "session"), exercises: s.exercises.map((e) => ({ ...e, id: sound(e.id, "exercise") })) })),
  }));
}

/** UUID session ids written more than once in the document (a copy that kept its ids). */
export function repeatedSessionIds(weeks: readonly ProgramWeek[]): string[] {
  const ids = weeks.flatMap((w) => w.sessions.map((s) => s.id));
  return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i && isUuid(id)))];
}

/** All sessions of one week in programming order (empty when the week has no doc). */
export function weekSessions(weeks: ProgramWeek[], week: number): ProgramSession[] {
  const found = weeks.find((w) => w.week === week);
  return found ? sessionsInSeqOrder(found.sessions) : [];
}

/**
 * Convert a pre-redesign week (`days[]` of `{day, weekday, sessions[]}`) to the
 * flat shape. Day order sets each track's seq; a day's weekday becomes each of
 * its sessions' placement (null stays unscheduled); order within a weekday
 * continues across days that share it. Session ids are kept so logs stay linked.
 * Already-flat weeks pass through. Pure.
 */
export function migrateLegacyWeek(w: any): ProgramWeek {
  if (!Array.isArray(w?.days)) return w as ProgramWeek;
  const seq = { exercises: 0, cardio: 0 };
  const used = new Map<number, number>();
  const days = [...w.days].sort((a: any, b: any) => (a.day ?? 0) - (b.day ?? 0));
  const sessions: ProgramSession[] = [];
  for (const d of days) {
    const list = [...(d.sessions ?? [])].sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0));
    for (const s of list) {
      const kind: SessionKind = s.kind === "cardio" ? "cardio" : "exercises";
      const weekday: number | null = d.weekday ?? null;
      const slot = weekday ?? 0;
      const order = used.get(slot) ?? 0;
      used.set(slot, order + 1);
      sessions.push({ ...s, kind, seq: ++seq[kind], weekday, order });
    }
  }
  const { days: _days, ...rest } = w;
  return { ...rest, sessions };
}

// ---------------------------------------------------------------------------
// Program editing (pure)
// ---------------------------------------------------------------------------

export function newSet(over?: Partial<PrescribedSet>): PrescribedSet {
  return {
    setNumber: 1,
    type: "working",
    reps: 8,
    amrap: false,
    targetRpe: 8,
    restSeconds: 150,
    ...over,
  };
}

export function defaultCardio(): CardioPrescription {
  return {
    modality: "",
    durationMin: 30,
    hrZone: 2,
    intensity: "",
    distanceKm: undefined,
    targetRpe: undefined,
  };
}

export function addExercise(
  s: ProgramSession,
  exerciseId: string,
  exerciseName: string
): ProgramSession {
  const len = s.exercises.length;
  const newEx: ProgramExercise = {
    id: crypto.randomUUID(),
    exerciseId,
    exerciseName,
    order: len,
    prescribedSets: [],
  };
  const exercises = [...s.exercises, newEx].map((e, i) => ({
    ...e,
    order: i,
  }));
  return { ...s, exercises };
}

export function removeExercise(s: ProgramSession, index: number): ProgramSession {
  if (index < 0 || index >= s.exercises.length) return s;
  const exercises = s.exercises
    .filter((_, i) => i !== index)
    .map((e, i) => ({ ...e, order: i }));
  return { ...s, exercises };
}

export function moveExercise(
  s: ProgramSession,
  from: number,
  to: number
): ProgramSession {
  if (
    from < 0 ||
    from >= s.exercises.length ||
    to < 0 ||
    to >= s.exercises.length ||
    from === to
  ) {
    return s;
  }
  const next = [...s.exercises];
  const temp = next[from];
  next[from] = next[to];
  next[to] = temp;
  return {
    ...s,
    exercises: next.map((e, i) => ({ ...e, order: i })),
  };
}

export function addSet(e: ProgramExercise, type?: SetType): ProgramExercise {
  const next = newSet({
    ...(type ? { type } : {}),
    setNumber: e.prescribedSets.length + 1,
  });
  const prescribedSets = [...e.prescribedSets, next].map((s, i) => ({
    ...s,
    setNumber: i + 1,
  }));
  return { ...e, prescribedSets };
}

export function removeSet(e: ProgramExercise, index: number): ProgramExercise {
  if (index < 0 || index >= e.prescribedSets.length) return e;
  const prescribedSets = e.prescribedSets
    .filter((_, i) => i !== index)
    .map((s, i) => ({ ...s, setNumber: i + 1 }));
  return { ...e, prescribedSets };
}

/** Next free seq on a kind's track (gaps are not reused, so identity never shifts). */
export function nextSeq(sessions: readonly Pick<ProgramSession, "kind" | "seq">[], kind: SessionKind): number {
  return Math.max(0, ...sessions.filter((s) => s.kind === kind).map((s) => s.seq)) + 1;
}

/** Append a new session at the end of `weekday` (null = unscheduled). */
export function addSession(w: ProgramWeek, kind: SessionKind = "exercises", weekday: number | null = null): ProgramWeek {
  const seq = nextSeq(w.sessions, kind);
  const order = w.sessions.filter((s) => (s.weekday ?? null) === weekday).length;
  const s: ProgramSession = {
    id: crypto.randomUUID(),
    name: kind === "cardio" ? `Cardio ${seq}` : `Session ${seq}`,
    seq,
    weekday,
    order,
    kind,
    exercises: [],
    cardio: kind === "cardio" ? defaultCardio() : null,
  };
  return { ...w, sessions: [...w.sessions, s] };
}

/** Rewrite within-day order to 0..n-1 for every weekday. */
export function compactOrder(sessions: ProgramSession[]): ProgramSession[] {
  const next = new Map<number, number>();
  const ranked = [...sessions].sort((a, b) => (a.weekday ?? 0) - (b.weekday ?? 0) || a.order - b.order);
  const orderOf = new Map<string, number>();
  for (const s of ranked) {
    const d = s.weekday ?? 0;
    const o = next.get(d) ?? 0;
    orderOf.set(s.id, o);
    next.set(d, o + 1);
  }
  return sessions.map((s) => ({ ...s, order: orderOf.get(s.id)! }));
}

export function removeSession(w: ProgramWeek, id: string): ProgramWeek {
  return { ...w, sessions: compactOrder(w.sessions.filter((s) => s.id !== id)) };
}

/**
 * Place a session on `weekday` (null = unscheduled) at `index` within that day.
 * Placement only — the session's content and seq are untouched.
 */
export function placeSession(w: ProgramWeek, id: string, weekday: number | null, index: number): ProgramWeek {
  const moving = w.sessions.find((s) => s.id === id);
  if (!moving) return w;
  const target = sessionsByWeekday(w.sessions.filter((s) => s.id !== id)).get(weekday ?? 0)!;
  const at = Math.max(0, Math.min(index, target.length));
  const reordered = [...target.slice(0, at), { ...moving, weekday }, ...target.slice(at)];
  const placed = new Map(reordered.map((s, i) => [s.id, { ...s, weekday, order: i }]));
  const sessions = w.sessions.map((s) => placed.get(s.id) ?? s);
  return { ...w, sessions: compactOrder(sessions) };
}

/** Copy week `from`'s placement (by session key) onto every other week — in an A/B
 *  block, only onto weeks with the same letter — or onto `targets` only (e.g. the
 *  later weeks from `forwardWeeks`, so finished weeks keep their history). Content
 *  untouched; sessions with no match in `from` keep their own placement. */
export function applyPlacementToAllWeeks(weeks: ProgramWeek[], from: number, targets?: readonly number[]): ProgramWeek[] {
  const src = weeks.find((w) => w.week === from);
  if (!src) return weeks;
  const at = new Map(src.sessions.map((s) => [sessionKey(s), { weekday: s.weekday ?? null, order: s.order }]));
  const only = targets ? new Set(targets) : null;
  return weeks.map((w) =>
    w.week === from || (only ? !only.has(w.week) : src.rotation != null && w.rotation !== src.rotation)
      ? w
      : { ...w, sessions: compactOrder(w.sessions.map((s) => ({ ...s, ...(at.get(sessionKey(s)) ?? {}) }))) }
  );
}

/** Switch a session's kind. Pass `seq` (from `nextSeq` on the new kind's track)
 *  when the session lives in a week, so its key stays unique. */
export function switchSessionKind(
  s: ProgramSession,
  kind: SessionKind,
  seq: number = s.seq
): ProgramSession {
  if (kind === s.kind) return s;
  if (kind === "cardio") {
    return { ...s, kind: "cardio", seq, exercises: [], cardio: defaultCardio() };
  }
  return { ...s, kind: "exercises", seq, cardio: null };
}

export function setRepsRange(
  ps: PrescribedSet,
  min: number | null,
  max: number
): PrescribedSet {
  const clampedMax = Math.min(100, Math.max(1, Math.round(max)));
  if (ps.amrap || ps.durationSeconds != null) {
    return { ...ps, reps: clampedMax };
  }
  if (min != null && min < clampedMax) {
    const clampedMin = Math.max(0, Math.round(min));
    return { ...ps, reps: clampedMax, repsMin: clampedMin };
  }
  return { ...ps, reps: clampedMax, repsMin: undefined };
}

export function setAmrap(ps: PrescribedSet, on: boolean): PrescribedSet {
  if (on) {
    return {
      ...ps,
      amrap: true,
      repsMin: undefined,
    };
  }
  return {
    ...ps,
    amrap: false,
  };
}

export function setTimed(
  ps: PrescribedSet,
  seconds: number | null
): PrescribedSet {
  if (seconds != null && seconds >= 1) {
    return {
      ...ps,
      durationSeconds: Math.round(seconds),
      repsMin: undefined,
    };
  }
  return {
    ...ps,
    durationSeconds: undefined,
  };
}


/** The pre-change flat session shape incl. `conditioning` — for the data-migration
 *  script only; frozen copy of the current ProgramSession zod (:372-381). */
export const LegacyProgramSession = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(160),
  order: z.number().int().min(0),
  exercises: z.array(ProgramExercise).min(1).max(20),
  notes: z.string().max(2000).optional(),
  conditioning: z
    .object({
      label: z.string().min(1).max(80),
      detail: z.string().min(1).max(500),
    })
    .nullable()
    .optional(),
});
export type LegacyProgramSession = z.infer<typeof LegacyProgramSession>;

// ---------------------------------------------------------------------------
// Periodization (phasing)
// ---------------------------------------------------------------------------

export const WEEK_DIRECTIVES = [
  "base",
  "+volume",
  "+intensity",
  "deload",
  "transition",
  "test",
] as const;
export const WeekDirective = z.enum(WEEK_DIRECTIVES);
export type WeekDirective = z.infer<typeof WeekDirective>;

export const WEEK_METRICS = ["overall_volume", "rep_volume", "intensity"] as const;
export const WeekMetric = z.enum(WEEK_METRICS);
export type WeekMetric = z.infer<typeof WeekMetric>;

export const WeekTarget = z.object({
  metric: WeekMetric,
  deltaPercent: z.number().min(-100).max(200), // % vs the PREVIOUS week
});
export type WeekTarget = z.infer<typeof WeekTarget>;

export const PROGRESSION_KINDS = ["kg", "percent", "sets"] as const;
export const ProgressionKind = z.enum(PROGRESSION_KINDS);
export type ProgressionKind = z.infer<typeof ProgressionKind>;

/** How a week's prescriptions change vs the week before (progression.ts):
 *  kg → add to kg targets; percent → add %1RM points (scale kg-only targets);
 *  sets → add/remove working sets per exercise. */
export const WeekProgression = z
  .object({
    kind: ProgressionKind,
    amount: z.number().min(-50).max(50),
  })
  .refine((p) => p.amount !== 0, { message: "progression amount must not be 0", path: ["amount"] })
  .refine((p) => p.kind !== "sets" || Number.isInteger(p.amount), {
    message: "a sets progression adds whole sets",
    path: ["amount"],
  });
export type WeekProgression = z.infer<typeof WeekProgression>;

/** One week of a periodization scheme: what this week should do. */
export const WeekPlan = z.object({
  week: z.number().int().min(1).max(26),
  directive: WeekDirective,
  target: WeekTarget.optional(),
  /** Rule that generates this week's prescriptions from the week before ("Apply progression"). */
  progression: WeekProgression.optional(),
  note: z.string().max(500).optional(),
});
export type WeekPlan = z.infer<typeof WeekPlan>;

/** The trainer's week-by-week guide for a program block. */
export const Phasing = z
  .object({
    /** The plan's own row count; for a saved program's length read `blockLength(program)`. */
    plannedWeeks: z.number().int().min(1).max(26),
    /** Current block phase name, e.g. "accumulation". */
    phase: z.string().min(1).max(120),
    nextPhase: z.string().min(1).max(120).nullable().optional(),
    /** Explicit week-by-week progression — the trainer's periodization scheme. */
    weeks: z.array(WeekPlan).optional(),
  })
  .refine((p) => !p.weeks || p.weeks.every((w) => w.week <= p.plannedWeeks), {
    message: "week plans must fall within plannedWeeks",
  });
export type Phasing = z.infer<typeof Phasing>;

// ---------------------------------------------------------------------------
// Trainer library inputs — schemes + instruction templates
// ---------------------------------------------------------------------------

/** Most characters one instruction template (rule) holds. */
export const TEMPLATE_CONTENT_MAX = 4000;

export const InstructionTemplateInput = z.object({
  name: z.string().min(1).max(120),
  content: z.string().min(1).max(TEMPLATE_CONTENT_MAX),
});
export type InstructionTemplateInput = z.infer<typeof InstructionTemplateInput>;

export const PeriodizationSchemeInput = z
  .object({
    name: z.string().min(1).max(120),
    description: z.string().max(500).nullable().optional(),
    /** The preset key or scheme id this one was duplicated from. */
    basedOn: z.string().min(1).max(120).nullable().optional(),
    weeks: z.array(WeekPlan).min(2).max(26),
  })
  .refine((s) => s.weeks.every((w, i) => w.week === i + 1), {
    message: "weeks must be contiguous, starting at week 1",
  });
export type PeriodizationSchemeInput = z.infer<typeof PeriodizationSchemeInput>;

export const Program = z.object({
  id: z.string().uuid(),
  trainerId: z.string().uuid(),
  /** null while the program is an unassigned draft. */
  clientId: z.string().uuid().nullable(),
  name: z.string().min(1).max(160),
  description: z.string().max(2000).optional(),
  status: ProgramStatus.default("draft"),
  /** Bumped when a trainer edits an active program (version history). */
  version: z.number().int().min(1).default(1),
  /** Set when this program was drafted by AI, possibly on top of a previous one. */
  createdFromProgramId: z.string().uuid().nullable().default(null),
  aiAssisted: z.boolean().default(false),
  weeks: ProgramWeeksDocument,
  /** Stamped on first activation — basis for block-week math (derived, never edited). */
  activatedAt: z.string().nullable().optional(),
  phasing: Phasing.nullable().optional(),
  direction: z.string().max(500).nullable().optional(),
  createdAt: z.string(),
});
export type Program = z.infer<typeof Program>;

// ---------------------------------------------------------------------------
// Workout logging (client side)
// ---------------------------------------------------------------------------

export const LoggedSet = z.object({
  id: z.string().uuid(),
  /** Which program exercise this set belongs to; null for ad-hoc sets. */
  programExerciseId: z.string().uuid().nullable(),
  exerciseId: z.string().uuid(),
  setNumber: z.number().int().min(1).max(20),
  type: SetType.default("working"),
  /** Kilograms, one side of the story — unit policy lives in app settings. */
  weightKg: z.number().min(0).max(600).optional(),
  /** Reps, or seconds on a slot prescribed in seconds (`repsLimitIssues` holds the rest to 200). */
  reps: z.number().int().min(0).max(LOG_SECONDS_MAX),
  /** Actual RPE 1–10, client-reported. */
  rpe: z.number().min(1).max(10).optional(),
});
export type LoggedSet = z.infer<typeof LoggedSet>;

export const SKIP_REASONS = ["time", "pain", "equipment", "other"] as const;
export const SkipReason = z.enum(SKIP_REASONS);
export type SkipReason = z.infer<typeof SkipReason>;

/** Longest cardio log: 300 minutes, so the rounded `durationMin` still fits the old schema. */
export const CARDIO_LOG_MAX_SEC = 300 * 60;

/** What a cardio log accepts, shared by the schema and the forms so both agree. */
export const CARDIO_LOG_LIMITS = {
  hr: { min: 30, max: 240 },
  rpe: { min: 1, max: 10 },
  distanceKm: { min: 0, max: 300 },
  calories: { min: 0, max: 10_000 },
  durationSec: { min: 1, max: CARDIO_LOG_MAX_SEC },
} as const;
const L = CARDIO_LOG_LIMITS;

/** What one rep of one interval actually was. All optional; folded away in the form. */
export const CardioIntervalResult = z.object({
  intervalId: z.string().min(1).max(64),
  /** 1-based rep of that interval. */
  rep: z.number().int().min(1).max(50),
  durationSec: z.number().int().min(L.durationSec.min).max(L.durationSec.max).optional(),
  distanceM: z.number().int().min(1).max(100_000).optional(),
  avgHr: z.number().int().min(L.hr.min).max(L.hr.max).optional(),
  rpe: z.number().min(L.rpe.min).max(L.rpe.max).optional(),
});
export type CardioIntervalResult = z.infer<typeof CardioIntervalResult>;

/**
 * A cardio log. `durationSec` is the authoritative time; `durationMin` is still
 * written (rounded) so a rollback reads it, and old rows only have minutes —
 * read through cardioLogSec. `hrZone` is legacy: kept in old rows, never read.
 */
export const CardioLog = z
  .object({
    modality: z.string().min(1).max(80),
    durationMin: z.number().int().min(1).max(300).nullable().optional(),
    durationSec: z.number().int().min(L.durationSec.min).max(L.durationSec.max).optional(),
    /** Legacy (member-picked zone); old rows keep it, nothing reads it. */
    hrZone: z.number().int().min(1).max(5).nullable().optional(),
    intensity: z.string().max(60).optional(),
    distanceKm: z.number().min(L.distanceKm.min).max(L.distanceKm.max).optional(),
    /** Session RPE 1–10; required on a completed log written now. */
    rpe: z.number().min(L.rpe.min).max(L.rpe.max).optional(),
    avgHr: z.number().int().min(L.hr.min).max(L.hr.max).optional(),
    maxHr: z.number().int().min(L.hr.min).max(L.hr.max).optional(),
    calories: z.number().int().min(L.calories.min).max(L.calories.max).optional(),
    pain: z.object({ reported: z.boolean(), note: z.string().trim().max(280).optional() }).optional(),
    /** Set when the member didn't do the session: it answers the session but isn't done (`logSkip`). */
    skipped: z.object({ reason: SkipReason }).optional(),
    intervals: z.array(CardioIntervalResult).max(200).optional(),
  })
  .refine((c) => c.avgHr === undefined || c.maxHr === undefined || c.maxHr >= c.avgHr, {
    message: "max HR must be ≥ average HR",
    path: ["maxHr"],
  });
export type CardioLog = z.infer<typeof CardioLog>;

/** Pre-session readiness, 1–5 each (both optional). Energy stays in `perceivedEnergy`. */
export const Readiness = z
  .object({
    sleep: z.number().int().min(1).max(5).optional(),
    soreness: z.number().int().min(1).max(5).optional(),
  })
  .strict();
export type Readiness = z.infer<typeof Readiness>;

export const SESSION_FLAG_KINDS = ["pain", "technique", "skipped"] as const;
export const SessionFlagKind = z.enum(SESSION_FLAG_KINDS);
export type SessionFlagKind = z.infer<typeof SessionFlagKind>;

/** A per-exercise note on a logged session: pain, a technique issue, or a skip (with its reason). */
export const SessionFlag = z
  .object({
    /** The program slot; null = an ad-hoc exercise. */
    programExerciseId: z.string().uuid().nullable(),
    exerciseId: z.string().uuid(),
    kind: SessionFlagKind,
    reason: SkipReason.optional(),
    note: z.string().trim().max(280).optional(),
  })
  .strict()
  .refine((f) => f.reason === undefined || f.kind === "skipped", {
    message: "only a skipped flag has a reason",
    path: ["reason"],
  });
export type SessionFlag = z.infer<typeof SessionFlag>;

/** A pain flag, or a skip because of pain — both tell the coach something hurts. */
export const isPainFlag = (f: Pick<SessionFlag, "kind" | "reason">) =>
  f.kind === "pain" || (f.kind === "skipped" && f.reason === "pain");

export const SessionLog = z
  .object({
    id: z.string().uuid(),
    clientId: z.string().uuid(),
    programId: z.string().uuid(),
    /** Which program session this log was meant to be; null for freestyle. */
    programSessionId: z.string().uuid().nullable(),
    date: z.string(), // ISO date (YYYY-MM-DD)
    kind: SessionKind.default("exercises"),
    cardio: CardioLog.nullable().optional(),
    sets: z.array(LoggedSet).default([]),
    notes: z.string().max(2000).optional(),
    /** Client subjective readiness 1–10, optional but great AI signal. */
    perceivedEnergy: z.number().min(1).max(10).optional(),
    readiness: Readiness.nullable().optional(),
    flags: z.array(SessionFlag).max(100).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.kind === "exercises") {
      // no sets only when the session was skipped, exercise by exercise (`isSkippedLog`, skips.ts)
      if (val.sets.length < 1 && !val.flags?.some((f) => f.kind === "skipped")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "exercise log requires at least 1 set",
          path: ["sets"],
        });
      }
      if (val.cardio != null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "exercise log must not have cardio payload",
          path: ["cardio"],
        });
      }
    } else if (val.kind === "cardio") {
      if (val.cardio == null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "cardio log requires cardio payload",
          path: ["cardio"],
        });
      }
      if (val.sets.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "cardio log must not have sets",
          path: ["sets"],
        });
      }
    }
  });
export type SessionLog = z.infer<typeof SessionLog>;

// ---------------------------------------------------------------------------
// Derived analytics (computed, not stored — inputs to AI context)
// ---------------------------------------------------------------------------

/** Epley 1RM estimate from the best logged set. */
export function estimate1rm(weightKg: number, reps: number): number {
  if (weightKg <= 0 || reps <= 0) return 0;
  // Reps above 12 make Epley unreliable; cap the multiplier growth.
  const cappedReps = Math.min(reps, 12);
  return Math.round(weightKg * (1 + cappedReps / 30) * 10) / 10;
}
