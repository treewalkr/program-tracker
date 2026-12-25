import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mockApi, mockState } from "./api";
import type { ProgramWeekDto, ProgramPhasingDto } from "../types";

describe("mockApi.saveProgram", () => {
  // The mock store is shared across test files; put Maya's seed block back so
  // later files (e.g. generations.test.ts) see the original weeks and phasing.
  let seed: Awaited<ReturnType<typeof mockApi.program>>;
  beforeAll(async () => {
    seed = structuredClone(await mockApi.program("pg-maya-a"));
  });
  afterAll(async () => {
    await mockApi.saveProgram("pg-maya-a", seed.weeks, seed.phasing ?? null);
  });

  test("saveProgram bumps version and replaces weeks", async () => {
    const original = await mockApi.program("pg-maya-a");
    const oldVersion = original.version;

    // Create a valid two-session day
    const newWeeks: ProgramWeekDto[] = [
      {
        week: 1,
        sessions: [
          {
            id: crypto.randomUUID(),
            name: "Morning Lift",
            seq: 1,
            weekday: 1,
            order: 0,
            kind: "exercises",
            cardio: null,
            exercises: [
              {
                id: crypto.randomUUID(),
                exerciseId: "ex-squat",
                exerciseName: "Back Squat",
                order: 0,
                prescribedSets: [
                  { setNumber: 1, type: "working", reps: 5, targetRpe: 8, restSeconds: 120, amrap: false },
                ],
              },
            ],
          },
          {
            id: crypto.randomUUID(),
            name: "Afternoon Lift",
            seq: 2,
            weekday: 1,
            order: 1,
            kind: "exercises",
            cardio: null,
            exercises: [
              {
                id: crypto.randomUUID(),
                exerciseId: "ex-rdl",
                exerciseName: "Romanian Deadlift",
                order: 0,
                prescribedSets: [
                  { setNumber: 1, type: "working", reps: 8, targetRpe: 7, restSeconds: 90, amrap: false },
                ],
              },
            ],
          },
        ],
      },
    ];

    const saved = await mockApi.saveProgram("pg-maya-a", newWeeks);
    expect(saved.version).toBe(oldVersion + 1);
    expect(saved.weeks).toEqual(newWeeks);
    expect(saved.weeks[0].sessions.length).toBe(2);
  });

  test("saveProgram updates phasing; null clears it; absent leaves it", async () => {
    const current = await mockApi.program("pg-maya-a");
    const v0 = current.version;

    const newPhasing: ProgramPhasingDto = {
      plannedWeeks: 4,
      phase: "hypertrophy",
      nextPhase: "strength",
      weeks: [
        { week: 1, directive: "base" },
        { week: 2, directive: "+volume" },
        { week: 3, directive: "+intensity" },
        { week: 4, directive: "deload" },
      ],
    };

    // Update phasing
    const withPhasing = await mockApi.saveProgram("pg-maya-a", current.weeks, newPhasing);
    expect(withPhasing.version).toBe(v0 + 1);
    expect(withPhasing.phasing).toEqual(newPhasing);

    // Absent phasing leaves it untouched
    const absentPhasing = await mockApi.saveProgram("pg-maya-a", current.weeks);
    expect(absentPhasing.version).toBe(v0 + 2);
    expect(absentPhasing.phasing).toEqual(newPhasing);

    // Explicit null clears it
    const clearedPhasing = await mockApi.saveProgram("pg-maya-a", current.weeks, null);
    expect(clearedPhasing.version).toBe(v0 + 3);
    expect(clearedPhasing.phasing).toBeNull();
  });

  test("saveProgram stores a copy, not the page's live state", async () => {
    const original = await mockApi.program("pg-maya-a");
    const live = structuredClone(original.weeks);
    // The program page passes its $state proxy; a Proxy is what structuredClone rejects in the browser.
    await mockApi.saveProgram("pg-maya-a", new Proxy(live, {}));
    live[0].sessions[0].name = "Edited after save";
    const saved = await mockApi.program("pg-maya-a");
    expect(saved.weeks[0].sessions[0].name).toBe(original.weeks[0].sessions[0].name);
    expect(() => structuredClone(saved.weeks)).not.toThrow();
  });

  test("saveProgram refuses a save from an older version and keeps the newer one", async () => {
    const opened = await mockApi.program("pg-maya-a");
    const first = await mockApi.saveProgram("pg-maya-a", opened.weeks, undefined, opened.version);
    expect(first.version).toBe(opened.version + 1);
    await expect(mockApi.saveProgram("pg-maya-a", opened.weeks, undefined, opened.version)).rejects.toMatchObject({
      status: 409,
      message: "This program changed since you opened it. Reload to see the latest.",
    });
    expect((await mockApi.program("pg-maya-a")).version).toBe(first.version);
  });

  test("saveProgram rejects an invalid weeks document", async () => {
    // Empty exercise session (no exercises)
    const invalidWeeks: ProgramWeekDto[] = [
      {
        week: 1,
        sessions: [
          {
            id: crypto.randomUUID(),
            name: "Empty Session",
            seq: 1,
            order: 0,
            kind: "exercises",
            cardio: null,
            exercises: [],
          },
        ],
      },
    ];

    expect(mockApi.saveProgram("pg-maya-a", invalidWeeks)).rejects.toThrow("invalid weeks document");
  });
});

