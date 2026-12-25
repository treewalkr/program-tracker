import { describe, expect, test, afterAll } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { db, trainers, trainingGoals, clients, programs, programExamples, sessionLogs } from "@pt/db";
import { addDays, localDateOf } from "@pt/shared";
import { getDefaultTrainerId } from "./lib/trainer";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { app } from "./app";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select().from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping program validation tests");
}

const call = async (method: string, path: string, body?: unknown) => {
  const res = await app.handle(
    new Request(`http://local${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};

/** Smallest valid weeks document: one exercise session with one set. */
const weeksWith = (exerciseId: string) => [
  {
    week: 1,
    sessions: [
      {
        id: crypto.randomUUID(),
        name: "Day A",
        seq: 1,
        order: 0,
        kind: "exercises",
        exercises: [
          { id: crypto.randomUUID(), exerciseId, order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5 }] },
        ],
      },
    ],
  },
];

describe.skipIf(!dbUp)("program body validation", () => {
  const ids: string[] = [];
  let weeks: unknown[] = [];
  afterAll(async () => {
    if (ids.length) await db.delete(programs).where(inArray(programs.id, ids));
  });

  test("create returns the program with weeks and server-owned fields", async () => {
    const squat = await call("GET", "/v1/exercises?q=squat");
    weeks = weeksWith(squat.body[0].id);
    const { status, body } = await call("POST", "/v1/programs", { name: "Validation", weeks });
    expect(status).toBe(201);
    expect(body).toMatchObject({ name: "Validation", status: "draft", version: 1 });
    expect(body.weeks).toHaveLength(1);
    expect(body.sessions).toBeUndefined();
    ids.push(body.id);
  });

  test("create refuses an over-length name, description or direction, and a missing name", async () => {
    expect((await call("POST", "/v1/programs", { name: "x".repeat(161), weeks })).status).toBe(422);
    expect((await call("POST", "/v1/programs", { name: "", weeks })).status).toBe(422);
    expect((await call("POST", "/v1/programs", { weeks })).status).toBe(422);
    expect((await call("POST", "/v1/programs", { name: "ok", weeks, description: "x".repeat(2001) })).status).toBe(422);
    expect((await call("POST", "/v1/programs", { name: "ok", weeks, direction: "x".repeat(501) })).status).toBe(422);
  });

  test("create and edit refuse a cardio session with no workload (and an inverted HR band)", async () => {
    const cardioWeeks = (cardio: unknown) => [
      { week: 1, sessions: [{ id: crypto.randomUUID(), name: "Cardio 1", seq: 1, order: 0, kind: "cardio", cardio }] },
    ];
    const bare = await call("POST", "/v1/programs", { name: "ok", weeks: cardioWeeks({ modality: "Run" }) });
    expect(bare.status).toBe(422);
    const band = cardioWeeks({ modality: "Run", durationMin: 30, hrBpm: { min: 160, max: 140 } });
    expect((await call("POST", "/v1/programs", { name: "ok", weeks: band })).status).toBe(422);
    expect((await call("PUT", `/v1/programs/${ids[0]}`, { weeks: cardioWeeks({ modality: "Run" }) })).status).toBe(422);
    const intervals = cardioWeeks({
      modality: "Run",
      intervals: [{ id: "w", type: "work", repeat: 4, durationSec: 180, recovery: { durationSec: 120 } }],
    });
    const ok = await call("POST", "/v1/programs", { name: "Intervals", weeks: intervals });
    expect(ok.status).toBe(201);
    expect(ok.body.weeks[0].sessions[0].cardio.intervals[0]).toMatchObject({ type: "work", repeat: 4 });
    ids.push(ok.body.id);
  });

  test("create refuses a client id that is not a uuid", async () => {
    expect((await call("POST", "/v1/programs", { name: "ok", weeks, clientId: "nope" })).status).toBe(422);
  });

  test("status refuses an unknown value; direction refuses over-length text and a missing field", async () => {
    const id = ids[0];
    expect((await call("PATCH", `/v1/programs/${id}/status`, { status: "deleted" })).status).toBe(422);
    expect((await call("PATCH", `/v1/programs/${id}/direction`, { direction: "x".repeat(501) })).status).toBe(422);
    expect((await call("PATCH", `/v1/programs/${id}/direction`, {})).status).toBe(422);
    expect((await call("PUT", `/v1/programs/${id}`, { weeks, direction: "x".repeat(501) })).status).toBe(422);
  });

  test("status and direction updates still apply", async () => {
    const id = ids[0];
    const dir = await call("PATCH", `/v1/programs/${id}/direction`, { direction: "heavier" });
    expect(dir.status).toBe(200);
    expect(dir.body.direction).toBe("heavier");
    const st = await call("PATCH", `/v1/programs/${id}/status`, { status: "archived" });
    expect(st.status).toBe(200);
    expect(st.body.status).toBe("archived");
  });
});

describe.skipIf(!dbUp)("when Week 1 starts (startsOn)", () => {
  const ids: string[] = [];
  const today = localDateOf(Date.now());
  let weeks: unknown[] = [];
  /** A draft with `n` weeks. */
  const draft = async (n = 1) => {
    const doc = Array.from({ length: n }, (_, i) => ({ ...(weeks[0] as object), week: i + 1, sessions: (weeks[0] as any).sessions.map((s: any) => ({ ...s, id: crypto.randomUUID() })) }));
    const r = await call("POST", "/v1/programs", { name: "Start date", weeks: doc });
    ids.push(r.body.id);
    return r.body.id as string;
  };
  afterAll(async () => {
    if (ids.length) await db.delete(programs).where(inArray(programs.id, ids));
  });

  test("activation saves startsOn and stamps activatedAt", async () => {
    const squat = await call("GET", "/v1/exercises?q=squat");
    weeks = weeksWith(squat.body[0].id);
    const id = await draft(6);
    const monday = addDays(today, 5);
    const r = await call("PATCH", `/v1/programs/${id}/status`, { status: "active", startsOn: monday });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: "active", startsOn: monday });
    expect(r.body.activatedAt).toBeTruthy();
  });

  test("activation without startsOn (the previous web) leaves it null", async () => {
    const id = await draft();
    const r = await call("PATCH", `/v1/programs/${id}/status`, { status: "active" });
    expect(r.status).toBe(200);
    expect(r.body.startsOn).toBeNull();
    expect(r.body.activatedAt).toBeTruthy();
  });

  test("activation refuses a bad, too early or too late date, and startsOn on another status", async () => {
    const id = await draft(2);
    const bad = await call("PATCH", `/v1/programs/${id}/status`, { status: "active", startsOn: "2026-02-30" });
    expect(bad.status).toBe(422);
    expect((await call("PATCH", `/v1/programs/${id}/status`, { status: "active", startsOn: "soon" })).status).toBe(422);
    // A 2-week block can start no earlier than 13 days ago.
    expect((await call("PATCH", `/v1/programs/${id}/status`, { status: "active", startsOn: addDays(today, -14) })).status).toBe(422);
    expect((await call("PATCH", `/v1/programs/${id}/status`, { status: "active", startsOn: addDays(today, 57) })).status).toBe(422);
    expect((await call("PATCH", `/v1/programs/${id}/status`, { status: "archived", startsOn: today })).status).toBe(422);
    const [row] = await db.select().from(programs).where(inArray(programs.id, [id]));
    expect(row.status).toBe("draft");
    expect((await call("PATCH", `/v1/programs/${id}/status`, { status: "active", startsOn: addDays(today, -13) })).status).toBe(200);
  });

  test("starts-on moves an active program's start", async () => {
    const id = await draft(6);
    await call("PATCH", `/v1/programs/${id}/status`, { status: "active" });
    const earlier = addDays(today, -14);
    const r = await call("PATCH", `/v1/programs/${id}/starts-on`, { startsOn: earlier });
    expect(r.status).toBe(200);
    expect(r.body.startsOn).toBe(earlier);
  });

  test("starts-on 422s: bad date, too early, too late, missing, a draft", async () => {
    const id = await draft(2);
    expect((await call("PATCH", `/v1/programs/${id}/starts-on`, { startsOn: today })).status).toBe(422); // draft
    await call("PATCH", `/v1/programs/${id}/status`, { status: "active" });
    expect((await call("PATCH", `/v1/programs/${id}/starts-on`, { startsOn: "2026-13-01" })).status).toBe(422);
    expect((await call("PATCH", `/v1/programs/${id}/starts-on`, { startsOn: addDays(today, -14) })).status).toBe(422);
    expect((await call("PATCH", `/v1/programs/${id}/starts-on`, { startsOn: addDays(today, 57) })).status).toBe(422);
    expect((await call("PATCH", `/v1/programs/${id}/starts-on`, {})).status).toBe(422);
    expect((await call("PATCH", `/v1/programs/${id}/starts-on`, { startsOn: null })).status).toBe(422);
    expect((await call("PATCH", `/v1/programs/${crypto.randomUUID()}/starts-on`, { startsOn: today })).status).toBe(404);
  });
});

describe.skipIf(!dbUp)("saving from a stale version (baseVersion)", () => {
  const ids: string[] = [];
  let weeks: unknown[] = [];
  afterAll(async () => {
    if (ids.length) await db.delete(programs).where(inArray(programs.id, ids));
  });
  const fresh = async () => {
    const squat = await call("GET", "/v1/exercises?q=squat");
    weeks = weeksWith(squat.body[0].id);
    const { body } = await call("POST", "/v1/programs", { name: "Stale", weeks });
    ids.push(body.id);
    return body.id as string;
  };

  test("a save from an older version is refused and leaves the program alone", async () => {
    const id = await fresh();
    expect((await call("PUT", `/v1/programs/${id}`, { weeks, direction: "tab A", baseVersion: 1 })).body.version).toBe(2);
    const stale = await call("PUT", `/v1/programs/${id}`, { weeks, direction: "tab B", baseVersion: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe("This program changed since you opened it. Reload to see the latest.");
    const now = await call("GET", `/v1/programs/${id}`);
    expect(now.body).toMatchObject({ version: 2, direction: "tab A" });
  });

  test("a save from the current version goes through", async () => {
    const id = await fresh();
    const res = await call("PUT", `/v1/programs/${id}`, { weeks, baseVersion: 1 });
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(2);
  });

  test("a save without baseVersion still overwrites (older web builds)", async () => {
    const id = await fresh();
    await call("PUT", `/v1/programs/${id}`, { weeks });
    const res = await call("PUT", `/v1/programs/${id}`, { weeks });
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(3);
  });

  test("two saves racing from the same version: one wins, one is refused", async () => {
    const id = await fresh();
    const results = await Promise.all(
      ["tab A", "tab B", "tab C"].map((direction) => call("PUT", `/v1/programs/${id}`, { weeks, direction, baseVersion: 1 }))
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    const now = await call("GET", `/v1/programs/${id}`);
    expect(now.body.version).toBe(2);
  });

  test("baseVersion must be a whole number", async () => {
    const id = await fresh();
    expect((await call("PUT", `/v1/programs/${id}`, { weeks, baseVersion: 1.5 })).status).toBe(422);
  });
});

describe.skipIf(!dbUp)("activating a member's program", () => {
  test("activations at the same moment leave exactly one active program", async () => {
    const [member] = await db.insert(clients).values({ trainerId: await getDefaultTrainerId(), name: "ZZ-TEST Two Activations", email: `zz-activate-${crypto.randomUUID()}@test.dev` }).returning();
    try {
      const squat = await call("GET", "/v1/exercises?q=squat");
      const ids: string[] = [];
      for (let i = 0; i < 4; i++) ids.push((await call("POST", "/v1/programs", { name: `Block ${i}`, clientId: member.id, weeks: weeksWith(squat.body[0].id) })).body.id);
      // A few rounds: every program is put back to draft, then all are activated at once.
      for (let round = 0; round < 5; round++) {
        await db.update(programs).set({ status: "draft" }).where(eq(programs.clientId, member.id));
        const res = await Promise.all(ids.map((id) => call("PATCH", `/v1/programs/${id}/status`, { status: "active" })));
        expect(res.map((r) => r.status)).toEqual([200, 200, 200, 200]);
        const rows = await db.select({ status: programs.status }).from(programs).where(eq(programs.clientId, member.id));
        expect(rows.map((r) => r.status).sort()).toEqual(["active", "archived", "archived", "archived"]);
      }
    } finally {
      await db.delete(clients).where(eq(clients.id, member.id));
    }
  });
});

describe.skipIf(!dbUp)("session and exercise ids in a saved program", () => {
  test("a repeated or non-UUID id is replaced; the first occurrence keeps its own, so its log stays linked", async () => {
    const [member] = await db.insert(clients).values({ trainerId: await getDefaultTrainerId(), name: "ZZ-TEST Ids", email: `zz-ids-${crypto.randomUUID()}@test.dev` }).returning();
    try {
      const squat = (await call("GET", "/v1/exercises?q=squat")).body[0].id;
      const [w1] = weeksWith(squat);
      const kept = w1.sessions[0];
      const w2 = { ...structuredClone(w1), week: 2 };
      const w3 = { ...structuredClone(w1), week: 3 };
      w3.sessions[0].id = "s1" as never;
      w3.sessions[0].exercises[0].id = "e1" as never;
      const allIds = (weeks: any[]) => weeks.flatMap((w) => w.sessions.flatMap((s: any) => [s.id, ...s.exercises.map((e: any) => e.id)]));

      const made = await call("POST", "/v1/programs", { name: "Ids", clientId: member.id, weeks: [w1, w2, w3] });
      expect(made.status).toBe(201);
      expect(made.body.weeks[0]).toMatchObject({ sessions: [{ id: kept.id, exercises: [{ id: kept.exercises[0].id }] }] });
      const ids = allIds(made.body.weeks);
      expect(new Set(ids).size).toBe(6);
      for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);

      // Good ids are never touched, and an edit is read the same way.
      const same = await call("PUT", `/v1/programs/${made.body.id}`, { weeks: made.body.weeks });
      expect(allIds(same.body.weeks)).toEqual(ids);
      const edited = await call("PUT", `/v1/programs/${made.body.id}`, { weeks: [w1, w2, w3] });
      expect(edited.status).toBe(200);
      expect(new Set(allIds(edited.body.weeks)).size).toBe(6);
      expect(edited.body.weeks[0].sessions[0].id).toBe(kept.id);

      // The log API takes every session of the saved program.
      const last = edited.body.weeks[2].sessions[0];
      const log = await call("POST", "/v1/logs/sessions", {
        clientId: member.id,
        programId: made.body.id,
        programSessionId: last.id,
        date: localDateOf(Date.now()),
        sets: [{ exerciseId: squat, programExerciseId: last.exercises[0].id, setNumber: 1, type: "working", weightKg: 60, reps: 5 }],
      });
      expect(log.status).toBe(201);
    } finally {
      await db.delete(clients).where(eq(clients.id, member.id));
    }
  });

  test("a repeated session id that has logs stays in every week, so each log keeps the week of its date", async () => {
    const [member] = await db.insert(clients).values({ trainerId: await getDefaultTrainerId(), name: "ZZ-TEST Old Ids", email: `zz-old-ids-${crypto.randomUUID()}@test.dev` }).returning();
    try {
      const squat = (await call("GET", "/v1/exercises?q=squat")).body[0].id;
      const [w1] = weeksWith(squat);
      const made = await call("POST", "/v1/programs", { name: "Old", clientId: member.id, weeks: [w1] });
      // as an older build stored it: weeks 2 and 3 copied with week 1's session id
      const weeks = [1, 2, 3].map((week) => ({ ...structuredClone(w1), week }));
      await db.update(programs).set({ sessions: weeks as never }).where(eq(programs.id, made.body.id));
      const id = w1.sessions[0].id;
      const sessionIds = (p: any) => p.weeks.map((w: any) => w.sessions[0].id);
      const log = await call("POST", "/v1/logs/sessions", {
        clientId: member.id,
        programId: made.body.id,
        programSessionId: id,
        date: localDateOf(Date.now()),
        sets: [{ exerciseId: squat, programExerciseId: w1.sessions[0].exercises[0].id, setNumber: 1, type: "working", weightKg: 60, reps: 5 }],
      });
      expect(log.status).toBe(201);
      expect(sessionIds((await call("PUT", `/v1/programs/${made.body.id}`, { weeks })).body)).toEqual([id, id, id]);
      // with no log on it there is nothing to keep: weeks 2 and 3 get their own
      await call("DELETE", `/v1/logs/sessions/${log.body.id}`);
      const after = sessionIds((await call("PUT", `/v1/programs/${made.body.id}`, { weeks })).body);
      expect(after[0]).toBe(id);
      expect(new Set(after).size).toBe(3);
    } finally {
      await db.delete(clients).where(eq(clients.id, member.id));
    }
  });
});

describe.skipIf(!dbUp)("deleting a program", () => {
  const programIds: string[] = [];
  const clientIds: string[] = [];
  let otherTrainerId = "";
  let weeks: unknown[] = [];
  afterAll(async () => {
    if (programIds.length) await db.delete(programs).where(inArray(programs.id, programIds));
    if (clientIds.length) await db.delete(clients).where(inArray(clients.id, clientIds));
    if (otherTrainerId) await db.delete(trainers).where(eq(trainers.id, otherTrainerId));
  });
  const exists = async (id: string) => (await db.select().from(programs).where(eq(programs.id, id))).length === 1;

  const draft = async (clientId?: string) => {
    if (!weeks.length) weeks = weeksWith((await call("GET", "/v1/exercises?q=squat")).body[0].id);
    const r = await call("POST", "/v1/programs", { name: "Delete me", weeks, ...(clientId ? { clientId } : {}) });
    expect(r.status).toBe(201);
    programIds.push(r.body.id);
    return r.body.id as string;
  };
  const member = async () => {
    const [c] = await db.insert(clients).values({ trainerId: await getDefaultTrainerId(), name: "Delete Test" }).returning();
    clientIds.push(c.id);
    return c.id;
  };

  test("a draft with no logs is deleted", async () => {
    const id = await draft(await member());
    const res = await call("DELETE", `/v1/programs/${id}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id });
    expect(await exists(id)).toBe(false);
    expect((await call("GET", `/v1/programs/${id}`)).status).toBe(404);
    expect((await call("DELETE", `/v1/programs/${id}`)).status).toBe(404);
  });

  test("an archived program that was never logged can go too", async () => {
    const id = await draft(await member());
    await call("PATCH", `/v1/programs/${id}/status`, { status: "archived" });
    expect((await call("DELETE", `/v1/programs/${id}`)).status).toBe(200);
    expect(await exists(id)).toBe(false);
  });

  test("an active program is refused (409) and stays", async () => {
    const id = await draft(await member());
    await call("PATCH", `/v1/programs/${id}/status`, { status: "active" });
    const res = await call("DELETE", `/v1/programs/${id}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("active");
    expect(await exists(id)).toBe(true);
  });

  test("a program with session logs is refused (409) — the logs stay", async () => {
    const clientId = await member();
    const id = await draft(clientId);
    const [log] = await db.insert(sessionLogs).values({ clientId, programId: id, date: localDateOf(Date.now()) }).returning();
    await call("PATCH", `/v1/programs/${id}/status`, { status: "archived" });
    const res = await call("DELETE", `/v1/programs/${id}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("logged");
    expect(await exists(id)).toBe(true);
    expect((await db.select().from(sessionLogs).where(eq(sessionLogs.id, log.id))).length).toBe(1);
  });

  test("a program kept in the example library is refused until it is removed from it", async () => {
    const id = await draft();
    const [example] = await db
      .insert(programExamples)
      .values({ trainerId: await getDefaultTrainerId(), programId: id, goal: "delete test", level: "beginner", daysPerWeek: 1 })
      .returning();
    const res = await call("DELETE", `/v1/programs/${id}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toContain("example library");
    expect(await exists(id)).toBe(true);
    await call("DELETE", `/v1/examples/${example.id}`);
    expect((await call("DELETE", `/v1/programs/${id}`)).status).toBe(200);
  });

  test("another trainer's program reads as not found and stays", async () => {
    const [other] = await db.insert(trainers).values({ name: "Other", email: `del.${crypto.randomUUID()}@other.dev` }).returning();
    otherTrainerId = other.id;
    if (!weeks.length) weeks = weeksWith((await call("GET", "/v1/exercises?q=squat")).body[0].id);
    const [theirs] = await db.insert(programs).values({ trainerId: other.id, name: "Theirs", sessions: weeks as never }).returning();
    programIds.push(theirs.id);
    const res = await call("DELETE", `/v1/programs/${theirs.id}`);
    expect(res.status).toBe(404);
    expect(await exists(theirs.id)).toBe(true);
  });

  test("an unknown id is a 404", async () => {
    expect((await call("DELETE", `/v1/programs/${crypto.randomUUID()}`)).status).toBe(404);
  });
});

describe.skipIf(!dbUp)("a program's training goal", () => {
  const ids: string[] = [];
  let weeks: unknown[] = [];
  afterAll(async () => {
    if (ids.length) await db.delete(programs).where(inArray(programs.id, ids));
  });
  const goals = async () => (await call("GET", "/v1/training-goals")).body as any[];
  const preset = async (key: string) => (await goals()).find((g) => g.presetKey === key);
  const custom = async () => (await call("POST", "/v1/training-goals", { name: `Goal ${crypto.randomUUID().slice(0, 12)}` })).body;
  const archive = (id: string, archived = true) => call("PATCH", `/v1/training-goals/${id}`, { archived });
  const create = async (body: Record<string, unknown> = {}) => {
    if (!weeks.length) weeks = weeksWith((await call("GET", "/v1/exercises?q=squat")).body[0].id);
    const r = await call("POST", "/v1/programs", { name: "Goal", weeks, ...body });
    if (r.status === 201) ids.push(r.body.id);
    return r;
  };
  const setGoal = (id: string, goalId: unknown) => call("PATCH", `/v1/programs/${id}/goal`, { goalId });

  test("create takes a goal and stores its name; none by default; the name is never the client's to send", async () => {
    const power = await preset("power");
    const made = await create({ goalId: power.id, goalName: "Something else" });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ goalId: power.id, goalName: "Power" });
    expect((await call("GET", `/v1/programs/${made.body.id}`)).body).toMatchObject({ goalId: power.id, goalName: "Power" });
    expect((await create()).body).toMatchObject({ goalId: null, goalName: null });
  });

  test("a copy or next block without goalId (an older web build) takes the source program's goal; null means none", async () => {
    const goal = await custom();
    const source = (await create({ goalId: goal.id })).body;
    expect((await create({ createdFromProgramId: source.id })).body).toMatchObject({ goalId: goal.id, goalName: goal.name });
    expect((await create({ createdFromProgramId: source.id, goalId: null })).body).toMatchObject({ goalId: null, goalName: null });
    const power = await preset("power");
    expect((await create({ createdFromProgramId: source.id, goalId: power.id })).body).toMatchObject({ goalId: power.id, goalName: "Power" });
  });

  test("a copy made while its goal is being renamed takes the new name; so does a program picking it", async () => {
    const goal = await custom();
    const source = (await create({ goalId: goal.id })).body;
    const renamed = `Renamed ${crypto.randomUUID().slice(0, 8)}`;
    // the rename as the route writes it, held open while the copy reads the source program
    const started = await db.transaction(async (tx) => {
      await tx.update(trainingGoals).set({ name: renamed }).where(eq(trainingGoals.id, goal.id));
      await tx.update(programs).set({ goalName: renamed }).where(eq(programs.goalId, goal.id));
      const requests = [create({ createdFromProgramId: source.id }), create({ createdFromProgramId: source.id, goalId: goal.id }), create({ goalId: goal.id })];
      await Bun.sleep(250);
      return { requests };
    });
    for (const made of await Promise.all(started.requests)) expect(made.body).toMatchObject({ goalId: goal.id, goalName: renamed });
  });

  test("setting the same goal again during its rename neither fails nor puts the old name back", async () => {
    const goal = await custom();
    const p = (await create({ goalId: goal.id })).body;
    for (let i = 0; i < 6; i++) {
      const name = `Renamed ${crypto.randomUUID().slice(0, 8)}`;
      const [rename, set] = await Promise.all([call("PATCH", `/v1/training-goals/${goal.id}`, { name }), setGoal(p.id, goal.id)]);
      expect([rename.status, set.status]).toEqual([200, 200]);
      expect((await call("GET", `/v1/programs/${p.id}`)).body).toMatchObject({ goalId: goal.id, goalName: name });
    }
  });

  test("an archived goal can't be newly picked, but an inherited or unchanged one is fine", async () => {
    const goal = await custom();
    const source = (await create({ goalId: goal.id })).body;
    const plain = (await create()).body;
    await archive(goal.id);
    const refused = { status: 422, body: { error: "That training goal is archived. Restore it or pick another." } };
    expect(await create({ goalId: goal.id })).toEqual(refused);
    expect(await setGoal(plain.id, goal.id)).toEqual(refused);
    expect((await call("GET", `/v1/programs/${plain.id}`)).body.goalId).toBeNull();
    // inherited, sent again by a form that prefilled it, or re-sent on the program that has it
    expect((await create({ createdFromProgramId: source.id })).body.goalId).toBe(goal.id);
    expect((await create({ createdFromProgramId: source.id, goalId: goal.id })).body.goalId).toBe(goal.id);
    expect((await setGoal(source.id, goal.id)).body).toMatchObject({ goalId: goal.id, goalName: goal.name });
  });

  test("PATCH sets, changes and clears the goal without a version bump or an approver", async () => {
    const [power, goal] = [await preset("power"), await custom()];
    const p = (await create()).body;
    expect((await setGoal(p.id, power.id)).body).toMatchObject({ goalId: power.id, goalName: "Power", version: 1, approvedBy: null });
    expect((await setGoal(p.id, goal.id)).body).toMatchObject({ goalId: goal.id, goalName: goal.name, version: 1 });
    expect((await setGoal(p.id, null)).body).toMatchObject({ goalId: null, goalName: null, version: 1, approvedBy: null });
  });

  test("saving the weeks (PUT, which knows no goal) never clears it", async () => {
    const goal = await custom();
    const p = (await create({ goalId: goal.id })).body;
    const saved = await call("PUT", `/v1/programs/${p.id}`, { weeks, direction: "heavier", baseVersion: 1, goalId: null });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ version: 2, direction: "heavier", goalId: goal.id, goalName: goal.name });
  });

  test("a rename shows on the program", async () => {
    const goal = await custom();
    const p = (await create({ goalId: goal.id })).body;
    const name = `Renamed ${crypto.randomUUID().slice(0, 8)}`;
    await call("PATCH", `/v1/training-goals/${goal.id}`, { name });
    expect((await call("GET", `/v1/programs/${p.id}`)).body.goalName).toBe(name);
  });

  test("a malformed id or a missing field is a 422; an unknown or another trainer's goal is a 404", async () => {
    const p = (await create()).body;
    expect((await create({ goalId: "nope" })).status).toBe(422);
    expect((await setGoal(p.id, "nope")).status).toBe(422);
    expect((await call("PATCH", `/v1/programs/${p.id}/goal`, {})).status).toBe(422);
    const missing = { status: 404, body: { error: "training goal not found" } };
    expect(await setGoal(p.id, crypto.randomUUID())).toEqual(missing);
    const [other] = await db.insert(trainers).values({ name: "Other", email: `goal-prog-${crypto.randomUUID()}@test.dev` }).returning();
    try {
      const [theirs] = await db.insert(trainingGoals).values({ trainerId: other.id, name: "Theirs" }).returning();
      expect(await setGoal(p.id, theirs.id)).toEqual(missing);
      expect(await create({ goalId: theirs.id })).toEqual(missing);
      const [foreign] = await db.insert(programs).values({ trainerId: other.id, name: "Theirs", sessions: [] }).returning();
      expect(await setGoal(foreign.id, null)).toEqual({ status: 404, body: { error: "program not found" } });
    } finally {
      await db.delete(trainers).where(eq(trainers.id, other.id));
    }
  });
});
