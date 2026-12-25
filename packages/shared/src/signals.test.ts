import { describe, expect, test } from "bun:test";
import { blockPulse, bySeverity, cardioBehindSignal, clientLogSignals, clientNoteSignals, FEED_ONLY_KINDS, computeSignals, lowReadinessSignals, DELOAD_RULES, painFlagSignals, type SignalLog, type SignalProgram } from "./index";

const owner = { programId: "pg-1", clientId: "cl-1" };

const cardioLog = (date: string, durationMin: number | null, hrZone?: number | null) => ({
  programId: "pg-1",
  date,
  kind: "cardio" as const,
  cardio: { modality: "Run", durationMin, hrZone: hrZone ?? null },
  sets: [],
});

// Thursday 2026-10-29 12:00 local — ISO week Monday 2026-10-26.
const THU = new Date(2026, 9, 29, 12).getTime();
const FRI = new Date(2026, 9, 30, 12).getTime();
const MON = new Date(2026, 9, 26, 12).getTime();

describe("cardioBehindSignal", () => {
  test("fires Thursday below 60% of pro-rata", () => {
    const logs = [cardioLog("2026-10-27", 30)];
    const signal = cardioBehindSignal(owner, { unit: "minutes", value: 150 }, logs, THU);
    expect(signal).toBeDefined();
    expect(signal!.id).toBe("cardio-behind:cl-1");
    expect(signal!.kind).toBe("cardio-behind");
    expect(signal!.severity).toBe("attention");
    expect(signal!.title).toBe("Cardio behind weekly target");
    // 0.6 × 150 × 4/7 = 51.43, no rounding down (F18) → shown as ≥ 52
    expect(signal!.evidence).toBe("30 of 150 min logged this week — pace expects ≥ 52 by Thu.");
    expect(signal!.programId).toBe("pg-1");
    expect(signal!.clientId).toBe("cl-1");
    expect(signal!.altHref).toBe("/clients/cl-1");
    expect(signal!.altLabel).toBe("Review member");
  });

  test("Fri further behind → still fires", () => {
    const logs = [cardioLog("2026-10-27", 30)];
    const signal = cardioBehindSignal(owner, { unit: "minutes", value: 150 }, logs, FRI);
    expect(signal).toBeDefined();
    expect(signal!.evidence).toBe("30 of 150 min logged this week — pace expects ≥ 65 by Fri.");
  });

  test("silent after the block has ended: no target to be behind on", () => {
    const logs = [cardioLog("2026-10-27", 30)];
    expect(cardioBehindSignal(owner, { unit: "minutes", value: 150 }, logs, THU, null, undefined, true)).toBeNull();
    expect(cardioBehindSignal(owner, { unit: "minutes", value: 150 }, logs, THU, null, undefined, false)).not.toBeNull();
  });

  test("silent before day 4 of the week (Thursday, from Monday)", () => {
    const logs = [cardioLog("2026-10-26", 30)];
    expect(cardioBehindSignal(owner, { unit: "minutes", value: 150 }, logs, MON)).toBeNull();
  });

  test("silent at/above the Thursday threshold", () => {
    const logs = [cardioLog("2026-10-27", 52)]; // 52 ≥ 51.43 → at pace (51 is now behind: F18 drops the rounding)
    expect(cardioBehindSignal(owner, { unit: "minutes", value: 150 }, logs, THU)).toBeNull();
  });

  test("counts only this ISO week's cardio in the target unit", () => {
    const logs = [
      cardioLog("2026-10-25", 120), // last week — excluded by window
      cardioLog("2026-10-26", 30, 2),
    ];
    // 30 min × zone 2 = 60 zone-min ≥ 0.6·150·4/7 = 51.43 → at pace, silent
    expect(cardioBehindSignal(owner, { unit: "zone_minutes", value: 150 }, logs, THU)).toBeNull();
  });

  test("zone_minutes picks up the hrZone weighting", () => {
    const logs = [cardioLog("2026-10-26", 20, 2)]; // 40 zone-min < 51.43 → behind
    const signal = cardioBehindSignal(owner, { unit: "zone_minutes", value: 150 }, logs, THU);
    expect(signal).toBeDefined();
    expect(signal!.evidence).toBe("40 of 150 zone-min logged this week — pace expects ≥ 52 by Thu.");
  });
});

describe("cardioBehindSignal with a session-load target", () => {
  const owner = { programId: null, clientId: "cl-1" };
  const THU = new Date(2026, 9, 29, 12).getTime();
  const log = (date: string, cardio: object) => ({ date, kind: "cardio", cardio: { modality: "Run", ...cardio } });

  test("counts RPE × minutes in AU and ignores skipped logs", () => {
    const logs = [log("2026-10-26", { durationSec: 1800, rpe: 5 }), log("2026-10-27", { skipped: { reason: "time" } })];
    const signal = cardioBehindSignal(owner, { unit: "session_load", value: 600 }, logs as never, THU);
    expect(signal!.evidence).toBe("150 of 600 AU logged this week — pace expects ≥ 206 by Thu.");
    const more = [...logs, log("2026-10-28", { durationSec: 2400, rpe: 6 })];
    expect(cardioBehindSignal(owner, { unit: "session_load", value: 600 }, more as never, THU)).toBeNull();
  });
});

describe("cardioBehindSignal is pro-rated from the client's start (F18)", () => {
  const SAT = new Date(2026, 9, 31, 12).getTime();
  const SUN = new Date(2026, 10, 1, 12).getTime();
  const sessions = { unit: "sessions" as const, value: 4 };

  test("2 of 4 sessions on Sunday is behind (no rounding down to 2)", () => {
    const logs = [cardioLog("2026-10-27", 30), cardioLog("2026-10-29", 30)];
    const s = cardioBehindSignal(owner, sessions, logs, SUN);
    expect(s).toBeDefined();
    expect(s!.evidence).toBe("2 of 4 sessions logged this week — pace expects ≥ 3 by Sun.");
  });

  test("silent on the day the client was created", () => {
    expect(cardioBehindSignal(owner, sessions, [], THU, new Date(2026, 9, 29, 9).toISOString())).toBeNull();
  });

  test("pace counts only the days since the client was created", () => {
    const createdWed = new Date(2026, 9, 28, 9).toISOString();
    // Wed..Sat = 4 days: 0.6 × 150 × 4/7 = 51.4 → 45 is behind, 52 is not.
    const minutes = { unit: "minutes" as const, value: 150 };
    const behind = cardioBehindSignal(owner, minutes, [cardioLog("2026-10-29", 45)], SAT, createdWed);
    expect(behind!.evidence).toBe("45 of 150 min logged this week — pace expects ≥ 52 by Sat.");
    expect(cardioBehindSignal(owner, minutes, [cardioLog("2026-10-29", 52)], SAT, createdWed)).toBeNull();
    // A client created in an earlier week gets the whole week.
    expect(cardioBehindSignal(owner, minutes, [cardioLog("2026-10-29", 52)], SAT, "2026-09-01T00:00:00.000Z")).toBeDefined();
  });

  test("works without a program (programId null)", () => {
    const s = cardioBehindSignal({ programId: null, clientId: "cl-1" }, sessions, [], SUN);
    expect(s?.programId).toBeNull();
    expect(s?.id).toBe("cardio-behind:cl-1");
  });
});

