import { describe, expect, test } from "bun:test";
import {
  blockAnchorDate,
  blockLength,
  blockPosition,
  trackingStartDate,
  startsOnIssue,
  startsOnWindow,
  blockPulse,
  blockWeekOfDate,
  blockWeekOfLog,
  sessionWeeks,
  chainBalanceText,
  chainSetCounts,
  chainsForExercise,
  daysIntoBlock,
  pulseCellSets,
  pulseSummary,
  weekOf,
  weekSessions,
  weekSummary,
  type ChainCatalogEntry,
  type ChainDef,
  type ProgramWeek,
  type SignalLog,
  type SignalProgram,
} from "./index";

describe("chainsForExercise", () => {
  test("maps primary and secondary groups onto chains", () => {
    const chains: ChainDef[] = [
      { id: "c-deep", name: "Deep Longitudinal", muscleGroups: ["hamstrings", "calves"] },
      { id: "c-lateral", name: "Lateral", muscleGroups: ["quads"] },
      { id: "c-posterior", name: "Posterior Spiral", muscleGroups: ["glutes"] },
    ];
    const rdl: ChainCatalogEntry = {
      id: "ex-rdl",
      primaryMuscleGroup: "hamstrings",
      secondaryMuscleGroups: ["glutes", "back"],
    };
    expect(chainsForExercise(rdl, chains)).toEqual(["c-deep", "c-posterior"]);

    const cardio: ChainCatalogEntry = {
      id: "ex-cardio",
      primaryMuscleGroup: "cardio",
      secondaryMuscleGroups: [],
    };
    expect(chainsForExercise(cardio, chains)).toEqual([]);
  });
});

describe("chainSetCounts", () => {
  test("counts working and back-off sets since the window start", () => {
    const chains: ChainDef[] = [
      { id: "c-deep", name: "Deep Longitudinal", muscleGroups: ["hamstrings"] },
      { id: "c-lateral", name: "Lateral", muscleGroups: ["quads"] },
    ];
    const catalog: ChainCatalogEntry[] = [
      { id: "ex-rdl", primaryMuscleGroup: "hamstrings", secondaryMuscleGroups: [] },
    ];
    const logs = [
      {
        date: "2026-10-20",
        sets: [
          { exerciseId: "ex-rdl", type: "working" },
          { exerciseId: "ex-rdl", type: "working" },
          { exerciseId: "ex-rdl", type: "backoff" },
        ],
      },
      {
        date: "2026-10-10",
        sets: [
          { exerciseId: "ex-rdl", type: "working" },
        ],
      },
    ];

    const counts = chainSetCounts(chains, logs, catalog, "2026-10-15");
    expect(counts["c-deep"]).toBe(3);
    expect(counts["c-lateral"]).toBe(0);
  });
});

describe("chainBalanceText", () => {
  test("lists sets touching each chain, descriptively (F20)", () => {
    const chains: ChainDef[] = [
      { id: "c-1", name: "Intrinsic", muscleGroups: ["core"] },
      { id: "c-2", name: "Deep Longitudinal", muscleGroups: ["back"] },
      { id: "c-3", name: "Lateral", muscleGroups: ["quads"] },
    ];
    const textWithZero = chainBalanceText(chains, { "c-1": 5, "c-2": 31, "c-3": 0 });
    expect(textWithZero).toBe("sets touching each chain: Intrinsic 5 · Deep Longitudinal 31 · Lateral 0 · none touching: Lateral");

    const textNoZero = chainBalanceText(chains, { "c-1": 5, "c-2": 31, "c-3": 2 });
    expect(textNoZero).toBe("sets touching each chain: Intrinsic 5 · Deep Longitudinal 31 · Lateral 2");
    for (const t of [textWithZero, textNoZero]) {
      expect(t).not.toContain("hard sets");
      expect(t).not.toContain("untrained");
    }
  });
});

