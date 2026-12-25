import { describe, expect, test } from "bun:test";
import type { SessionLogRow, SetLogRow } from "@pt/db";
import { buildHistory, estimateTokens, HISTORY_TOKEN_BUDGET, renderTrainingLog, sessionLabelsFor } from "./lib/history";
import { sessionKeysOf } from "./lib/signals-service";

const logs = [{ id: "log-1" }] as SessionLogRow[];
const set = (exerciseId: string, type: string, weightKg: string | null, reps: number, rpe: string | null = null) =>
  ({ sessionLogId: "log-1", exerciseId, type, weightKg, reps, rpe }) as unknown as SetLogRow;
const catalog = [
  { id: "ex-squat", name: "Squat" },
  { id: "ex-plank", name: "Plank" },
];

test("history lists back-off sets alongside working sets (F02)", () => {
  const [squat] = buildHistory({
    logs,
    sets: [set("ex-squat", "working", "150", 3, "8"), set("ex-squat", "backoff", "137.5", 4, "9.5")],
    catalog,
  });
  expect(squat.recentSets).toEqual(["150kg × 3 @ RPE 8", "137.5kg × 4 @ RPE 9.5"]);
});

test("timed holds read as seconds and never get an e1RM (F15)", () => {
  const [plank] = buildHistory({
    logs,
    sets: [set("ex-plank", "working", "10", 45, "8")],
    catalog,
    timedExerciseIds: new Set(["ex-plank"]),
  });
  expect(plank.recentSets).toEqual(["10kg × 45 s @ RPE 8"]);
  expect(plank.bestE1rm).toBe(0);
});

test("a set with reps and no load reads as bodyweight, never as a bare rep count", () => {
  const [squat] = buildHistory({ logs, sets: [set("ex-squat", "working", null, 12, "7"), set("ex-squat", "working", "20", 10)], catalog });
  expect(squat.recentSets).toEqual(["BW × 12 @ RPE 7", "20kg × 10"]);
  expect(squat.bestE1rm).toBe(26.7);
});

test("a hold swapped into a timed slot still reads as seconds", () => {
  const swapped = { ...set("ex-side", "working", null, 45, "7"), programExerciseId: "pe-plank" } as unknown as SetLogRow;
  const [side] = buildHistory({
    logs,
    sets: [swapped],
    catalog: [...catalog, { id: "ex-side", name: "Side Plank" }],
    timedExerciseIds: new Set(["ex-plank"]),
    timedSlotIds: new Set(["pe-plank"]),
  });
  expect(side.recentSets).toEqual(["45 s @ RPE 7"]);
  expect(side.bestE1rm).toBe(0);
});

// ---------------------------------------------------------------------------
// Dated training log for AI grounding (F11)
// ---------------------------------------------------------------------------

type LogFixture = Parameters<typeof renderTrainingLog>[0]["logs"][number];
type SetFixture = Parameters<typeof renderTrainingLog>[0]["sets"][number];

const exerciseLog = (id: string, date: string, programSessionId: string | null = null): LogFixture => ({
  id,
  date,
  kind: "exercises",
  cardio: null,
  programSessionId,
});
const cardioLog = (id: string, date: string, cardio: LogFixture["cardio"], programSessionId: string | null = null): LogFixture => ({
  id,
  date,
  kind: "cardio",
  cardio,
  programSessionId,
});
const s = (
  sessionLogId: string,
  exerciseId: string,
  setNumber: number,
  weightKg: string | null,
  reps: number,
  rpe: string | null = null,
  type: "working" | "backoff" = "working"
): SetFixture => ({ sessionLogId, exerciseId, setNumber, type, weightKg, reps, rpe });

const logCatalog = [
  { id: "ex-squat", name: "Squat" },
  { id: "ex-bench", name: "Bench" },
  { id: "ex-plank", name: "Plank" },
  { id: "ex-pullup", name: "Pull-up" },
];
const sessionLabels = new Map([
  ["ps-1", "Session 1 (Lower)"],
  ["ps-2", "Session 2 (Upper)"],
  ["pc-1", "Cardio 1"],
]);