// ---------------------------------------------------------------------------
// computeSignals — adherence counts exercise logs only
// ---------------------------------------------------------------------------

const liftProgram = (activatedAt: string): SignalProgram => ({
  id: "pg-1",
  clientId: "cl-1",
  name: "Block",
  status: "active",
  // Eight written weeks, so the cases below stay inside the block (its length is its
  // written weeks). Weeks 2–8 carry no exercise session doc: adherence falls back to the
  // client's sessionsPerWeek there, as it did when they weren't written.
  weeks: [1, 2, 3, 4, 5, 6, 7, 8].map((week) => ({
    week,
    sessions:
      week === 1
        ? [
            {
              id: "s1",
              name: "Session A",
              seq: 1,
              order: 0,
              kind: "exercises" as const,
              exercises: [],
            },
          ]
        : [],
  })),
  activatedAt,
  createdAt: activatedAt,
});

describe("start date (startsOn)", () => {
  const due = (now: number, program: SignalProgram, logs: SignalLog[] = []) =>
    computeSignals(program, logs, () => "Squat", 3, now).find((s) => s.kind === "adherence");

  test("adherence counts from activation when Week 1 was set to start earlier", () => {
    const now = new Date(2026, 9, 29, 12).getTime();
    // Week 1 moved back to Oct 1, activated Oct 23: only 6 days tracked → not judged yet.
    expect(due(now, { ...liftProgram("2026-10-23"), startsOn: "2026-10-01" })).toBeUndefined();
    // Activated Oct 16 (13 days tracked), no logs: 0 of ~6 — the weeks before Oct 16 are never missed.
    const a = due(now, { ...liftProgram("2026-10-16"), startsOn: "2026-10-01" });
    expect(a?.evidence).toContain("0 of ~6");
    expect(a?.evidence).toContain("over 13 days");
  });

  test("no program signals before Week 1 starts", () => {
    const now = new Date(2026, 9, 29, 12).getTime();
    const program: SignalProgram = {
      ...liftProgram("2026-09-01"),
      startsOn: "2026-11-02",
      weeks: liftProgram("2026-09-01").weeks.slice(0, 1),
      phasing: { plannedWeeks: 1, phase: "base" },
    };
    expect(computeSignals(program, [], () => "Squat", 3, now)).toEqual([]);
    // Once it starts, the block's signals come back (1-week block → block-ending).
    expect(computeSignals(program, [], () => "Squat", 3, new Date(2026, 10, 3, 12).getTime()).length).toBeGreaterThan(0);
  });
});

describe("adherence counts exercise logs only", () => {
  test("cardio logs never inflate the session count", () => {
    const now = new Date(2026, 9, 29, 12).getTime();
    const program = liftProgram("2026-10-16"); // 13 days → week 2
    const exerciseLogs: SignalLog[] = [
      { programId: "pg-1", date: "2026-10-20", sets: [{ exerciseId: "ex-squat", type: "working", reps: 5 }] },
      { programId: "pg-1", date: "2026-10-22", sets: [{ exerciseId: "ex-squat", type: "working", reps: 5 }] },
    ];
    const cardio: SignalLog[] = [
      cardioLog("2026-10-21", 30),
      cardioLog("2026-10-23", 40),
      cardioLog("2026-10-24", 35),
      cardioLog("2026-10-26", 45),
    ];

    const withCardio = computeSignals(program, [...exerciseLogs, ...cardio], () => "Squat", 3, now);
    // 2 exercise logs of 6 expected (3/wk × 2 wks) → 0.33 < 0.6 → fires
    const adherence = withCardio.find((s) => s.kind === "adherence");
    expect(adherence).toBeDefined();
    expect(adherence!.evidence).toContain("2 of ~6");

    // if cardio counted (6/6) it would NOT fire — proving the filter
    const onlyExercises = computeSignals(program, exerciseLogs, () => "Squat", 3, now);
    expect(onlyExercises.find((s) => s.kind === "adherence")).toBeDefined();
  });

  test("a session logged twice counts once; the same session of another week, and each freestyle log, count too", () => {
    const now = new Date(2026, 9, 16, 12).getTime(); // 14 days in: week 3
    const lift = (week: number, seq: number) => ({ id: `w${week}s${seq}`, name: `S${seq}`, seq, order: 0, kind: "exercises" as const, exercises: [] });
    const program: SignalProgram = { ...liftProgram("2026-10-02"), weeks: [1, 2, 3, 4, 5].map((week) => ({ week, sessions: [lift(week, 1), lift(week, 2), lift(week, 3)] })) };
    const done = (date: string, programSessionId: string | null): SignalLog => ({ programId: "pg-1", date, programSessionId, sets: [{ exerciseId: "ex-squat", type: "working", reps: 5 }] });
    const evidence = (logs: SignalLog[]) => computeSignals(program, logs, () => "Squat", null, now).find((s) => s.kind === "adherence")?.evidence;
    // Week 1's Session 1 three times (once picked from Week 2), then Week 2's own: 2 of 6, which is low
    const repeats = [done("2026-10-02", "w1s1"), done("2026-10-03", "w1s1"), done("2026-10-04", "w2s1"), done("2026-10-09", "w2s1")];
    expect(evidence(repeats)).toContain("2 of ~6");
    expect(evidence([...repeats, done("2026-10-10", null)])).toContain("3 of ~6");
    expect(evidence([...repeats, done("2026-10-10", null), done("2026-10-11", null)])).toBeUndefined();
  });

  test("planned count is the program week's exercise sessions, not cardio or the client's setting", () => {
    // F07: the rule waits a full week, so judge on day 7 (week 2, same 4 + cardio doc).
    const now = new Date(2026, 9, 23, 12).getTime();
    const lift = (n: number) => ({ id: `s${n}`, name: `S${n}`, seq: n, order: 0, kind: "exercises" as const, exercises: [] });
    const sessions = [
      lift(1),
      lift(2),
      lift(3),
      lift(4),
      { id: "c1", name: "Z2", seq: 1, order: 0, kind: "cardio" as const, exercises: [], cardio: { modality: "Bike", durationMin: 30 } },
    ];
    const program: SignalProgram = {
      ...liftProgram("2026-10-16"), // 7 days → week 2
      weeks: [
        { week: 1, sessions },
        { week: 2, sessions },
      ],
    };
    const logs: SignalLog[] = [
      { programId: "pg-1", date: "2026-10-20", sets: [{ exerciseId: "ex-squat", type: "working", reps: 5 }] },
    ];
    // 4 exercise sessions planned (cardio excluded), client setting 6 ignored → 1 of ~4
    const adherence = computeSignals(program, logs, () => "Squat", 6, now).find((s) => s.kind === "adherence");
    expect(adherence).toBeDefined();
    expect(adherence!.evidence).toContain("1 of ~4");
  });
});

