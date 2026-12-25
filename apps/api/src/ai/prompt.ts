import {
  blockEndedWords,
  BUILTIN_ROLE_LABELS,
  isPrep,
  isRetiredRole,
  MAX_PREP_EXERCISES,
  MULTI_MOVEMENT,
  groupTag,
  deloadRulesText,
  type DeloadSettings,
  GLOSSARY_PROMPT_LIMIT,
  type GlossaryTerm,
  type RoleLabel,
  cardioLabel,
  cardioUnitLabel,
  type AiProgramDraft,
  type DraftSession,
  type DraftWeek,
  type ExerciseSessions,
  draftAlternates,
  sameLetterWeeks,
  type CardioTarget,
  type HrZones,
  type HrZoneMethod,
  type SessionTypeFormat,
  groupSessionTypes,
  type Phasing,
  type WeekDirective,
  type WeekSummaryStats,
  type WeekTarget,
  renderPreferenceSignals,
  rxLabel,
  anchorText,
  EXPERIENCE_LABEL,
  type ClientExperience,
  type ClientSex,
  type NoteAnchor,
  type PreferenceSignal,
  RATIONALE_SESSION_LEAD_EXAMPLE,
  DRAFT_EDIT_NOTE_PREFIX,
} from "@pt/shared";

/** The client's deload rule (deload.ts), so drafted deload weeks match the program-page button.
 *  It replaces any deload numbers written in an instruction template. */
const deloadRule = (ctx: Pick<GenerationContext, "deload">) => `- A deload week means: ${deloadRulesText(ctx.deload)}.`;

export interface ClientContext {
  name: string;
  goals?: string | null;
  limitations?: string | null;
  /** Exercise sessions per week (cardio does not count). */
  sessionsPerWeek?: number | null;
  /** Available ISO weekdays (1=Mon…7=Sun) for exercise sessions; the AI suggests weekdays, code checks them. */
  trainingDays?: number[] | null;
  /** Extra ISO weekdays available for cardio (null = trainingDays). */
  cardioDays?: number[] | null;
  /** ISO weekday the long run is pinned to. */
  longRunDay?: number | null;
  cardioTarget?: CardioTarget | null;
  /** Bpm per zone from the HR profile version in effect today; null = no profile (never estimated). */
  hrZones?: HrZones | null;
  /** The zones lean on a max HR nobody measured (no test date): they're approximate. */
  hrMaxUntested?: boolean;
  /** How the zones were set (%HRmax, Karvonen, %LTHR, custom): it changes what Z4/Z5 mean. */
  hrZoneMethod?: HrZoneMethod | null;
  /** Recorded 1RMs with catalog names, for %1RM prescriptions. */
  oneRepMaxes?: { exerciseId: string; name: string; kg: number; date: string }[] | null;
  /** Client basics. Phone and start date are admin-only and never reach the AI. */
  experience?: ClientExperience | null;
  /** Whole years, from the date of birth (context.ts) — the prompt never sees the date itself. */
  age?: number | null;
  sex?: ClientSex | null;
  bodyweightKg?: number | null;
  heightCm?: number | null;
}

export interface ProgramSummary {
  name: string;
  /** Week the summary was read from (weekly drafts), and its A/B letter when the block alternates. */
  week?: number;
  rotation?: "A" | "B";
  sessions: {
    name: string;
    kind?: "exercises" | "cardio";
    /** `group` is the superset tag ("A1", "A2") when the exercise is in one. */
    /** `block` "prep" = movement prep (never counted); absent = main work. */
    exercises: { name: string; role?: string; group?: string; block?: "prep"; sets: string[] }[];
  }[];
  /** An A/B program followed up by a new block: both routines (latest week of each letter). */
  routines?: { week: number; rotation: "A" | "B"; sessions: ProgramSummary["sessions"] }[];
}

export interface ExerciseHistoryEntry {
  exerciseName: string;
  /** Present in API responses; not needed inside the prompt text. */
  exerciseId?: string;
  /** Most recent sets, oldest→newest, e.g. "100kg × 5 @ RPE 8". */
  recentSets: string[];
  /** Best estimated 1RM in the window. */
  bestE1rm: number;
}

/**
 * A catalog line's pattern field: every tag, the primary marked when there are
 * several ("knee_dominant (primary)/hip_dominant"); "no pattern" for mobility
 * and drills; "pattern n/a" when untagged. The Multi-movement marker goes last
 * and says what it means inline, since it is never the primary.
 */
function patternTags(tags: readonly string[]): string {
  if (tags.length === 0) return "pattern n/a";
  if (tags[0] === "no_pattern") return "no pattern";
  const more = tags.includes(MULTI_MOVEMENT) ? "multi_movement (also covers patterns not listed)" : "";
  const real = tags.filter((t) => t !== MULTI_MOVEMENT);
  const listed = real.length > 1 ? [`${real[0]} (primary)`, ...real.slice(1)] : real;
  return [...listed, ...(more ? [more] : [])].join("/");
}

export interface CatalogEntry {
  id: string;
  name: string;
  primaryMuscleGroup: string;
  equipment: string;
  /** Ordered; the first is the primary. Empty = untagged. */
  movementPatterns: string[];
  functionalMovement: string | null;
  /** Trainer's coaching note (setup, cues), if any. */
  note?: string | null;
}

/** Heading over the week a weekly draft builds on. A/B blocks build on the last
 *  week with the same letter, not the week before. */
export function currentWeekHeading(prev: ProgramSummary, targetWeek: number): string {
  if (prev.rotation && prev.week != null) {
    return prev.week === targetWeek
      ? `WEEK ${prev.rotation} ROUTINE (week ${prev.week} as written — the block alternates A/B weeks; revise this week):`
      : `LAST WEEK ${prev.rotation} (week ${prev.week} — the block alternates A/B weeks; week ${targetWeek} builds on this one):`;
  }
  return `CURRENT WEEK (week ${targetWeek - 1} — what the client is doing now):`;
}

export interface ExampleProgramSummary {
  programId: string;
  name: string;
  goal: string | null;
  level: string | null;
  daysPerWeek: number | null;
  sessions: ProgramSummary["sessions"];
}

export interface GenerationContext {
  client: ClientContext;
  previousProgram: ProgramSummary | null;
  /** Auto-injected, read-only: "week 3 of 6 · directive +intensity · overall volume/e1RM summary". */
  periodization: string | null;
  chainBalance: string | null;
  /** Gold-standard programs retrieved from the trainer's example library (few-shot). */
  examples?: ExampleProgramSummary[];
  history: ExerciseHistoryEntry[];
  /** Dated per-session log (renderTrainingLog), newest first. When set (even ""),
   *  it replaces the per-exercise `history` block. */
  trainingLog?: string | null;
  catalog: CatalogEntry[];
  /** The trainer's live session types — drafts label each session with one. */
  sessionTypes?: { name: string; format: SessionTypeFormat; presetKey?: string | null }[];
  /** The trainer's role labels (built-ins + own); absent = the built-ins. */
  roleLabels?: RoleLabel[];
  trainerInstructions: string;
  direction?: string | null;
  /** What this block is for: the name of the training goal the trainer picked. Absent or null = none, and no line. */
  goal?: string | null;
  learnedPreferences?: string | null;
  /** Active coaching rules (trainer-confirmed), client rules first. */
  coachingRules?: CoachingRulePrompt[];
  /** The client's deload rule in force (effectiveDeload); absent = the default. */
  deload?: DeloadSettings;
  /** Block drafts: how many weeks to write and whether they alternate A/B (the trainer's setting). */
  block?: BlockShape;
}

/** The block a draft writes in full: its length, A/B alternation, and the trainer's own weeks (fill). */
export interface BlockShape {
  weeks: number;
  alternate: boolean;
  /** Fill: weeks the trainer wrote — shown, never written. */
  lockedWeeks?: number[];
  /** Fill: exercise sessions per week (per A/B letter), from the trainer's locked weeks — overrides the client's count. */
  exerciseSessions?: ExerciseSessions | null;
}

export interface CoachingRulePrompt {
  id: string;
  text: string;
  /** "client" = this client only; "always" = every client. */
  scope: "client" | "always";
}

/** The block's training goal as a prompt line, or nothing without one (so a prompt with no goal is unchanged). */
export const trainingGoalLine = (goal: string | null | undefined): string[] =>
  goal ? [`TRAINING GOAL (this block, trainer's choice; the phase plan sits under it): ${goal}`] : [];

export const COACHING_RULES_HEADER =
  "COACHING RULES (confirmed by the trainer — follow strictly; client rules override general ones):";

/** The trainer-confirmed rules, one per line, client rules first and tagged. */
export function coachingRulesText(rules: CoachingRulePrompt[]): string {
  return [COACHING_RULES_HEADER, ...rules.map((r) => `- ${r.scope === "client" ? "[this client] " : ""}${r.text}`)].join("\n");
}

/** LEARNED PREFERENCES then COACHING RULES — every builder renders both, side by side. */
function guidanceBlocks(ctx: Pick<GenerationContext, "learnedPreferences" | "coachingRules">): string[] {
  return [
    ...(ctx.learnedPreferences
      ? [
          `LEARNED PREFERENCES (the trainer's standing style, distilled from past feedback — apply alongside the rules above):\n${ctx.learnedPreferences}`,
        ]
      : []),
    ...(ctx.coachingRules?.length ? [coachingRulesText(ctx.coachingRules)] : []),
  ];
}

/**
 * The draft JSON shape; the role line lists the trainer's live labels.
 * `weeks`: a block — every week in full under "weeks". `sessions`: one week (weekly re-drafts).
 */
function draftSchemaSpec(labels: readonly RoleLabel[], shape: "weeks" | "sessions" = "sessions"): string {
  const spec = draftSchemaSpecSessions(labels);
  if (shape === "sessions") return spec;
  // Wrap the one-week "sessions" list in a week entry; the plan stays as it is.
  const at = spec.indexOf('  "sessions": [');
  const body = spec
    .slice(at)
    .replace(/\n\}$/, "")
    .split("\n")
    .map((l) => `    ${l}`)
    .join("\n")
    .replace('"sessions": [                     // one week: the exercise sessions, then any cardio sessions', '"sessions": [                 // this week: the exercise sessions, then any cardio sessions');
  return `${spec.slice(0, at)}  "weeks": [                        // every week of the block in full, week 1 first
    {
      "week": number,                // 1, 2, 3 … in order
      "rotation"?: "A" | "B",        // only when the block alternates: odd weeks "A", even weeks "B"
${body}
    }
  ]
}`;
}