describe("blockPulse & pulseSummary", () => {
  const baseProgram: SignalProgram = {
    id: "prog-1",
    clientId: "client-1",
    name: "Block 1",
    status: "active",
    weeks: [],
    createdAt: "2026-10-01T00:00:00.000Z",
    activatedAt: "2026-10-01T00:00:00.000Z",
    phasing: {
      plannedWeeks: 4,
      phase: "accumulation",
      weeks: [
        { week: 1, directive: "base" },
        { week: 2, directive: "+volume", target: { metric: "overall_volume", deltaPercent: 5 } },
        { week: 3, directive: "+volume", target: { metric: "rep_volume", deltaPercent: 5 } },
        { week: 4, directive: "+intensity", target: { metric: "intensity", deltaPercent: 2.5 } },
      ],
    },
  };

  test("blockPulse on A/B weeks compares with the last logged week of the same letter", () => {
    const ab: SignalProgram = {
      ...baseProgram,
      weeks: [1, 2, 3, 4].map((week) => ({ week, rotation: week % 2 ? ("A" as const) : ("B" as const), sessions: [] })),
    };
    const log = (date: string, exerciseId: string, weightKg: number): SignalLog => ({
      programId: "prog-1",
      date,
      sets: [{ exerciseId, type: "working", weightKg, reps: 10 }],
    });
    // W1 A squat 1000 · W2 B bench 500 · W3 A squat 1100 · W4 B bench 550.
    const logs = [log("2026-10-02", "sq", 100), log("2026-10-09", "bp", 50), log("2026-10-16", "sq", 110), log("2026-10-23", "bp", 55)];
    const pulse = blockPulse(ab, logs, Date.parse("2026-10-24T00:00:00Z"));
    expect(pulse.map((w) => w.overallVolumeDelta)).toEqual([null, null, 10, 10]);
    expect(pulse[2].e1rmDelta).toBe(10);
    expect(pulse[2].targetDelta).toBe(0); // W3 targets rep volume: same reps as W1
    // Without letters W2 compares with W1 as before.
    expect(blockPulse(baseProgram, logs, Date.parse("2026-10-24T00:00:00Z"))[1].overallVolumeDelta).toBe(-50);
  });

  test("blockPulse carries target and computes targetMet for overall_volume", () => {
    // Week 1: 1000kg
    const logsMeet: SignalLog[] = [
      {
        programId: "prog-1",
        date: "2026-10-02",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 100, reps: 10 }],
      },
      // Week 2: 1070kg (+7% actual vs +5% target -> met)
      {
        programId: "prog-1",
        date: "2026-10-09",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 107, reps: 10 }],
      },
    ];
    const pulseMeet = blockPulse(baseProgram, logsMeet);
    expect(pulseMeet[1].target).toEqual({ metric: "overall_volume", deltaPercent: 5 });
    expect(pulseMeet[1].overallVolumeDelta).toBe(7);
    expect(pulseMeet[1].targetDelta).toBe(7);
    expect(pulseMeet[1].targetMet).toBe(true);

    // Week 2 with +2% actual (1020kg vs 1000kg -> not met)
    const logsMiss: SignalLog[] = [
      {
        programId: "prog-1",
        date: "2026-10-02",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 100, reps: 10 }],
      },
      {
        programId: "prog-1",
        date: "2026-10-09",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 102, reps: 10 }],
      },
    ];
    const pulseMiss = blockPulse(baseProgram, logsMiss);
    expect(pulseMiss[1].overallVolumeDelta).toBe(2);
    expect(pulseMiss[1].targetDelta).toBe(2);
    expect(pulseMiss[1].targetMet).toBe(false);
  });

  test("rep_volume target uses the new repsDelta", () => {
    const logs: SignalLog[] = [
      {
        programId: "prog-1",
        date: "2026-10-02",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 100, reps: 10 }],
      },
      // Week 2: 100 reps
      {
        programId: "prog-1",
        date: "2026-10-09",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 10, reps: 100 }],
      },
      // Week 3: 110 reps (+10% actual vs +5% target -> met)
      {
        programId: "prog-1",
        date: "2026-10-16",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 10, reps: 110 }],
      },
    ];
    const pulse = blockPulse(baseProgram, logs);
    expect(pulse[2].repsDelta).toBe(10);
    expect(pulse[2].targetDelta).toBe(10);
    expect(pulse[2].targetMet).toBe(true);
  });

  test("intensity target uses e1rmDelta", () => {
    const logs: SignalLog[] = [
      {
        programId: "prog-1",
        date: "2026-10-02",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 100, reps: 1 }],
      },
      {
        programId: "prog-1",
        date: "2026-10-09",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 100, reps: 1 }],
      },
      // Week 3: e1rm 100 (100kg x 1)
      {
        programId: "prog-1",
        date: "2026-10-16",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 100, reps: 1 }],
      },
      // Week 4: e1rm 100 (flat -> e1rmDelta 0% vs +2.5% target -> not met)
      {
        programId: "prog-1",
        date: "2026-10-23",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 100, reps: 1 }],
      },
    ];
    const pulse = blockPulse(baseProgram, logs);
    expect(pulse[3].e1rmDelta).toBe(0);
    expect(pulse[3].targetDelta).toBe(0);
    expect(pulse[3].targetMet).toBe(false);
  });

  test("targetMet is null when the previous week is unplanned", () => {
    // Only week 2 logged, week 1 unplanned
    const logs: SignalLog[] = [
      {
        programId: "prog-1",
        date: "2026-10-09",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 100, reps: 10 }],
      },
    ];
    const pulse = blockPulse(baseProgram, logs);
    expect(pulse[0].targetDelta).toBeNull();
    expect(pulse[0].targetMet).toBeNull();
    expect(pulse[1].targetDelta).toBeNull();
    expect(pulse[1].targetMet).toBeNull();
  });

  test("pulseSummary says \"weekly overall volume\"", () => {
    const logs: SignalLog[] = [
      {
        programId: "prog-1",
        date: "2026-10-02",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 100, reps: 10 }], // 1000kg = 1.0t
      },
      {
        programId: "prog-1",
        date: "2026-10-09",
        sets: [{ exerciseId: "ex-1", type: "working", weightKg: 120, reps: 10 }], // 1200kg = 1.2t (+20%)
      },
    ];
    const pulse = blockPulse(baseProgram, logs);
    const summary = pulseSummary(pulse);
    expect(summary).toBeTruthy();
    expect(summary).toContain("weekly overall volume");
    expect(summary).not.toContain("tonnage");
  });

  test("weekSessions adherence-shape: flattens sessions of the requested week", () => {
    const weeks: ProgramWeek[] = [
      {
        week: 1,
        sessions: [
          { id: "s2", name: "S2", seq: 2, weekday: 2, order: 0, kind: "exercises", exercises: [{ id: "e2", exerciseId: "ex1", order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] }] },
          { id: "s1", name: "S1", seq: 1, weekday: 1, order: 0, kind: "exercises", exercises: [{ id: "e1", exerciseId: "ex1", order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] }] },
        ],
      },
      {
        week: 2,
        sessions: [
          { id: "s3", name: "S3", seq: 1, weekday: 1, order: 0, kind: "exercises", exercises: [{ id: "e3", exerciseId: "ex1", order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] }] },
        ],
      },
    ];
    expect(weekSessions(weeks, 1).map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(weekSessions(weeks, 2).map((s) => s.id)).toEqual(["s3"]);
    expect(weekSessions(weeks, 3)).toEqual([]);
  });

  test("daysIntoBlock and weekOf anchor to activatedAt, first log, or createdAt", () => {
    const baseProgram: SignalProgram = {
      id: "p1",
      clientId: "c1",
      name: "Block A",
      status: "active",
      weeks: [],
      createdAt: "2026-10-01T00:00:00.000Z",
    };

    // Case 1: uses activatedAt
    const pActivated: SignalProgram = {
      ...baseProgram,
      activatedAt: "2026-10-10T00:00:00.000Z",
    };
    const now1 = new Date("2026-10-15T12:00:00.000Z").getTime();
    expect(daysIntoBlock(pActivated, [], now1)).toBe(5); // whole calendar days
    expect(weekOf(pActivated, [], now1)).toBe(1);

    const now2 = new Date("2026-10-24T00:00:00.000Z").getTime();
    expect(daysIntoBlock(pActivated, [], now2)).toBe(14);
    expect(weekOf(pActivated, [], now2)).toBe(3);

    // Case 2: falls back to first log
    const logs: SignalLog[] = [
      { programId: "p1", date: "2026-10-05T00:00:00.000Z", sets: [] },
      { programId: "p1", date: "2026-10-08T00:00:00.000Z", sets: [] },
    ];
    const nowLog = new Date("2026-10-12T00:00:00.000Z").getTime();
    expect(daysIntoBlock(baseProgram, logs, nowLog)).toBe(7);
    expect(weekOf(baseProgram, logs, nowLog)).toBe(2);

    // Case 3: falls back to createdAt
    const nowCreated = new Date("2026-10-03T00:00:00.000Z").getTime();
    expect(daysIntoBlock(baseProgram, [], nowCreated)).toBe(2);
    expect(weekOf(baseProgram, [], nowCreated)).toBe(1);
  });
});

