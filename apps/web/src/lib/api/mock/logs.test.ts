import { describe, expect, test } from "bun:test";
import { addDays, localDateOf, logToInput } from "@pt/shared";
import { mockApi, mockState } from "./api";
import { DuplicateLogError, type SessionLogInput } from "../types";

const base = async (): Promise<SessionLogInput> => {
  const c = await mockApi.createClient({ name: "ZZ-TEST Dupes", email: "zz-dupes@example.com", goals: null, limitations: null, sessionsPerWeek: null });
  return {
    clientId: c.id,
    programId: "pg-zz-dupes",
    programSessionId: "ps-zz-dupes",
    date: "2026-11-07",
    sets: [{ exerciseId: "ex-squat", setNumber: 1, type: "working", weightKg: 100, reps: 5 }],
  };
};

const mine = (input: SessionLogInput) =>
  mockApi.sessionLogs(input.clientId, input.programId).then((ls) => ls.filter((l) => l.programSessionId === input.programSessionId));

describe("mockApi session log dates", () => {
  test("a date in the future is a 422, like the API; tomorrow gets a day of slack", async () => {
    const input = await base();
    const today = localDateOf(Date.now());
    const err = await mockApi.logSession({ ...input, date: addDays(today, 2) }).catch((e) => e);
    expect(err).toMatchObject({ status: 422, message: "date is in the future" });
    expect((await mine(input)).length).toBe(0);
    expect((await mockApi.logSession({ ...input, date: addDays(today, 1) })).id).toBeString();
  });
});

describe("mockApi session log duplicates", () => {
  test("logSession returns the saved log with its id", async () => {
    const input = await base();
    const saved = await mockApi.logSession(input);
    expect(saved.id).toBeString();
    expect(saved.sets).toHaveLength(1);
    expect((await mine(input)).map((l) => l.id)).toEqual([saved.id]);
  });

  test("the same session again throws DuplicateLogError with the existing log", async () => {
    const input = await base();
    const first = await mockApi.logSession(input);
    const err = await mockApi.logSession(input).catch((e) => e);
    expect(err).toBeInstanceOf(DuplicateLogError);
    expect(err.existing).toEqual({ id: first.id, date: "2026-11-07", setCount: 1, loggedBy: "trainer", enteredBy: "me", others: 0 });
    expect(await mine(input)).toHaveLength(1);
  });

  test("a log without a program session is never a duplicate", async () => {
    const input = { ...(await base()), programSessionId: null };
    await mockApi.logSession(input);
    await mockApi.logSession(input);
    expect((await mockApi.sessionLogs(input.clientId)).length).toBe(2);
  });

  test("add keeps both; replace leaves only the new log", async () => {
    const input = await base();
    await mockApi.logSession(input);
    await mockApi.logSession({ ...input, onDuplicate: "add" });
    expect(await mine(input)).toHaveLength(2);
    const replaced = await mockApi.logSession({
      ...input,
      onDuplicate: "replace",
      sets: [
        { exerciseId: "ex-squat", setNumber: 1, type: "working", weightKg: 105, reps: 5 },
        { exerciseId: "ex-squat", setNumber: 2, type: "working", weightKg: 105, reps: 4 },
      ],
    });
    const left = await mine(input);
    expect(left.map((l) => l.id)).toEqual([replaced.id]);
    expect(left[0].sets.map((s) => s.reps)).toEqual([5, 4]);
  });

  test("replace with a log named removes only that one; a name that's gone is a 409", async () => {
    const input = await base();
    const first = await mockApi.logSession(input);
    const second = await mockApi.logSession({ ...input, date: "2026-11-09", onDuplicate: "add" });
    const asked = await mockApi.logSession(input).catch((e) => e);
    expect(asked.existing).toMatchObject({ id: second.id, others: 1 });
    const fixed = await mockApi.logSession({ ...input, date: "2026-11-09", onDuplicate: "replace", expectedLogId: second.id });
    expect(fixed.replaced.map((l) => l.id)).toEqual([second.id]);
    expect((await mine(input)).map((l) => l.id)).toEqual([fixed.id, first.id]);
    const stale = await mockApi.logSession({ ...input, onDuplicate: "replace", expectedLogId: second.id }).catch((e) => e);
    expect(stale).toBeInstanceOf(DuplicateLogError);
    expect(await mine(input)).toHaveLength(2);
  });

  test("two logs on one day: the one saved last is the newest", async () => {
    const input = await base();
    const first = await mockApi.logSession(input);
    const second = await mockApi.logSession({ ...input, onDuplicate: "add" });
    expect((await mockApi.logSession(input).catch((e) => e)).existing.id).toBe(second.id);
    expect((await mine(input)).map((l) => l.id)).toEqual([second.id, first.id]);
  });

  test("deleteSessionLog removes the log; a second delete throws", async () => {
    const input = await base();
    const saved = await mockApi.logSession(input);
    await mockApi.deleteSessionLog(saved.id);
    expect(await mine(input)).toHaveLength(0);
    expect(mockApi.deleteSessionLog(saved.id)).rejects.toThrow("log not found");
  });
});