function draftSchemaSpecSessions(labels: readonly RoleLabel[]): string {
  return `{
  "name": string,                    // short program name
  "rationale": string,              // trainer-facing: progression logic, volume/intensity changes, and why
  "clientSummary": string,          // client-facing blurb, encouraging, no jargon
  "phasing": {                       // proposed periodization for the new block
    "plannedWeeks": number,          // 2-26
    "phase": string,                 // phase name, e.g. "accumulation"
    "nextPhase": string?,
    "weeks": [                       // week-by-week directives and optional targets
      {
        "week": number,
        "directive": "base"|"+volume"|"+intensity"|"deload"|"transition"|"test",
        "target"?: {
          "metric": "overall_volume" | "rep_volume" | "intensity",
          "deltaPercent": number     // % vs previous week, e.g. 5 for +5%
        },
        "progression"?: {            // how this week's sets change vs the week before
          "kind": "kg" | "percent" | "sets", // kg: add to targetWeightKg · percent: add %1RM points · sets: add/remove working sets
          "amount": number           // e.g. 2.5 (kg), 2.5 (points), 1 (set); negative to cut
        },
        "note"?: string
      }
    ]?
  },
  "sessions": [                     // one week: the exercise sessions, then any cardio sessions
    {
      "name": string,
      "kind"?: "exercises" | "cardio", // defaults to "exercises"
      "weekday"?: number,           // 1=Mon … 7=Sun, from the client's days (see the weekday rule); sessions may share a day
      "type"?: string,              // one of SESSION TYPES whose format matches kind (e.g. "Mobility"); omit if none fits
      "cardio"?: {                   // required if kind is "cardio"; omit/null for exercises
        "modality": string,          // "Running", "Cycling", "Rowing", etc.
        "durationMin"?: number,      // 1-300; a session needs a duration, a distance or timed/measured intervals
        "hrZone"?: number,           // 1-5: 1 recovery, 2 easy aerobic, 3 moderate, 4 hard / near threshold, 5 very hard (short VO₂max reps only)
        "intensity"?: string,        // e.g. "easy", "threshold"
        "distanceKm"?: number,
        "paceSecPerKm"?: number,     // target pace in seconds per km, e.g. 330 = 5:30/km
        "targetRpe"?: number,        // CR-10 session RPE: 2 easy, 3 moderate, 5 hard, 7 very hard, 9-10 maximal
        "intervals"?: [              // structured sessions only (tempo, intervals); up to 20, in order
          {
            "id": string,            // short and unique in the session, e.g. "wu", "reps"
            "type": "warmup" | "work" | "active_recovery" | "passive_recovery" | "cooldown",
            "repeat"?: number,       // 1-50, work reps
            "durationSec"?: number,  // time per rep, or…
            "distanceM"?: number,    // …distance per rep (never both needed)
            "hrZone"?: number,       // 1-5
            "paceSecPerKm"?: number, // run/walk: s per km · row/SkiErg: 2 × the /500 m split · bike: 3600 ÷ km/h
            "rpe"?: number,
            "notes"?: string,
            "recovery"?: {           // work only: rest between reps (counted repeat − 1 times)
              "type": "active_recovery" | "passive_recovery",
              "durationSec"?: number,
              "distanceM"?: number,
              "hrZone"?: number,     // optional target, e.g. 1 for an easy jog
              "paceSecPerKm"?: number
            }
          }
        ]
      },
      "notes": string?,             // optional
      "exercises": [
        {
          "exerciseId": string?,    // preferred: use a catalog id
          "exerciseName": string,   // required if exerciseId omitted
          "role": ${activeLabels(labels).map((l) => JSON.stringify(l.key)).join(" | ")}, // label, see the role rule
          "block": "prep" | "main", // optional, default "main"; see the session block rule
          "prescribedSets": [
            {
              "setNumber": number,  // 1-indexed, sequential
              "type": "working" | "backoff",
              "reps": number,       // target reps; 0 only for timed or open-ended AMRAP sets
              "repsMin": number?,   // lower bound of a rep range (reps = upper bound)
              "amrap": boolean,     // true = AMRAP: reps is the minimum; stop at stopRpe
              "stopRpe": number?,   // AMRAP only: end the set at this RPE (e.g. 9), never "to failure"
              "durationSeconds": number?, // timed sets; reps = 0
              "targetWeightKg": number?,  // load target — progress from last logged loads
              "percent1rm": number?, // load as % of the client's 1RM (1-110); only for lifts in CLIENT 1RMs
              "targetRpe": number?, // 1-10; the top of the range when targetRpeMin is set
              "targetRpeMin": number?, // bottom of an RPE range, e.g. 7 for RPE 7-8
              "targetRir": number?, // reps in reserve, 0-10
              "tempo": string?,     // "3-1-1-0" or "31X0": eccentric, pause, concentric, top (X = explosive)
              "restSeconds": number?
            }
          ],
          "notes": string?,
          "group": string?          // superset letter "A", "B"…, see the superset rule; omit when done alone
        }
      ]
    }
  ]
}`;
}

/** Labels the AI may use: built-ins (overrides applied) + the trainer's own, archived left out, by rank. */
function activeLabels(labels: readonly RoleLabel[] | undefined): RoleLabel[] {
  const list = labels?.length ? labels : BUILTIN_ROLE_LABELS;
  // Retired labels (Movement Prep: the block says "prep" now) are never offered.
  return list.filter((l) => !l.archived && !isRetiredRole(l.key)).sort((a, b) => a.rank - b.rank);
}

/** The role rule, built from the same list as the JSON shape so the two can't drift. */
export function roleRule(labels?: readonly RoleLabel[]): string {
  const list = activeLabels(labels);
  return [
    "- Give every exercise exactly one role: the label for what the session emphasizes with that exercise. One Primary per exercise session, in main work. List each block's exercises in label order (the order below). Labels:",
    ...list.map((l) => `  ${l.key} (${l.name}): ${l.description}`),
    BLOCK_RULE,
    SUPERSET_RULE,
  ].join("\n");
}

/** Session blocks: movement prep then main work. A role never sets the dose. */
export const BLOCK_RULE = [
  `- Session blocks: an exercise session is optional Movement prep ("block": "prep", listed first, at most ${MAX_PREP_EXERCISES}) then Main work (the default; at least one exercise). Prep is never counted: no volume, progression or PRs.`,
  "  Movement prep: pick it for THIS session's main work and the client's limitations, mobility restrictions and injuries; short and low fatigue; not every RAMP part (raise, activate, mobilize, potentiate) every time. Omit it when it adds nothing.",
  "  Main work: order by priority, technical demand and fatigue. Don't force every role into a session: add Power or Plyometric only when the goal, ability and readiness justify it; conditioning is optional; core goes in when it is relevant.",
  "  A role or block never sets the sets, reps, load or rest.",
].join("\n");

/** Items split under "Movement prep (not counted):" / "Main work:" when the list has prep; plain otherwise. */
function blockedText<T extends { block?: string | null; role?: string | null }>(
  list: readonly T[],
  render: (e: T, i: number) => string,
  sep: string
): string {
  const rendered = list.map((e, i) => ({ prep: isPrep(e), text: render(e, i) }));
  if (!rendered.some((r) => r.prep)) return rendered.map((r) => r.text).join(sep);
  const part = (prep: boolean) => rendered.filter((r) => r.prep === prep).map((r) => r.text).join(sep);
  return `Movement prep (not counted): ${part(true)} · Main work: ${part(false)}`;
}

const SUPERSET_RULE =
  '- Supersets: give "group" (the same letter, "A" then "B"…) only to exercises done back to back as one round, e.g. paired accessories. Keep a group\'s exercises next to each other and give them the same number of sets (the rounds). Most exercises have no group.';

const GOLD_STANDARD_RULE =
  "- When GOLD-STANDARD EXAMPLE PROGRAMS are provided, treat them as the trainer's gold standard: mirror their session structure, exercise-role usage, set/rep style and level of detail, adapted to this client's history — never copy exercises or loads blindly.";

const CARDIO_TARGET_RULE =
  "- When a CARDIO TARGET is given, the week's cardio prescriptions must add up to it.";

const PRESCRIPTION_RULE =
  "- Prescription detail: for lifts listed in CLIENT 1RMs you may prescribe percent1rm instead of (or alongside) targetWeightKg; use targetRpeMin + targetRpe for RPE ranges, targetRir for reps in reserve, and tempo where tempo or pauses matter (e.g. comp-style pauses). An AMRAP set (amrap true) states stopRpe, never an RPE paired with going to failure.";

/** `PROFILE: intermediate (1–3 yrs training), 34 yrs, female, 72 kg bodyweight, 168 cm` — set parts only. */
function profileLines(client: ClientContext): string[] {
  const parts = [
    client.experience
      ? `${client.experience} (${EXPERIENCE_LABEL[client.experience].band} training)`
      : null,
    client.age != null ? `${client.age} yrs` : null,
    client.sex ?? null,
    client.bodyweightKg != null ? `${client.bodyweightKg} kg bodyweight` : null,
    client.heightCm != null ? `${client.heightCm} cm` : null,
  ].filter((p): p is string => p !== null);
  return parts.length ? [`PROFILE: ${parts.join(", ")}`] : [];
}

/** The CLIENT 1RMs line; empty when none are recorded. */
function oneRepMaxLines(client: ClientContext): string[] {
  if (!client.oneRepMaxes?.length) return [];
  const list = client.oneRepMaxes.map((m) => `${m.name} [${m.exerciseId}] ${m.kg} kg (${m.date})`).join("; ");
  return [`CLIENT 1RMs (for percent1rm): ${list}`];
}

const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** How many exercise sessions to ask for: a fill's locked weeks, else the client's setting, else the current program's. */
function exerciseSessionTarget(client: ClientContext, previous: ProgramSummary | null, block?: BlockShape): string {
  const fill = block?.exerciseSessions;
  if (typeof fill === "number") return `exactly ${fill} (as in the trainer's locked weeks)`;
  if (fill && (fill.A != null || fill.B != null)) {
    const per = (["A", "B"] as const).flatMap((r) => (fill[r] != null ? [`${r} weeks exactly ${fill[r]}`] : []));
    return `${per.join(", ")} (as in the trainer's locked weeks of the same letter)`;
  }
  if (client.sessionsPerWeek) return `exactly ${client.sessionsPerWeek}`;
  const prev = previous?.sessions.filter((s) => (s.kind ?? "exercises") === "exercises").length ?? 0;
  return prev > 0
    ? `exactly ${prev} (not set on the client — match the current program's exercise sessions)`
    : "not specified — infer a sensible number from the goals and history";
}

/** Session-structure rules shared by every draft-producing prompt. */
function sessionStructureRules(client: ClientContext, previous: ProgramSummary | null, block?: BlockShape): string[] {
  const days = [...new Set(client.trainingDays ?? [])].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  return [
    `- Exercise sessions (kind "exercises") per week: ${exerciseSessionTarget(client, previous, block)}. List them in the order they should be trained.`,
    '- Cardio is separate: each cardio bout is its own kind "cardio" session (no exercises), sized from the CARDIO TARGET — unit "sessions" → exactly that many cardio sessions; minutes → split the total into sensible sessions (typically 20–60 min each, e.g. 150 min → 3 × 50 min); session load (AU = session RPE × minutes) → pick sessions whose targetRpe × minutes add up to it (e.g. 600 AU → easy 40 min at RPE 3 + long 70 min at RPE 3 + tempo 45 min at RPE 6 = 120 + 210 + 270 = 600), keeping most sessions easy. Every cardio session states a targetRpe so its load is known. Use intervals only for structured work (tempo, intervals); an easy or long session is one duration. With no CARDIO TARGET, add cardio only when the goals or trainer instructions call for it. Cardio sessions never count toward the exercise session number and do not use up a training day. List cardio sessions after the exercise sessions.',
    '- Name every session by its focus (e.g. "Lower — squat focus", "Upper — push", "Zone 2 bike"), never by weekday or "Day N".',
    ...(cardioInPlay(client, previous) ? cardioScienceRules(client) : []),
    weekdayRule(client, days),
  ];
}