describe("weekSummary", () => {
  const catalog = [
    { id: "ex-squat", name: "Back Squat" },
    { id: "ex-bench", name: "Bench Press" },
  ];
  const session = (n: number) => ({
    id: `s-${n}`,
    name: `Session ${n}`,
    seq: n,
    order: 0,
    kind: "exercises" as const,
    exercises: [],
  });
  const summaryProgram: SignalProgram = {
    id: "prog-s",
    clientId: "client-1",
    name: "Summary Block",
    status: "active",
    weeks: [
      { week: 1, sessions: [session(1), session(2)] },
      { week: 2, sessions: [session(3), session(4), session(5)] },
    ],
    createdAt: "2026-09-30T00:00:00.000Z",
    activatedAt: "2026-10-01T00:00:00.000Z",
    phasing: {
      plannedWeeks: 3,
      phase: "accumulation",
      weeks: [
        { week: 1, directive: "base" },
        { week: 2, directive: "+volume" },
        { week: 3, directive: "+intensity", target: { metric: "intensity", deltaPercent: 2.5 } },
      ],
    },
  };
  const L = (date: string, sets: SignalLog["sets"], programId = "prog-s"): SignalLog => ({
    programId,
    date,
    sets,
  });

  test("weekSummary buckets logs by block week and computes volume, sets, avgRpe, bestE1rm", () => {
    const logs: SignalLog[] = [
      // Week 1 (2026-10-01 .. 2026-10-07): 1700kg, 4 sets incl. the back-off, avg RPE 8
      L("2026-10-02", [
        { exerciseId: "ex-squat", type: "working", weightKg: 100, reps: 5, rpe: 8 },
        { exerciseId: "ex-squat", type: "working", weightKg: 100, reps: 5, rpe: 8 },
        { exerciseId: "ex-bench", type: "working", weightKg: 60, reps: 5 },
        { exerciseId: "ex-squat", type: "backoff", weightKg: 80, reps: 5 },
      ]),
      // Week 2 (2026-10-08 .. 2026-10-14): 950kg, 2 sets, avg RPE 9
      L("2026-10-09", [
        { exerciseId: "ex-squat", type: "working", weightKg: 110, reps: 5 },
        { exerciseId: "ex-bench", type: "working", weightKg: 80, reps: 5, rpe: 9 },
      ]),
    ];

    const w1 = weekSummary({ program: summaryProgram, logs, week: 1, catalog })!;
    expect(w1.weekStart).toBe("2026-10-01");
    expect(w1.sessionsLogged).toBe(1);
    expect(w1.overallVolume).toBe(1700);
    expect(w1.sets).toBe(4);
    expect(w1.avgRpe).toBe(8);
    expect(w1.bestE1rm).toBe(116.7); // squat 100×5
    expect(w1.overallVolumeDelta).toBeNull(); // week 1 has no previous week

    const w2 = weekSummary({ program: summaryProgram, logs, week: 2, catalog })!;
    expect(w2.weekStart).toBe("2026-10-08");
    expect(w2.overallVolume).toBe(950);
    expect(w2.sets).toBe(2);
    expect(w2.avgRpe).toBe(9);
    expect(w2.bestE1rm).toBe(128.3); // squat 110×5
    expect(w2.overallVolumeDelta).toBe(-44); // (950 - 1700) / 1700
  });

  test("weekSummary flags PRs only when this week beats a prior week's best in the same program", () => {
    const logs: SignalLog[] = [
      // Week 1: squat 100×5 (e1RM 116.7) — first-ever lift, no PR to beat
      L("2026-10-02", [
        { exerciseId: "ex-squat", type: "working", weightKg: 100, reps: 5 },
      ]),
      // Week 2: squat 105×5 (e1RM 122.5) — beats 116.7 → PR
      L("2026-10-09", [
        { exerciseId: "ex-squat", type: "working", weightKg: 105, reps: 5 },
      ]),
      // Week 3: squat 95×5 (e1RM 110.8) — regress, no PR
      L("2026-10-16", [
        { exerciseId: "ex-squat", type: "working", weightKg: 95, reps: 5 },
      ]),
      // Same exercise, another program — must not count as prior best
      L("2026-10-04", [
        { exerciseId: "ex-squat", type: "working", weightKg: 140, reps: 5 },
      ], "prog-other"),
    ];

    const w1 = weekSummary({ program: summaryProgram, logs, week: 1, catalog })!;
    expect(w1.prs).toEqual([]); // nothing beaten

    const w2 = weekSummary({ program: summaryProgram, logs, week: 2, catalog })!;
    expect(w2.prs).toEqual([
      {
        exerciseId: "ex-squat",
        exerciseName: "Back Squat",
        weightKg: 105,
        reps: 5,
        e1rm: 122.5,
        prevBest: 116.7,
      },
    ]);

    const w3 = weekSummary({ program: summaryProgram, logs, week: 3, catalog })!;
    expect(w3.prs).toEqual([]); // regress, and other program's logs ignored
  });

  test("weekSummary counts each planned session once, and a cardio noted not done never", () => {
    const run = { ...session(1), id: "s-run", kind: "cardio" as const };
    const lift = { ...session(1), id: "s-w2" };
    const p = { ...summaryProgram, weeks: [{ week: 1, sessions: [session(1), session(2), run] }, { week: 2, sessions: [lift] }] } as SignalProgram;
    const squat = (date: string, programSessionId: string | null) => ({ ...L(date, [{ exerciseId: "ex-squat", type: "working", weightKg: 100, reps: 5 }]), programSessionId });
    const skipped = (date: string): SignalLog => ({ ...L(date, []), kind: "cardio", programSessionId: "s-run", cardio: { modality: "Running", skipped: { reason: "time" } } as never });
    const stats = (logs: SignalLog[], week = 1) => {
      const s = weekSummary({ program: p, logs, week, catalog });
      return s && [s.sessionsLogged, s.adherencePct];
    };
    // Session 1 twice and the run noted not done: 1 of 3
    expect(stats([squat("2026-10-01", "s-1"), squat("2026-10-02", "s-1"), skipped("2026-10-03")])).toEqual([1, 33]);
    // the repeat was picked from Week 2: still Session 1
    expect(stats([squat("2026-10-01", "s-1"), squat("2026-10-02", "s-w2")])).toEqual([1, 33]);
    // the sets of a repeat still count
    expect(weekSummary({ program: p, logs: [squat("2026-10-01", "s-1"), squat("2026-10-02", "s-1")], week: 1, catalog })!.overallVolume).toBe(1000);
    // freestyle logs name no session: each is one
    expect(stats([squat("2026-10-01", null), squat("2026-10-02", null)])).toEqual([2, 67]);
    // nothing but a run that didn't happen: nothing to summarise
    expect(stats([skipped("2026-10-03")])).toBeNull();
  });

  test("weekSummary computes adherence and nextWeek; null when no logs in window", () => {
    const logs: SignalLog[] = [
      // Week 1: 1 of 2 planned sessions → 50%
      L("2026-10-02", [{ exerciseId: "ex-squat", type: "working", weightKg: 100, reps: 5 }]),
      // Week 2: 3 of 3 planned → 100%
      L("2026-10-09", [{ exerciseId: "ex-squat", type: "working", weightKg: 100, reps: 5 }]),
      L("2026-10-10", [{ exerciseId: "ex-squat", type: "working", weightKg: 100, reps: 5 }]),
      L("2026-10-11", [{ exerciseId: "ex-squat", type: "working", weightKg: 100, reps: 5 }]),
    ];

    const w1 = weekSummary({ program: summaryProgram, logs, week: 1, catalog })!;
    expect(w1.sessionsPlanned).toBe(2);
    expect(w1.adherencePct).toBe(50);
    expect(w1.nextWeek).toEqual({ week: 2, directive: "+volume", target: null });

    const w2 = weekSummary({ program: summaryProgram, logs, week: 2, catalog })!;
    expect(w2.sessionsPlanned).toBe(3);
    expect(w2.adherencePct).toBe(100);
    expect(w2.nextWeek).toEqual({
      week: 3,
      directive: "+intensity",
      target: { metric: "intensity", deltaPercent: 2.5 },
    });

    // Week 3 is logged → beyond the program doc (2 weeks): planned/adherence null,
    // and phasing has no week 4 entry → nextWeek null.
    const w3 = weekSummary({
      program: summaryProgram,
      logs: [...logs, L("2026-10-16", [{ exerciseId: "ex-squat", type: "working", weightKg: 100, reps: 5 }])],
      week: 3,
      catalog,
    })!;
    expect(w3.sessionsPlanned).toBeNull();
    expect(w3.adherencePct).toBeNull();
    expect(w3.nextWeek).toBeNull();

    // Unlogged week → null
    expect(
      weekSummary({ program: summaryProgram, logs, week: 3, catalog })
    ).toBeNull();
  });
});

