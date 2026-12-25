import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray, isNull } from "drizzle-orm";
import { aiGenerations, clients, db, exercises, programs, trainers, trainingGoals } from "@pt/db";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { getDefaultTrainerId } from "./lib/trainer";
import { app } from "./app";

/** How a block's training goal travels: draft → revision → hand edits → approve, and into the next block. */

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select({ id: trainers.id }).from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping training goal carry tests");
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

const ARCHIVED = { status: 422, body: { error: "That training goal is archived. Restore it or pick another." } };

describe.skipIf(!dbUp)("a block's training goal", () => {
  let trainerId = "";
  let exerciseId = "";
  const clientIds: string[] = [];
  beforeAll(async () => {
    trainerId = await getDefaultTrainerId();
    [{ id: exerciseId }] = await db.select({ id: exercises.id }).from(exercises).where(isNull(exercises.trainerId)).limit(1);
  });
  afterAll(async () => {
    await db.delete(programs).where(inArray(programs.clientId, clientIds));
    await db.delete(clients).where(inArray(clients.id, clientIds));
  });

  const newClient = async () => {
    const [c] = await db.insert(clients).values({ trainerId, name: "ZZ-TEST Goal", email: `zz-goal-${crypto.randomUUID()}@test.dev` }).returning();
    clientIds.push(c.id);
    return c.id;
  };
  const custom = async (): Promise<{ id: string; name: string }> =>
    (await call("POST", "/v1/training-goals", { name: `Goal ${crypto.randomUUID().slice(0, 12)}` })).body;
  const weeks = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      week: i + 1,
      sessions: [
        {
          id: crypto.randomUUID(),
          name: "Lower",
          seq: 1,
          order: 0,
          kind: "exercises",
          exercises: [{ id: crypto.randomUUID(), exerciseId, order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] }],
        },
      ],
    }));
  const program = async (clientId: string, goalId: string | null) =>
    (await call("POST", "/v1/programs", { name: "ZZ Goal block", clientId, weeks: weeks(2), goalId })).body as { id: string };
  const generate = (body: Record<string, unknown>) => call("POST", "/v1/ai/generate", { providerId: "mock", ...body });
  const approve = (id: string) => call("POST", `/v1/ai/generations/${id}/approve`, {});

  test("draft → revision → block-plan edit → hand edit → approve: the goal arrives, under its name at approve time", async () => {
    const goal = await custom();
    const draft = await generate({ clientId: await newClient(), goalId: goal.id });
    expect(draft).toMatchObject({ status: 201, body: { goalId: goal.id } });
    const revised = await call("POST", `/v1/ai/generations/${draft.body.id}/revise`, { message: "less volume" });
    expect(revised.body.goalId).toBe(goal.id);
    const phasing = structuredClone(revised.body.draft.phasing);
    phasing.phase = "Edited phase";
    const planned = await call("POST", `/v1/ai/generations/${revised.body.id}/phasing`, { phasing });
    expect(planned.body.goalId).toBe(goal.id);
    const edited = await call("POST", `/v1/ai/generations/${planned.body.id}/edit`, { ops: [{ op: "moveTo", refs: [{ day: 1, slot: 2 }], day: 2 }] });
    expect(edited).toMatchObject({ status: 201, body: { generation: { goalId: goal.id } } });
    // renamed while the draft waits, then archived: it was picked while live, so it still lands
    await call("PATCH", `/v1/training-goals/${goal.id}`, { name: `${goal.name} v2` });
    await call("PATCH", `/v1/training-goals/${goal.id}`, { archived: true });
    expect(await approve(edited.body.generation.id)).toMatchObject({ status: 201, body: { goalId: goal.id, goalName: `${goal.name} v2` } });
  });

  test("a next block without goalId (an older web build) takes the based-on program's goal; null means none; no program, no goal", async () => {
    const [goal, other, clientId] = [await custom(), await custom(), await newClient()];
    const p = await program(clientId, goal.id);
    const made = async (extra: Record<string, unknown>) => {
      const g = await generate({ clientId, basedOnProgramId: p.id, ...extra });
      expect(g.status).toBe(201);
      const { goalId, goalName } = (await approve(g.body.id)).body;
      return { goalId, goalName };
    };
    expect(await made({})).toEqual({ goalId: goal.id, goalName: goal.name });
    expect(await made({ goalId: null })).toEqual({ goalId: null, goalName: null });
    expect(await made({ goalId: other.id })).toEqual({ goalId: other.id, goalName: other.name });
    expect((await generate({ clientId: await newClient() })).body.goalId).toBeNull();
  });

  test("an archived goal: picking it for a block is a 422 before any draft is made; inherited or sent back unchanged is fine", async () => {
    const [goal, clientId] = [await custom(), await newClient()];
    const p = await program(clientId, goal.id);
    await call("PATCH", `/v1/training-goals/${goal.id}`, { archived: true });
    expect(await generate({ clientId, goalId: goal.id })).toEqual(ARCHIVED);
    expect(await db.select().from(aiGenerations).where(eq(aiGenerations.clientId, clientId))).toEqual([]);
    expect((await generate({ clientId, basedOnProgramId: p.id })).body.goalId).toBe(goal.id);
    expect((await generate({ clientId, basedOnProgramId: p.id, goalId: goal.id })).body.goalId).toBe(goal.id);
  });

  test("a malformed goal id is a 422, another trainer's a 404", async () => {
    const clientId = await newClient();
    expect((await generate({ clientId, goalId: "nope" })).status).toBe(422);
    const [other] = await db.insert(trainers).values({ name: "Other", email: `goal-gen-${crypto.randomUUID()}@test.dev` }).returning();
    try {
      const [theirs] = await db.insert(trainingGoals).values({ trainerId: other.id, name: "Theirs" }).returning();
      expect(await generate({ clientId, goalId: theirs.id })).toEqual({ status: 404, body: { error: "training goal not found" } });
    } finally {
      await db.delete(trainers).where(eq(trainers.id, other.id));
    }
  });

  test("a week draft and a fill keep no goal of their own; changing the program's goal leaves them good, and approving leaves the goal", async () => {
    const [goal, other, clientId] = [await custom(), await custom(), await newClient()];
    const p = await program(clientId, goal.id);
    expect((await call("PATCH", `/v1/programs/${p.id}/status`, { status: "active" })).status).toBe(200);
    for (const draft of [
      () => generate({ clientId, basedOnProgramId: p.id, targetWeek: 2 }),
      () => call("POST", "/v1/ai/fill", { clientId, basedOnProgramId: p.id, providerId: "mock" }),
    ]) {
      await call("PATCH", `/v1/programs/${p.id}/goal`, { goalId: goal.id });
      const g = await draft();
      expect(g).toMatchObject({ status: 201, body: { goalId: null } });
      expect((await call("PATCH", `/v1/programs/${p.id}/goal`, { goalId: other.id })).status).toBe(200);
      expect(await approve(g.body.id)).toMatchObject({ status: 201, body: { id: p.id, goalId: other.id, goalName: other.name } });
    }
  });
});