/** Cardio matters to this prompt: a target, zones, cardio days or cardio in the current program. */
function cardioInPlay(c: ClientContext, previous: Pick<ProgramSummary, "sessions"> | null | undefined): boolean {
  return (
    !!c.hrZones?.length ||
    !!c.cardioTarget ||
    !!c.cardioDays?.length ||
    c.longRunDay != null ||
    !!previous?.sessions.some((s) => s.kind === "cardio")
  );
}

/** Intensity, naming and pace rules for cardio sessions (CR-10, hard-session cap, race-pace anchors). */
export function cardioScienceRules(client: Pick<ClientContext, "experience">): string[] {
  const novice = client.experience === "beginner";
  return [
    "- Cardio effort: targetRpe is CR-10 session RPE — 2 easy, 3 moderate, 5 hard, 7 very hard, 9–10 maximal. Easy, recovery and long runs are RPE 2–3 in zone 1–2; tempo/threshold work is RPE 5–6 in zone 3–4; intervals RPE 6–8. Session RPE rates the whole session, so it sits below the work reps' rpe.",
    `- Hard cardio sessions (tempo, threshold, intervals, any work in zone 4–5): at most ${novice ? "1 a week — this client is a beginner" : "2 a week"}; every other cardio session is easy or long. The long run is never also a hard session.`,
    '- Name a cardio session after what it is: "Easy run", "Long run", "Tempo run", "Threshold intervals", "Hill repeats". Call it "VO₂max" only when the work reps are zone 5 at rep rpe 8–9, 2–5 min each, with recovery roughly equal to the work (e.g. 5 × 3:00 Z5 / 3:00 jog); zone-4 reps are "intervals" or "threshold", never VO₂max.',
    "- Paces: when GOALS or the instructions give a race time or pace (e.g. 10 km in 50:00 = 5:00/km), derive paceSecPerKm from it — threshold/tempo ≈ 10–15 s/km slower than 10K pace, VO₂max reps ≈ 10–20 s/km faster, easy and long runs ≈ 60–90 s/km slower — and say the anchor in rationale. With no race time or logged pace, leave pace out and prescribe by zone and RPE; never invent a pace.",
    "- Cardio session type: easy, recovery and long sessions are \"Aerobic base\"; tempo, threshold and interval sessions (zone 4–5 work) are \"Anaerobic endurance\"; only short all-out sprints (≤ 30 s, RPE 9–10) are \"Anaerobic power\".",
  ];
}

const dayList = (days: number[]) => days.map((d) => WEEKDAY_NAMES[d - 1]).join(", ");

/** Weekday placement: the AI proposes, the app keeps what passes these rules (F03, F26). */
function weekdayRule(client: ClientContext, days: number[]): string {
  const cardio = [...new Set([...days, ...(client.cardioDays ?? []), ...(client.longRunDay ? [client.longRunDay] : [])])].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  if (days.length === 0 && cardio.length === 0) return "- Do not assign weekdays: the app places sessions on the calendar.";
  const long = client.longRunDay && client.longRunDay >= 1 && client.longRunDay <= 7 ? WEEKDAY_NAMES[client.longRunDay - 1] : null;
  const own = [...new Set([...(client.cardioDays ?? []), ...(client.longRunDay ? [client.longRunDay] : [])])].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  const cardioWhere = own.length
    ? `cardio first on the member's cardio days ${dayList(own)}, and on ${dayList(cardio.filter((d) => !own.includes(d))) || "no other day"} only when those run out`
    : `cardio on ${dayList(cardio)}`;
  return [
    `- Give every session a "weekday" (1=Mon … 7=Sun). Exercise sessions only on ${days.length ? dayList(days) : "no day (leave their weekday out)"}; ${cardioWhere}${long ? `; the long run on ${long}` : ""}. Sessions may share a day.`,
    "  Concurrent-training rules (the app keeps weekdays that follow them and re-places the rest): key runs are the long run (≥ 60 min) and hard runs (tempo, threshold, intervals, zone ≥ 4) — never two key runs on one day; heavy lower-body lifting is never on the same day as a key run, never the day after one, and at least 48 h before one (so a hard run is not the day after a heavy squat or deadlift day); easy runs go on different days where possible.",
  ].join("\n");
}

/**
 * Rules for writing a whole block: one entry per week with its own loads
 * following that week's directive, A/B routines when alternating, lean JSON
 * (the whole block is one answer), and the trainer's locked weeks left out.
 */
export function blockWeekRules(b: BlockShape): string[] {
  const locked = b.lockedWeeks ?? [];
  const write = Array.from({ length: b.weeks }, (_, i) => i + 1).filter((w) => !locked.includes(w));
  return [
    `- The block is exactly ${b.weeks} weeks: phasing.plannedWeeks = ${b.weeks}, one phasing.weeks entry per week.`,
    locked.length
      ? `- "weeks" lists weeks ${write.join(", ")} in full, in order — leave out week${locked.length > 1 ? "s" : ""} ${locked.join(", ")} (the trainer wrote ${locked.length > 1 ? "them" : "it"}; shown as locked). Build each week from the trainer's weeks: keep their exercises and sessions, and progress the loads from the last week with the same letter, following each week's directive.`
      : `- "weeks" lists every week 1–${b.weeks} in full, in order: each week's own sets, reps and loads, following that week's directive (+volume adds sets or reps, +intensity adds load, deload follows the deload rule).`,
    locked.length && b.alternate
      ? "- Keep each week's sessions in the same order as the trainer's locked week with its letter (exercise sessions first, then cardio) so each one keeps its calendar slot."
      : "- Keep the same sessions in the same order every week (exercise sessions first, then cardio) so each one keeps its calendar slot.",
    locked.length && b.alternate
      ? '- This block ALTERNATES the trainer\'s two routines: odd weeks are routine A (rotation "A"), even weeks routine B (rotation "B"). Each week keeps the exercises of the trainer\'s locked week with its letter and progresses its loads from the last week with that letter.'
      : b.alternate
      ? '- This block ALTERNATES two routines: odd weeks are routine A (rotation "A"), even weeks routine B (rotation "B"). A and B have the same sessions and days but different exercises (e.g. back squat in A, front squat in B). Weeks with the same letter keep the same exercises and progress their loads from the last week with that letter (week 3 builds on week 1, week 4 on week 2).'
      : '- Every week keeps the same exercises; only the prescription progresses. Do not set "rotation".',
    "- Keep the JSON lean: leave out optional fields at their defaults, no per-set notes unless needed, weekday only on week 1's sessions when the others match.",
  ];
}

const WEEK_STABILITY_RULE =
  "- sessions is exactly one week. Keep the current week's sessions in the same order (exercise sessions first, then cardio) so each one keeps its calendar slot; add or drop a session only with a reason stated in rationale.";

const MARKDOWN_RULE = `- Format rationale and clientSummary as markdown: short paragraphs, bold lead-ins naming the session exactly as its \`name\` (e.g. **${RATIONALE_SESSION_LEAD_EXAMPLE}**), and bullet lists for per-session/per-week breakdowns. No headings, no tables.`;

function cardioTargetLine(target: CardioTarget): string {
  const label = cardioUnitLabel(target.unit);
  const unitPhrase =
    target.unit === "minutes"
      ? "prescribed minutes"
      : target.unit === "sessions"
        ? "cardio sessions"
        : target.unit === "session_load"
          ? "session load (targetRpe × minutes)"
          : "zone-minutes";
  return `CARDIO TARGET (per week): ${target.value} ${label} — prescribe the week's cardio sessions so their ${unitPhrase} add up to it.`;
}

/** The HR line when it matters: the member has zones, or cardio is in play (a target, cardio days, a cardio session now). */
function hrProfileLines(ctx: Pick<GenerationContext, "client" | "previousProgram">): string[] {
  const c = ctx.client;
  const cardio =
    !!c.hrZones?.length ||
    !!c.cardioTarget ||
    !!c.cardioDays?.length ||
    c.longRunDay != null ||
    !!ctx.previousProgram?.sessions.some((s) => s.kind === "cardio");
  return cardio ? [hrProfileLine(c.hrZones, { maxUntested: c.hrMaxUntested, method: c.hrZoneMethod })] : [];
}

const HR_METHOD_LABEL: Record<HrZoneMethod, string> = {
  hrmax: "%HRmax",
  karvonen: "Karvonen (% of heart-rate reserve)",
  lthr: "%LTHR (lactate-threshold HR)",
  custom: "custom bands set by the trainer",
};

/** What each zone means under a method: %LTHR puts the threshold between Z4 and Z5. */
export function zoneMeaning(method: HrZoneMethod | null | undefined): string {
  return method === "lthr"
    ? "Z1 recovery, Z2 easy aerobic, Z3 moderate, Z4 hard — just below threshold, Z5 at or above threshold (short reps only)"
    : "Z1 recovery, Z2 easy aerobic, Z3 moderate, Z4 hard / near threshold, Z5 very hard (short VO₂max reps only)";
}

/** The member's HR zones in bpm, or the rule for when they have none. */
export function hrProfileLine(
  zones: HrZones | null | undefined,
  o: { maxUntested?: boolean; method?: HrZoneMethod | null } = {}
): string {
  if (!zones?.length) {
    return `HR PROFILE: none — prescribe cardio by hrZone and targetRpe only; never invent HRmax, LTHR, resting HR or VO₂max, and never write bpm. Zones: ${zoneMeaning(null)}.`;
  }
  const bands = [...zones].sort((a, b) => a.zone - b.zone).map((z) => `Z${z.zone} ${z.min}–${z.max}`).join(", ");
  const method = o.method ? ` Method: ${HR_METHOD_LABEL[o.method]}.` : "";
  const approx = o.maxUntested ? " Max HR not tested — zones approximate: pair every zone with a targetRpe." : "";
  return `HR PROFILE (bpm per zone, from the trainer): ${bands}.${method} Zones: ${zoneMeaning(o.method)}. Prescribe by hrZone; the app shows the member these bpm bands.${approx}`;
}

/** SESSION TYPES section: presets grouped by main type, then the trainer's own, each with the format it needs. */
export function sessionTypesText(types: GenerationContext["sessionTypes"]): string {
  if (!types?.length) return "SESSION TYPES: none — omit \"type\".";
  const { groups, custom } = groupSessionTypes(types.map((t, i) => ({ ...t, id: String(i) })));
  const subs = (names: string[]) => names.join(", ");
  return [
    'SESSION TYPES (label every session with the most specific one that fits: a sub-type, else its main type; its format must match the session kind, "any" fits both):',
    ...groups.map((g) =>
      g.row
        ? `- ${g.row.name} [${g.main.format}]${g.subs.length ? ` › ${subs(g.subs.map((t) => t.name))}` : ""}`
        : `- ${g.main.name} sub-types [${g.main.format}]: ${subs(g.subs.map((t) => t.name))}`
    ),
    ...(custom.length ? [`- Custom: ${custom.map((t) => `${t.name} [${t.format}]`).join(", ")}`] : []),
  ].join("\n");
}

