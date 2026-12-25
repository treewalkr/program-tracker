import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { clients, db, exercises, programs, sessionLogs, setLogs, trainers } from "@pt/db";
import { addDays, localDateOf, MAX_MAIN_EXERCISES } from "@pt/shared";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { CLIENT_COOKIE, createClientSession } from "./lib/client-auth";
import { app } from "./app";
import { getDefaultTrainerId } from "./lib/trainer";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select({ id: trainers.id }).from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping log limit tests");
}

const today = localDateOf(Date.now());

/** What one log may hold, the same whoever saves it: the coach's sheet and the member's portal. */
describe.skipIf(!dbUp)("a log's limits, from both loggers", () => {
  let clientId = "";
  let programId = "";
  let plank = "";
  let hang = "";
  let token = "";
  const session = crypto.randomUUID();
  const nextWeek = crypto.randomUUID();
  const holdSlot = crypto.randomUUID();
  const liftSlot = crypto.randomUUID();

  const post = async (path: string, body: unknown, cookie?: string) => {
    const res = await app.handle(
      new Request(`http://local${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(cookie ? { cookie: `${CLIENT_COOKIE}=${cookie}` } : {}) },
        body: JSON.stringify(body),
      }),
    );
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  };
  type SetIn = { programExerciseId: string | null; exerciseId: string; setNumber: number; reps: number };
  /** The same sets as the coach, then as the member (their log is cleared in between). */
  const both = async (sets: SetIn[]) => {
    await db.delete(sessionLogs).where(eq(sessionLogs.clientId, clientId));
    const coach = await post("/v1/logs/sessions", { clientId, programId, programSessionId: session, date: today, sets });
    await db.delete(sessionLogs).where(eq(sessionLogs.clientId, clientId));
    const member = await post("/v1/portal/logs", { programSessionId: session, date: today, sets }, token);
    return [coach, member];
  };
  const savedReps = async (id: string) =>
    (await db.select().from(setLogs).where(eq(setLogs.sessionLogId, id))).sort((a, b) => a.setNumber - b.setNumber).map((s) => s.reps);

  beforeAll(async () => {
    const trainerId = (await getDefaultTrainerId())!;
    const [p, h] = await db.select({ id: exercises.id }).from(exercises).limit(2);
    plank = p.id;
    hang = h.id;
    const [c] = await db.insert(clients).values({ trainerId, name: "Limit Client", portalEnabledAt: new Date() }).returning();
    clientId = c.id;
    const [pg] = await db
      .insert(programs)
      .values({
        trainerId,
        clientId,
        name: "Limits",
        status: "active",
        startsOn: addDays(today, -1),
        activatedAt: new Date(Date.now() - 86_400_000),
        sessions: [
          {
            week: 1,
            sessions: [
              {
                id: session,
                name: "Day A",
                seq: 1,
                order: 0,
                kind: "exercises",
                exercises: [
                  { id: holdSlot, exerciseId: plank, order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 0, amrap: false, durationSeconds: 300 }] },
                  { id: liftSlot, exerciseId: plank, order: 1, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] },
                ],
              },
            ],
          },
          { week: 2, sessions: [{ id: nextWeek, name: "Day A", seq: 1, order: 0, kind: "exercises", exercises: [{ id: crypto.randomUUID(), exerciseId: plank, order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] }] }] },
        ] as never,
      })
      .returning();
    programId = pg.id;
    token = (await createClientSession(clientId)).token;
  });
  afterAll(async () => {
    await db.delete(clients).where(inArray(clients.id, [clientId]));
  });

  test("a slot prescribed in seconds takes up to an hour: its own exercise, a swap, an added set", async () => {
    const sets = [
      { programExerciseId: holdSlot, exerciseId: plank, setNumber: 1, reps: 300 },
      { programExerciseId: holdSlot, exerciseId: hang, setNumber: 2, reps: 3600 },
    ];
    for (const r of await both(sets)) expect(r.status).toBe(201);
    const [log] = await db.select({ id: sessionLogs.id }).from(sessionLogs).where(eq(sessionLogs.clientId, clientId));
    expect(await savedReps(log.id)).toEqual([300, 3600]);
  });

  test("the member's later edit keeps how long the session took, unless it carries a new time", async () => {
    await db.delete(sessionLogs).where(eq(sessionLogs.clientId, clientId));
    const save = (over: object) => post("/v1/portal/logs", { programSessionId: session, date: today, sets: [{ programExerciseId: liftSlot, exerciseId: plank, setNumber: 1, reps: 5 }], ...over }, token);
    const minutes = async () => (await db.select().from(sessionLogs).where(eq(sessionLogs.clientId, clientId))).map((l) => l.durationMin);
    expect((await save({ durationMin: 52 })).status).toBe(201);
    expect((await save({ onDuplicate: "replace", notes: "fixed a typo" })).status).toBe(201);
    expect(await minutes()).toEqual([52]);
    expect((await save({ onDuplicate: "replace", durationMin: 61 })).status).toBe(201);
    expect(await minutes()).toEqual([61]);
  });

  test("a log holds every set a session can: 20 exercises of 20 sets, and no more", async () => {
    const full = Array.from({ length: MAX_MAIN_EXERCISES * 20 }, (_, i) => ({ programExerciseId: liftSlot, exerciseId: plank, setNumber: (i % 20) + 1, reps: 5 }));
    for (const r of await both(full)) expect(r.status).toBe(201);
    const [log] = await db.select({ id: sessionLogs.id }).from(sessionLogs).where(eq(sessionLogs.clientId, clientId));
    expect(await savedReps(log.id)).toHaveLength(400);
    for (const r of await both([...full, full[0]])) expect(r.status).toBe(422);
  });

  test("a session the coach took out of the program is refused in its own words, not as an old week", async () => {
    const sets = [{ programExerciseId: liftSlot, exerciseId: plank, setNumber: 1, reps: 5 }];
    const gone = await post("/v1/portal/logs", { programSessionId: crypto.randomUUID(), date: today, sets }, token);
    expect([gone.status, gone.body.error]).toEqual([422, "this session isn't in your program any more"]);
    const later = await post("/v1/portal/logs", { programSessionId: nextWeek, date: today, sets }, token);
    expect([later.status, later.body.error]).toEqual([422, "only this week's and last week's sessions can be logged"]);
  });

  test("the coach swaps the exercise after the member logged it: the log names what was done, and still saves", async () => {
    await db.delete(sessionLogs).where(eq(sessionLogs.clientId, clientId));
    const sets = [{ programExerciseId: holdSlot, exerciseId: plank, setNumber: 1, reps: 300 }, { programExerciseId: holdSlot, exerciseId: plank, setNumber: 2, reps: 240 }];
    expect((await post("/v1/portal/logs", { programSessionId: session, date: today, sets }, token)).status).toBe(201);
    const [before] = await db.select().from(programs).where(eq(programs.id, programId));
    const sessions = structuredClone(before.sessions);
    const slot = sessions[0].sessions[0].exercises.find((e) => e.id === holdSlot)!;
    slot.exerciseId = hang;
    slot.prescribedSets = [{ setNumber: 1, type: "working", reps: 8, amrap: false }];
    await db.update(programs).set({ sessions }).where(eq(programs.id, programId));
    try {
      const read = async () => {
        const res = await app.handle(new Request("http://local/v1/portal/week", { headers: { cookie: `${CLIENT_COOKIE}=${token}` } }));
        return ((await res.json()) as any).weeks[0].sessions.find((s: any) => s.id === session).log.entry;
      };
      const entry = await read();
      const asDone = [{ exerciseId: plank, reps: 300, timed: true }, { exerciseId: plank, reps: 240, timed: true, extra: true }];
      expect(entry.sets).toMatchObject(asDone);
      const [{ name }] = await db.select({ name: exercises.name }).from(exercises).where(eq(exercises.id, plank));
      expect(entry.exerciseNames).toEqual({ [plank]: name });
      // the hold was seconds when it was logged: correcting the log still takes it
      expect((await post("/v1/portal/logs", { programSessionId: session, date: today, sets, onDuplicate: "replace" }, token)).status).toBe(201);
      // and again: the corrected log still says they were seconds
      expect((await read()).sets).toMatchObject(asDone);
      expect((await post("/v1/portal/logs", { programSessionId: session, date: today, sets, onDuplicate: "replace" }, token)).status).toBe(201);
    } finally {
      await db.update(programs).set({ sessions: before.sessions }).where(eq(programs.id, programId));
    }
  });

  test("the coach takes the exercise out after the member logged it: the log names it, and keeps its seconds through every correction", async () => {
    await db.delete(sessionLogs).where(eq(sessionLogs.clientId, clientId));
    const sets = [{ programExerciseId: holdSlot, exerciseId: hang, setNumber: 1, reps: 45 }, { programExerciseId: liftSlot, exerciseId: plank, setNumber: 1, reps: 5 }];
    expect((await post("/v1/portal/logs", { programSessionId: session, date: today, sets }, token)).status).toBe(201);
    const [before] = await db.select().from(programs).where(eq(programs.id, programId));
    const sessions = structuredClone(before.sessions);
    sessions[0].sessions[0].exercises = sessions[0].sessions[0].exercises.filter((e) => e.id !== holdSlot);
    await db.update(programs).set({ sessions }).where(eq(programs.id, programId));
    try {
      const [{ name }] = await db.select({ name: exercises.name }).from(exercises).where(eq(exercises.id, hang));
      for (let i = 0; i < 2; i++) {
        const res = await app.handle(new Request("http://local/v1/portal/week", { headers: { cookie: `${CLIENT_COOKIE}=${token}` } }));
        const entry = ((await res.json()) as any).weeks[0].sessions.find((s: any) => s.id === session).log.entry;
        expect(entry.exerciseNames).toEqual({ [hang]: name });
        expect(entry.sets.find((s: any) => s.programExerciseId === holdSlot)).toMatchObject({ exerciseId: hang, reps: 45, timed: true });
        expect((await post("/v1/portal/logs", { programSessionId: session, date: today, sets, onDuplicate: "replace" }, token)).status).toBe(201);
      }
    } finally {
      await db.update(programs).set({ sessions: before.sessions }).where(eq(programs.id, programId));
    }
  });

  test("the coach swaps an exercise the member had skipped: the log still names the one it was", async () => {
    await db.delete(sessionLogs).where(eq(sessionLogs.clientId, clientId));
    const body = { programSessionId: session, date: today, sets: [{ programExerciseId: liftSlot, exerciseId: plank, setNumber: 1, reps: 5 }], flags: [{ programExerciseId: holdSlot, exerciseId: hang, kind: "skipped", reason: "pain" }] };
    // the slot holds the plank: the skip was given for what stood there before
    expect((await post("/v1/portal/logs", body, token)).status).toBe(201);
    const res = await app.handle(new Request("http://local/v1/portal/week", { headers: { cookie: `${CLIENT_COOKIE}=${token}` } }));
    const entry = ((await res.json()) as any).weeks[0].sessions.find((s: any) => s.id === session).log.entry;
    const [{ name }] = await db.select({ name: exercises.name }).from(exercises).where(eq(exercises.id, hang));
    expect(entry).toMatchObject({ flags: body.flags, exerciseNames: { [hang]: name } });
  });

  test("the coach turns the hold into reps after the member logged it: the member can correct the log, and again", async () => {
    await db.delete(sessionLogs).where(eq(sessionLogs.clientId, clientId));
    const sets = [{ programExerciseId: holdSlot, exerciseId: plank, setNumber: 1, reps: 300 }];
    expect((await post("/v1/portal/logs", { programSessionId: session, date: today, sets }, token)).status).toBe(201);
    const [before] = await db.select().from(programs).where(eq(programs.id, programId));
    const sessions = structuredClone(before.sessions);
    sessions[0].sessions[0].exercises.find((e) => e.id === holdSlot)!.prescribedSets = [{ setNumber: 1, type: "working", reps: 8, amrap: false }];
    await db.update(programs).set({ sessions }).where(eq(programs.id, programId));
    try {
      for (let i = 0; i < 2; i++) {
        expect((await post("/v1/portal/logs", { programSessionId: session, date: today, sets, notes: `note ${i}`, onDuplicate: "replace" }, token)).status).toBe(201);
      }
    } finally {
      await db.update(programs).set({ sessions: before.sessions }).where(eq(programs.id, programId));
      await db.delete(sessionLogs).where(eq(sessionLogs.clientId, clientId));
    }
  });

  test("every other set stops at 200, and the refusal names the set and why", async () => {
    const sets = [
      { programExerciseId: liftSlot, exerciseId: plank, setNumber: 1, reps: 200 },
      { programExerciseId: liftSlot, exerciseId: plank, setNumber: 2, reps: 201 },
      { programExerciseId: null, exerciseId: plank, setNumber: 1, reps: 300 },
    ];
    for (const r of await both(sets)) {
      expect(r.status).toBe(422);
      expect(r.body.error).toBe("invalid log");
      const items = r.body.issues.properties.sets.items;
      expect(items[0] ?? null).toBeNull();
      expect(items[1].properties.reps.errors[0]).toContain("up to 200 reps");
      expect(items[2].properties.reps.errors[0]).toContain("up to 200 reps");
    }
    expect((await both([{ programExerciseId: holdSlot, exerciseId: plank, setNumber: 1, reps: 3601 }])).map((r) => r.status)).toEqual([422, 422]);
    expect(await db.select().from(sessionLogs).where(eq(sessionLogs.clientId, clientId))).toHaveLength(0);
  });
});
