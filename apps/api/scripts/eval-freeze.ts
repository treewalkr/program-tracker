/**
 * Freeze the eval:block cases from the LOCAL database, once, by hand
 * (AI roadmap P1, slice 1a). Picks what eval:block used to pick live — the
 * two clients with the most logs; b6-same and b12-ab on the first, b6-ab and
 * fill-ab on the second (an A/B copy of its active program: W1 A as written,
 * W2 B borrowed from another of the trainer's programs, built in memory, never
 * saved) — runs the real loadContext for each and writes
 *
 *   apps/api/evals/block/catalog.json     library exercises (trainer-made ones dropped)
 *   apps/api/evals/block/cases/<id>.json  one per case
 *
 * Scrub: client names → invented (INVENTED_NAMES), any trainer or other
 * client name found in text → a stand-in, ids → stable fakes, dates shifted
 * so the first log is 2026-01-05, age to 5 years, weight and height to 5,
 * emails/phones masked. Then it PRINTS EVERY FREE-TEXT FIELD: read all of it
 * before committing — the repository is public, and git keeps what slips.
 *
 * Usage: bun --env-file=.env.local run eval:freeze [--out apps/api/evals/block]
 * Refuses to run unless DATABASE_URL points at localhost. Reads only (plus
 * the default chains / session types loadContext seeds for a trainer).
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: { out: { type: "string", default: resolve(import.meta.dir, "../evals/block") } },
});

// Local database only — checked before anything connects.
const dbHost = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? "").hostname;
  } catch {
    return "";
  }
})();
if (!["localhost", "127.0.0.1"].includes(dbHost)) {
  console.error("eval:freeze reads a local database only (DATABASE_URL host must be localhost or 127.0.0.1)");
  process.exit(1);
}

const { and, desc, eq, ne, sql } = await import("drizzle-orm");
const { db, clients, exercises, programs, sessionLogs, trainers } = await import("@pt/db");
const { ProgramWeeksDocument, fillLockedWeeks, setAlternating } = await import("@pt/shared");
type ProgramWeek = import("@pt/shared").ProgramWeek;
const { loadContext } = await import("../src/lib/context");
const { EvalCatalog, EvalFixture, INVENTED_NAMES, INVENTED_OTHER, INVENTED_TRAINER, messagesFor } = await import("../src/lib/eval-fixture");
const { IdMap, TRAINING_WORDS, dayShiftFor, earliestDate, nameReplacements, roundTo, scrubDeep, wordsOf } = await import("../src/lib/eval-scrub");

const FIXTURE_NAME = "[eval] A/B fill fixture";
const today = new Date().toISOString().slice(0, 10);

// --- the same two clients eval:block picked --------------------------------
const richest = await db
  .select({ id: clients.id, name: clients.name, trainerId: clients.trainerId, logs: sql<number>`count(${sessionLogs.id})::int` })
  .from(clients)
  .leftJoin(sessionLogs, eq(sessionLogs.clientId, clients.id))
  .groupBy(clients.id)
  .orderBy(desc(sql`count(${sessionLogs.id})`), desc(sql`length(coalesce(${clients.goals}, '') || coalesce(${clients.limitations}, ''))`))
  .limit(2);
if (richest.length < 2) throw new Error("need two clients in the local database");
const [c1, c2] = richest;

const activeProgram = async (clientId: string) =>
  (await db.select().from(programs).where(and(eq(programs.clientId, clientId), eq(programs.status, "active"), ne(programs.name, FIXTURE_NAME))).orderBy(desc(programs.createdAt)))[0];

const exerciseSessions = (w: ProgramWeek) => w.sessions.filter((s) => (s.kind ?? "exercises") === "exercises");

/** eval:block's fill fixture, in memory: odd weeks A as written, even weeks B from another program's first week. */
async function fillWeeks(src: typeof programs.$inferSelect): Promise<ProgramWeek[]> {
  const others = await db.select().from(programs).where(and(eq(programs.trainerId, src.trainerId), ne(programs.id, src.id), ne(programs.name, FIXTURE_NAME)));
  const need = exerciseSessions(src.sessions[0]).length;
  const aIds = new Set(exerciseSessions(src.sessions[0]).flatMap((s) => s.exercises.map((e) => e.exerciseId)));
  const donor = others
    .map((p) => p.sessions[0])
    .find((w) => w && exerciseSessions(w).length === need && exerciseSessions(w).some((s) => s.exercises.some((e) => !aIds.has(e.exerciseId))));
  if (!donor) throw new Error("no program with a different routine to borrow the B week from");
  const weeks = setAlternating(structuredClone(src.sessions), true).map((w) => {
    if (w.rotation !== "B") return w;
    let i = 0;
    return {
      ...w,
      sessions: w.sessions.map((s) => {
        if ((s.kind ?? "exercises") !== "exercises") return s;
        const d = exerciseSessions(donor)[i++];
        return { ...s, name: d.name, exercises: structuredClone(d.exercises) };
      }),
    };
  });
  return ProgramWeeksDocument.parse(weeks);
}