export function buildGenerationMessages(ctx: GenerationContext) {
  const system = [
    "You are an expert strength & conditioning coach drafting the NEXT training block for a client.",
    "You reason about progressive overload from logged training data and design sensible mesocycles.",
    "SAFETY: any injury, pain, or limitation listed for the client is a hard constraint — never prescribe movements that conflict with it.",
    "Respond with a single JSON object only, no prose outside the JSON. The JSON must match this schema:",
    draftSchemaSpec(activeLabels(ctx.roleLabels), ctx.block ? "weeks" : "sessions"),
    "Rules:",
    "- Reference exercises by catalog exerciseId when a suitable one exists; use exerciseName only for genuinely new movements.",
    "- Keep exercises the client has been performing (and progressing) unless there is a stated reason to swap.",
    roleRule(ctx.roleLabels),
    "- Balance every session and the week across movement patterns and functional movements: roughly match push volume (vertical + horizontal) with pull volume, and knee-dominant with hip-dominant work; vary functional movements across the week. rationale must state how the block is balanced across patterns and functional movements, and why.",
    "- Progress load conservatively: set targetWeightKg on working sets from the most recent logged load, stepping ~2.5 kg (smaller steps for upper body); regress if RPEs were 9+ or reps were missed. Omit targetWeightKg for bodyweight or RPE-driven work.",
    PRESCRIPTION_RULE,
    "- Propose phasing for the new block: plannedWeeks, phase name, and week directives (base → +volume → +intensity → deload/transition). Follow the periodization context when provided.",
    ...(ctx.block ? blockWeekRules(ctx.block) : []),
    deloadRule(ctx),
    CARDIO_TARGET_RULE,
    "- Quantify +volume/+intensity weeks with targets: set target { metric, deltaPercent } on WeekPlan where appropriate (overall volume ≈ +5%/wk, intensity ≈ +2.5% load).",
    "- Read the trainer's five kinetic chains descriptively: the counts are sets touching each chain, not a score to equalise. A chain with no sets touching it may deserve some accessory work, without regressing the main lifts.",
    GOLD_STANDARD_RULE,
    ...sessionStructureRules(ctx.client, ctx.previousProgram, ctx.block),
    "- rationale and clientSummary must be concrete and reference actual numbers from the history.",
    MARKDOWN_RULE,
    "- Keep rationale under 2500 characters and clientSummary under 1200 — longer text is rejected.",
  ].join("\n");

  const user = [
    `CLIENT: ${ctx.client.name}`,
    ...profileLines(ctx.client),
    ctx.client.goals ? `GOALS: ${ctx.client.goals}` : "GOALS: not specified",
    ctx.client.limitations
      ? `LIMITATIONS (hard constraints): ${ctx.client.limitations}`
      : "LIMITATIONS: none listed",
    ...trainingGoalLine(ctx.goal),
    ...oneRepMaxLines(ctx.client),
    ...(ctx.client.cardioTarget ? [cardioTargetLine(ctx.client.cardioTarget)] : []),
    ...hrProfileLines(ctx),
    "",
    ctx.previousProgram
      ? [
          "CURRENT PROGRAM (the block you are following up):",
          programToText(ctx.previousProgram),
        ].join("\n")
      : "CURRENT PROGRAM: none (cold start — design a sensible first block).",
    "",
    ...(ctx.examples?.length
      ? [examplesToText(ctx.examples)]
      : ["GOLD-STANDARD EXAMPLE PROGRAMS: none matching this client."]),
    "",
    ctx.periodization
      ? `PERIODIZATION CONTEXT (read-only, derived from the current block's logs):\n${ctx.periodization}`
      : "PERIODIZATION CONTEXT: none (no phasing on the current program).",
    "",
    ctx.chainBalance
      ? `KINETIC CHAINS (descriptive, not a balance score; working + back-off sets touching each of the trainer's five chains, last 8 weeks):\n${ctx.chainBalance}`
      : "KINETIC CHAINS: no logged training yet.",
    "",
    trainingLogBlock(ctx),
    "",
    `EXERCISE CATALOG (use these exerciseId values when possible):`,
    ...(ctx.catalog.length
      ? [
          ctx.catalog
            .map(
              (e) =>
                `- ${e.id} | ${e.name} (${e.primaryMuscleGroup}, ${e.equipment}, ${patternTags(e.movementPatterns)}, ${e.functionalMovement ?? "function n/a"})${e.note ? ` — note: ${e.note}` : ""}`
            )
            .join("\n"),
        ]
      : []),
    "",
    ...(ctx.sessionTypes?.length ? [sessionTypesText(ctx.sessionTypes), ""] : []),
    ...(ctx.direction
      ? [`STANDING DIRECTION (block-level — applies to every generation of this block): ${ctx.direction}`, ""]
      : []),
    ...guidanceBlocks(ctx).flatMap((b) => [b, ""]),
    `TRAINER INSTRUCTIONS: ${ctx.trainerInstructions || "none"}`,
  ].join("\n");

  return { system, user };
}

export interface FillContext extends GenerationContext {
  block: BlockShape & { lockedWeeks: number[] };
  /** The program being filled. */
  programName: string;
  /** Its block plan — the fill follows it. */
  plan: Phasing | null;
  /** The trainer's weeks, as draft weeks (locked). */
  lockedWeeks: DraftWeek[];
}

/**
 * Fill with AI (FB-013): the trainer wrote the first week(s); the AI writes
 * the rest of the block in full, following the program's plan, the client's
 * profile, limitations and logs. Same output contract as a block draft, with
 * the locked weeks left out.
 */
export function buildFillMessages(ctx: FillContext): { system: string; user: string } {
  const base = buildGenerationMessages({ ...ctx, previousProgram: null });
  const system = [
    "You are an expert strength & conditioning coach FILLING IN the rest of a training block the trainer started: they wrote the first week(s) themselves, you write every remaining week.",
    ...base.system.split("\n").slice(1),
    "- phasing: copy the BLOCK PLAN below unchanged.",
  ].join("\n");
  const planLines = ctx.plan
    ? [
        `BLOCK PLAN (follow it): ${ctx.plan.plannedWeeks} weeks · ${ctx.plan.phase}${ctx.plan.nextPhase ? ` → next: ${ctx.plan.nextPhase}` : ""}`,
        ...(ctx.plan.weeks ?? []).map((w) => `- W${w.week}: ${w.directive}${w.target ? ` (${w.target.deltaPercent > 0 ? "+" : ""}${w.target.deltaPercent}% ${w.target.metric})` : ""}${w.note ? ` — ${w.note}` : ""}`),
      ]
    : [`BLOCK PLAN: ${ctx.block.weeks} weeks, no week directives — progress conservatively and keep the last week of 4+ lighter only if the logs call for it.`];
  const locked = [
    `PROGRAM BEING FILLED: ${ctx.programName}`,
    ...planLines,
    "",
    "LOCKED WEEKS (written by the trainer — keep their exercises and sessions; never output these weeks):",
    ...ctx.lockedWeeks.flatMap((w) => [draftWeekHeading(w), ...w.sessions.map(draftSessionLine)]),
  ].join("\n");
  const user = base.user.replace("CURRENT PROGRAM: none (cold start — design a sensible first block).", locked);
  return { system, user };
}

/** Chat-history window threaded into revision prompts (chat refine loop). */
export const REVISION_CONVERSATION_LIMIT = 10;
/** Max characters per conversation line, after whitespace collapsing. */
export const REVISION_CONVERSATION_MAX_CHARS = 600;

/**
 * Render chat rows as "Trainer: …" / "Assistant: …" lines (oldest → newest),
 * whitespace-collapsed and capped. Returns null for an empty conversation so
 * prompts stay byte-identical when there is no history.
 */
export function conversationToText(
  rows: { role: "trainer" | "assistant"; content: string }[]
): string | null {
  if (rows.length === 0) return null;
  return rows
    .map(
      (r) =>
        `${r.role === "trainer" ? "Trainer" : "Assistant"}: ${r.content
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, REVISION_CONVERSATION_MAX_CHARS)}`
    )
    .join("\n");
}

export interface RevisionContext extends GenerationContext {
  previousDraft: AiProgramDraft;
  feedback: string;
  /** Recent chat thread for this client, oldest → newest (chat refine only). */
  conversation?: string | null;
  /**
   * "draft" (default): output is the revised draft JSON.
   * "proposal": output is {reply, proposal|null} — a change list only; the
   * draft is built later, when the trainer presses Build.
   */
  outputContract?: "draft" | "proposal";
}

/** Output schema spec for proposal turns (propose → build). */
const PROPOSAL_TURN_SCHEMA_SPEC = `{"reply": string (1-4 sentences — answers the message; when proposing, says in plain words what would change and why), "proposal": {"summary": string (one sentence), "changes": [{"week"?: number (the WEEK heading in DRAFT SLOTS the day/slot numbers read; the change reaches every week with that week's letter — omit for week 1 or a one-week draft), "day": number (the session's #N from DRAFT SLOTS — its position in the list, cardio included; NOT a weekday), "slot": number | null (exercise number from DRAFT SLOTS; null for kind "add", and for an "edit" of a cardio session), "kind": "swap" | "edit" | "add" | "remove", "from": string | null (current exercise name, or the cardio session name; null for "add"), "to": string | null (new exercise name, or the same name for "edit"; null for "remove"), "detail": string (prescription after the change, e.g. "5×5 @RPE 7–8 · rest 180s", or for cardio "35 min · Z2 · RPE 4" or, with intervals, "10:00 warm-up Z2 + 5×3:00 Z4 / 2:00 easy + 5:00 cool-down · RPE 7")}]} | null}`;

/**
 * Hand edits reach the model as "Edited the draft by hand (vN): …" lines in
 * the conversation (chat kind "edit"). Only added when one is there, so
 * prompts without hand edits stay byte-identical.
 */
export const HAND_EDIT_RULE = `Lines marked "${DRAFT_EDIT_NOTE_PREFIX}" are the trainer's own decisions (they rearranged the draft themselves). Keep them unless the trainer asks to change them.`;

function handEditRules(conversation: string | null | undefined): string[] {
  return conversation?.includes(DRAFT_EDIT_NOTE_PREFIX) ? [`- ${HAND_EDIT_RULE}`] : [];
}

const PROPOSAL_RULES = [
  "- This is a CHAT TURN. You do NOT write a new draft in this turn.",
  '- If the message asks to change the program (swap/add/remove/reorder exercises, sets, reps, RPE, rest, volume, intensity, schedule), set "proposal" to the smallest list of slot changes that does what is asked: one entry per exercise slot touched, numbered as in DRAFT SLOTS. To change a cardio session (modality, duration, zone, intensity, distance, pace, RPE or its intervals), add one "edit" with that session\'s day, slot null and the full new cardio prescription in "detail" — every interval in order, with reps, time or distance, zone and the recovery between reps. Never include a change the trainer did not ask for. Otherwise set "proposal" to null and answer in "reply". When the request is unclear, set "proposal" to null and ask one clarifying question in "reply".',
];

/**
 * Numbered slot listing the proposal contract refers to: the first week of
 * each A/B letter (week 1 alone when the block doesn't alternate). A change
 * there reaches every week with that letter.
 */