describe("back-off sets and timed holds (F02, F15)", () => {
  // Plank is prescribed as a 45 s hold, so its logged `reps` are seconds.
  const weeks = [
    {
      week: 1,
      sessions: [
        {
          id: "s1", name: "S1", seq: 1, order: 0, kind: "exercises",
          exercises: [
            { id: "pe-sq", exerciseId: "ex-squat", prescribedSets: [{ setNumber: 1, type: "working", reps: 3, amrap: false }] },
            { id: "pe-pl", exerciseId: "ex-plank", prescribedSets: [{ setNumber: 1, type: "working", reps: 0, amrap: false, durationSeconds: 45 }] },
          ],
        },
      ],
    },
  ] as unknown as ProgramWeek[];
  const program: SignalProgram = {
    id: "prog-t",
    clientId: "client-1",
    name: "Meet prep",
    status: "active",
    weeks,
    createdAt: "2026-10-01T00:00:00.000Z",
    activatedAt: "2026-10-01T00:00:00.000Z",
    phasing: { plannedWeeks: 2, phase: "accumulation", weeks: [{ week: 1, directive: "base" }, { week: 2, directive: "+volume" }] },
  };
  const L = (date: string, sets: SignalLog["sets"]): SignalLog => ({ programId: "prog-t", date, sets });
  const logs: SignalLog[] = [
    L("2026-10-02", [
      { exerciseId: "ex-squat", type: "working", weightKg: 150, reps: 3, rpe: 8 },
      { exerciseId: "ex-squat", type: "backoff", weightKg: 137.5, reps: 4, rpe: 7.5 },
      { exerciseId: "ex-plank", type: "working", weightKg: 10, reps: 45, rpe: 8 },
    ]),
    L("2026-10-09", [
      { exerciseId: "ex-squat", type: "working", weightKg: 150, reps: 3, rpe: 8 },
      { exerciseId: "ex-plank", type: "working", weightKg: 15, reps: 45, rpe: 8 },
    ]),
  ];

  test("blockPulse counts back-offs everywhere; timed holds only in sets and RPE", () => {
    const w1 = blockPulse(program, logs, Date.parse("2026-10-10T00:00:00Z"))[0];
    expect(w1.sets).toBe(3);
    expect(w1.reps).toBe(7); // 3 + 4, not + 45 seconds
    expect(w1.overallVolume).toBe(1000); // 450 + 550, no plank "tonnage"
    expect(w1.avgRpe).toBe(7.8); // (8 + 7.5 + 8) / 3
    expect(w1.bestE1rm).toBe(165);
  });

  test("weekSummary matches, and a heavier plank is not a PR", () => {
    const catalog = [{ id: "ex-squat", name: "Squat" }, { id: "ex-plank", name: "Plank" }];
    const w1 = weekSummary({ program, logs, week: 1, catalog })!;
    expect(w1.overallVolume).toBe(1000);
    expect(w1.sets).toBe(3);
    const w2 = weekSummary({ program, logs, week: 2, catalog })!;
    expect(w2.prs.map((p) => p.exerciseId)).not.toContain("ex-plank");
  });

  test("a hold swapped for another exercise is still seconds: in the pulse, its drill, the summary and next week's PRs", () => {
    // The plank's slot, done as a suitcase hold the program doesn't list: 40 kg for 60 then 70 s.
    const hold = (date: string, reps: number) =>
      L(date, [
        { exerciseId: "ex-squat", programExerciseId: "pe-sq", type: "working", weightKg: 150, reps: 3, rpe: 8 },
        { exerciseId: "ex-suitcase", programExerciseId: "pe-pl", type: "working", weightKg: 40, reps, rpe: 8 },
      ]);
    const swapped = [hold("2026-10-02", 60), hold("2026-10-09", 70)];
    const pulse = blockPulse(program, swapped);
    expect(pulse.slice(0, 2).map((w) => [w.sets, w.reps, w.overallVolume, Object.keys(w.e1rmByExercise)])).toEqual([[2, 3, 450, ["ex-squat"]], [2, 3, 450, ["ex-squat"]]]);
    expect(pulseCellSets(program, swapped, 1, "sets").map((s) => [s.exerciseId, s.timed, s.e1rm])).toEqual([["ex-squat", false, 165], ["ex-suitcase", true, null]]);
    expect(pulseCellSets(program, swapped, 1, "volume").map((s) => s.exerciseId)).toEqual(["ex-squat"]);
    const w2 = weekSummary({ program, logs: swapped, week: 2, catalog: [] })!;
    expect(w2).toMatchObject({ sets: 2, overallVolume: 450, overallVolumeDelta: 0, bestE1rm: 165, prs: [] });
  });

  test("chainSetCounts counts back-off sets", () => {
    const chains: ChainDef[] = [{ id: "c-front", name: "Front", muscleGroups: ["quads"] }];
    const catalog: ChainCatalogEntry[] = [{ id: "ex-squat", primaryMuscleGroup: "quads", secondaryMuscleGroups: [] }];
    expect(chainSetCounts(chains, logs, catalog, "2026-10-01")["c-front"]).toBe(3);
  });
});