describe("mockApi session log readiness and flags", () => {
  const pain = { programExerciseId: null, exerciseId: "ex-squat", kind: "pain" as const, note: "knee twinge" };

  test("stores and returns readiness and flags; empty ones read as null", async () => {
    const input = { ...(await base()), programSessionId: null };
    const saved = await mockApi.logSession({ ...input, readiness: { sleep: 2, soreness: 4 }, flags: [pain] });
    expect(saved.readiness).toEqual({ sleep: 2, soreness: 4 });
    expect(saved.flags).toEqual([pain]);
    const plain = await mockApi.logSession({ ...input, readiness: {}, flags: [] });
    expect(plain.readiness).toBeNull();
    expect(plain.flags).toBeNull();
    const listed = await mockApi.sessionLogs(input.clientId);
    expect(listed.find((l) => l.id === saved.id)?.flags).toEqual([pain]);
    expect(listed.find((l) => l.id === plain.id)?.readiness).toBeNull();
  });

  test("replace carries the new log's readiness and flags; delete drops them", async () => {
    const input = await base();
    await mockApi.logSession({ ...input, readiness: { sleep: 5 } });
    const replaced = await mockApi.logSession({ ...input, onDuplicate: "replace", readiness: { soreness: 3 }, flags: [pain] });
    const left = await mine(input);
    expect(left).toHaveLength(1);
    expect(left[0].readiness).toEqual({ soreness: 3 });
    expect(left[0].flags).toEqual([pain]);
    await mockApi.deleteSessionLog(replaced.id);
    expect(await mine(input)).toHaveLength(0);
  });

  test("a pain flag shows as a pain-flag signal on the Overview feed", async () => {
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const input = { ...(await base()), programSessionId: null, date };
    await mockApi.logSession({ ...input, flags: [pain] });
    const signals = await mockApi.notifications();
    const signal = signals.find((s) => s.kind === "pain-flag" && s.clientId === input.clientId);
    expect(signal?.id).toBe(`pain-flag:${input.clientId}:ex-squat:${date}`);
    expect(signal?.evidence).toContain("“knee twinge”");
  });

  test("replace returns the removed log; writing it back with logToInput restores it", async () => {
    const input = await base();
    const original = await mockApi.logSession({
      ...input,
      date: "2026-11-05",
      notes: "grindy",
      perceivedEnergy: 6,
      readiness: { sleep: 2, soreness: 4 },
      flags: [{ programExerciseId: "pe-1", exerciseId: "ex-squat", kind: "pain", note: "left knee" }],
      sets: [
        { programExerciseId: "pe-1", exerciseId: "ex-squat", setNumber: 1, type: "working", weightKg: 100, reps: 5, rpe: 8.5 },
        { programExerciseId: null, exerciseId: "ex-squat", setNumber: 2, type: "backoff", reps: 12 },
      ],
    });
    expect(original.replaced).toEqual([]);
    const [before] = await mine(input);
    const replacing = await mockApi.logSession({ ...input, onDuplicate: "replace" });
    expect(replacing.replaced).toEqual([{ ...before, restore: expect.any(String) }]);

    await mockApi.logSession(logToInput(replacing.replaced[0]));
    await mockApi.deleteSessionLog(replacing.id);
    const after = await mine(input);
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual(before);
  });

  test("a trainer replace keeps the coach's review; Undo puts it back on the original, once", async () => {
    const input = await base();
    const original = await mockApi.logSession({ ...input, notes: "first" });
    await mockApi.reviewSessionLog(original.id, { reviewed: true, feedback: "Bar speed looked good" });
    const [before] = await mine(input);

    const replacing = await mockApi.logSession({ ...input, notes: "fixed", onDuplicate: "replace" });
    expect(replacing).toMatchObject({ trainerFeedback: "Bar speed looked good", reviewedAt: before.reviewedAt, reviewedBy: "me" });
    expect(replacing.replaced).toEqual([{ ...before, restore: expect.any(String) }]);

    await mockApi.logSession(logToInput(replacing.replaced[0]));
    await mockApi.deleteSessionLog(replacing.id);
    const after = await mine(input);
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual(before);
  });
});