describe("week-ending signal", () => {
  const baseProgram: SignalProgram = {
    id: "prog-1",
    clientId: "client-1",
    name: "Hypertrophy Block",
    status: "active",
    createdAt: "2026-10-01T00:00:00.000Z",
    weeks: [],
    phasing: {
      plannedWeeks: 4,
      phase: "accumulation",
      weeks: [
        { week: 1, directive: "base" },
        { week: 2, directive: "+volume", target: { metric: "overall_volume", deltaPercent: 5 } },
        { week: 3, directive: "+intensity", target: { metric: "intensity", deltaPercent: 2.5 } },
        { week: 4, directive: "deload" },
      ],
    },
  };

  test("week-ending fires in the last two days of a non-final week", () => {
    // 12 days ago: week 2 (days 7..13), day-into-week = 5 (12 % 7 = 5 >= 5)
    const now = new Date("2026-10-20T00:00:00.000Z").getTime();
    const activatedAt = new Date(now - 12 * 86400_000).toISOString();
    const program: SignalProgram = {
      ...baseProgram,
      activatedAt,
    };

    const signals = computeSignals(program, [], () => "Bench Press", null, now);
    const weekEnding = signals.filter((s) => s.kind === "week-ending");
    expect(weekEnding).toHaveLength(1);

    const sig = weekEnding[0];
    expect(sig.id).toBe(`week-ending:${program.id}:w3`);
    expect(sig.severity).toBe("info");
    expect(sig.targetWeek).toBe(3);
    expect(sig.evidence).toContain("directive +intensity");
    expect(sig.evidence).toContain("target +2.5% intensity");
  });

  test("week-ending is silent early in the week, in the final week, and without phasing", () => {
    const now = new Date("2026-10-20T00:00:00.000Z").getTime();

    // Early in week 2: 9 days ago -> day-into-week = 2 (< 5)
    const earlyProgram: SignalProgram = {
      ...baseProgram,
      activatedAt: new Date(now - 9 * 86400_000).toISOString(),
    };
    expect(
      computeSignals(earlyProgram, [], () => "Bench", null, now).filter((s) => s.kind === "week-ending")
    ).toHaveLength(0);

    // Final week (week 4 of 4): 26 days ago -> week 4 >= plannedWeeks (block-ending territory)
    const finalWeekProgram: SignalProgram = {
      ...baseProgram,
      activatedAt: new Date(now - 26 * 86400_000).toISOString(),
    };
    expect(
      computeSignals(finalWeekProgram, [], () => "Bench", null, now).filter((s) => s.kind === "week-ending")
    ).toHaveLength(0);

    // Without phasing
    const noPhasingProgram: SignalProgram = {
      ...baseProgram,
      phasing: null,
      activatedAt: new Date(now - 12 * 86400_000).toISOString(),
    };
    expect(
      computeSignals(noPhasingProgram, [], () => "Bench", null, now).filter((s) => s.kind === "week-ending")
    ).toHaveLength(0);

    // Inactive program returns []
    const inactiveProgram: SignalProgram = {
      ...baseProgram,
      status: "draft",
      activatedAt: new Date(now - 12 * 86400_000).toISOString(),
    };
    expect(computeSignals(inactiveProgram, [], () => "Bench", null, now)).toHaveLength(0);
  });

  /** baseProgram with its deload moved to `week` (the rest stays as planned). */
  const deloadAt = (week: number): SignalProgram["phasing"] => ({
    ...baseProgram.phasing!,
    weeks: baseProgram.phasing!.weeks!.map((w) => ({ week: w.week, directive: w.week === week ? "deload" : "base" })),
  });

  test("mid-block deload-week describes the shared deload rule and offers no next-block brief (F12, B-03)", () => {
    const now = new Date("2026-10-20T00:00:00.000Z").getTime();
    // 9 days in → week 2 of 4, the deload.
    const program: SignalProgram = { ...baseProgram, phasing: deloadAt(2), activatedAt: new Date(now - 9 * 86400_000).toISOString() };
    const sig = computeSignals(program, [], () => "Bench", null, now).find((s) => s.kind === "deload-week");
    expect(sig).toBeDefined();
    expect(sig!.evidence).toContain(DELOAD_RULES);
    expect(sig!.evidence).not.toContain("60%");
    expect(sig!.prefillNote).toBeUndefined();
  });

  test("deload-week uses the client's own rule text when given", () => {
    const now = new Date("2026-10-20T00:00:00.000Z").getTime();
    const program: SignalProgram = { ...baseProgram, phasing: deloadAt(2), activatedAt: new Date(now - 9 * 86400_000).toISOString() };
    const sig = computeSignals(program, [], () => "Bench", null, now, "all sets kept, loads −20 % from week 1, no RPE cap, AMRAP sets kept").find((s) => s.kind === "deload-week");
    expect(sig!.evidence).toContain("loads −20 % from week 1");
    expect(sig!.evidence).not.toContain(DELOAD_RULES);
  });

  test("a deload in the block's last week says the block ends and briefs the next block (B-03)", () => {
    const now = new Date("2026-10-20T00:00:00.000Z").getTime();
    // 23 days in → week 4 of 4, the deload.
    const program: SignalProgram = { ...baseProgram, activatedAt: new Date(now - 23 * 86400_000).toISOString() };
    const signals = computeSignals(program, [], () => "Bench", null, now);
    expect(signals.find((s) => s.kind === "deload-week")).toBeUndefined();
    const sig = signals.find((s) => s.kind === "block-ending");
    expect(sig).toBeDefined();
    expect(sig!.title).toMatch(/ends this week/);
    expect(sig!.evidence).toContain("deload");
    expect(sig!.evidence).toContain(DELOAD_RULES);
    // The brief is for the next block: no deload instructions for it.
    expect(sig!.prefillNote).toContain("Draft the");
    expect(sig!.prefillNote).not.toContain(DELOAD_RULES);
    expect(sig!.prefillNote).not.toMatch(/RPE|deload the week/i);
    expect(sig!.templateHint).toBe("tpl-block-structure");
  });

  test("a deload in the second-to-last week still warns the block ends after next week (B-03)", () => {
    const now = new Date("2026-10-20T00:00:00.000Z").getTime();
    // 16 days in → week 3 of 4, the deload.
    const program: SignalProgram = { ...baseProgram, phasing: deloadAt(3), activatedAt: new Date(now - 16 * 86400_000).toISOString() };
    const signals = computeSignals(program, [], () => "Bench", null, now);
    expect(signals.find((s) => s.kind === "deload-week")?.prefillNote).toBeUndefined();
    const ending = signals.find((s) => s.kind === "block-ending");
    expect(ending?.title).toMatch(/ends after next week/);
    expect(ending?.prefillNote).not.toContain(DELOAD_RULES);
  });
});