export function draftSlotsText(d: AiProgramDraft): string {
  const firsts = draftAlternates(d)
    ? d.weeks.filter((w, i) => d.weeks.findIndex((x) => x.rotation === w.rotation) === i)
    : d.weeks.slice(0, 1);
  const multi = d.weeks.length > 1;
  return firsts
    .map((w) => {
      const seq = { exercises: 0, cardio: 0 };
      const head = multi ? [`WEEK ${w.week}${w.rotation ? ` (${w.rotation})` : ""}${sameLetterNote(d, w)}`] : [];
      const body = w.sessions.map((s, di) => {
        const kind = s.kind === "cardio" ? "cardio" : "exercises";
        const tag = `${kind === "cardio" ? "Cardio" : "Session"} ${++seq[kind]}`;
        const hasPrep = s.exercises.some(isPrep);
        const rows = s.exercises.flatMap((e, ei) => {
          const tag = groupTag(s.exercises, ei);
          const row = `  slot ${ei + 1} ${tag ? `${tag} ` : ""}${e.exerciseName ?? e.exerciseId ?? ""}${e.role ? ` (${e.role})` : ""} — ${rxLabel(e.prescribedSets)}`;
          // Section heads before the first slot of each block, when the session has prep.
          const head = hasPrep && (ei === 0 || isPrep(e) !== isPrep(s.exercises[ei - 1])) ? [isPrep(e) ? "  Movement prep (not counted):" : "  Main work:"] : [];
          return [...head, row];
        });
        if (s.cardio) rows.push(`  cardio ${cardioLabel(s.cardio)}`);
        return [`#${di + 1} ${tag} · ${s.name}`, ...rows].join("\n");
      });
      return [...head, ...body].join("\n");
    })
    .join("\n");
}

export function buildRevisionMessages(ctx: RevisionContext): { system: string; user: string } {
  const proposal = ctx.outputContract === "proposal";
  const system = [
    "You are an expert strength & conditioning coach REVISING the draft of the NEXT training block for a client.",
    "You reason about progressive overload from logged training data and design sensible mesocycles.",
    "SAFETY: any injury, pain, or limitation listed for the client is a hard constraint — never prescribe movements that conflict with it.",
    "Respond with a single JSON object only, no prose outside the JSON. The JSON must match this schema:",
    proposal ? PROPOSAL_TURN_SCHEMA_SPEC : draftSchemaSpec(activeLabels(ctx.roleLabels), ctx.block ? "weeks" : "sessions"),
    "Rules:",
    "- Reference exercises by catalog exerciseId when a suitable one exists; use exerciseName only for genuinely new movements.",
    "- Keep exercises the client has been performing (and progressing) unless there is a stated reason to swap.",
    roleRule(ctx.roleLabels),
    "- Balance every session and the week across movement patterns and functional movements: roughly match push volume (vertical + horizontal) with pull volume, and knee-dominant with hip-dominant work; vary functional movements across the week. rationale must state how the block is balanced across patterns and functional movements, and why.",
    "- Progress load conservatively: set targetWeightKg on working sets from the most recent logged load, stepping ~2.5 kg (smaller steps for upper body); regress if RPEs were 9+ or reps were missed. Omit targetWeightKg for bodyweight or RPE-driven work.",
    PRESCRIPTION_RULE,
    "- Propose phasing for the new block: plannedWeeks, phase name, and week directives (base → +volume → +intensity → deload/transition). Follow the periodization context when provided.",
    ...(ctx.block && !proposal ? blockWeekRules(ctx.block) : []),
    ...(ctx.block && !proposal ? ["- A revision keeps the block's length and its week letters; a change to one routine reaches every week with that letter."] : []),
    deloadRule(ctx),
    CARDIO_TARGET_RULE,
    "- Quantify +volume/+intensity weeks with targets: set target { metric, deltaPercent } on WeekPlan where appropriate (overall volume ≈ +5%/wk, intensity ≈ +2.5% load).",
    "- Read the trainer's five kinetic chains descriptively: the counts are sets touching each chain, not a score to equalise. A chain with no sets touching it may deserve some accessory work, without regressing the main lifts.",
    GOLD_STANDARD_RULE,
    ...sessionStructureRules(ctx.client, ctx.previousProgram, ctx.block),
    "- rationale and clientSummary must be concrete and reference actual numbers from the history.",
    MARKDOWN_RULE,
    "- Keep rationale under 2500 characters and clientSummary under 1200 — longer text is rejected.",
    ...(proposal
      ? PROPOSAL_RULES
      : [
          "- This is a REVISION: the previous draft is provided below. Apply the trainer's feedback exactly.",
          "- Change only what the feedback requires (and what directly follows from it); keep everything else in the previous draft identical.",
        ]),
    ...handEditRules(ctx.conversation),
  ].join("\n");

  const user = [
    `CLIENT: ${ctx.client.name}`,
    ...profileLines(ctx.client),
    ctx.client.goals ? `GOALS: ${ctx.client.goals}` : "GOALS: not specified",
    ctx.client.limitations
      ? `LIMITATIONS (hard constraints): ${ctx.client.limitations}`
      : "LIMITATIONS: none listed",
    ...trainingGoalLine(ctx.goal),
    ...oneRepMaxLines(ctx.client),
    ...(ctx.client.cardioTarget ? [cardioTargetLine(ctx.client.cardioTarget)] : []),
    ...hrProfileLines(ctx),
    "",
    ctx.previousProgram
      ? [
          "CURRENT PROGRAM (the block you are following up):",
          programToText(ctx.previousProgram),
        ].join("\n")
      : "CURRENT PROGRAM: none (cold start — design a sensible first block).",
    "",
    ...(ctx.examples?.length
      ? [examplesToText(ctx.examples)]
      : ["GOLD-STANDARD EXAMPLE PROGRAMS: none matching this client."]),
    "",
    ctx.periodization
      ? `PERIODIZATION CONTEXT (read-only, derived from the current block's logs):\n${ctx.periodization}`
      : "PERIODIZATION CONTEXT: none (no phasing on the current program).",
    "",
    ctx.chainBalance
      ? `KINETIC CHAINS (descriptive, not a balance score; working + back-off sets touching each of the trainer's five chains, last 8 weeks):\n${ctx.chainBalance}`
      : "KINETIC CHAINS: no logged training yet.",
    "",
    trainingLogBlock(ctx),
    "",
    `EXERCISE CATALOG (use these exerciseId values when possible):`,
    ...(ctx.catalog.length
      ? [
          ctx.catalog
            .map(
              (e) =>
                `- ${e.id} | ${e.name} (${e.primaryMuscleGroup}, ${e.equipment}, ${patternTags(e.movementPatterns)}, ${e.functionalMovement ?? "function n/a"})${e.note ? ` — note: ${e.note}` : ""}`
            )
            .join("\n"),
        ]
      : []),
    ...(ctx.sessionTypes?.length ? ["", sessionTypesText(ctx.sessionTypes)] : []),
    ...guidanceBlocks(ctx).flatMap((b) => ["", b]),
    "",
    "PREVIOUS DRAFT (your earlier output — revise it):",
    draftToText(ctx.previousDraft),
    ...(proposal ? ["", "DRAFT SLOTS (use these numbers in proposal.changes):", draftSlotsText(ctx.previousDraft)] : []),
    "",
    ...(ctx.direction
      ? [`STANDING DIRECTION (block-level — applies to every generation of this block): ${ctx.direction}`, ""]
      : []),
    ...(ctx.conversation
      ? [
          "CONVERSATION SO FAR (earlier chat with the trainer, oldest → newest — context only; apply only the TRAINER FEEDBACK below):",
          ctx.conversation,
          "",
        ]
      : []),
    proposal
      ? `TRAINER MESSAGE (answer it in "reply"; fill "proposal" only if it asks for changes): ${ctx.feedback}`
      : `TRAINER FEEDBACK (apply this to the previous draft): ${ctx.feedback}`,
  ].join("\n");

  return { system, user };
}

export interface WeekContext extends GenerationContext {
  targetWeek: number;
  plannedWeeks: number;
  targetDirective: WeekDirective | null;
  target: WeekTarget | null;
}

export interface WeekRevisionContext extends WeekContext {
  previousDraft: AiProgramDraft;
  feedback: string;
  /** Recent chat thread for this client, oldest → newest (chat revise only). */
  conversation?: string | null;
  /** See RevisionContext.outputContract. */
  outputContract?: "draft" | "proposal";
}

export function buildWeekMessages(ctx: WeekContext): { system: string; user: string } {
  const system = [
    `You are an expert strength & conditioning coach drafting the NEXT WEEK (week ${ctx.targetWeek} of ${ctx.plannedWeeks}) of the client's CURRENT block.`,
    "You reason about progressive overload from logged training data and design sensible mesocycles.",
    "SAFETY: any injury, pain, or limitation listed for the client is a hard constraint — never prescribe movements that conflict with it.",
    "Respond with a single JSON object only, no prose outside the JSON. The JSON must match this schema:",
    draftSchemaSpec(activeLabels(ctx.roleLabels)),
    "Rules:",
    "- Reference exercises by catalog exerciseId when a suitable one exists; use exerciseName only for genuinely new movements.",
    "- Keep exercises the client has been performing (and progressing) unless there is a stated reason to swap.",
    "- Keep exercise selection stable week to week — swap only with a reason stated in rationale.",
    roleRule(ctx.roleLabels),
    "- Balance every session and the week across movement patterns and functional movements: roughly match push volume (vertical + horizontal) with pull volume, and knee-dominant with hip-dominant work; vary functional movements across the week. rationale must state how the block is balanced across patterns and functional movements, and why.",
    "- Progress load conservatively: set targetWeightKg on working sets from the most recent logged load, stepping ~2.5 kg (smaller steps for upper body); regress if RPEs were 9+ or reps were missed. Omit targetWeightKg for bodyweight or RPE-driven work.",
    PRESCRIPTION_RULE,
    "- Do NOT propose phasing: the block's periodization is fixed.",
    "- Follow the next week's directive and target when provided.",
    deloadRule(ctx),
    "- Read the trainer's five kinetic chains descriptively: the counts are sets touching each chain, not a score to equalise. A chain with no sets touching it may deserve some accessory work, without regressing the main lifts.",
    ...sessionStructureRules(ctx.client, ctx.previousProgram),
    WEEK_STABILITY_RULE,
    "- rationale and clientSummary must be concrete and reference actual numbers from the history.",
    MARKDOWN_RULE,
    "- Keep rationale under 2500 characters and clientSummary under 1200 — longer text is rejected.",
  ].join("\n");

  const user = [
    `CLIENT: ${ctx.client.name}`,
    ctx.client.goals ? `GOALS: ${ctx.client.goals}` : "GOALS: not specified",
    ctx.client.limitations
      ? `LIMITATIONS (hard constraints): ${ctx.client.limitations}`
      : "LIMITATIONS: none listed",
    ...trainingGoalLine(ctx.goal),
    ...oneRepMaxLines(ctx.client),
    ...hrProfileLines(ctx),
    "",
    ctx.previousProgram
      ? [
          currentWeekHeading(ctx.previousProgram, ctx.targetWeek),
          programToText(ctx.previousProgram),
        ].join("\n")
      : "CURRENT PROGRAM: none (cold start — design a sensible first block).",
    "",
    `NEXT WEEK: week ${ctx.targetWeek} of ${ctx.plannedWeeks}${
      ctx.previousProgram?.rotation ? ` · week ${ctx.previousProgram.rotation} (keep the ${ctx.previousProgram.rotation} routine)` : ""
    }${
      ctx.targetDirective ? ` · directive ${ctx.targetDirective}` : ""
    }${
      ctx.target
        ? ` · target ${ctx.target.deltaPercent >= 0 ? "+" : ""}${ctx.target.deltaPercent}% ${ctx.target.metric.replace("_", " ")}`
        : ""
    }`,
    "",
    ctx.periodization
      ? `PERIODIZATION CONTEXT (read-only, derived from the current block's logs):\n${ctx.periodization}`
      : "PERIODIZATION CONTEXT: none (no phasing on the current program).",
    "",
    ctx.chainBalance
      ? `KINETIC CHAINS (descriptive, not a balance score; working + back-off sets touching each of the trainer's five chains, last 8 weeks):\n${ctx.chainBalance}`
      : "KINETIC CHAINS: no logged training yet.",
    "",
    trainingLogBlock(ctx),
    "",
    `EXERCISE CATALOG (use these exerciseId values when possible):`,
    ctx.catalog
      .map(
        (e) =>
          `- ${e.id} | ${e.name} (${e.primaryMuscleGroup}, ${e.equipment}, ${patternTags(e.movementPatterns)}, ${e.functionalMovement ?? "function n/a"})${e.note ? ` — note: ${e.note}` : ""}`
      )
      .join("\n"),
    "",
    ...(ctx.sessionTypes?.length ? [sessionTypesText(ctx.sessionTypes), ""] : []),
    ...(ctx.direction
      ? [`STANDING DIRECTION (block-level — applies to every generation of this block): ${ctx.direction}`, ""]
      : []),
    ...guidanceBlocks(ctx).flatMap((b) => [b, ""]),
    `TRAINER INSTRUCTIONS: ${ctx.trainerInstructions || "none"}`,
  ].join("\n");

  return { system, user };
}