describe("one block-week model (F05)", () => {
  const program: SignalProgram = {
    id: "pg-w",
    clientId: "c1",
    name: "Backfilled block",
    status: "active",
    weeks: [],
    createdAt: "2026-10-01T09:00:00.000Z",
    activatedAt: "2026-11-02T03:00:00.000Z",
    phasing: { plannedWeeks: 4, phase: "accumulation", weeks: [{ week: 1, directive: "base" }] },
  };
  const L = (date: string, sets: SignalLog["sets"] = []): SignalLog => ({ programId: "pg-w", date, sets });

  test("anchor is the earlier of activation and the first program log, else createdAt", () => {
    expect(blockAnchorDate(program, [L("2026-10-19"), L("2026-10-26")])).toBe("2026-10-19");
    expect(blockAnchorDate(program, [L("2026-11-05")])).toBe("2026-11-02");
    expect(blockAnchorDate({ ...program, activatedAt: null }, [])).toBe("2026-10-01");
    // Another program's log never moves the anchor.
    expect(blockAnchorDate(program, [{ ...L("2026-09-01"), programId: "other" }])).toBe("2026-11-02");
  });

  test("startsOn is the anchor when set; the legacy rule stays for null", () => {
    const started = { ...program, startsOn: "2026-11-09" };
    expect(blockAnchorDate(started, [L("2026-10-19")])).toBe("2026-11-09");
    expect(blockWeekOfDate(started, [], "2026-11-16")).toBe(2);
    expect(blockAnchorDate({ ...program, startsOn: null }, [L("2026-10-19")])).toBe("2026-10-19");
  });

  test("trackingStartDate equals the anchor for legacy programs", () => {
    expect(trackingStartDate(program, [L("2026-10-19")])).toBe("2026-10-19");
    expect(trackingStartDate(program, [L("2026-11-05")])).toBe("2026-11-02");
    expect(trackingStartDate(program, [])).toBe("2026-11-02");
    expect(trackingStartDate({ ...program, activatedAt: null }, [])).toBe("2026-10-01");
    // The backfill writes the legacy anchor as startsOn: still the same day.
    expect(trackingStartDate({ ...program, startsOn: "2026-10-19" }, [L("2026-10-19")])).toBe("2026-10-19");
  });

  test("trackingStartDate: a start moved before activation tracks from activation; a future start from the start", () => {
    expect(trackingStartDate({ ...program, startsOn: "2026-10-19" }, [])).toBe("2026-11-02");
    expect(trackingStartDate({ ...program, startsOn: "2026-10-19" }, [L("2026-10-28")])).toBe("2026-10-28");
    expect(trackingStartDate({ ...program, startsOn: "2026-11-09" }, [])).toBe("2026-11-09");
  });

  test("blockWeekOfDate buckets calendar days from the anchor day", () => {
    const logs = [L("2026-10-19")];
    expect(blockWeekOfDate(program, logs, "2026-10-19")).toBe(1);
    expect(blockWeekOfDate(program, logs, "2026-10-25")).toBe(1);
    expect(blockWeekOfDate(program, logs, "2026-10-26")).toBe(2);
    expect(blockWeekOfDate(program, logs, "2026-11-08T23:30:00.000Z")).toBe(3);
    // Before the anchor clamps to week 1.
    expect(blockWeekOfDate(program, logs, "2026-10-01")).toBe(1);
  });

  test("weekOf uses the same calendar-day buckets as the logs", () => {
    const logs = [L("2026-10-19")];
    // Sunday evening of week 3 — still week 3, not a fractional-day rollover. Local clock
    // times: weekOf buckets by the local day, so a UTC instant would be Monday in Bangkok.
    expect(weekOf(program, logs, new Date(2026, 10, 8, 22).getTime())).toBe(3);
    expect(weekOf(program, logs, new Date(2026, 10, 9, 0, 30).getTime())).toBe(4);
  });

  test("pulse counts logs dated before activation", () => {
    const logs = [
      L("2026-10-20", [{ exerciseId: "ex-sq", type: "working", weightKg: 100, reps: 5 }]),
      L("2026-10-27", [{ exerciseId: "ex-sq", type: "working", weightKg: 100, reps: 5 }]),
      L("2026-11-03", [{ exerciseId: "ex-sq", type: "working", weightKg: 105, reps: 5 }]),
    ];
    const pulse = blockPulse(program, logs, Date.parse("2026-11-04T12:00:00Z"));
    expect(pulse.slice(0, 3).map((w) => w.overallVolume)).toEqual([500, 500, 525]);
    expect(pulse.slice(0, 3).every((w) => !w.plannedOnly)).toBe(true);
  });

  test("weekSummary sees the backfilled weeks too", () => {
    const logs = [
      L("2026-10-20", [{ exerciseId: "ex-sq", type: "working", weightKg: 100, reps: 5 }]),
      L("2026-11-03", [{ exerciseId: "ex-sq", type: "working", weightKg: 105, reps: 5 }]),
    ];
    const w1 = weekSummary({ program, logs, week: 1, catalog: [] })!;
    expect(w1.weekStart).toBe("2026-10-20");
    expect(w1.overallVolume).toBe(500);
    const w3 = weekSummary({ program, logs, week: 3, catalog: [{ id: "ex-sq", name: "Squat" }] })!;
    expect(w3.prs.map((p) => p.exerciseName)).toEqual(["Squat"]);
  });
});