describe("rpe creep and stall see every set (F02, F15)", () => {
  const program: SignalProgram = {
    id: "pg-1",
    clientId: "cl-1",
    name: "Block",
    status: "active",
    weeks: [
      {
        week: 1,
        sessions: [
          {
            id: "s1", name: "S1", seq: 1, order: 0, kind: "exercises",
            exercises: [
              { id: "pe-pl", exerciseId: "ex-plank", prescribedSets: [{ setNumber: 1, type: "working", reps: 0, amrap: false, durationSeconds: 45 }] },
            ],
          },
        ],
      },
    ] as unknown as SignalProgram["weeks"],
    createdAt: "2026-10-01T00:00:00.000Z",
    activatedAt: "2026-10-01T00:00:00.000Z",
  };
  const L = (date: string, sets: SignalLog["sets"]): SignalLog => ({ programId: "pg-1", date, sets });
  const name = (id: string) => id;
  const now = Date.parse("2026-11-05T12:00:00Z");

  test("back-off RPE climbing at the same load raises rpe creep", () => {
    const logs = [
      L("2026-10-05", [{ exerciseId: "ex-squat", type: "backoff", weightKg: 137.5, reps: 4, rpe: 7.5 }]),
      L("2026-11-02", [
        { exerciseId: "ex-squat", type: "backoff", weightKg: 137.5, reps: 4, rpe: 9.5 },
        { exerciseId: "ex-squat", type: "backoff", weightKg: 137.5, reps: 4, rpe: 10 },
      ]),
    ];
    expect(computeSignals(program, logs, name, null, now).map((s) => s.kind)).toContain("rpe-creep");
  });

  test("a timed hold never reads as a stalled lift", () => {
    const hold = (date: string, kg: number) => L(date, [{ exerciseId: "ex-plank", type: "working", weightKg: kg, reps: 10 }]);
    const logs = [hold("2026-10-05", 20), hold("2026-10-12", 15), hold("2026-10-19", 15), hold("2026-10-26", 15), hold("2026-11-02", 15)];
    expect(computeSignals(program, logs, name, null, now).map((s) => s.kind)).not.toContain("stall");
  });

  test("nor when the hold was swapped for another exercise", () => {
    const hold = (date: string, kg: number) => L(date, [{ exerciseId: "ex-suitcase", programExerciseId: "pe-pl", type: "working", weightKg: kg, reps: 10 }]);
    const logs = [hold("2026-10-05", 20), hold("2026-10-12", 15), hold("2026-10-19", 15), hold("2026-10-26", 15), hold("2026-11-02", 15)];
    expect(computeSignals(program, logs, name, null, now).map((s) => s.kind)).not.toContain("stall");
  });
});

describe("+intensity off-plan reads main lifts, not the overall max (F27)", () => {
  const ex = (exerciseId: string, role?: string) => ({
    id: `pe-${exerciseId}`, exerciseId, role, order: 0,
    prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }],
  });
  const make = (roles: boolean): SignalProgram => ({
    id: "pg-i",
    clientId: "cl-1",
    name: "PL",
    status: "active",
    // As many written weeks as the plan's 4 rows.
    weeks: [1, 2, 3, 4].map((week) => ({
      week,
      sessions: [
        {
          id: `s${week}`, name: "S1", seq: 1, order: 0, kind: "exercises",
          exercises: [ex("ex-sq", roles ? "primary" : undefined), ex("ex-dl", roles ? "power" : undefined), ex("ex-curl", roles ? "accessory" : undefined)],
        },
      ],
    })) as unknown as SignalProgram["weeks"],
    createdAt: "2026-10-01T00:00:00.000Z",
    activatedAt: "2026-10-01T00:00:00.000Z",
    phasing: { plannedWeeks: 4, phase: "accumulation", weeks: [{ week: 1, directive: "base" }, { week: 2, directive: "+intensity" }] },
  });
  const L = (date: string, sets: SignalLog["sets"]): SignalLog => ({ programId: "pg-i", date, sets });
  const set = (exerciseId: string, weightKg: number, reps: number) => ({ exerciseId, type: "working" as const, weightKg, reps });
  const now = Date.parse("2026-10-10T12:00:00Z");
  const offPlan = (p: SignalProgram, logs: SignalLog[]) =>
    computeSignals(p, logs, (id) => id.replace("ex-", ""), null, now).find((s) => s.id.startsWith("offplan-int"));

  test("squat up while the heavier deadlift dips → silent", () => {
    const logs = [
      L("2026-10-02", [set("ex-dl", 192.5, 2), set("ex-sq", 140, 5)]),
      L("2026-10-09", [set("ex-dl", 190, 2), set("ex-sq", 145, 5)]),
    ];
    expect(offPlan(make(true), logs)).toBeUndefined();
  });

  test("main lifts flat → fires even when an accessory improved, and names the lifts", () => {
    const logs = [
      L("2026-10-02", [set("ex-dl", 192.5, 2), set("ex-sq", 140, 5), set("ex-curl", 20, 10)]),
      L("2026-10-09", [set("ex-dl", 192.5, 2), set("ex-sq", 140, 5), set("ex-curl", 25, 10)]),
    ];
    const s = offPlan(make(true), logs);
    expect(s).toBeDefined();
    expect(s!.evidence).toContain("sq 163 → 163");
    expect(s!.evidence).toContain("dl 205 → 205");
    expect(s!.evidence).not.toContain("curl");
  });

  test("without roles any loaded lift counts", () => {
    const logs = [
      L("2026-10-02", [set("ex-dl", 192.5, 2), set("ex-curl", 20, 10)]),
      L("2026-10-09", [set("ex-dl", 192.5, 2), set("ex-curl", 25, 10)]),
    ];
    expect(offPlan(make(false), logs)).toBeUndefined();
  });
});

