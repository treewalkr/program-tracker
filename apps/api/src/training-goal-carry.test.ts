import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { desc, eq, inArray, isNull } from "drizzle-orm";
import { aiGenerations, clients, db, exercises, llmBlobs, llmCalls, programs, trainers, trainingGoals } from "@pt/db";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { MOCK_DRAFT } from "./ai/mock";
import { buildChatSystem, buildFillMessages, buildGenerationMessages, buildRevisionMessages, buildWeekMessages, buildWeekRevisionMessages } from "./ai/prompt";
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

const lineFor = (name: string) => `TRAINING GOAL (this block, trainer's choice; the phase plan sits under it): ${name}`;

describe("the training goal in the prompt builders", () => {
  const base = {
    client: { name: "Ann", goals: "strength", limitations: "bad knee", sessionsPerWeek: 2, trainingDays: null, cardioTarget: null },
    previousProgram: null,
    periodization: null,
    chainBalance: null,
    history: [],
    catalog: [],
    trainerInstructions: "",
  };
  const week = { targetWeek: 2, plannedWeeks: 4, targetDirective: null, target: null };
  const revision = { previousDraft: MOCK_DRAFT, feedback: "less volume" };
  const builders: Record<string, (goal: { goal?: string | null }) => string> = {
    block: (g) => buildGenerationMessages({ ...base, ...g }).user,
    fill: (g) => buildFillMessages({ ...base, ...g, block: { weeks: 4, alternate: false, lockedWeeks: [1] }, programName: "P", plan: null, lockedWeeks: [] }).user,
    revision: (g) => buildRevisionMessages({ ...base, ...g, ...revision }).user,
    "chat turn on a draft": (g) => buildRevisionMessages({ ...base, ...g, ...revision, outputContract: "proposal" }).user,
    week: (g) => buildWeekMessages({ ...base, ...g, ...week }).user,
    "week revision": (g) => buildWeekRevisionMessages({ ...base, ...g, ...week, ...revision }).user,
    chat: (g) => buildChatSystem({ ...base, ...g, latestDraft: null }),
  };
  for (const [name, render] of Object.entries(builders)) {
    test(`${name}: one line right after LIMITATIONS, and with no goal the text is unchanged`, () => {
      const plain = render({});
      expect(plain).not.toContain("TRAINING GOAL");
      expect(render({ goal: null })).toBe(plain);
      const limits = "LIMITATIONS (hard constraints): bad knee\n";
      expect(render({ goal: "Hypertrophy" })).toBe(plain.replace(limits, `${limits}${lineFor("Hypertrophy")}\n`));
    });
  }
});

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

  /** The newest AI call for this client: its prompt's goal lines and the goal the log keeps. */
  const lastCall = async (clientId: string, purpose: string) => {
    const [c] = await db.select().from(llmCalls).where(eq(llmCalls.clientId, clientId)).orderBy(desc(llmCalls.createdAt)).limit(1);
    expect(c.purpose).toBe(purpose as typeof c.purpose);
    const blobs = await db.select().from(llmBlobs).where(inArray(llmBlobs.sha256, c.requestBlobIds.map((r) => r.sha)));
    const lines = blobs.flatMap((b) => b.content.split("\n")).filter((l) => l.startsWith("TRAINING GOAL"));
    return { lines, logged: (c.context as Record<string, unknown>).goal ?? null };
  };
  const planned = (name: string) => ({ lines: [lineFor(name)], logged: name });
  const NONE = { lines: [], logged: null };

  test("the prompt and its log carry the goal: a block's pick, the program's for a week, a fill and the chat; nothing without one", async () => {
    const [goal, other, clientId] = [await custom(), await custom(), await newClient()];
    const p = await program(clientId, goal.id);
    await call("PATCH", `/v1/programs/${p.id}/status`, { status: "active" });
    await generate({ clientId, basedOnProgramId: p.id, goalId: other.id });
    expect(await lastCall(clientId, "block_generate")).toEqual(planned(other.name));
    await generate({ clientId, basedOnProgramId: p.id });
    expect(await lastCall(clientId, "block_generate")).toEqual(planned(goal.name));
    await generate({ clientId, basedOnProgramId: p.id, goalId: null });
    expect(await lastCall(clientId, "block_generate")).toEqual(NONE);
    const week = () => generate({ clientId, basedOnProgramId: p.id, targetWeek: 2 });
    const fill = () => call("POST", "/v1/ai/fill", { clientId, basedOnProgramId: p.id, providerId: "mock" });
    const ask = () => call("POST", "/v1/ai/chat", { clientId, message: "how is it going?", providerId: "mock" });
    for (const [run, purpose] of [[week, "week_generate"], [fill, "fill_generate"], [ask, "chat_qa"]] as const) {
      await run();
      expect(await lastCall(clientId, purpose)).toEqual(planned(goal.name));
    }
    await call("PATCH", `/v1/programs/${p.id}/goal`, { goalId: null });
    await week();
    expect(await lastCall(clientId, "week_generate")).toEqual(NONE);
  });

  test("a revision and a chat turn on a draft plan under the draft's goal (block) or the program's now (week)", async () => {
    const [goal, other, clientId] = [await custom(), await custom(), await newClient()];
    const p = await program(clientId, goal.id);
    await call("PATCH", `/v1/programs/${p.id}/status`, { status: "active" });
    const block = (await generate({ clientId, basedOnProgramId: p.id, goalId: other.id })).body;
    const week = (await generate({ clientId, basedOnProgramId: p.id, targetWeek: 2 })).body;
    // the mock provider skips the prompt on a revision, so these two turns go to a real one with its network stubbed
    const before = { key: process.env.DEEPSEEK_API_KEY, fetch: globalThis.fetch };
    process.env.DEEPSEEK_API_KEY = "test-key";
    const answers = (content: unknown) => {
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as unknown as typeof fetch;
    };
    try {
      const turn = (id: string) => call("POST", "/v1/ai/chat/turn", { clientId, generationId: id, message: "why this split?", providerId: "deepseek" });
      answers({ reply: "Because.", proposal: null });
      expect((await turn(block.id)).status).toBe(201);
      expect(await lastCall(clientId, "proposal_turn")).toEqual(planned(other.name));
      expect((await turn(week.id)).status).toBe(201);
      expect(await lastCall(clientId, "proposal_turn")).toEqual(planned(goal.name));
      // a revision runs on the draft's own provider
      await db.update(aiGenerations).set({ providerId: "deepseek", model: "deepseek-flash" }).where(inArray(aiGenerations.id, [block.id, week.id]));
      answers(block.draft);
      expect((await call("POST", `/v1/ai/generations/${block.id}/revise`, { message: "less volume" })).body.goalId).toBe(other.id);
      expect(await lastCall(clientId, "revision")).toEqual(planned(other.name));
      answers(week.draft);
      expect((await call("POST", `/v1/ai/generations/${week.id}/revise`, { message: "less volume" })).body.goalId).toBeNull();
      expect(await lastCall(clientId, "week_revision")).toEqual(planned(goal.name));
    } finally {
      globalThis.fetch = before.fetch;
      if (before.key === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = before.key;
    }
  });
});