describe("e1RM per lift (F27)", () => {
  const program: SignalProgram = {
    id: "pg-e",
    clientId: "c1",
    name: "PL block",
    status: "active",
    weeks: [],
    createdAt: "2026-10-01T00:00:00.000Z",
    activatedAt: "2026-10-01T00:00:00.000Z",
    phasing: { plannedWeeks: 3, phase: "accumulation", weeks: [] },
  };
  const L = (date: string, sets: SignalLog["sets"]): SignalLog => ({ programId: "pg-e", date, sets });
  const logs = [
    L("2026-10-02", [
      { exerciseId: "ex-dl", type: "working", weightKg: 192.5, reps: 2 },
      { exerciseId: "ex-sq", type: "working", weightKg: 140, reps: 5 },
    ]),
    L("2026-10-09", [
      { exerciseId: "ex-dl", type: "working", weightKg: 190, reps: 2 },
      { exerciseId: "ex-sq", type: "working", weightKg: 145, reps: 5 },
    ]),
  ];

  test("each week keeps the best e1RM of every lift and names the top one", () => {
    const [w1, w2] = blockPulse(program, logs, Date.parse("2026-10-10T00:00:00Z"));
    expect(w1.e1rmByExercise).toEqual({ "ex-dl": 205.3, "ex-sq": 163.3 });
    expect(w1.topE1rmExerciseId).toBe("ex-dl");
    expect(w2.e1rmByExercise["ex-sq"]).toBe(169.2);
    expect(w2.bestE1rm).toBe(202.7);
  });

  test("e1rmDelta follows the top lift against its own previous week", () => {
    const w2 = blockPulse(program, logs, Date.parse("2026-10-10T00:00:00Z"))[1];
    expect(w2.topE1rmExerciseId).toBe("ex-dl");
    expect(w2.e1rmDelta).toBe(-1); // 202.7 vs 205.3
  });
});

describe("pulseCellSets drill-down", () => {
  const weeks = [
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
  ] as unknown as ProgramWeek[];
  const program: SignalProgram = {
    id: "pg-d",
    clientId: "c1",
    name: "Block",
    status: "active",
    weeks,
    createdAt: "2026-10-01T00:00:00.000Z",
    activatedAt: "2026-10-01T00:00:00.000Z",
    phasing: { plannedWeeks: 2, phase: "accumulation", weeks: [] },
  };
  const L = (date: string, sets: SignalLog["sets"]): SignalLog => ({ programId: "pg-d", date, sets });
  const logs = [
    L("2026-10-03", [
      { exerciseId: "ex-sq", type: "working", weightKg: 150, reps: 3, rpe: 8 },
      { exerciseId: "ex-sq", type: "backoff", weightKg: 137.5, reps: 4, rpe: null },
      { exerciseId: "ex-plank", type: "working", weightKg: 10, reps: 45, rpe: 7 },
      { exerciseId: "ex-pullup", type: "working", weightKg: null, reps: 8, rpe: 9 },
    ]),
    L("2026-10-02", [{ exerciseId: "ex-dl", type: "working", weightKg: 180, reps: 3, rpe: 8 }]),
    L("2026-10-09", [{ exerciseId: "ex-sq", type: "working", weightKg: 155, reps: 3, rpe: 9 }]),
    { ...L("2026-10-03", [{ exerciseId: "ex-sq", type: "working", weightKg: 999, reps: 1 }]), programId: "other" },
  ];
  const now = Date.parse("2026-10-10T00:00:00Z");
  const w1 = blockPulse(program, logs, now)[0];

  test("sets cell lists every set of the week, oldest first, with type and timed flag", () => {
    const rows = pulseCellSets(program, logs, 1, "sets");
    expect(rows).toHaveLength(w1.sets);
    expect(rows.map((r) => r.date)).toEqual(["2026-10-02", "2026-10-03", "2026-10-03", "2026-10-03", "2026-10-03"]);
    expect(rows[2]).toMatchObject({ exerciseId: "ex-sq", type: "backoff", weightKg: 137.5, reps: 4, rpe: null, timed: false });
    expect(rows[3].timed).toBe(true);
  });

  test("volume cell lists the loaded, non-timed sets that sum to the volume", () => {
    const rows = pulseCellSets(program, logs, 1, "volume");
    expect(rows.map((r) => r.exerciseId)).toEqual(["ex-dl", "ex-sq", "ex-sq"]);
    expect(rows.reduce((t, r) => t + (r.weightKg ?? 0) * r.reps, 0)).toBe(w1.overallVolume);
  });

  test("rpe cell lists the sets that carry an RPE", () => {
    const rows = pulseCellSets(program, logs, 1, "rpe");
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.rpe != null)).toBe(true);
  });

  test("e1rm cell ranks loaded sets by e1RM, the top one matching the headline", () => {
    const rows = pulseCellSets(program, logs, 1, "e1rm");
    expect(rows.map((r) => r.exerciseId)).toEqual(["ex-dl", "ex-sq", "ex-sq"]);
    expect(rows[0].e1rm).toBe(w1.bestE1rm);
  });

  test("other weeks and other programs stay out", () => {
    expect(pulseCellSets(program, logs, 2, "sets").map((r) => r.weightKg)).toEqual([155]);
    expect(pulseCellSets(program, logs, 3, "sets")).toEqual([]);
  });
});

describe("startsOnIssue", () => {
  test("valid dates inside the window pass", () => {
    expect(startsOnWindow(6, "2026-11-19")).toEqual({ earliest: "2026-10-09", latest: "2027-01-14" });
    expect(startsOnIssue("2026-11-19", 6, "2026-11-19")).toBeNull();
    expect(startsOnIssue("2026-10-09", 6, "2026-11-19")).toBeNull();
    expect(startsOnIssue("2027-01-14", 6, "2026-11-19")).toBeNull();
  });
  test("bad dates, too early, too late", () => {
    expect(startsOnIssue("2026-02-30", 6, "2026-11-19")).toContain("must be a date");
    expect(startsOnIssue("19/11/2026", 6, "2026-11-19")).toContain("must be a date");
    expect(startsOnIssue("2026-13-01", 6, "2026-11-19")).toContain("must be a date");
    expect(startsOnIssue("2026-10-08", 6, "2026-11-19")).toContain("no earlier than 2026-10-09");
    expect(startsOnIssue("2027-01-15", 6, "2026-11-19")).toContain("at most 8 weeks ahead");
  });
});