describe("adherence counts only sessions due so far (F07)", () => {
  const lift = (n: number) => ({ id: `s${n}`, name: `S${n}`, seq: n, order: 0, kind: "exercises" as const, exercises: [] });
  const program = (activatedAt: string): SignalProgram => ({
    ...liftProgram(activatedAt),
    weeks: [1, 2, 3].map((week) => ({ week, sessions: [lift(1), lift(2), lift(3), lift(4)] })),
  });
  const log = (date: string): SignalLog => ({ programId: "pg-1", date, sets: [{ exerciseId: "ex-squat", type: "working", reps: 5 }] });
  const adherence = (p: SignalProgram, logs: SignalLog[], now: number) =>
    computeSignals(p, logs, () => "Squat", 4, now).find((s) => s.kind === "adherence");

  test("silent on activation day and for the first six days", () => {
    expect(adherence(program("2026-11-08T05:00:00.000Z"), [], Date.parse("2026-11-08T08:00:00Z"))).toBeUndefined();
    expect(adherence(program("2026-11-02T05:00:00.000Z"), [], Date.parse("2026-11-08T08:00:00Z"))).toBeUndefined();
  });

  test("pro-rates expected by elapsed days once a week has passed", () => {
    // 10 days × 4/week ÷ 7 = 5.7 due; 3 logged = 0.53 < 0.6 → fires
    const s = adherence(program("2026-10-29T05:00:00.000Z"), [log("2026-10-30"), log("2026-11-01"), log("2026-11-04")], Date.parse("2026-11-08T08:00:00Z"));
    expect(s).toBeDefined();
    expect(s!.evidence).toContain("3 of ~6");
    // 4 logged = 0.7 → silent (old rule expected 4 × 2 weeks = 8 → 0.5 → fired)
    expect(adherence(program("2026-10-29T05:00:00.000Z"), [log("2026-10-30"), log("2026-11-01"), log("2026-11-04"), log("2026-11-06")], Date.parse("2026-11-08T08:00:00Z"))).toBeUndefined();
  });

  test("backfilled logs before activation move the start, and count", () => {
    // Activated today, but 5 sessions logged over the last 2 weeks: due = 4 × 14/7 = 8 → 5/8 = 0.63 → silent.
    const logs = ["2026-10-25", "2026-10-28", "2026-11-01", "2026-11-04", "2026-11-06"].map(log);
    expect(adherence(program("2026-11-08T05:00:00.000Z"), logs, Date.parse("2026-11-08T08:00:00Z"))).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// RPE creep and stall: identity (F16) and science (F17)
// ---------------------------------------------------------------------------

/** 5-week program; `loads[w-1]` is the squat's prescribed load in week w (null = none). */
const squatProgram = (loads: (number | null)[]): SignalProgram => ({
  id: "pg-s",
  clientId: "cl-1",
  name: "Squat block",
  status: "active",
  weeks: loads.map((load, i) => ({
    week: i + 1,
    sessions: [
      {
        id: `s${i}`, name: "S1", seq: 1, order: 0, kind: "exercises",
        exercises: [
          {
            id: `pe${i}`, exerciseId: "ex-squat", order: 0, role: "primary",
            prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false, ...(load != null ? { targetWeightKg: load } : {}) }],
          },
        ],
      },
    ],
  })) as unknown as SignalProgram["weeks"],
  createdAt: "2026-10-01T00:00:00.000Z",
  activatedAt: "2026-10-01T00:00:00.000Z",
});
const SL = (date: string, sets: [number, number, number?][]): SignalLog => ({
  programId: "pg-s",
  date,
  sets: sets.map(([weightKg, reps, rpe]) => ({ exerciseId: "ex-squat", type: "working" as const, weightKg, reps, rpe: rpe ?? null })),
});
const kinds = (p: SignalProgram, logs: SignalLog[], now: number) =>
  computeSignals(p, logs, () => "Squat", null, now);
const NOW_W5 = Date.parse("2026-11-01T12:00:00Z"); // week 5 of a block anchored Oct 1

describe("signal ids are scoped to program and exercise (F16)", () => {
  test("rpe-creep and stall ids carry programId and exerciseId", () => {
    const creep = [SL("2026-10-02", [[140, 5, 7]]), SL("2026-10-23", [[140, 5, 9], [140, 5, 9]])];
    const c = kinds(squatProgram([null, null, null, null, null]), creep, NOW_W5).find((s) => s.kind === "rpe-creep");
    expect(c?.id).toBe("rpe-creep:pg-s:ex-squat");

    const flat = ["2026-10-02", "2026-10-09", "2026-10-16", "2026-10-23", "2026-10-30"].map((d) => SL(d, [[140, 5]]));
    const s = kinds(squatProgram([null, null, null, null, null]), flat, NOW_W5).find((x) => x.kind === "stall");
    expect(s?.id).toBe("stall:pg-s:ex-squat");
  });
});

describe("rpe creep compares matched load and reps by block week (F17)", () => {
  const p = squatProgram([null, null, null, null, null]);
  const creep = (logs: SignalLog[]) => kinds(p, logs, NOW_W5).find((s) => s.kind === "rpe-creep");

  test("double progression (+1 rep at the same load) is not fatigue", () => {
    expect(creep([SL("2026-10-02", [[140, 5, 7], [140, 5, 7]]), SL("2026-10-23", [[140, 6, 8.5], [140, 6, 9]])])).toBeUndefined();
  });

  test("same load and reps rating harder fires, with weeks in the evidence", () => {
    const s = creep([SL("2026-10-02", [[140, 5, 7]]), SL("2026-10-23", [[140, 5, 8.5], [140, 5, 9]])]);
    expect(s).toBeDefined();
    expect(s!.evidence).toBe("140 kg × 5 rates +1.8 RPE in week 4 vs week 1 at the same load and reps.");
  });

  test("buckets by block week, not by day", () => {
    // Week 1 has a light day (RPE 6) and a normal day (8.5, 8.5): week avg 7.7.
    // Week 4 at 9 → +1.3, below the 1.5 bar. Day-bucketing would read 6 → 9 = +3.
    const logs = [
      SL("2026-10-02", [[140, 5, 6]]),
      SL("2026-10-04", [[140, 5, 8.5], [140, 5, 8.5]]),
      SL("2026-10-23", [[140, 5, 9], [140, 5, 9]]),
    ];
    expect(creep(logs)).toBeUndefined();
  });
});

describe("stall buckets by block week and respects planned-flat loads (F17)", () => {
  const stall = (p: SignalProgram, logs: SignalLog[], now = NOW_W5) => kinds(p, logs, now).find((s) => s.kind === "stall");
  const weekly = (loads: number[]) =>
    ["2026-10-02", "2026-10-09", "2026-10-16", "2026-10-23", "2026-10-30"].slice(0, loads.length).map((d, i) => SL(d, [[loads[i], 5]]));

  test("several sessions inside two weeks are not four weeks of data", () => {
    const logs = ["2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05", "2026-10-09"].map((d, i) => SL(d, [[i === 0 ? 145 : 140, 5]]));
    expect(stall(squatProgram([null, null, null, null, null]), logs, Date.parse("2026-10-10T12:00:00Z"))).toBeUndefined();
  });

  test("planned flat loads are the plan, not a stall", () => {
    expect(stall(squatProgram([140, 140, 140, 140, 140]), weekly([140, 140, 140, 140, 140]))).toBeUndefined();
  });

  test("fires when the plan progressed and the athlete did not", () => {
    const s = stall(squatProgram([140, 142.5, 145, 147.5, 150]), weekly([140, 140, 140, 140, 140]));
    expect(s).toBeDefined();
    expect(s!.evidence).toBe("Best estimated 1RM has not moved in the last 2 weeks (peak 163 kg in week 1).");
  });

  test("fires when the plan carries no load target", () => {
    expect(stall(squatProgram([null, null, null, null, null]), weekly([140, 140, 140, 140, 140]))).toBeDefined();
  });

  /** Same block, but the squat is prescribed as %1RM instead of kg. */
  const pctProgram = (pcts: number[]): SignalProgram => {
    const p = squatProgram(pcts.map(() => null));
    p.weeks.forEach((w, i) => {
      (w.sessions[0].exercises[0].prescribedSets[0] as { percent1rm?: number }).percent1rm = pcts[i];
    });
    return p;
  };

  test("a %1RM plan held flat is the plan, not a stall", () => {
    expect(stall(pctProgram([75, 75, 75, 75, 75]), weekly([140, 140, 140, 140, 140]))).toBeUndefined();
  });

  test("fires when a %1RM plan progressed and the athlete did not", () => {
    expect(stall(pctProgram([70, 72.5, 75, 77.5, 80]), weekly([140, 140, 140, 140, 140]))).toBeDefined();
  });
});

describe("painFlagSignals", () => {
  const SQUAT = "00000000-0000-4000-8000-0000000000aa";
  const ROW = "00000000-0000-4000-8000-0000000000bb";
  const nameOf = (id: string) => (id === SQUAT ? "Hack Squat" : "Cable Row");
  const flagLog = (date: string, flags: SignalLog["flags"]) => ({ date, flags });
  const pain = (exerciseId: string, note?: string) => ({ programExerciseId: null, exerciseId, kind: "pain" as const, note });

  test("cardio pain (reported, or skipped for pain) raises the signal per modality", () => {
    const logs = [
      { date: "2026-10-26", flags: null, cardio: { modality: "Running", durationSec: 1800, rpe: 5, pain: { reported: true, note: "shin" } } },
      { date: "2026-10-28", flags: null, cardio: { modality: "Running", skipped: { reason: "pain" as const } } },
      { date: "2026-10-28", flags: null, cardio: { modality: "Cycling", skipped: { reason: "time" as const } } },
    ];
    const signals = painFlagSignals(owner, logs, nameOf, THU);
    expect(signals).toHaveLength(1);
    expect(signals[0].kind).toBe("pain-flag");
    expect(signals[0].title).toBe("Pain flagged — Running ×2");
    expect(signals[0].evidence).toContain("(skipped)");
    expect(signals[0].evidence).toContain("“shin”");
    expect(signals[0].id).toBe("pain-flag:cl-1:cardio:Running:2026-10-28");
  });

  test("a session skipped whole for pain raises one signal, not one per exercise", () => {
    const skip = (exerciseId: string, reason: "pain" | "time", note?: string) => ({ programExerciseId: null, exerciseId, kind: "skipped" as const, reason, note });
    const whole = { date: "2026-10-28", kind: "exercises", sets: [], programSessionId: "s1", flags: [skip(SQUAT, "pain", "knee"), skip(ROW, "pain")] };
    const signals = painFlagSignals(owner, [whole], nameOf, THU);
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ kind: "pain-flag", title: "Pain flagged — whole session skipped", id: "pain-flag:cl-1:session:s1:2026-10-28" });
    expect(signals[0].evidence).toContain("Hack Squat “knee”, Cable Row");
    // one painful exercise among other reasons still names that exercise
    expect(painFlagSignals(owner, [{ ...whole, flags: [skip(SQUAT, "pain"), skip(ROW, "time")] }], nameOf, THU)[0].title).toBe("Pain flagged — Hack Squat");
  });

  test("one signal per exercise, citing dates and notes, newest first", () => {
    const logs = [
      flagLog("2026-10-20", [pain(SQUAT, "knee twinge")]),
      flagLog("2026-10-27", [pain(SQUAT)]),
      flagLog("2026-10-27", [pain(ROW, "elbow")]),
    ];
    const signals = painFlagSignals(owner, logs, nameOf, THU);
    expect(signals).toHaveLength(2);
    const squat = signals.find((s) => s.id.includes(SQUAT))!;
    expect(squat.id).toBe(`pain-flag:cl-1:${SQUAT}:2026-10-27`);
    expect(squat.kind).toBe("pain-flag");
    expect(squat.severity).toBe("attention");
    expect(squat.title).toBe("Pain flagged — Hack Squat ×2");
    expect(squat.evidence).toBe("Hack Squat: pain in the last 14 days — Oct 27; Oct 20 “knee twinge”. Check in before loading it again.");
    expect(squat.programId).toBe("pg-1");
    expect(squat.clientId).toBe("cl-1");
    expect(squat.altHref).toBe("/clients/cl-1");
  });

  test("a skip for pain counts; technique and other skips don't", () => {
    const logs = [
      flagLog("2026-10-27", [
        { programExerciseId: null, exerciseId: SQUAT, kind: "skipped", reason: "pain" },
        { programExerciseId: null, exerciseId: ROW, kind: "skipped", reason: "time" },
        { programExerciseId: null, exerciseId: ROW, kind: "technique", note: "hips rise" },
      ]),
    ];
    const signals = painFlagSignals(owner, logs, nameOf, THU);
    expect(signals.map((s) => s.title)).toEqual(["Pain flagged — Hack Squat"]);
    expect(signals[0].evidence).toContain("Oct 27 (skipped)");
  });

  test("flags older than 14 days and logs without flags are silent", () => {
    // THU = 2026-10-29 → window is Oct 16 … Oct 29.
    expect(painFlagSignals(owner, [flagLog("2026-10-15", [pain(SQUAT)])], nameOf, THU)).toEqual([]);
    expect(painFlagSignals(owner, [flagLog("2026-10-16", [pain(SQUAT)])], nameOf, THU)).toHaveLength(1);
    expect(painFlagSignals(owner, [flagLog("2026-10-28", null), { date: "2026-10-28" }], nameOf, THU)).toEqual([]);
  });
});