describe("mockApi.deleteProgram (mirrors DELETE /v1/programs/:id)", () => {
  const weeks: ProgramWeekDto[] = [
    {
      week: 1,
      sessions: [
        {
          id: crypto.randomUUID(), name: "Lower", seq: 1, order: 0, kind: "exercises", weekday: 1,
          exercises: [{ id: crypto.randomUUID(), exerciseId: "ex-squat", order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] }],
        },
      ],
    },
  ];

  test("deletes a draft; refuses an active one and one with logs", async () => {
    const draft = await mockApi.createProgram({ clientId: "cl-maya", name: "Scrap", weeks });
    await mockApi.deleteProgram(draft.id);
    expect((await mockApi.programs("cl-maya")).some((p) => p.id === draft.id)).toBe(false);
    await expect(mockApi.deleteProgram(draft.id)).rejects.toThrow("program not found");

    const active = (await mockApi.programs("cl-maya")).find((p) => p.status === "active");
    if (active) await expect(mockApi.deleteProgram(active.id)).rejects.toThrow("active");
    // the seeded block Maya logged against
    await expect(mockApi.deleteProgram("pg-maya-a")).rejects.toThrow(/active|logged/);
  });
});

describe("demo: who approved a program", () => {
  test("an edit to the live program names you; a draft edit names nobody new; direction keeps the name on the answer", async () => {
    const at = (id: string) => mockState.programs.findIndex((p) => p.id === id);
    const live = mockState.programs.find((p) => p.status === "active")!;
    const draft = mockState.programs.find((p) => p.status === "draft");
    const saved = mockState.programs.map((p) => p);
    mockState.programs[at(live.id)] = { ...live, approvedBy: "mock-t-kai" };
    try {
      expect(await mockApi.saveProgramDirection(live.id, live.direction ?? null)).toMatchObject({ approvedBy: "mock-t-kai", approvedByName: "Kai Tan" });
      expect(await mockApi.saveProgram(live.id, structuredClone(live.weeks))).toMatchObject({ approvedBy: "me", approvedByName: "You (demo)" });
      if (draft) {
        await mockApi.saveProgram(draft.id, structuredClone(draft.weeks));
        expect(mockState.programs[at(draft.id)].approvedBy).toBe(draft.approvedBy);
      }
    } finally {
      mockState.programs.splice(0, mockState.programs.length, ...saved);
    }
  });
});

describe("mock program ids", () => {
  test("a repeated session or exercise id is replaced on save, the first one kept (as the API does)", async () => {
    const wk = (week: number): ProgramWeekDto => ({
      week,
      sessions: [{ id: "s-same", name: "Lower", seq: 1, order: 0, kind: "exercises", exercises: [{ id: "e-same", exerciseId: "ex-squat", order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] }] }],
    });
    const made = await mockApi.createProgram({ clientId: "cl-priya", name: "Ids", weeks: [1, 2].map(wk) });
    const ids = (p: typeof made) => p.weeks.map((w) => [w.sessions[0].id, w.sessions[0].exercises[0].id]);
    expect(ids(made)[0]).toEqual(["s-same", "e-same"]);
    expect(new Set(ids(made).flat()).size).toBe(4);
    const saved = await mockApi.saveProgram(made.id, [1, 2].map(wk));
    expect(ids(saved)[0]).toEqual(["s-same", "e-same"]);
    expect(new Set(ids(saved).flat()).size).toBe(4);
    await mockApi.deleteProgram(made.id);
  });
});