describe("blockLength", () => {
  const wk = (week: number) => ({ week, sessions: [] });
  test("is the written weeks when the plan says more", () => {
    expect(blockLength({ weeks: [1, 2, 3, 4, 5, 6].map(wk), phasing: { plannedWeeks: 8 } })).toBe(6);
    expect(blockLength({ weeks: [1, 2, 3].map(wk), phasing: { plannedWeeks: 2 } })).toBe(3);
  });
  test("falls back to the plan when no weeks are loaded", () => {
    expect(blockLength({ weeks: [], phasing: { plannedWeeks: 8 } })).toBe(8);
    expect(blockLength({ weeks: [] })).toBe(0);
  });
});

describe("blockPosition", () => {
  // 8 written weeks, Week 1 on Mon 12 Oct 2026, last day Sun 6 Dec 2026.
  const program: SignalProgram = {
    id: "pg-pos",
    clientId: "c1",
    name: "Strength Base A",
    status: "active",
    weeks: [1, 2, 3, 4, 5, 6, 7, 8].map((week) => ({ week, sessions: [] })),
    startsOn: "2026-10-12",
    createdAt: "2026-10-01T00:00:00.000Z",
  };
  const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();

  test("upcoming before Week 1", () => {
    const pos = blockPosition(program, [], at(2026, 10, 11));
    expect(pos.state).toBe("upcoming");
    expect(pos.shownWeek).toBe(1);
    expect(pos.startsOn).toBe("2026-10-12");
    expect(pos.endsOn).toBe("2026-12-06");
  });

  test("running in the last week, on its last day", () => {
    const pos = blockPosition(program, [], at(2026, 12, 6));
    expect(pos).toMatchObject({ week: 8, weeks: 8, state: "running", shownWeek: 8 });
  });

  test("ended the day after the last week", () => {
    expect(blockPosition(program, [], at(2026, 12, 7))).toMatchObject({ week: 9, weeks: 8, state: "ended", shownWeek: 8, endsOn: "2026-12-06" });
    expect(blockPosition(program, [], at(2026, 12, 22))).toMatchObject({ week: 11, state: "ended", shownWeek: 8 });
  });

  test("the plan's row count doesn't make the block longer", () => {
    const planned = { ...program, phasing: { plannedWeeks: 10, phase: "base" } };
    expect(blockPosition(planned, [], at(2026, 12, 7)).state).toBe("ended");
  });

  test("ended is never reported when no weeks are known", () => {
    const pos = blockPosition({ ...program, weeks: [], phasing: null }, [], at(2027, 6, 1));
    expect(pos.state).toBe("running");
    expect(pos.weeks).toBe(0);
    expect(pos.endsOn).toBeNull();
  });
});

describe("pulse rows follow the written weeks (#3)", () => {
  const program: SignalProgram = {
    id: "pg-rows",
    clientId: "c1",
    name: "Base",
    status: "active",
    weeks: [1, 2, 3, 4, 5, 6].map((week) => ({ week, sessions: [] })),
    startsOn: "2026-11-02",
    createdAt: "2026-10-01T00:00:00.000Z",
    phasing: { plannedWeeks: 8, phase: "accumulation", weeks: [] },
  };
  const L = (date: string): SignalLog => ({ programId: "pg-rows", date, sets: [{ exerciseId: "sq", type: "working", weightKg: 100, reps: 5 }] });

  test("pulse has one row per written week, plus later weeks that have logs", () => {
    // Today is week 11: no empty rows after week 6.
    const now = new Date(2027, 0, 12, 12).getTime();
    expect(blockPulse(program, [L("2026-11-03")], now).map((w) => w.week)).toEqual([1, 2, 3, 4, 5, 6]);
    // A log dated in week 8 (the trainer kept logging) adds week 8's row, not an empty week 7.
    const rows = blockPulse(program, [L("2026-11-03"), L("2026-12-22")], now);
    expect(rows.map((w) => w.week)).toEqual([1, 2, 3, 4, 5, 6, 8]);
    expect(rows[6].plannedOnly).toBe(false);
  });

  test("a 2-week block with one log far later has 3 rows, not 9", () => {
    const short: SignalProgram = { ...program, weeks: program.weeks!.slice(0, 2), phasing: { plannedWeeks: 2, phase: "accumulation", weeks: [] } };
    const now = new Date(2027, 0, 12, 12).getTime();
    // 2026-12-29 is week 9 of a block that started 2026-11-02
    const rows = blockPulse(short, [L("2026-11-03"), L("2026-12-29")], now);
    expect(rows.map((w) => w.week)).toEqual([1, 2, 9]);
    expect(rows[2].overallVolume).toBe(500);
  });
});