describe("as-planned sets are not evidence (portal one-tap saves)", () => {
  const planned = (log: SignalLog): SignalLog => ({ ...log, sets: log.sets.map((s) => ({ ...s, asPlanned: true })) });

  test("a stall needs sets the client confirmed, not the prefill", () => {
    const p = squatProgram([140, 142.5, 145, 147.5, 150]);
    const weekly = ["2026-10-02", "2026-10-09", "2026-10-16", "2026-10-23", "2026-10-30"].map((d) => SL(d, [[140, 5]]));
    expect(kinds(p, weekly, NOW_W5).some((s) => s.kind === "stall")).toBe(true);
    expect(kinds(p, weekly.map(planned), NOW_W5).some((s) => s.kind === "stall")).toBe(false);
  });

  test("rpe creep ignores RPE on as-planned sets", () => {
    const p = squatProgram([null, null, null, null, null]);
    const logs = [SL("2026-10-02", [[140, 5, 7]]), planned(SL("2026-10-23", [[140, 5, 9], [140, 5, 9]]))];
    expect(kinds(p, logs, NOW_W5).some((s) => s.kind === "rpe-creep")).toBe(false);
  });

  test("block pulse average RPE skips as-planned sets", () => {
    const p = { ...squatProgram([null, null, null, null, null]), phasing: { phase: "Hypertrophy", plannedWeeks: 5, weeks: [] } } as unknown as SignalProgram;
    const logs = [{ ...SL("2026-10-02", [[140, 5, 7]]), sets: [...SL("2026-10-02", [[140, 5, 7]]).sets, ...planned(SL("2026-10-02", [[140, 5, 10]])).sets] }];
    const w1 = blockPulse(p, logs, NOW_W5).find((w) => w.week === 1);
    expect(w1?.avgRpe).toBe(7);
    expect(w1?.sets).toBe(2);
  });
});

describe("low readiness (client-reported sleep, soreness, energy)", () => {
  const NOW = Date.parse("2026-11-16T12:00:00Z");
  const owner = { programId: "pg-1", clientId: "cl-1" };
  const log = (date: string, r: { energy?: number; sleep?: number; soreness?: number }): SignalLog => ({
    programId: "pg-1",
    date,
    sets: [],
    perceivedEnergy: r.energy ?? null,
    readiness: { ...(r.sleep != null ? { sleep: r.sleep } : {}), ...(r.soreness != null ? { soreness: r.soreness } : {}) },
  });

  test("slept badly and very sore: fires, citing the values", () => {
    const [s] = lowReadinessSignals(owner, [log("2026-11-15", { sleep: 2, soreness: 4 })], NOW);
    expect(s).toMatchObject({ id: "low-readiness:cl-1:2026-11-15", kind: "low-readiness", severity: "attention", clientId: "cl-1" });
    expect(s.evidence).toContain("sleep 2/5");
    expect(s.evidence).toContain("soreness 4/5");
  });

  test("low energy in two sessions running fires; one low day does not", () => {
    expect(lowReadinessSignals(owner, [log("2026-11-15", { energy: 3 })], NOW)).toEqual([]);
    expect(lowReadinessSignals(owner, [log("2026-11-12", { energy: 3 }), log("2026-11-15", { energy: 7 })], NOW)).toEqual([]);
    const [s] = lowReadinessSignals(owner, [log("2026-11-12", { energy: 3 }), log("2026-11-15", { energy: 2 })], NOW);
    expect(s.id).toBe("low-readiness:cl-1:2026-11-15");
    expect(s.evidence).toContain("energy 3/10");
    expect(s.evidence).toContain("energy 2/10");
  });

  test("tired but not sore, an old log, or nothing rated: nothing", () => {
    expect(lowReadinessSignals(owner, [log("2026-11-15", { sleep: 2, soreness: 3 })], NOW)).toEqual([]);
    expect(lowReadinessSignals(owner, [log("2026-11-01", { sleep: 1, soreness: 5 })], NOW)).toEqual([]);
    expect(lowReadinessSignals(owner, [{ programId: "pg-1", date: "2026-11-15", sets: [] }], NOW)).toEqual([]);
  });
});