export function buildWeekRevisionMessages(ctx: WeekRevisionContext): { system: string; user: string } {
  const proposal = ctx.outputContract === "proposal";
  const system = [
    `You are an expert strength & conditioning coach REVISING the draft of the NEXT WEEK (week ${ctx.targetWeek} of ${ctx.plannedWeeks}) of the client's CURRENT block.`,
    "You reason about progressive overload from logged training data and design sensible mesocycles.",
    "SAFETY: any injury, pain, or limitation listed for the client is a hard constraint — never prescribe movements that conflict with it.",
    "Respond with a single JSON object only, no prose outside the JSON. The JSON must match this schema:",
    proposal ? PROPOSAL_TURN_SCHEMA_SPEC : draftSchemaSpec(activeLabels(ctx.roleLabels)),
    "Rules:",
    "- Reference exercises by catalog exerciseId when a suitable one exists; use exerciseName only for genuinely new movements.",
    "- Keep exercises the client has been performing (and progressing) unless there is a stated reason to swap.",
    "- Keep exercise selection stable week to week — swap only with a reason stated in rationale.",
    roleRule(ctx.roleLabels),
    "- Balance every session and the week across movement patterns and functional movements: roughly match push volume (vertical + horizontal) with pull volume, and knee-dominant with hip-dominant work; vary functional movements across the week. rationale must state how the block is balanced across patterns and functional movements, and why.",
    "- Progress load conservatively: set targetWeightKg on working sets from the most recent logged load, stepping ~2.5 kg (smaller steps for upper body); regress if RPEs were 9+ or reps were missed. Omit targetWeightKg for bodyweight or RPE-driven work.",
    PRESCRIPTION_RULE,
    "- Do NOT propose phasing: the block's periodization is fixed.",
    "- Follow the next week's directive and target when provided.",
    deloadRule(ctx),
    "- Read the trainer's five kinetic chains descriptively: the counts are sets touching each chain, not a score to equalise. A chain with no sets touching it may deserve some accessory work, without regressing the main lifts.",
    ...sessionStructureRules(ctx.client, ctx.previousProgram),
    WEEK_STABILITY_RULE,
    "- rationale and clientSummary must be concrete and reference actual numbers from the history.",
    MARKDOWN_RULE,
    "- Keep rationale under 2500 characters and clientSummary under 1200 — longer text is rejected.",
    ...(proposal
      ? PROPOSAL_RULES
      : [
          "- This is a REVISION: the previous draft is provided below. Apply the trainer's feedback exactly.",
          "- Change only what the feedback requires (and what directly follows from it); keep everything else in the previous draft identical.",
        ]),
    ...handEditRules(ctx.conversation),
  ].join("\n");

  const user = [
    `CLIENT: ${ctx.client.name}`,
    ctx.client.goals ? `GOALS: ${ctx.client.goals}` : "GOALS: not specified",
    ctx.client.limitations
      ? `LIMITATIONS (hard constraints): ${ctx.client.limitations}`
      : "LIMITATIONS: none listed",
    ...trainingGoalLine(ctx.goal),
    ...oneRepMaxLines(ctx.client),
    ...hrProfileLines(ctx),
    "",
    ctx.previousProgram
      ? [
          currentWeekHeading(ctx.previousProgram, ctx.targetWeek),
          programToText(ctx.previousProgram),
        ].join("\n")
      : "CURRENT PROGRAM: none (cold start — design a sensible first block).",
    "",
    `NEXT WEEK: week ${ctx.targetWeek} of ${ctx.plannedWeeks}${
      ctx.previousProgram?.rotation ? ` · week ${ctx.previousProgram.rotation} (keep the ${ctx.previousProgram.rotation} routine)` : ""
    }${
      ctx.targetDirective ? ` · directive ${ctx.targetDirective}` : ""
    }${
      ctx.target
        ? ` · target ${ctx.target.deltaPercent >= 0 ? "+" : ""}${ctx.target.deltaPercent}% ${ctx.target.metric.replace("_", " ")}`
        : ""
    }`,
    "",
    ctx.periodization
      ? `PERIODIZATION CONTEXT (read-only, derived from the current block's logs):\n${ctx.periodization}`
      : "PERIODIZATION CONTEXT: none (no phasing on the current program).",
    "",
    ctx.chainBalance
      ? `KINETIC CHAINS (descriptive, not a balance score; working + back-off sets touching each of the trainer's five chains, last 8 weeks):\n${ctx.chainBalance}`
      : "KINETIC CHAINS: no logged training yet.",
    "",
    trainingLogBlock(ctx),
    "",
    `EXERCISE CATALOG (use these exerciseId values when possible):`,
    ctx.catalog
      .map(
        (e) =>
          `- ${e.id} | ${e.name} (${e.primaryMuscleGroup}, ${e.equipment}, ${patternTags(e.movementPatterns)}, ${e.functionalMovement ?? "function n/a"})${e.note ? ` — note: ${e.note}` : ""}`
      )
      .join("\n"),
    ...(ctx.sessionTypes?.length ? ["", sessionTypesText(ctx.sessionTypes)] : []),
    ...guidanceBlocks(ctx).flatMap((b) => ["", b]),
    "",
    "PREVIOUS DRAFT (your earlier output — revise it):",
    draftToText(ctx.previousDraft),
    ...(proposal ? ["", "DRAFT SLOTS (use these numbers in proposal.changes):", draftSlotsText(ctx.previousDraft)] : []),
    "",
    ...(ctx.direction
      ? [`STANDING DIRECTION (block-level — applies to every generation of this block): ${ctx.direction}`, ""]
      : []),
    ...(ctx.conversation
      ? [
          "CONVERSATION SO FAR (earlier chat with the trainer, oldest → newest — context only; apply only the TRAINER FEEDBACK below):",
          ctx.conversation,
          "",
        ]
      : []),
    proposal
      ? `TRAINER MESSAGE (answer it in "reply"; fill "proposal" only if it asks for changes): ${ctx.feedback}`
      : `TRAINER FEEDBACK (apply this to the previous draft): ${ctx.feedback}`,
  ].join("\n");

  return { system, user };
}

/** One draft session as a text line: "- Name: A1 Squat (primary) [5 reps @ RPE 8, rest 180s; …], …". */
function draftSessionLine(s: DraftSession): string {
  const exercises = blockedText(
    s.exercises,
    (e, i) => {
      // Superset tag ("A1 "), so a revision keeps the trainer's groups.
      const tag = groupTag(s.exercises, i);
      const name = `${tag ? `${tag} ` : ""}${e.exerciseName ?? e.exerciseId ?? ""}`;
      const sets = e.prescribedSets.map((ps) => {
        const amount = ps.durationSeconds != null ? `${ps.durationSeconds}s` : `${ps.reps}${ps.amrap ? "+" : ""} reps`;
        const load = ps.targetWeightKg != null ? ` × ${ps.targetWeightKg} kg` : ps.percent1rm != null ? ` @ ${ps.percent1rm}%` : "";
        const rpe = ps.targetRpe ? ` @ RPE ${ps.targetRpe}` : "";
        const rest = ps.restSeconds != null ? `, rest ${ps.restSeconds}s` : "";
        return `${amount}${load}${rpe}${rest}`;
      });
      return `${name}${e.role ? ` (${e.role})` : ""} [${sets.join("; ")}]`;
    },
    ", "
  );
  const cardio = s.cardio ? ` cardio ${cardioLabel(s.cardio)}` : "";
  return `- ${s.name}:${cardio}${exercises ? ` ${exercises}` : ""}`;
}

/** "WEEK 3 (A)" heading over a draft week; "(locked)" marks the trainer's own weeks in a fill. */
const draftWeekHeading = (w: DraftWeek) => `WEEK ${w.week}${w.rotation ? ` (${w.rotation})` : ""}${w.locked ? " (locked — the trainer's, unchanged)" : ""}:`;

/** The draft as text, week by week (one-week drafts print just their sessions). */
export function draftToText(d: AiProgramDraft): string {
  const one = d.weeks.length === 1;
  return [
    d.name,
    d.rationale,
    ...d.weeks.flatMap((w) => [...(one ? [] : [draftWeekHeading(w)]), ...w.sessions.map(draftSessionLine)]),
  ].join("\n");
}

/** Weeks a reader of `week` should know share its routine: "also W3, W5". */
function sameLetterNote(d: AiProgramDraft, w: DraftWeek): string {
  const others = sameLetterWeeks(d, w.week).filter((n) => n !== w.week);
  if (others.length === 0) return "";
  return w.rotation ? ` — week ${w.rotation} routine, also W${others.join(", W")}` : ` — every week, also W${others.join(", W")}`;
}

function programToText(p: ProgramSummary): string {
  if (p.routines?.length) {
    return [
      "(The current program alternates two routines: odd weeks A, even weeks B.)",
      ...p.routines.flatMap((r) => [`WEEK ${r.rotation} (week ${r.week}):`, programToText({ name: p.name, sessions: r.sessions })]),
    ].join("\n");
  }
  return p.sessions
    .map(
      (s) =>
        `- ${s.name}${s.kind === "cardio" ? " (cardio)" : ""}: ${blockedText(
          s.exercises,
          (e) => `${e.group ? `${e.group}. ` : ""}${e.name}${e.role ? ` (${e.role})` : ""} [${e.sets.join("; ")}]`,
          ", "
        )}`
    )
    .join("\n");
}

function examplesToText(examples: ExampleProgramSummary[]): string {
  return [
    "GOLD-STANDARD EXAMPLE PROGRAMS (the trainer's library — few-shot: mirror their structure, style and detail level; adapt to this client, never copy exercises or loads blindly):",
    ...examples.flatMap((e) => [
      `- ${e.name} (goal: ${e.goal ?? "n/a"} · level: ${e.level ?? "n/a"} · ${e.daysPerWeek ?? "?"} days/week)`,
      ...programToText({ name: e.name, sessions: e.sessions })
        .split("\n")
        .map((line) => `  ${line}`),
    ]),
  ].join("\n");
}