describe("blockWeekOfLog (#11)", () => {
  // 3 written weeks from Mon 23 Nov 2026: W1 23–29 Nov, W2 30 Nov–6 Dec, W3 7–13 Dec.
  const sess = (id: string) => ({ id, name: id, seq: 1, order: 0, weekday: 5, kind: "exercises", exercises: [] }) as unknown as ProgramWeek["sessions"][number];
  const program: SignalProgram = {
    id: "pg-late",
    clientId: "c1",
    name: "Base",
    status: "active",
    weeks: [1, 2, 3].map((week) => ({ week, sessions: [sess(`w${week}s3`)] })) as ProgramWeek[],
    startsOn: "2026-11-23",
    createdAt: "2026-11-01T00:00:00.000Z",
  };
  const log = (date: string, programSessionId: string | null, programId = "pg-late"): SignalLog => ({ programId, date, programSessionId, sets: [] });

  /** The week `l` counts for, among `logs` (just itself by default). */
  const weekOf1 = (l: SignalLog, logs: SignalLog[] = [l]) => blockWeekOfLog(program, logs, l);

  test("a make-up counts for its own session's week", () => {
    expect(weekOf1(log("2026-11-30", "w1s3"))).toBe(1);
    // Within a week after the block's last day (Sun 13 Dec): still the last week's session.
    expect(weekOf1(log("2026-12-15", "w3s3"))).toBe(3);
    expect(weekOf1(log("2026-12-20", "w3s3"))).toBe(3);
  });

  test("on time, picked ahead (F08), freestyle or another program's: its date's week", () => {
    expect(weekOf1(log("2026-11-27", "w1s3"))).toBe(1);
    expect(weekOf1(log("2026-11-27", "w3s3"))).toBe(1);
    expect(weekOf1(log("2026-12-02", null))).toBe(2);
    expect(weekOf1(log("2026-12-02", "w1s3", "other"))).toBe(2);
    expect(weekOf1(log("2026-12-02", "gone"))).toBe(2);
  });

  test("a repeat counts on its date: the session's first log owns its week", () => {
    const onTime = log("2026-11-27", "w1s3");
    const again = log("2026-11-30", "w1s3");
    expect(weekOf1(onTime, [again, onTime])).toBe(1);
    expect(weekOf1(again, [again, onTime])).toBe(2);
  });

  test("a session noted as not done, then done late: the late one is the make-up", () => {
    const skip: SignalLog = { ...log("2026-11-27", "w1s3"), kind: "exercises", flags: [{ programExerciseId: null, exerciseId: "sq", kind: "skipped" }] as never };
    const done: SignalLog = { ...log("2026-11-30", "w1s3"), sets: [{ exerciseId: "sq", type: "working", weightKg: 100, reps: 5 }] };
    expect(weekOf1(done, [skip, done])).toBe(1);
    // and with nothing done, the note itself keeps the session's week
    const late = { ...skip, date: "2026-11-30" };
    expect(weekOf1(late, [late])).toBe(1);
  });

  test("a make-up more than a week after the block's end counts on its date", () => {
    // The block's last day is Sun 13 Dec; Mon 21 Dec is past the grace week.
    expect(weekOf1(log("2026-12-21", "w3s3"))).toBe(5);
    expect(weekOf1(log("2026-12-21", "w1s3"))).toBe(5);
  });

  test("a session id written in two weeks counts by date, no guess", () => {
    const copied = { ...program, weeks: [1, 2, 3].map((week) => ({ week, sessions: [sess("same")] })) as ProgramWeek[] };
    const l = log("2026-11-30", "same");
    expect(blockWeekOfLog(copied, [l], l)).toBe(2);
    expect(sessionWeeks(copied).has("same")).toBe(false);
  });

  test("the same session logged every week after the block: one row per week, not piled into W3", () => {
    const ww = (d: string): SignalLog => ({ ...log(d, "w3s3"), sets: [{ exerciseId: "sq", type: "working", weightKg: 100, reps: 5 }] });
    const logs = ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"].map(ww);
    const planned = { ...program, phasing: { plannedWeeks: 3, phase: "accumulation", weeks: [] } } as SignalProgram;
    const rows = blockPulse(planned, logs, new Date(2026, 11, 29, 12).getTime());
    expect(rows.map((w) => [w.week, w.overallVolume])).toEqual([[1, 0], [2, 0], [3, 500], [4, 500], [5, 500], [6, 500]]);
  });

  // Fri 27 Nov (W1) missed, logged Mon 30 Nov (W2); W2's own session done Fri 4 Dec.
  const lift = (date: string, sid: string, kg: number): SignalLog => ({
    ...log(date, sid),
    sets: [{ exerciseId: "sq", type: "working", weightKg: kg, reps: 5 }],
  });
  const logs = [lift("2026-11-30", "w1s3", 100), lift("2026-12-04", "w2s3", 110)];

  test("pulse and its drill put a late log in its session's week", () => {
    const planned = { ...program, phasing: { plannedWeeks: 3, phase: "accumulation", weeks: [] } } as SignalProgram;
    const rows = blockPulse(planned, logs, new Date(2026, 11, 5, 12).getTime());
    expect(rows.map((w) => [w.week, w.overallVolume])).toEqual([[1, 500], [2, 550], [3, 0]]);
    expect(pulseCellSets(planned, logs, 1, "volume").map((r) => r.date)).toEqual(["2026-11-30"]);
    expect(pulseCellSets(planned, logs, 2, "volume").map((r) => r.date)).toEqual(["2026-12-04"]);
  });

  test("the week summary counts a late log for its session's week", () => {
    const catalog = [{ id: "sq", name: "Squat" }];
    expect(weekSummary({ program, logs, week: 1, catalog })?.overallVolume).toBe(500);
    expect(weekSummary({ program, logs, week: 2, catalog })?.overallVolume).toBe(550);
    expect(weekSummary({ program, logs: logs.slice(0, 1), week: 2, catalog })).toBeNull();
  });
});

describe("the legacy anchor is the activation's local day (#11)", () => {
  // Activated Mon 2 Nov 2026 at 01:30 in Bangkok = Sun 1 Nov 18:30 UTC; no start date.
  const program: SignalProgram = {
    id: "pg-tz",
    clientId: "c1",
    name: "Base",
    status: "active",
    weeks: [{ week: 1, sessions: [] }, { week: 2, sessions: [] }],
    activatedAt: "2026-11-01T18:30:00.000Z",
    createdAt: "2026-10-31T20:00:00.000Z",
  };
  const inTz = <T>(tz: string, run: () => T): T => {
    const saved = process.env.TZ;
    process.env.TZ = tz;
    try {
      return run();
    } finally {
      process.env.TZ = saved;
    }
  };

  test("in Bangkok the block starts on Monday, not on its UTC Sunday", () => {
    inTz("Asia/Bangkok", () => {
      expect(blockAnchorDate(program, [])).toBe("2026-11-02");
      expect(trackingStartDate(program, [])).toBe("2026-11-02");
      expect(blockWeekOfDate(program, [], "2026-11-08")).toBe(1);
      expect(blockWeekOfDate(program, [], "2026-11-09")).toBe(2);
      // The creation day is local too.
      expect(blockAnchorDate({ ...program, activatedAt: null }, [])).toBe("2026-11-01");
    });
  });

  test("on a UTC clock nothing moves, and a start date or an earlier log still wins", () => {
    inTz("UTC", () => expect(blockAnchorDate(program, [])).toBe("2026-11-01"));
    inTz("Asia/Bangkok", () => {
      expect(blockAnchorDate({ ...program, startsOn: "2026-11-04" }, [])).toBe("2026-11-04");
      expect(blockAnchorDate(program, [{ programId: "pg-tz", date: "2026-10-30", sets: [] }])).toBe("2026-10-30");
    });
  });
});