describe("client notes reach the coach", () => {
  const NOW = Date.parse("2026-11-16T12:00:00Z");
  const owner = { programId: "pg-1", clientId: "cl-1" };
  const note = (date: string, notes: string | null, loggedBy: "client" | "trainer" = "client"): SignalLog => ({ programId: "pg-1", date, sets: [], notes, loggedBy });

  test("a note on a client's own log raises one signal quoting it, newest first", () => {
    const [s] = clientNoteSignals(owner, [note("2026-11-12", "felt strong"), note("2026-11-15", "  knee hurt on squats  ")], NOW);
    expect(s).toMatchObject({ id: "client-note:cl-1:2026-11-15", kind: "client-note", severity: "info" });
    expect(s.evidence.indexOf("knee hurt on squats")).toBeLessThan(s.evidence.indexOf("felt strong"));
  });

  test("the trainer's own notes, blank notes and old notes don't", () => {
    expect(clientNoteSignals(owner, [note("2026-11-15", "coach note", "trainer"), note("2026-11-15", "  "), note("2026-10-20", "old")], NOW)).toEqual([]);
  });
});

describe("bySeverity", () => {
  test("sorts urgent > attention > info and keeps order within a severity", () => {
    const sig = (id: string, severity: "urgent" | "attention" | "info") => ({ id, severity });
    const sorted = [sig("i1", "info"), sig("a1", "attention"), sig("i2", "info"), sig("u1", "urgent"), sig("a2", "attention")].sort(bySeverity);
    expect(sorted.map((s) => s.id)).toEqual(["u1", "a1", "a2", "i1", "i2"]);
  });
});

describe("client logs reach the coach", () => {
  const NOW = Date.parse("2026-11-16T12:00:00Z");
  const owner = { programId: "pg-1", clientId: "cl-1" };
  const log = (date: string, extra: Partial<SignalLog> = {}): SignalLog => ({ programId: "pg-1", date, sets: [], loggedBy: "client", ...extra });

  test("one signal per client, newest first, naming each session and quoting its note", () => {
    const [s, ...rest] = clientLogSignals(
      owner,
      [log("2026-11-12", { id: "l1", sessionName: "Upper A" }), log("2026-11-15", { id: "l2", sessionName: "Lower", notes: "  knee   ok " })],
      NOW
    );
    expect(rest).toEqual([]);
    expect(s).toMatchObject({ id: "client-log:cl-1:l2", kind: "client-log", severity: "info", title: "Logged 2 sessions", clientId: "cl-1" });
    expect(s.evidence).toBe("Lower · Nov 15 “knee ok”; Upper A · Nov 12");
  });

  test("a single log names the session; cardio falls back to its modality; no id → the date", () => {
    const [s] = clientLogSignals(owner, [log("2026-11-14", { kind: "cardio", cardio: { modality: "Running" } as SignalLog["cardio"] })], NOW);
    expect(s).toMatchObject({ id: "client-log:cl-1:2026-11-14", title: "Logged Running", evidence: "Running · Nov 14" });
  });

  test("a newer log changes the id, so it comes back after Seen", () => {
    const before = clientLogSignals(owner, [log("2026-11-12", { id: "l1" })], NOW)[0].id;
    const after = clientLogSignals(owner, [log("2026-11-12", { id: "l1" }), log("2026-11-16", { id: "l3" })], NOW)[0].id;
    expect(after).not.toBe(before);
  });

  test("only the last 7 days, and never the coach's own logs", () => {
    expect(clientLogSignals(owner, [log("2026-11-09"), log("2026-11-15", { loggedBy: "trainer" }), log("2026-11-17")], NOW)).toEqual([]);
    expect(clientLogSignals(owner, [log("2026-11-10")], NOW)).toHaveLength(1);
  });

  test("it is feed-only", () => {
    expect(FEED_ONLY_KINDS.has("client-log")).toBe(true);
    expect(FEED_ONLY_KINDS.has("client-note")).toBe(false);
  });
});

describe("the written weeks set the block's length (#3)", () => {
  // Plan of 8 rows, 6 weeks written; Week 1 on Mon 2 Nov 2026 → week 6 is 7–13 Dec.
  const program: SignalProgram = {
    id: "pg-len",
    clientId: "cl-1",
    name: "Base",
    status: "active",
    weeks: [1, 2, 3, 4, 5, 6].map((week) => ({ week, sessions: [] })),
    startsOn: "2026-11-02",
    createdAt: "2026-10-01T00:00:00.000Z",
    phasing: { plannedWeeks: 8, phase: "accumulation", nextPhase: "intensification" },
  };
  const ending = (now: number) => computeSignals(program, [], () => "Squat", null, now).find((s) => s.kind === "block-ending");

  test("a plan of 8 with 6 written weeks: week 6 is the last week", () => {
    const wk5 = ending(new Date(2026, 11, 2, 12).getTime());
    expect(wk5?.title).toBe("accumulation block ends after next week");
    expect(wk5?.evidence).toContain("Week 5 of 6");
    const wk6 = ending(new Date(2026, 11, 9, 12).getTime());
    expect(wk6?.severity).toBe("urgent");
    expect(wk6?.evidence).toContain("6");
    expect(wk6?.evidence).not.toContain("8");
  });
});

