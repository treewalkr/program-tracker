import { beforeEach, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { aiGenerations, clients, db, programs, trainers, trainingGoals } from "@pt/db";
import { TRAINING_GOAL_PRESETS } from "@pt/shared";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { getDefaultTrainerId } from "./lib/trainer";
import { app } from "./app";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select().from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping training goal tests");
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

const uniq = () => `Goal ${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const custom = async (name = uniq()) => (await call("POST", "/v1/training-goals", { name })).body;
const list = async () => (await call("GET", "/v1/training-goals")).body as any[];
const preset = async (key: string) => (await list()).find((g) => g.presetKey === key);

describe.skipIf(!dbUp)("training goals", () => {
  let trainerId = "";
  beforeEach(async () => {
    trainerId = await getDefaultTrainerId();
    await db.delete(trainingGoals).where(eq(trainingGoals.trainerId, trainerId));
  });

  test("the first list seeds the presets in order; a second read adds none", async () => {
    const res = await call("GET", "/v1/training-goals");
    expect(res.status).toBe(200);
    expect(res.body.map((g: any) => [g.presetKey, g.name])).toEqual(TRAINING_GOAL_PRESETS.map((p) => [p.key, p.name]));
    expect(res.body[0]).toEqual({ id: expect.any(String), name: "Hypertrophy", presetKey: "hypertrophy", archivedAt: null, usedIn: 0 });
    expect((await list()).map((g) => g.id)).toEqual(res.body.map((g: any) => g.id));
  });

  test("two first reads at once seed one set, and both see it", async () => {
    const reads = await Promise.all([1, 2, 3, 4].map(() => call("GET", "/v1/training-goals")));
    expect(reads.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    const ids = reads[0].body.map((g: any) => g.id);
    expect(ids).toHaveLength(9);
    for (const r of reads) expect(r.body.map((g: any) => g.id)).toEqual(ids);
    expect(await db.select().from(trainingGoals).where(eq(trainingGoals.trainerId, trainerId))).toHaveLength(9);
  });

  test("a preset whose name a custom goal already holds is not seeded; a custom goal can't take a preset's name", async () => {
    await db.insert(trainingGoals).values({ trainerId, name: "fat LOSS" });
    const goals = await list();
    expect(goals.filter((g) => g.name.toLowerCase() === "fat loss")).toEqual([expect.objectContaining({ name: "fat LOSS", presetKey: null })]);
    expect(goals).toHaveLength(9);
    const dup = await call("POST", "/v1/training-goals", { name: "hypertrophy" });
    expect(dup).toEqual({ status: 409, body: { error: '"hypertrophy" is already a training goal' } });
    const mine = await custom();
    expect((await call("PATCH", `/v1/training-goals/${mine.id}`, { name: "Max Strength" })).status).toBe(409);
  });

  test("create normalizes the name; a duplicate in any letter case is a 409, also when both land at once", async () => {
    const name = uniq();
    const made = await call("POST", "/v1/training-goals", { name: `  ${name}  ` });
    expect(made).toEqual({ status: 201, body: { id: expect.any(String), name, presetKey: null, archivedAt: null, usedIn: 0 } });
    expect((await call("POST", "/v1/training-goals", { name: name.toUpperCase() })).status).toBe(409);
    const twice = uniq();
    const both = await Promise.all([1, 2].map(() => call("POST", "/v1/training-goals", { name: twice })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  /** Holds a rename of `id` open in a transaction while `during` starts, then commits it and returns `during`'s answer. */
  const whileRenaming = async <T>(id: string, name: string, during: () => Promise<T>): Promise<T> => {
    const { started, done } = await db.transaction(async (tx) => {
      await tx.update(trainingGoals).set({ name }).where(eq(trainingGoals.id, id));
      const started = during();
      await Bun.sleep(250); // the request has read the old rows and waits on this one
      return { started, done: true };
    });
    expect(done).toBe(true);
    return started;
  };

  test("a rename or an add that loses a race for a name is the same 409 as an ordinary duplicate", async () => {
    const [a, b] = [await custom(), await custom()];
    const [first, second] = [uniq(), uniq()];
    expect(await whileRenaming(a.id, first, () => call("PATCH", `/v1/training-goals/${b.id}`, { name: first.toUpperCase() }))).toEqual({
      status: 409,
      body: { error: `"${first.toUpperCase()}" is already a training goal` },
    });
    expect((await list()).find((g) => g.id === b.id).name).toBe(b.name);
    expect(await whileRenaming(a.id, second, () => call("POST", "/v1/training-goals", { name: second }))).toEqual({
      status: 409,
      body: { error: `"${second}" is already a training goal` },
    });
    // and through the API alone, both at once
    const name = uniq();
    const both = await Promise.all([a, b].map((g) => call("PATCH", `/v1/training-goals/${g.id}`, { name })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  test("empty, over-length, missing and malformed input is a 422", async () => {
    for (const body of [{}, { name: "" }, { name: "   " }, { name: "x".repeat(41) }, { name: 5 }]) {
      expect([body, (await call("POST", "/v1/training-goals", body)).status]).toEqual([body, 422]);
    }
    const made = await custom("x".repeat(40));
    expect(made.name).toHaveLength(40);
    for (const body of [{ name: "" }, { name: "  " }, { name: "x".repeat(41) }, { archived: "yes" }]) {
      expect([body, (await call("PATCH", `/v1/training-goals/${made.id}`, body)).status]).toEqual([body, 422]);
    }
    expect((await call("PATCH", "/v1/training-goals/not-a-uuid", { archived: true })).status).toBe(422);
    expect((await call("DELETE", "/v1/training-goals/not-a-uuid")).status).toBe(422);
  });

  test("presets are locked: a rename is a 409, delete is a 409, archive and restore work and don't re-seed", async () => {
    const power = await preset("power");
    for (const patch of [{ name: "Explosive" }, { name: "Power", archived: true }]) {
      expect(await call("PATCH", `/v1/training-goals/${power.id}`, patch)).toEqual({ status: 409, body: { error: "preset goals can't be renamed" } });
    }
    expect(await call("DELETE", `/v1/training-goals/${power.id}`)).toEqual({ status: 409, body: { error: "preset goals can only be archived" } });
    const archived = await call("PATCH", `/v1/training-goals/${power.id}`, { archived: true });
    expect(archived.body).toMatchObject({ name: "Power", presetKey: "power" });
    expect(archived.body.archivedAt).not.toBeNull();
    expect((await list()).filter((g) => g.presetKey === "power")).toEqual([archived.body]);
    expect((await call("PATCH", `/v1/training-goals/${power.id}`, { archived: false })).body.archivedAt).toBeNull();
  });

  test("a rename reaches this trainer's programs that carry the goal, and nobody else's", async () => {
    const goal = await custom("Return to runing");
    const [other] = await db.insert(trainers).values({ name: "Other", email: `goal-other-${crypto.randomUUID()}@test.dev` }).returning();
    try {
      const row = (trainer: string, goalId: string | null) => ({ trainerId: trainer, name: "goal fixture", sessions: [], goalId, goalName: "Return to runing" });
      const made = await db
        .insert(programs)
        // the second points at this trainer's goal from another account: it can't happen through the API, and the rename must not cross over
        .values([row(trainerId, goal.id), row(other.id, goal.id), row(trainerId, null)])
        .returning();
      const res = await call("PATCH", `/v1/training-goals/${goal.id}`, { name: "Return  to running" });
      expect(res.body).toMatchObject({ name: "Return to running", usedIn: 1 });
      const after = await db.select().from(programs).where(inArray(programs.id, made.map((p) => p.id)));
      const name = new Map(after.map((p) => [p.id, p.goalName]));
      expect(made.map((p) => name.get(p.id))).toEqual(["Return to running", "Return to runing", "Return to runing"]);
    } finally {
      await db.delete(trainers).where(eq(trainers.id, other.id));
    }
  });

  test("a used goal reports its programs and can't be deleted; an unused one can", async () => {
    const goal = await custom();
    await db.insert(programs).values([1, 2].map(() => ({ trainerId, name: "goal usage", sessions: [], goalId: goal.id, goalName: goal.name })));
    expect((await list()).find((g) => g.id === goal.id).usedIn).toBe(2);
    expect(await call("DELETE", `/v1/training-goals/${goal.id}`)).toEqual({ status: 409, body: { error: "used in 2 programs — archive it instead" } });
    const spare = await custom();
    expect((await call("DELETE", `/v1/training-goals/${spare.id}`)).status).toBe(204);
    expect((await list()).some((g) => g.id === spare.id)).toBe(false);
  });

  test("a goal an unapproved AI draft uses can't be deleted; once the draft is rejected it can", async () => {
    const goal = await custom();
    const [client] = await db.insert(clients).values({ trainerId, name: "ZZ goal draft" }).returning();
    const [gen] = await db
      .insert(aiGenerations)
      .values({ trainerId, clientId: client.id, kind: "block", goalId: goal.id, providerId: "mock", model: "mock", status: "validated" })
      .returning();
    try {
      for (const status of ["pending", "validated"] as const) {
        await db.update(aiGenerations).set({ status }).where(eq(aiGenerations.id, gen.id));
        expect(await call("DELETE", `/v1/training-goals/${goal.id}`)).toEqual({
          status: 409,
          body: { error: "used in 1 AI draft not approved yet — archive it instead" },
        });
      }
      await db.update(aiGenerations).set({ status: "rejected" }).where(eq(aiGenerations.id, gen.id));
      expect((await call("DELETE", `/v1/training-goals/${goal.id}`)).status).toBe(204);
      expect((await db.select().from(aiGenerations).where(eq(aiGenerations.id, gen.id)))[0].goalId).toBeNull();
    } finally {
      await db.delete(clients).where(eq(clients.id, client.id));
    }
  });

  test("another trainer's goal reads as not found", async () => {
    const [other] = await db.insert(trainers).values({ name: "Other", email: `goal-other-${crypto.randomUUID()}@test.dev` }).returning();
    try {
      const [theirs] = await db.insert(trainingGoals).values({ trainerId: other.id, name: "Theirs" }).returning();
      expect(await call("PATCH", `/v1/training-goals/${theirs.id}`, { name: "Mine now" })).toEqual({ status: 404, body: { error: "training goal not found" } });
      expect((await call("DELETE", `/v1/training-goals/${theirs.id}`)).status).toBe(404);
      expect((await list()).some((g) => g.id === theirs.id)).toBe(false);
    } finally {
      await db.delete(trainers).where(eq(trainers.id, other.id));
    }
  });
});
