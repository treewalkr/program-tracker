import { afterAll, describe, expect, test } from "bun:test";
import { localDateOf } from "@pt/shared";
import { mockApi, mockState } from "./api";

const squatWeek = (week: number) => ({
  week,
  sessions: [{ id: crypto.randomUUID(), name: "Lower", seq: 1, order: 0, kind: "exercises" as const, weekday: 1,
    exercises: [{ id: crypto.randomUUID(), exerciseId: "ex-squat", order: 0, prescribedSets: [{ setNumber: 1, type: "working" as const, reps: 5, amrap: false }] }] }],
});
// The demo state is shared by every test file in the run: the members made here leave with this file.
const added: string[] = [];
afterAll(() => {
  mockState.clients = mockState.clients.filter((c) => !added.includes(c.id));
});
/** A live two-week program in its week 1, with nothing logged (its own member, so the demo's logs stay as they are). */
async function liveProgram(week: (n: number) => ReturnType<typeof squatWeek> = squatWeek) {
  const client = await mockApi.createClient({ name: "Week Guard", email: `${crypto.randomUUID()}@test.dev` } as never);
  added.push(client.id);
  const p = await mockApi.createProgram({ clientId: client.id, name: "Guard", weeks: [1, 2].map(week) });
  await mockApi.setProgramStatus(p.id, "active");
  const ask = () => mockApi.generate({ clientId: client.id, providerId: "mock", basedOnProgramId: p.id, targetWeek: 2 });
  return { client, p, ask };
}

describe("mockApi generation and cancellation", () => {
  test("mock generate goes pending-first and can be cancelled during delay", async () => {
    const promise = mockApi.generate({
      clientId: "cl-maya",
      instructions: "test cancel",
    });

    const gens = await mockApi.generations("cl-maya");
    const pending = gens.find((g) => g.status === "pending");
    expect(pending).toBeDefined();
    expect(pending?.draft).toBeNull();

    const cancelled = await mockApi.cancelGeneration(pending!.id);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.draft).toBeNull();

    const result = await promise;
    expect(result.status).toBe("cancelled");
    expect(result.draft).toBeNull();

    const refreshed = await mockApi.generation(pending!.id);
    expect(refreshed.status).toBe("cancelled");
    expect(refreshed.draft).toBeNull();
  });

  test("mock cancelGeneration guards: 404 for unknown, 409 for non-pending", async () => {
    await expect(mockApi.cancelGeneration("non-existent")).rejects.toThrow("generation not found");

    const validated = (await mockApi.generations("cl-maya")).find((g) => g.status === "validated");
    if (validated) {
      await expect(mockApi.cancelGeneration(validated.id)).rejects.toThrow("generation is validated, not pending");
    }
  });
});

describe("mockApi reject", () => {
  test("only a draft still waiting for review can be rejected (409 after approve, or twice)", async () => {
    await expect(mockApi.rejectGeneration("non-existent")).rejects.toThrow("generation not found");

    const approved = await mockApi.generate({ clientId: "cl-maya", providerId: "mock" });
    expect(approved.status).toBe("validated");
    await mockApi.approveGeneration(approved.id);
    await expect(mockApi.rejectGeneration(approved.id, "too late")).rejects.toMatchObject({ status: 409, message: "This draft was already approved." });
    expect((await mockApi.generation(approved.id)).status).toBe("approved");

    const twice = await mockApi.generate({ clientId: "cl-maya", providerId: "mock" });
    await mockApi.rejectGeneration(twice.id, "first");
    await expect(mockApi.rejectGeneration(twice.id, "second")).rejects.toMatchObject({ status: 409, message: "generation is rejected, not validated" });
    expect((await mockApi.generation(twice.id)).rejectReason).toBe("first");
   }, 20_000);
});

describe("mockApi demo switches", () => {
  test("a brief with #fail ends as a provider error with no draft", async () => {
    const row = await mockApi.generate({ clientId: "cl-maya", plannedWeeks: 4, instructions: "Squat focus #fail" });
    expect(row.status).toBe("failed_provider");
    expect(row.draft).toBeNull();
    expect(row.error).toMatch(/stopped responding/);
  });
});