// --- people to scrub out of free text --------------------------------------
const caseClients = [c1, c2];
const inventedFor = new Map(caseClients.map((c, i) => [c.id, INVENTED_NAMES[i]] as const));
const everyClient = await db.select({ id: clients.id, name: clients.name }).from(clients);
const everyTrainer = await db.select({ name: trainers.name }).from(trainers);
const people = [
  ...caseClients.map((c) => ({ real: c.name, invented: inventedFor.get(c.id)! })),
  ...everyTrainer.map((t) => ({ real: t.name, invented: INVENTED_TRAINER, partwise: false })),
  ...everyClient.filter((c) => !inventedFor.has(c.id)).map((c) => ({ real: c.name, invented: INVENTED_OTHER, partwise: false })),
];
const ids = new IdMap();

// --- catalog: the library plus the case trainers' own exercises, as loadContext offers them ---
// Trainer-made exercises keep the fields the prompt reads, never their notes; each case sees its own trainer's.
const ownerKey = new Map([...new Set(caseClients.map((c) => c.trainerId))].map((id, i) => [id, `trainer-${i + 1}`] as const));
const allExercises = await db.select().from(exercises);
const offered = allExercises
  .filter((e) => e.archivedAt === null && (e.trainerId === null || ownerKey.has(e.trainerId)))
  .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
// Exercise names are never renamed (a "Arnold Press" stays), and a name part that is also a training word is left alone.
const exerciseNames = offered.map((e) => e.name);
const names = nameReplacements(people, [...TRAINING_WORDS, ...wordsOf(exerciseNames)]);
const catalogPlan = { ids, names: [] as [string, string][], dayShift: 0 };
const catalog = EvalCatalog.parse({
  frozenFrom: `local db, library + the case trainers' exercises, ${today}, scrubbed`,
  exercises: offered.map((e) =>
    scrubDeep(
      {
        id: e.id,
        name: e.name,
        primaryMuscleGroup: e.primaryMuscleGroup,
        equipment: e.equipment,
        movementPatterns: e.movementPatterns ?? [],
        functionalMovement: e.functionalMovement ?? null,
        note: e.trainerId === null ? e.note ?? null : null,
        secondaryMuscleGroups: e.secondaryMuscleGroups ?? [],
        ...(e.trainerId ? { owner: ownerKey.get(e.trainerId)! } : {}),
      },
      catalogPlan,
    ),
  ),
});

// --- cases --------------------------------------------------------------------
const shapes = [
  { id: "b6-same", kind: "block", client: c1, n: 1, weeks: 6, alternate: false },
  { id: "b6-ab", kind: "block", client: c2, n: 2, weeks: 6, alternate: true },
  { id: "b12-ab", kind: "block", client: c1, n: 1, weeks: 12, alternate: true },
  { id: "fill-ab", kind: "fill", client: c2, n: 2, weeks: 0, alternate: true },
] as const;

const fixtures: import("../src/lib/eval-fixture").EvalFixture[] = [];
for (const s of shapes) {
  const active = await activeProgram(s.client.id);
  const src = s.kind === "fill" ? active : undefined;
  if (s.kind === "fill" && !src) throw new Error(`client ${s.n} has no active program to fill`);
  const ctx = await loadContext(s.client.trainerId, s.client.id, s.kind === "fill" ? null : active?.id ?? null);
  const { catalog: _c, programDirection: _d, ...rest } = ctx;
  const weeks = src ? await fillWeeks(src) : null;
  const locked = weeks ? fillLockedWeeks(weeks, []) : undefined;
  const first = earliestDate(ctx.trainingLog);
  const plan = { ids, names, dayShift: first ? dayShiftFor(first) : 0, protect: exerciseNames };
  const raw = {
    id: s.id,
    kind: s.kind,
    owner: ownerKey.get(s.client.trainerId)!,
    about:
      s.kind === "fill"
        ? `A/B fill of a ${weeks!.length}-week program (W${locked!.join("+W")} the trainer's), ${ctx.client.sessionsPerWeek ?? "?"} sessions/week, ${s.client.logs} logs`
        : `${s.weeks}-week ${s.alternate ? "A/B" : "same-every-week"} block, ${ctx.client.sessionsPerWeek ?? "?"} sessions/week, ${s.client.logs} logs`,
    frozenFrom: `local db, client ${s.n} by log count, ${today}, scrubbed`,
    block: s.kind === "fill" ? { weeks: weeks!.length, alternate: true, lockedWeeks: locked } : { weeks: s.weeks, alternate: s.alternate },
    context: {
      ...rest,
      client: {
        ...rest.client,
        name: inventedFor.get(s.client.id)!,
        age: roundTo(rest.client.age, 5),
        bodyweightKg: roundTo(rest.client.bodyweightKg == null ? null : Number(rest.client.bodyweightKg), 5),
        heightCm: roundTo(rest.client.heightCm == null ? null : Number(rest.client.heightCm), 5),
      },
      direction: s.kind === "fill" ? src!.direction ?? null : null,
      trainerInstructions: "",
    },
    fill: src ? { programName: FIXTURE_NAME, plan: src.phasing ?? null, program: { sessions: weeks } } : null,
  };
  // frozenFrom carries the real freeze date: kept out of the date shift.
  const fixture = EvalFixture.parse({ ...scrubDeep(raw, plan), frozenFrom: raw.frozenFrom });
  messagesFor(fixture, catalog.exercises); // renders, or throws here rather than in the eval
  fixtures.push(fixture);
}