describe("mockApi Undo after replacing the member's own log", () => {
  test("it comes back as the member's, with its duration, as-planned marks and prescription snapshot", async () => {
    const input = await base();
    const first = await mockApi.logSession({ ...input, durationMin: 52, sets: [{ ...input.sets[0], asPlanned: true }] });
    const stored = mockState.logs.find((l) => l.sessionLogId === first.id)!;
    Object.assign(stored, { loggedBy: "client", enteredBy: null, prescription: { programVersion: 1, session: { id: input.programSessionId } } });
    const [before] = await mine(input);
    expect(before).toMatchObject({ loggedBy: "client", durationMin: 52 });
    const replacing = await mockApi.logSession({ ...input, onDuplicate: "replace", expectedLogId: first.id });
    await mockApi.logSession(logToInput(replacing.replaced[0]));
    await mockApi.deleteSessionLog(replacing.id);
    expect(await mine(input)).toEqual([before]);
  });

  test("a made-up restore counts for nothing: an ordinary save, the trainer's own", async () => {
    const input = { ...logToInput((await mockApi.sessionLogs("cl-maya"))[0]), onDuplicate: "add" as const };
    const saved = await mockApi.logSession({ ...input, restore: "made-up" });
    expect(saved.loggedBy).toBe("trainer");
    await mockApi.deleteSessionLog(saved.id);
  });
});

describe("mockApi movement prep on a log (same rule as the API)", () => {
  const sets = [{ setNumber: 1, type: "working" as const, reps: 5, amrap: false }];
  const setup = async () => {
    const input = { ...(await base()), programId: `pg-zz-prep-${crypto.randomUUID()}`, programSessionId: "ps-zz-prep" };
    mockState.programs.push({
      id: input.programId,
      clientId: input.clientId,
      version: 1,
      weeks: [
        {
          week: 1,
          sessions: [
            {
              id: "ps-zz-prep", name: "Day", seq: 1, order: 0, kind: "exercises",
              exercises: [
                { id: "pp-1", exerciseId: "ex-squat", order: 0, block: "prep", prescribedSets: sets },
                { id: "pp-2", exerciseId: "ex-squat", order: 1, block: "prep", prescribedSets: sets },
                { id: "pm-1", exerciseId: "ex-squat", order: 2, prescribedSets: sets },
              ],
            },
          ],
        },
      ],
    } as never);
    return input;
  };

  test("a set on a prep slot is a 422", async () => {
    const input = await setup();
    const err = await mockApi.logSession({ ...input, sets: [{ ...input.sets[0], programExerciseId: "pp-1" }] }).catch((e) => e);
    expect(err.status).toBe(422);
  });

  test("keeps only the session's prep ticks", async () => {
    const input = await setup();
    const saved = await mockApi.logSession({ ...input, sets: [{ ...input.sets[0], programExerciseId: "pm-1" }], prepDone: ["pm-1", "pp-2", "nope"] });
    expect(saved.prepDone).toEqual(["pp-2"]);
  });
});