describe("renderTrainingLog", () => {
  test("renders every set, dated and grouped per session, newest first, with back-offs, holds and cardio", () => {
    const text = renderTrainingLog({
      logs: [
        exerciseLog("a", "2026-10-22", "ps-1"),
        cardioLog("c", "2026-11-04", { modality: "Run", durationMin: 30, hrZone: 2, rpe: 6, distanceKm: 5.2 }, "pc-1"),
        exerciseLog("b", "2026-11-05", "ps-2"),
      ],
      sets: [
        s("a", "ex-squat", 1, "140", 5, "7"),
        s("a", "ex-plank", 1, "10", 45, "8"),
        s("a", "ex-pullup", 1, null, 8, "8"),
        // back-off logged before the working set still renders after it
        s("b", "ex-squat", 3, "137.5", 4, "9.5", "backoff"),
        s("b", "ex-squat", 1, "140", 5, "9"),
        s("b", "ex-squat", 2, "140", 5, "9"),
        s("b", "ex-bench", 1, "107.5", 3, "9"),
      ],
      catalog: logCatalog,
      timedExerciseIds: new Set(["ex-plank"]),
      sessionLabels,
    });
    expect(text).toBe(
      [
        "2026-11-05 Session 2 (Upper): Squat 140×5@9, 140×5@9, 137.5×4@9.5 (back-off); Bench 107.5×3@9",
        "2026-11-04 Cardio 1: Run 30 min, zone 2, RPE 6, 5.2 km",
        "2026-10-22 Session 1 (Lower): Squat 140×5@7; Plank 10kg×45s@8; Pull-up bw×8@8",
      ].join("\n")
    );
  });

  test("freestyle logs and sparse cardio still render; empty logs render nothing", () => {
    const text = renderTrainingLog({
      logs: [exerciseLog("f", "2026-11-01"), cardioLog("r", "2026-11-02", { modality: "Bike", intensity: "easy" })],
      sets: [s("f", "ex-bench", 1, "100", 5)],
      catalog: logCatalog,
    });
    expect(text).toBe(["2026-11-02 Cardio: Bike easy", "2026-11-01 Freestyle: Bench 100×5"].join("\n"));
    expect(renderTrainingLog({ logs: [], sets: [], catalog: logCatalog })).toBe("");
  });

  test("readiness and flags ride on each session line, with a flag summary on top", () => {
    const flagged = (id: string, date: string, extra: Partial<LogFixture>): LogFixture => ({ ...exerciseLog(id, date, "ps-1"), ...extra });
    const text = renderTrainingLog({
      logs: [
        flagged("a", "2026-11-01", {
          perceivedEnergy: 6,
          readiness: { sleep: 2, soreness: 4 },
          flags: [{ programExerciseId: null, exerciseId: "ex-squat", kind: "pain", note: "knee twinge" }],
        }),
        flagged("b", "2026-11-05", {
          readiness: { sleep: 2 },
          flags: [
            { programExerciseId: null, exerciseId: "ex-squat", kind: "skipped", reason: "pain" },
            { programExerciseId: null, exerciseId: "ex-bench", kind: "technique", note: "elbows flare" },
            { programExerciseId: null, exerciseId: "ex-unknown", kind: "pain" },
          ],
        }),
        flagged("c", "2026-11-03", { readiness: null, flags: null }),
      ],
      sets: [s("a", "ex-squat", 1, "100", 5, "8"), s("b", "ex-bench", 1, "80", 5), s("c", "ex-bench", 1, "80", 5)],
      catalog: logCatalog,
      sessionLabels,
    });
    expect(text).toBe(
      [
        "Flags: pain on Squat ×2 (2026-11-05 skipped, 2026-11-01 “knee twinge”); technique on Bench ×1 (2026-11-05 “elbows flare”)",
        "2026-11-05 Session 1 (Lower): Bench 80×5 | sleep 2/5 | skipped (pain) Squat; technique Bench “elbows flare”",
        "2026-11-03 Session 1 (Lower): Bench 80×5",
        "2026-11-01 Session 1 (Lower): Squat 100×5@8 | energy 6/10, sleep 2/5, soreness 4/5 | pain Squat “knee twinge”",
      ].join("\n")
    );
  });

  test("a strength session with every exercise skipped reads as not done, and isn't counted as an exercise session", () => {
    const skip = (exerciseId: string, reason: "pain" | "time") => ({ programExerciseId: null, exerciseId, kind: "skipped" as const, reason });
    const logs = [{ ...exerciseLog("b", "2026-11-05", "ps-1"), flags: [skip("ex-squat", "pain"), skip("ex-bench", "time")] }, exerciseLog("a", "2026-11-03", "ps-2")];
    const sets = [s("a", "ex-bench", 1, "80", 5)];
    const render = (l: typeof logs, budgetTokens?: number) => renderTrainingLog({ logs: l, sets, catalog: logCatalog, sessionLabels, budgetTokens });
    const [flagged, ...lines] = render(logs).split("\n");
    expect(lines).toEqual(["2026-11-05 Session 1 (Lower): not done (pain, time) | skipped (pain) Squat; skipped (time) Bench", "2026-11-03 Session 2 (Upper): Bench 80×5"]);
    const old = [flagged, "Week of 2026-11-02 (summary): 1 exercise session, Session 1 (Lower) not done (pain, time); Bench best 80×5, 1 set, 400 kg"].join("\n");
    expect(render(logs, estimateTokens(old))).toBe(old);
  });

  test("an older week's line counts each planned session once, by the block week it was done in", () => {
    // Block weeks start on Thursday, so the calendar week of Mon 2 Nov holds two "Session 1"s; the first was logged twice,
    // the second time picked from the week after
    const session = (id: string) => ({ id, name: "Lower", seq: 1, order: 0, kind: "exercises", exercises: [] });
    const program = { id: "p", clientId: "c", name: "Block", status: "active", startsOn: "2026-10-29", activatedAt: null, createdAt: new Date("2026-10-01"), sessions: [{ week: 1, sessions: [session("w1")] }, { week: 2, sessions: [session("w2")] }] } as never;
    const row = (id: string, date: string, sid: string) => ({ ...exerciseLog(id, date, sid), programId: "p" });
    const logs = [row("d", "2026-11-05", "w2"), row("b", "2026-11-03", "w2"), row("a", "2026-11-02", "w1")];
    const sets = logs.map((l) => s(l.id, "ex-bench", 1, "80", 5));
    const old = "Week of 2026-11-02 (summary): 2 exercise sessions; Bench best 80×5, 3 sets, 1200 kg";
    const render = (sessionKeys?: Map<string, unknown>) => renderTrainingLog({ logs, sets, catalog: logCatalog, sessionKeys, budgetTokens: estimateTokens(old) });
    expect(render(sessionKeysOf([program], logs as never))).toBe(old);
    // done after all: the day it was skipped isn't listed as not done
    const skipped = { ...row("a", "2026-11-02", "w1"), flags: [{ programExerciseId: null, exerciseId: "ex-bench", kind: "skipped" as const }] };
    const later = renderTrainingLog({ logs: [row("b", "2026-11-03", "w1"), skipped], sets: [s("b", "ex-bench", 1, "80", 5)], catalog: logCatalog, sessionLabels, budgetTokens: 0 });
    expect(later).not.toContain("not done");
  });

  test("a cardio noted not done reads as not done with its reason, and isn't counted as cardio done", () => {
    const logs = [
      cardioLog("b", "2026-11-05", { modality: "Run", skipped: { reason: "pain" } }, "pc-1"),
      cardioLog("a", "2026-11-03", { modality: "Bike", durationMin: 40, rpe: 5 }),
    ];
    const render = (l: LogFixture[], budgetTokens?: number) => renderTrainingLog({ logs: l, sets: [], catalog: logCatalog, sessionLabels, budgetTokens });
    expect(render(logs)).toBe(["2026-11-05 Cardio 1: Run not done (pain)", "2026-11-03 Cardio: Bike 40 min, RPE 5"].join("\n"));
    // the older weeks' one-line summary, with a newer week that keeps the budget busy
    const old = "Week of 2026-11-02 (summary): 1 cardio, Run not done (pain); cardio 40 min";
    expect(render(logs, estimateTokens(old))).toBe(old);
    expect(render(logs.slice(0, 1), 0)).not.toContain("1 cardio");
  });

  test("the default budget is an explicit named constant", () => {
    expect(HISTORY_TOKEN_BUDGET).toBeGreaterThanOrEqual(2000);
    expect(estimateTokens("x".repeat(400))).toBe(100);
  });

  test("over budget: newest weeks stay verbatim, older weeks become per-lift best/total summaries", () => {
    const logs = [
      exerciseLog("w3", "2026-11-05", "ps-1"), // week of 2026-11-02
      exerciseLog("w2", "2026-10-28", "ps-1"), // week of 2026-10-26
      cardioLog("w2c", "2026-10-29", { modality: "Run", durationMin: 25, distanceKm: 4 }),
      exerciseLog("w1a", "2026-10-19", "ps-1"), // week of 2026-10-19
      exerciseLog("w1b", "2026-10-22", "ps-2"),
    ];
    const sets = [
      s("w3", "ex-squat", 1, "140", 5, "9"),
      s("w3", "ex-squat", 2, "140", 5, "9"),
      ...[1, 2, 3, 4, 5, 6].map((n) => s("w2", "ex-squat", n, "140", 5, "8.5")),
      s("w2", "ex-squat", 7, "137.5", 4, "9", "backoff"),
      s("w1a", "ex-squat", 1, "140", 5, "7"),
      s("w1a", "ex-squat", 2, "150", 3, "8"),
      s("w1a", "ex-plank", 1, "10", 45, "8"),
      s("w1b", "ex-bench", 1, "100", 5, "7"),
      s("w1b", "ex-bench", 2, "100", 5, "7"),
    ];
    const full = renderTrainingLog({ logs, sets, catalog: logCatalog, timedExerciseIds: new Set(["ex-plank"]), sessionLabels });
    const newest = "2026-11-05 Session 1 (Lower): Squat 140×5@9, 140×5@9";
    const expected = [
      newest,
      "Week of 2026-10-26 (summary): 1 exercise session, 1 cardio; Squat best 140×5@8.5, 7 sets, 4750 kg; cardio 25 min, 4 km",
      "Week of 2026-10-19 (summary): 2 exercise sessions; Squat best 150×3@8, 2 sets, 1150 kg; Plank best 10kg×45s@8, 1 set; Bench best 100×5@7, 2 sets, 1000 kg",
    ].join("\n");
    // Budget fits the newest week verbatim plus summaries of the older two — not more.
    const text = renderTrainingLog({
      logs,
      sets,
      catalog: logCatalog,
      timedExerciseIds: new Set(["ex-plank"]),
      sessionLabels,
      budgetTokens: estimateTokens(expected),
    });
    expect(full.split("\n")).toHaveLength(5);
    expect(text).toBe(expected);
  });

  test("when even summaries overflow, the oldest weeks are dropped with a note", () => {
    const logs = [exerciseLog("n", "2026-11-05"), exerciseLog("o", "2026-10-01")];
    const sets = [s("n", "ex-squat", 1, "140", 5, "9"), s("o", "ex-squat", 1, "120", 5, "7")];
    const newest = "2026-11-05 Freestyle: Squat 140×5@9";
    const text = renderTrainingLog({ logs, sets, catalog: logCatalog, budgetTokens: estimateTokens(newest) });
    expect(text).toBe([newest, "(1 older week omitted — over the context budget)"].join("\n"));
  });
});

test("session labels name each prescribed session by track and seq", () => {
  const labels = sessionLabelsFor([
    {
      sessions: [
        {
          sessions: [
            { id: "s1", kind: "exercises", seq: 1, name: "Lower A" },
            { id: "s2", kind: "exercises", seq: 2, name: "Session 2" },
            { id: "c1", kind: "cardio", seq: 1, name: "Easy run" },
          ],
        },
      ],
    },
  ]);
  expect([...labels]).toEqual([
    ["s1", "Session 1 (Lower A)"],
    ["s2", "Session 2"],
    ["c1", "Cardio 1 (Easy run)"],
  ]);
});