describe("after the last written week the block has ended (#2)", () => {
  const lift = (seq: number) => ({ id: `s${seq}`, name: `Session ${seq}`, seq, order: 0, kind: "exercises" as const, exercises: [] });
  // Two written weeks of 3 sessions, Week 1 on Mon 16 Nov 2026 → last day Sun 29 Nov.
  const program: SignalProgram = {
    id: "pg-end",
    clientId: "cl-1",
    name: "Strength Base A",
    status: "active",
    weeks: [1, 2].map((week) => ({ week, sessions: [lift(1), lift(2), lift(3)] })),
    startsOn: "2026-11-16",
    activatedAt: "2026-11-16T08:00:00.000Z",
    createdAt: "2026-11-10T00:00:00.000Z",
  };
  const logs: SignalLog[] = ["2026-11-16", "2026-11-18", "2026-11-20", "2026-11-23", "2026-11-25", "2026-11-27"].map((date) => ({
    programId: "pg-end",
    date,
    sets: [{ exerciseId: "ex-squat", type: "working", weightKg: 100, reps: 5 }],
  }));
  const at = (m: number, d: number) => new Date(2026, m - 1, d, 12).getTime();

  test("a program without a block plan raises Block ended after its last week", () => {
    const signals = computeSignals(program, logs, () => "Squat", 3, at(11, 30));
    const ended = signals.filter((s) => s.kind === "block-ending");
    expect(ended).toHaveLength(1);
    expect(ended[0].id).toBe("block-ended:pg-end");
    expect(ended[0].severity).toBe("urgent");
    expect(ended[0].title).toBe("Block ended Nov 29 — plan the next block");
    expect(ended[0].evidence).toBe("“Strength Base A” ran its 2 weeks. Nothing is planned after Nov 29.");
    expect(ended[0].prefillNote).toContain("The block (2 weeks) is complete");
    // Still inside the last week: nothing yet.
    expect(computeSignals(program, logs, () => "Squat", 3, at(11, 29)).find((s) => s.kind === "block-ending")).toBeUndefined();
  });

  test("no adherence signal after the block has ended", () => {
    // Three weeks after the last day: 6 of ~15 due if the weeks kept counting.
    const signals = computeSignals(program, logs, () => "Squat", 3, at(12, 20));
    expect(signals.find((s) => s.kind === "adherence")).toBeUndefined();
    expect(signals.map((s) => s.kind)).toEqual(["block-ending"]);
  });

  test("the last week itself still raises the existing block-ending signals", () => {
    const planned: SignalProgram = { ...program, phasing: { plannedWeeks: 2, phase: "accumulation", nextPhase: "intensification" } };
    const last = computeSignals(planned, logs, () => "Squat", 3, at(11, 25)).find((s) => s.kind === "block-ending");
    expect(last?.title).toBe("Block complete — plan intensification");
    const after = computeSignals(planned, logs, () => "Squat", 3, at(11, 30)).filter((s) => s.kind === "block-ending");
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe("block-ended:pg-end");
    expect(after[0].title).toBe("Block ended Nov 29 — plan intensification");
    expect(after[0].evidence).toContain("(accumulation) ran its 2 weeks");
    // No week rule for a week that doesn't exist.
    expect(computeSignals(planned, logs, () => "Squat", 3, at(12, 5)).filter((s) => s.kind === "week-ending" || s.kind === "deload-week")).toEqual([]);
  });
});

describe("cardio-behind counts the block week (#9)", () => {
  // Block Week 1 starts Thu 3 Dec 2026; target 3 sessions; cardio on Thu 3, Sat 5, Tue 8 Dec.
  const logs = [cardioLog("2026-12-03", 30), cardioLog("2026-12-05", 30), cardioLog("2026-12-08", 30)];
  const target = { unit: "sessions" as const, value: 3 };

  test("Thu 10 Dec is day 1 of block week 2: nothing is due yet", () => {
    // Mon–Sun would count only Tue 8 (1 of 3) and fire.
    expect(cardioBehindSignal(owner, target, logs, new Date(2026, 11, 10, 12).getTime())).not.toBeNull();
    expect(cardioBehindSignal(owner, target, logs, new Date(2026, 11, 10, 12).getTime(), null, "2026-12-10")).toBeNull();
  });

  test("day 4 of the block week with one log fires, named by today's weekday", () => {
    const s = cardioBehindSignal(owner, target, logs.slice(0, 1), new Date(2026, 11, 6, 12).getTime(), null, "2026-12-03");
    expect(s?.evidence).toBe("1 of 3 sessions logged this week — pace expects ≥ 2 by Sun.");
    // Day 3 (Sat) stays silent.
    expect(cardioBehindSignal(owner, target, logs.slice(0, 1), new Date(2026, 11, 5, 12).getTime(), null, "2026-12-03")).toBeNull();
  });
});

describe("fatigue and stall read the week the work was done in (#11)", () => {
  // Four written weeks from Mon 2 Nov 2026; three sessions a week, no load targets.
  const program: SignalProgram = {
    id: "pg-mk",
    clientId: "cl-1",
    name: "Base",
    status: "active",
    startsOn: "2026-11-02",
    createdAt: "2026-10-01T00:00:00.000Z",
    weeks: [1, 2, 3, 4].map((week) => ({
      week,
      sessions: [1, 2, 3].map((n) => ({
        id: `w${week}s${n}`, name: `S${n}`, seq: n, order: 0, kind: "exercises",
        exercises: [{ id: `pe${week}${n}`, exerciseId: "ex-squat", order: 0, role: "primary", prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] }],
      })),
    })) as unknown as SignalProgram["weeks"],
  };
  const L = (date: string, sid: string, sets: [number, number, number?][]): SignalLog => ({
    programId: "pg-mk",
    date,
    programSessionId: sid,
    sets: sets.map(([weightKg, reps, rpe]) => ({ exerciseId: "ex-squat", type: "working" as const, weightKg, reps, rpe: rpe ?? null })),
  });

  test("a Week 1 make-up done in Week 3 at a harder RPE raises the fatigue signal", () => {
    const logs = [L("2026-11-03", "w1s1", [[100, 5, 7], [100, 5, 7]]), L("2026-11-16", "w1s3", [[100, 5, 9.5], [100, 5, 9.5]])];
    const s = kinds(program, logs, new Date(2026, 10, 17, 12).getTime()).find((x) => x.kind === "rpe-creep");
    expect(s?.evidence).toBe("100 kg × 5 rates +2.5 RPE in week 3 vs week 1 at the same load and reps.");
  });

  test("a heavier Week 1 make-up after the block isn't read as an early peak (no plateau)", () => {
    const logs = [
      ...["2026-11-03", "2026-11-10", "2026-11-17", "2026-11-24"].map((d, i) => L(d, `w${i + 1}s1`, [[80, 5]])),
      L("2026-12-01", "w1s3", [[90, 5]]),
    ];
    expect(kinds(program, logs, new Date(2026, 11, 2, 12).getTime()).find((x) => x.kind === "stall")).toBeUndefined();
  });
});

describe("the off-plan volume check quotes the pulse table (#11)", () => {
  test("its numbers are the pulse rows', make-ups included where the pulse counts them", () => {
    const program: SignalProgram = {
      id: "pg-ov",
      clientId: "cl-1",
      name: "Base",
      status: "active",
      startsOn: "2026-11-02",
      createdAt: "2026-10-01T00:00:00.000Z",
      phasing: { plannedWeeks: 3, phase: "accumulation", weeks: [{ week: 1, directive: "base" }, { week: 2, directive: "+volume" }, { week: 3, directive: "base" }] },
      weeks: [1, 2, 3].map((week) => ({
        week,
        sessions: [1, 2].map((n) => ({ id: `w${week}s${n}`, name: `S${n}`, seq: n, order: 0, kind: "exercises", exercises: [] })),
      })) as unknown as SignalProgram["weeks"],
    };
    const L = (date: string, sid: string, kg: number): SignalLog => ({
      programId: "pg-ov", date, programSessionId: sid, sets: [{ exerciseId: "ex-squat", type: "working", weightKg: kg, reps: 5 }],
    });
    // W1 Session 1 on time, W1 Session 2 made up on Mon 9 Nov (W2), W2 Session 1 on Tue 10 Nov.
    const logs = [L("2026-11-03", "w1s1", 100), L("2026-11-09", "w1s2", 100), L("2026-11-10", "w2s1", 100)];
    const now = new Date(2026, 10, 12, 12).getTime();
    const rows = blockPulse(program, logs, now);
    const t = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toFixed(1)}t` : `${Math.round(kg)}kg`);
    const flat = computeSignals(program, logs, () => "Squat", null, now).find((s) => s.id === "offplan-vol:pg-ov:w2");
    expect(flat?.evidence).toContain(`logged overall volume is ${t(rows[1].overallVolume)} vs ${t(rows[0].overallVolume)} last week`);
  });
});