// --- write ----------------------------------------------------------------------
const casesDir = join(values.out!, "cases");
rmSync(casesDir, { recursive: true, force: true });
mkdirSync(casesDir, { recursive: true });
writeFileSync(join(values.out!, "catalog.json"), JSON.stringify(catalog, null, 2) + "\n");
for (const f of fixtures) writeFileSync(join(casesDir, `${f.id}.json`), JSON.stringify(f, null, 2) + "\n");

// --- print every free-text field for the human read ------------------------------
const line = (label: string, v: unknown) => {
  if (v == null || v === "") return;
  console.log(`  ${label}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
};
console.log(`\n=== READ ALL OF THIS before committing ${values.out} (the repository is public) ===`);
console.log(`\nName replacements applied (real names not shown): ${names.length} patterns · ids faked: ${ids.size}`);
console.log(`\n--- catalog.json: ${catalog.exercises.length} exercises (${catalog.exercises.filter((e) => e.owner).length} trainer-made, notes dropped; ${allExercises.length - offered.length} archived or other trainers' left out) ---`);
for (const e of catalog.exercises) if (e.owner) line(`trainer-made (${e.owner})`, e.name);
for (const e of catalog.exercises) if (e.note) line(`note on ${e.name}`, e.note);
for (const f of fixtures) {
  const c = f.context;
  console.log(`\n--- cases/${f.id}.json — ${f.about} ---`);
  line("client", c.client.name);
  line("age / sex / kg / cm", `${c.client.age ?? "—"} / ${(c.client as { sex?: string }).sex ?? "—"} / ${c.client.bodyweightKg ?? "—"} / ${c.client.heightCm ?? "—"}`);
  line("goals", c.client.goals);
  line("limitations", c.client.limitations);
  line("1RMs", c.client.oneRepMaxes?.map((m) => `${m.name} ${m.kg} kg ${m.date}`).join("; "));
  line("direction", c.direction);
  line("learned preferences", c.learnedPreferences);
  for (const r of c.coachingRules ?? []) line(`coaching rule (${r.scope})`, r.text);
  for (const r of c.roleLabels ?? []) if (!r.builtinKey) line("own role label", `${r.name} — ${(r as { description?: string }).description ?? ""}`);
  line("session types", c.sessionTypes?.map((t) => t.name).join(", "));
  line("periodization", c.periodization);
  line("chain balance", c.chainBalance);
  if (c.previousProgram) {
    line("previous program", c.previousProgram.name);
    for (const s of c.previousProgram.sessions) line(`  session`, `${s.name}: ${s.exercises.map((e) => e.name).join(", ")}`);
  }
  for (const e of c.examples ?? []) line("example program", `${e.name} (${(e as { goal?: string }).goal ?? ""}): ${e.sessions.map((s) => s.name).join(", ")}`);
  line("history exercises", c.history.map((h) => h.exerciseName).join(", "));
  if (f.fill) {
    line("plan", f.fill.plan);
    for (const w of f.fill.program.sessions)
      for (const s of w.sessions) {
        line(`W${w.week} session`, `${s.name}${s.notes ? ` — notes: ${s.notes}` : ""}`);
        for (const e of s.exercises) {
          if (!catalog.exercises.some((x) => x.id === e.exerciseId)) line("    not in library", e.exerciseName ?? e.exerciseId);
          if (e.notes) line(`    note on ${e.exerciseName ?? e.exerciseId}`, e.notes);
        }
      }
  }
  console.log("  training log:");
  console.log((c.trainingLog ?? "(none)").replace(/^/gm, "    "));
}
console.log(`\nWrote ${fixtures.length} cases and the catalog to ${values.out}. Read every line above, then commit.`);
process.exit(0);