describe("mockApi pendingGenerations", () => {
  test("lists a running generation without its draft, and drops it once settled", async () => {
    const promise = mockApi.generate({ clientId: "cl-maya", instructions: "pending list" });
    const pending = await mockApi.pendingGenerations();
    const row = pending.find((g) => g.clientId === "cl-maya");
    expect(row).toBeDefined();
    expect(Object.keys(row!).sort()).toEqual(["clientId", "clientName", "createdAt", "id", "kind", "targetWeek"]);
    expect(row!.clientName).toBeTruthy();

    const done = await promise;
    expect(done.status).toBe("validated");
    expect((await mockApi.pendingGenerations()).some((g) => g.id === done.id)).toBe(false);
  });
});

describe("mockApi approval places sessions like the API", () => {
  test("block approval: seq per kind in draft order, placed on the client's days", async () => {
    const gen = await mockApi.generate({ clientId: "cl-maya", providerId: "mock" });
    const program = await mockApi.approveGeneration(gen.id);
    const week1 = program.weeks[0].sessions;
    expect(week1.map((s) => `${s.kind}:${s.seq}`)).toEqual(["exercises:1", "exercises:2", "exercises:3", "exercises:4"]);
    const client = (await mockApi.client("cl-maya")).client;
    for (const s of week1) expect(client.trainingDays).toContain(s.weekday!);
    // every week shares week 1's placement
    for (const w of program.weeks) {
      expect(w.sessions.map((s) => s.weekday)).toEqual(week1.map((s) => s.weekday));
    }
  });

  test("week approval keeps the old placement by session key; new sessions are unscheduled", async () => {
    // The mock's week is one session, Session 1: on a week that has it, and on one that only has Session 2.
    const placed = async (seq: number) => {
      const { ask } = await liveProgram((n) => { const w = squatWeek(n); return { ...w, sessions: [{ ...w.sessions[0], seq, weekday: 4 }] }; });
      const after = await mockApi.approveGeneration((await ask()).id);
      return after.weeks[1].sessions.map((s) => [`${s.kind}:${s.seq}`, s.weekday ?? null]);
    };
    const [kept, fresh] = await Promise.all([placed(1), placed(2)]);
    expect(kept).toEqual([["exercises:1", 4]]);
    expect(fresh).toEqual([["exercises:1", null]]);
  }, 20_000);
});

describe("mock week drafts follow the API's week rule", () => {
  test("only the live program's upcoming week can be drafted: any other is a 422", async () => {
    // Jonas is in week 2 of 6: week 3 drafts, week 5 doesn't.
    await expect(mockApi.generate({ clientId: "cl-jonas", providerId: "mock", basedOnProgramId: "pg-jonas-a", targetWeek: 5 })).rejects.toMatchObject({
      status: 422,
      message: "target week must be the upcoming week (week 2 + 1)",
    });
    await expect(mockApi.generate({ clientId: "cl-jonas", providerId: "mock", basedOnProgramId: "pg-jonas-a", targetWeek: 9 })).rejects.toMatchObject({ status: 422 });
    expect((await mockApi.generations("cl-jonas")).some((g) => g.targetWeek === 5)).toBe(false);
  });
});