export const TRAINING_LOG_HEADER =
  "TRAINING LOG (dated, newest first — every logged set and cardio session, last 8 weeks):";

/** The dated training log when loaded, else the legacy per-exercise summary. */
function trainingLogBlock(ctx: Pick<GenerationContext, "history" | "trainingLog">): string {
  if (ctx.trainingLog != null) {
    return ctx.trainingLog
      ? `${TRAINING_LOG_HEADER}\n${ctx.trainingLog}`
      : "TRAINING LOG: nothing logged in the last 8 weeks.";
  }
  return ctx.history.length > 0
    ? ["RECENT TRAINING LOGS (last 8 weeks, oldest → newest):", historyToText(ctx.history)].join("\n")
    : "RECENT TRAINING LOGS: none.";
}

function historyToText(h: ExerciseHistoryEntry[]): string {
  return h
    .map((e) => `- ${e.exerciseName} (best e1RM ${e.bestE1rm}kg): ${e.recentSets.join(", ")}`)
    .join("\n");
}

/** `weeks` is the block's length: its written weeks (the plan's row count only as a fallback). */
export function periodizationContext(
  ph: Phasing,
  week: number,
  summary: string | null,
  weeks: number = ph.plannedWeeks
): string {
  const currentPlan = ph.weeks?.find((w) => w.week === week);
  const directivePart = currentPlan?.directive ? ` · this week's directive: ${currentPlan.directive}` : "";
  let targetPart = "";
  if (currentPlan?.target) {
    const metricLabels: Record<string, string> = {
      overall_volume: "overall volume",
      rep_volume: "rep volume",
      intensity: "intensity",
    };
    const label = metricLabels[currentPlan.target.metric] ?? currentPlan.target.metric;
    const sign = currentPlan.target.deltaPercent > 0 ? "+" : "";
    targetPart = ` · target ${label} ${sign}${currentPlan.target.deltaPercent}%`;
  }
  const summaryPart = summary ? ` · ${summary}` : "";
  if (weeks > 0 && week > weeks) return `${blockEndedWords(weeks)} · ${ph.phase}${summaryPart}`;
  return `week ${week} of ${weeks} · ${ph.phase}${directivePart}${targetPart}${summaryPart}`;
}

export interface DistillContext {
  clientName: string | null; // null = trainer-wide
  previousDocument: string | null;
  signals: PreferenceSignal[];
}

export function buildDistillMessages(ctx: DistillContext): { system: string; user: string } {
  const system = [
    "You are distilling a personal trainer's standing style preferences from their feedback history into one preferences document. The document is injected verbatim into every future AI program-draft prompt for this trainer, like standing instructions.",
    "Respond with the document as plain text only — no JSON, no preamble.",
    "Rules:",
    '- A short bullet list (one rule per "- " line), at most 300 words.',
    "- Only rules the feedback signals support; prefer concrete, checkable rules (RPE caps, set/rep ranges, exercise substitutions, block structure, selection style) over vague taste.",
    "- Ignore one-off requests that never recur.",
    "- When a previous document is provided, keep its still-valid rules stable and merge in what is new.",
  ].join("\n");

  const user = [
    `SCOPE: ${ctx.clientName ? `client ${ctx.clientName} only` : "trainer-wide — all clients"}`,
    ...(ctx.previousDocument
      ? [
          "",
          `PREVIOUS DOCUMENT (keep stable what still holds):\n${ctx.previousDocument}`,
        ]
      : []),
    "",
    `FEEDBACK SIGNALS (oldest → newest):\n${renderPreferenceSignals(ctx.signals)}`,
  ].join("\n");

  return { system, user };
}

/** Typed re-export so routes share one import path. */
export type { AiProgramDraft };

// ---------------------------------------------------------------------------
// Client message (weekly result summary + compliment)
// ---------------------------------------------------------------------------

/** Deterministic render of the computed week stats — the ONLY numbers the model
 *  ever sees. What the AI gets, the trainer can re-read in the stats panel. */
export function clientMessageStatsText(stats: WeekSummaryStats): string {
  const lines: string[] = [];
  lines.push(
    `WEEK OF ${stats.weekStart} · ${stats.sessionsLogged}/${stats.sessionsPlanned ?? "?"} sessions` +
      (stats.adherencePct != null ? ` (${stats.adherencePct}%)` : "")
  );
  lines.push(
    `VOLUME ${stats.overallVolume}kg` +
      (stats.overallVolumeDelta != null
        ? ` (${stats.overallVolumeDelta >= 0 ? "+" : ""}${stats.overallVolumeDelta}% vs last week)`
        : "") +
      ` · ${stats.sets} sets` +
      (stats.avgRpe != null ? ` · avg RPE ${stats.avgRpe}` : "")
  );
  if (stats.prs.length > 0) {
    for (const pr of stats.prs.slice(0, 3)) {
      lines.push(
        `PR ${pr.exerciseName} ${pr.weightKg}kg × ${pr.reps} (est. 1RM ${pr.e1rm}kg, previous best ${pr.prevBest}kg)`
      );
    }
  } else {
    lines.push("NO NEW BESTS");
  }
  if (stats.nextWeek) {
    let next = `NEXT WEEK ${stats.nextWeek.directive ?? "—"}`;
    if (stats.nextWeek.target) {
      const t = stats.nextWeek.target;
      next += ` · target ${t.deltaPercent >= 0 ? "+" : ""}${t.deltaPercent}% ${t.metric.replace("_", " ")}`;
    }
    lines.push(next);
  } else {
    lines.push("FINAL WEEK OF THE BLOCK — no next week planned");
  }
  return lines.join("\n");
}

export interface ClientMessageContext {
  clientName: string;
  programName: string;
  stats: WeekSummaryStats;
}

/** Fixed system rules + rendered stats. The model phrases; it never computes. */
export function buildClientMessageMessages(ctx: ClientMessageContext): {
  system: string;
  user: string;
} {
  const system = [
    "You are a personal trainer writing a short message to your client on LINE.",
    "The message comes from the trainer to the client, in the trainer's voice — warm, direct, specific.",
    "Rules:",
    "- Plain text only: no markdown, no hashtags, no headers, no emoji lists.",
    "- 2–4 short paragraphs, at most about 120 words total. Keep each paragraph 1–3 sentences.",
    "- Paragraph 1: what they did this week — use ONLY the numbers given in the data, exactly as given.",
    "- Paragraph 2: what's next week, from the NEXT WEEK line. If the data says FINAL WEEK, wrap up the block warmly — do not invent a next week.",
    "- Include one genuine compliment that references a specific effort, personal record, or consistency shown in the data.",
    "- No jargon: never write \"e1RM\", \"RPE table\", or \"volume\". Use plain words and the actual numbers (e.g. \"your best squat day yet\", \"100kg for 5\", \"all 3 sessions done\").",
    "- NEVER invent or estimate any number that is not in the data.",
    "- Never comment on body weight or appearance. Compliment effort, consistency, or strength only.",
    "Respond with a single JSON object only: {\"message\": string}.",
  ].join("\n");

  const first = ctx.clientName.split(" ")[0];
  const user = [
    `CLIENT: ${first}`,
    `PROGRAM: ${ctx.programName}`,
    "",
    "WEEK DATA (computed from logged training — the only numbers you may use):",
    clientMessageStatsText(ctx.stats),
  ].join("\n");

  return { system, user };
}

// ---------------------------------------------------------------------------
// Chat system prompt
// ---------------------------------------------------------------------------

export interface ChatDraftContext {
  kind: "block" | "week";
  targetWeek: number | null;
  text: string; // draftToText output
  revisionMessage: string | null;
}

export interface ChatContext extends Omit<GenerationContext, "trainerInstructions"> {
  latestDraft: ChatDraftContext | null;
  /** The chat history holds a hand-edit note ("edit" kind): adds HAND_EDIT_RULE. */
  handEdits?: boolean;
}

export function buildChatSystem(ctx: ChatContext): string {
  const header = [
    "You are the trainer's assistant inside their strength & conditioning app, chatting about ONE client.",
    "Answer only about this client — profile, current program, logged numbers, progress, and AI drafts. This is not a general assistant: for anything else, point the trainer to the right part of their app.",
    "Ground every claim in the CONTEXT below and quote actual numbers. If the context does not cover it, say so plainly — never invent data.",
    'When answering about training, cite dated evidence from the TRAINING LOG, e.g. "Nov 5: 140×5 @ 9" — and use every set it lists (back-offs and cardio included), not just the latest.',
    ...(ctx.trainingLog
      ? [
          "The TRAINING LOG has entries: never say there are no completed sessions, no logs, or that the client is starting from scratch — read the log.",
        ]
      : []),
    "LIMITATIONS are hard constraints: never suggest movements that conflict with them.",
    ...(ctx.handEdits ? [HAND_EDIT_RULE] : []),
    'If the trainer wants the latest draft changed, tell them to send the message with "Revise draft" — that creates the next draft version; you cannot change drafts yourself.',
    "Keep replies short and concrete.",
  ].join("\n");

  const draftBlock = ctx.latestDraft
    ? [
        "LATEST DRAFT (under review — the trainer can revise it):",
        ctx.latestDraft.kind === "week"
          ? `week ${ctx.latestDraft.targetWeek ?? "?"} draft`
          : "next-block draft",
        `${ctx.latestDraft.text}${ctx.latestDraft.revisionMessage ? `\nLast revision message: ${ctx.latestDraft.revisionMessage}` : ""}`,
      ].join("\n")
    : "LATEST DRAFT: none under review.";

  return [
    header,
    "",
    "CONTEXT:",
    `CLIENT: ${ctx.client.name}`,
    ctx.client.goals ? `GOALS: ${ctx.client.goals}` : "GOALS: not specified",
    ctx.client.limitations
      ? `LIMITATIONS (hard constraints): ${ctx.client.limitations}`
      : "LIMITATIONS: none listed",
    ...trainingGoalLine(ctx.goal),
    ...oneRepMaxLines(ctx.client),
    ...(ctx.client.cardioTarget ? [cardioTargetLine(ctx.client.cardioTarget)] : []),
    ...hrProfileLines(ctx),
    "",
    ctx.previousProgram
      ? [
          "CURRENT PROGRAM (the block you are following up):",
          programToText(ctx.previousProgram),
        ].join("\n")
      : "CURRENT PROGRAM: none active.",
    "",
    ctx.periodization
      ? `PERIODIZATION CONTEXT (read-only, derived from the current block's logs):\n${ctx.periodization}`
      : "PERIODIZATION CONTEXT: none (no phasing on the current program).",
    "",
    ctx.chainBalance
      ? `KINETIC CHAINS (descriptive, not a balance score; working + back-off sets touching each of the trainer's five chains, last 8 weeks):\n${ctx.chainBalance}`
      : "KINETIC CHAINS: no logged training yet.",
    "",
    trainingLogBlock(ctx),
    "",
    draftBlock,
    "",
    ...guidanceBlocks(ctx).flatMap((b) => [b, ""]),
    `EXERCISE CATALOG (names for reference):`,
    ...(ctx.catalog.length
      ? [
          ctx.catalog
            .map(
              (e) =>
                `- ${e.id} | ${e.name} (${e.primaryMuscleGroup}, ${e.equipment}, ${patternTags(e.movementPatterns)}, ${e.functionalMovement ?? "function n/a"})${e.note ? ` — note: ${e.note}` : ""}`
            )
            .join("\n"),
        ]
      : []),
  ].join("\n");
}


// ---------------------------------------------------------------------------
// Rule extraction (detailed feedback → candidate coaching rule)
// ---------------------------------------------------------------------------

export interface RuleExtractContext {
  /** null = trainer-wide scope. */
  clientName: string | null;
  scope: "client" | "always";
  /** Where the note points, or null for a chat revision. */
  anchor: NoteAnchor | null;
  /** What the AI wrote at that spot, when known. */
  subjectText?: string | null;
  comment: string | null;
  correction: string | null;
  reasonTags?: string[];
  /** Active rules already in force — don't restate them. */
  existingRules: string[];
}

export function buildRuleExtractMessages(ctx: RuleExtractContext): { system: string; user: string } {
  const system = [
    "You turn one piece of a personal trainer's feedback on an AI-written program or reply into ONE standing coaching rule for future AI drafts.",
    'Respond with a single JSON object only: {"rule": string, "category": string, "appliesTo": "client" | "always"}.',
    "Rules:",
    "- One imperative sentence, at most 200 characters, concrete and checkable (exercise, sets/reps, RPE, rest, structure, tone).",
    "- Generalise from the specific case only as far as the feedback supports; keep the trainer's numbers and exercise names exactly.",
    "- Write it in English even when the feedback is in another language.",
    `- category: one of ignored_limitation, wrong_exercise, volume_off, load_off, invented_number, off_topic, tone, too_long, format, style.`,
    "- appliesTo: the scope the trainer chose (given below).",
    "- If an existing rule already says it, return that rule's wording.",
  ].join("\n");

  const user = [
    `SCOPE: ${ctx.scope === "client" ? `this client only (${ctx.clientName ?? "client"})` : "all clients"}`,
    `ABOUT: ${anchorText(ctx.anchor)}`,
    ...(ctx.subjectText ? [`THE AI WROTE: ${ctx.subjectText}`] : []),
    `TRAINER SAID: ${ctx.comment || "(nothing)"}`,
    `DO INSTEAD: ${ctx.correction || "(not given)"}`,
    ...(ctx.reasonTags?.length ? [`TAGS: ${ctx.reasonTags.join(", ")}`] : []),
    "",
    ctx.existingRules.length ? `EXISTING RULES:\n${ctx.existingRules.map((r) => `- ${r}`).join("\n")}` : "EXISTING RULES: none",
  ].join("\n");

  return { system, user };
}

// ---------------------------------------------------------------------------
// Paste import (docs/paste-import-plan.md §1): numbered lines → ImportChunk JSON
// ---------------------------------------------------------------------------

export interface ImportPromptContext {
  /** The chunk's lines as "L12: text", numbered across the whole paste. */
  numbered: string;
  from: number;
  to: number;
  /** The trainer's effective glossary, personal terms first (loadGlossary). */
  glossary: Pick<GlossaryTerm, "term" | "meaning">[];
}

/** "TERM = meaning" lines, at most GLOSSARY_PROMPT_LIMIT, in the order given (personal first). */
export function importVocabularyText(glossary: Pick<GlossaryTerm, "term" | "meaning">[]): string {
  const lines = glossary.slice(0, GLOSSARY_PROMPT_LIMIT).map((g) => `${g.term} = ${g.meaning}`);
  return lines.length ? lines.join("\n") : "(none yet)";
}

export function buildImportMessages(ctx: ImportPromptContext): { system: string; user: string } {
  const system = [
    "You read a personal trainer's training notes, pasted as numbered lines, and turn them into structured JSON. You never invent anything: every value you output must be written in its line.",
    "Respond with a single JSON object only, this shape (? = optional; omit a field the text does not give):",
    `{"weeks": [{"label": string|null, "line": number|null, "rotation"?: "A"|"B", "days": [{"label": string, "line": number, "sessions": [{"name": string, "kind": "exercises"|"cardio", "line": number, "cardio"?: {"modality": string, "durationMin"?: number, "durationMinLow"?: number, "hrZone"?: number, "hrZoneLow"?: number, "distanceKm"?: number, "intensity"?: string, "pace"?: string}, "exercises": [{"line": number, "sourceName": string, "name": string, "variation"?: string, "equipment"?: string, "notes"?: string, "prescription": null | {"sets": number|null, "setsLow"?: number, "reps"?: number, "repsLow"?: number, "repsList"?: number[], "seconds"?: number, "secondsLow"?: number, "failure"?: boolean, "unit"?: "reps"|"rounds"|"steps"}, "actuals"?: [{"reps"?: number, "kg"?: number, "seconds"?: number}], "group"?: string, "block"?: "prep"}]}]}]}], "skipped": [{"line": number, "reason": string}], "newTerms": [{"term": string, "line": number, "meaning": string|null}]}`,
    "Trainers write notes in many styles (day numbers or weekday names, \"4x8\" or \"3 sets of 10\", bullets, tables, copied chat messages, Thai or English). Read what each line means, not its exact wording.",
    "Structure:",
    '- A week header ("Week 3", "WEEK 1", "สัปดาห์ 2") starts a week: label as written, its line. No week headers → one week with label null and line null.',
    '- rotation = "A" or "B" only when the notes say the weeks alternate two routines: "Week A" / "Week B", "Week 1 (A)", "odd/even weeks", "A week / B week", "สัปดาห์ A", "สัปดาห์คี่ / สัปดาห์คู่" (odd = A, even = B). Same letter → same routine. Never guess it from the exercises; leave it out otherwise.',
    '- A day or session header starts a day: "Day 1 Back/Biceps", "Mon - Upper A", "Fri: Upper B", "Upper A", "วันที่ 1 ขา". label = the header as written. Its exercises form one session (kind "exercises") whose line is the header line and whose name is the focus without the day marker ("Day 1 Back/Biceps" → "Back/Biceps", "Mon - Upper A" → "Upper A", "Upper A" → "Upper A"), or the whole label when there is no focus.',
    "- No day or session headers at all → one day with label \"\" and line = the first exercise's line.",
    '- A cardio line ("Cardio Zone 2-3 : 40-60 mins", "Long run 10 km", "Bike 20 min easy") is its own session in that day: kind "cardio", exercises [], line = that line, a short name, cardio filled from the line. Ranges: the upper value in hrZone/durationMin, the lower in hrZoneLow/durationMinLow.',
    '- A table\'s column-header row ("Exercise  Sets  Reps  Load") is not a day or an exercise — skip it, then read each row by its columns.',
    "- Copied chat: ignore the timestamp and the speaker's name at the start of a line; read the message. Greetings, replies and questions are not training — skip them.",
    "Exercises:",
    "- sourceName = the exercise name exactly as written, typos included, without bullets, list markers (\"A1\", \"1.\"), parenthesized tags and the numbers that follow it.",
    `- name = the same exercise with shorthand expanded and typos fixed — expand abbreviations as THIS TRAINER'S VOCABULARY below says. Don't swap it for a different exercise.`,
    '- A parenthesized technique tag right after the name ("(Power)", "(PAILs/RAILs)", "(Kinesis)", "(Static Stretch)", "(Pyramid)") goes in variation. Equipment ("machine", "(machine)", "เครื่อง", "cable") goes in equipment.',
    '- notes = every other instruction on the line, copied as written: load or intensity ("@ 60kg", "70%", "185 lb", "@ RPE 8"), tempo ("tempo 3-1-1"), rest ("rest 90s"), sides ("each leg", "/side", "ขาละข้าง"), cues ("slow eccentric"). Never drop them.',
    '- A group header ("Circuit – 3 rounds, 60s rest", "Superset x3", "EMOM 8 min", "Finisher: AMRAP 10 min") is not an exercise: copy its text into the notes of each exercise in the group (the lines under it, up to a blank line or the next header) and reference its line by skipping it with reason "group header". Never turn its rounds or minutes into sets.',
    '- group = a letter shared by exercises done back to back as one superset or circuit: the exercises under the same group header, or with list markers A1, A2 (B1, B2 → another letter). "A" for the first group in a session, "B" for the next. Leave it out for an exercise done on its own.',
    '- block = "prep" for the exercises under a warm-up section heading inside a session ("Warm-up", "Prep", "Movement prep", "RAMP", "Activation", "วอร์มอัพ"), up to the next section heading. Such a heading is not a day, session or exercise: skip it with reason "section heading". Exercises under any other heading ("Main", "Strength", "Cooldown", "Stretch") and exercises with no heading above them leave block out.',
    "Prescription (what to do):",
    '- Sets × reps in any order or wording: "4x8", "4 x 8", "4 sets of 8", "8 reps x 4 sets", "3 เซ็ต 12 ครั้ง" → sets 4, reps 8 (sets 3, reps 12). "x15" alone → reps 15, sets null. A bare "12 reps x 3" → reps 12, sets 3.',
    '- With a load first, the order is load × reps × sets: "70% x 5 x 3", "100kg x 5 x 3" → reps 5, sets 3 (load into notes).',
    '- "6-10 reps" → repsLow 6, reps 10. "1-2 sets" → setsLow 1, sets 2. "10/8/6/5 reps" → repsList [10,8,6,5] and sets 4. "10-15 sec", "3 x 30s", "3 x 45 วิ" → seconds (secondsLow for the lower end); "1 min" → seconds 60. "failure" / "max" / "AMRAP" → failure true. "3-5 rounds" or "20 steps" → reps with unit "rounds"/"steps".',
    "- Rest, tempo, load and RPE numbers are never sets, reps or seconds.",
    "- A line with an exercise but no sets or reps → prescription null. Never guess a number.",
    "Actuals (what was done):",
    '- When a line also logs what the client did, it comes after the prescription, usually after " - ", ":", "—" or "→". Never fill a prescription from the actuals.',
    '- actuals: one entry per logged set, in order: "10(20kg)" → {"reps": 10, "kg": 20}; "60x8" after the prescription → {"kg": 60, "reps": 8}; "10,10" or "10/10/9" → one set each; "12kg x 3 sets 25, 25, 25" → three sets of 25 reps at 12 kg; "10(12kg) x 3sets" → three sets of 10 at 12 kg; "50kg 10/10/9" → three sets at 50 kg.',
    "- A number that is part of the exercise name (\"Incline 45 degrees Bench press\") is never reps, sets or load.",
    "Coverage and language:",
    "- Every non-blank line must be referenced by a week, day, session or exercise \"line\", or listed in skipped with a short reason. Lines with no letters or digits (separators) can be left out.",
    "- Never translate. Copy notes, names and labels exactly as written (Thai stays Thai).",
    "New words:",
    '- newTerms = shorthand, abbreviations and technique words you met in the lines that are NOT in THIS TRAINER\'S VOCABULARY: term exactly as written, the line it is on, and a short meaning only if you are confident, else null. List each once. No exercise names, no ordinary words. None → [].',
    "",
    "THIS TRAINER'S VOCABULARY (TERM = meaning):",
    importVocabularyText(ctx.glossary),
  ].join("\n");

  const user = [`LINES ${ctx.from}–${ctx.to}:`, ctx.numbered].join("\n");
  return { system, user };
}