describe("mock week drafts never overwrite a logged or changed week", () => {
  test("a logged week: approve and a new ask are refused, the week stays", async () => {
    const { client, p, ask } = await liveProgram();
    const gen = await ask();
    const s = p.weeks[1].sessions[0];
    await mockApi.logSession({
      clientId: client.id,
      programId: p.id,
      programSessionId: s.id,
      date: localDateOf(Date.now()),
      sets: [{ exerciseId: "ex-squat", programExerciseId: s.exercises[0].id, setNumber: 1, type: "working", weightKg: 60, reps: 5 }],
    } as never);
    const message = "Week 2 has logged sessions, so a draft can't replace it.";
    await expect(mockApi.approveGeneration(gen.id)).rejects.toMatchObject({ status: 409, message });
    await expect(ask()).rejects.toMatchObject({ status: 422, message });
    await expect(mockApi.reviseGeneration(gen.id, "less volume")).rejects.toMatchObject({ status: 409, message });
    expect((await mockApi.program(p.id)).weeks[1].sessions[0].id).toBe(s.id);
  }, 20_000);

  test("a program saved after the draft: approve is refused", async () => {
    const { p, ask } = await liveProgram();
    const gen = await ask();
    await mockApi.saveProgram(p.id, p.weeks);
    const message = "This program changed after week 2 was drafted. Draft the week again.";
    await expect(mockApi.approveGeneration(gen.id)).rejects.toMatchObject({ status: 409, message });
    await expect(mockApi.chatTurn({ clientId: gen.clientId!, generationId: gen.id, message: "make Friday lighter" })).rejects.toMatchObject({ status: 409, message });
  }, 20_000);
});

describe("mock seed programs", () => {
  test("Maya's block has a stacked weekday and an unscheduled session", async () => {
    const p = await mockApi.program("pg-maya-a");
    const w1 = p.weeks[0].sessions;
    const perDay = new Map<number, number>();
    for (const s of w1) if (s.weekday != null) perDay.set(s.weekday, (perDay.get(s.weekday) ?? 0) + 1);
    expect([...perDay.values()].some((n) => n >= 2)).toBe(true);
    expect(w1.some((s) => s.weekday == null)).toBe(true);
  });
});

describe("mockApi fill (FB-013)", () => {
  test("A/B: W1 and W2 stay the trainer's, W3–W6 are written from them on approve", async () => {
    const wk = (week: number) => ({
      week,
      rotation: week % 2 ? ("A" as const) : ("B" as const),
      sessions: [{ id: crypto.randomUUID(), name: "Lower", seq: 1, order: 0, kind: "exercises" as const, weekday: 1,
        exercises: [{ id: crypto.randomUUID(), exerciseId: week % 2 ? "ex-squat" : "ex-dead", order: 0, prescribedSets: [{ setNumber: 1, type: "working" as const, reps: 5, amrap: false, targetWeightKg: 100 }] }] }],
    });
    const before = await mockApi.createProgram({ clientId: "cl-maya", name: "Fill me", weeks: [1, 2, 3, 4, 5, 6].map(wk) });
    const gen = await mockApi.fillProgram({ clientId: "cl-maya", programId: before.id, providerId: "mock" });
    expect(gen.kind).toBe("fill");
    expect(gen.draft!.weeks.map((w) => `${w.week}${w.rotation}${w.locked ? "*" : ""}`)).toEqual(["1A*", "2B*", "3A", "4B", "5A", "6B"]);
    expect(gen.draft!.weeks[3].sessions[0].exercises[0].exerciseId).toBe("ex-dead");
    const after = await mockApi.approveGeneration(gen.id);
    expect(after.weeks[0]).toEqual(before.weeks[0]);
    expect(after.weeks[1]).toEqual(before.weeks[1]);
    expect(after.weeks[2].sessions[0].exercises[0].prescribedSets[0].targetWeightKg).toBe(102.5);
    expect(after.weeks[2].sessions[0].weekday).toBe(1);
  });

  test("a program saved after the fill was drafted refuses the fill", async () => {
    const wk = (week: number) => ({
      week,
      sessions: [{ id: crypto.randomUUID(), name: "Lower", seq: 1, order: 0, kind: "exercises" as const, weekday: 1,
        exercises: [{ id: crypto.randomUUID(), exerciseId: "ex-squat", order: 0, prescribedSets: [{ setNumber: 1, type: "working" as const, reps: 5, amrap: false }] }] }],
    });
    const before = await mockApi.createProgram({ clientId: "cl-maya", name: "Stale", weeks: [1, 2, 3].map(wk) });
    const gen = await mockApi.fillProgram({ clientId: "cl-maya", programId: before.id, providerId: "mock" });
    await mockApi.saveProgram(before.id, before.weeks);
    await expect(mockApi.approveGeneration(gen.id)).rejects.toThrow("This program changed after the fill was drafted. Draft the fill again.");
  });
});
