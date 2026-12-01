import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, like } from "drizzle-orm";
import { aiGenerations, appSettings, chatMessages, clients, db, programs, sessionLogs, trainers } from "@pt/db";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { getDefaultTrainerId } from "./lib/trainer";
import { setFlag } from "./lib/flags";
import { app } from "./app";
import { addDays, localDateOf, STALE_PENDING_MS } from "@pt/shared";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select().from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping plan chat tests");
}

const get = async (path: string) => {
  const res = await app.handle(new Request(`http://local${path}`));
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};

/** A local calendar day `offset` days from today (block weeks count local days). */
const day = (offset: number) => addDays(localDateOf(Date.now()), offset);
const week = (n: number) => ({ week: n, sessions: [] });

const cleanup: (() => Promise<unknown>)[] = [];
const clearFlags = () => db.delete(appSettings).where(like(appSettings.key, "flag:%"));

describe.skipIf(!dbUp)("GET /v1/plan/threads", () => {
  const savedKill = process.env.PLAN_CHAT;
  const ids = { mid: "", due: "", none: "", stale: "", fresh: "", theirs: "", draftGen: "" };

  beforeAll(async () => {
    delete process.env.PLAN_CHAT;
    const me = await getDefaultTrainerId();
    const tag = `ZZ Plan ${Date.now()}`;
    const [mid, due, none, stale, fresh] = await db
      .insert(clients)
      .values([
        { trainerId: me, name: `${tag} Boon`, sessionsPerWeek: 3 },
        { trainerId: me, name: `${tag} Ada`, sessionsPerWeek: 4 },
        { trainerId: me, name: `${tag} Mali` },
        { trainerId: me, name: `${tag} Pim` },
        { trainerId: me, name: `${tag} Nok` },
      ])
      .returning();
    Object.assign(ids, { mid: mid.id, due: due.id, none: none.id, stale: stale.id, fresh: fresh.id });
    cleanup.push(() => db.delete(clients).where(like(clients.name, `${tag}%`)));

    // Boon: live, week 3 of 6 (started 15 days ago). Ada: live, last week of 4, plus an old archived block.
    const [boonProgram] = await db
      .insert(programs)
      .values([
        { trainerId: me, clientId: mid.id, name: "Strength II", status: "active", startsOn: day(-15), activatedAt: new Date(), sessions: [1, 2, 3, 4, 5, 6].map(week) },
        { trainerId: me, clientId: due.id, name: "Accumulation", status: "active", startsOn: day(-22), activatedAt: new Date(), sessions: [1, 2, 3, 4].map(week) },
        { trainerId: me, clientId: due.id, name: "Old block", status: "archived", sessions: [week(1)] },
      ])
      .returning();
    // A legacy program (no startsOn) would read its first log; this one has startsOn, so the log is ignored.
    await db.insert(sessionLogs).values({ clientId: mid.id, programId: boonProgram.id, date: day(-40) });

    // Ada: a block draft revised once (v2, validated); Boon: an older approved draft.
    const base = { trainerId: me, providerId: "mock", model: "mock" };
    const [v1] = await db
      .insert(aiGenerations)
      .values({ ...base, clientId: due.id, status: "rejected", createdAt: new Date(Date.now() - 60_000) })
      .returning();
    const [v2] = await db
      .insert(aiGenerations)
      .values({ ...base, clientId: due.id, status: "validated", parentGenerationId: v1.id })
      .returning();
    ids.draftGen = v2.id;
    await db.insert(aiGenerations).values({ ...base, clientId: mid.id, kind: "week", targetWeek: 4, status: "approved" });
    // Pim: a pending draft past the stale cut-off (a dead request); Nok: one still being written.
    await db.insert(aiGenerations).values([
      { ...base, clientId: stale.id, status: "pending", createdAt: new Date(Date.now() - STALE_PENDING_MS - 60_000) },
      { ...base, clientId: fresh.id, status: "pending" },
    ]);

    // Boon has a visible message; Ada's only message was cleared.
    await db.insert(chatMessages).values([
      { trainerId: me, clientId: mid.id, role: "trainer", content: "How did week 2 go?" },
      { trainerId: me, clientId: due.id, role: "trainer", content: "cleared", hiddenAt: new Date() },
    ]);

    const [other] = await db.insert(trainers).values({ name: "ZZ Other Plan", email: `zz-other-plan-${Date.now()}@test.dev` }).returning();
    cleanup.push(() => db.delete(trainers).where(eq(trainers.id, other.id)));
    const [theirs] = await db.insert(clients).values({ trainerId: other.id, name: `${tag} Theirs` }).returning();
    ids.theirs = theirs.id;
  });

  afterAll(async () => {
    if (savedKill === undefined) delete process.env.PLAN_CHAT;
    else process.env.PLAN_CHAT = savedKill;
    await clearFlags();
    for (const fn of cleanup.reverse()) await fn();
  });

  test("404 while the flag is off, and when the env kill switch is set", async () => {
    await clearFlags();
    expect((await get("/v1/plan/threads")).status).toBe(404);
    await setFlag("plan_chat", true, null);
    process.env.PLAN_CHAT = "off";
    expect((await get("/v1/plan/threads")).status).toBe(404);
    delete process.env.PLAN_CHAT;
  });

  test("one row per member with program, newest draft and last message", async () => {
    await setFlag("plan_chat", true, null);
    const res = await get("/v1/plan/threads");
    expect(res.status).toBe(200);
    const byId = new Map<string, any>(res.body.map((r: any) => [r.client.id, r]));

    const boon = byId.get(ids.mid);
    expect(boon.client).toMatchObject({ sessionsPerWeek: 3, status: "active" });
    expect(boon.program).toMatchObject({ name: "Strength II", status: "active", plannedWeeks: 6, week: 3, endsOn: day(-15 + 41) });
    expect(boon.generation).toMatchObject({ kind: "week", status: "approved", targetWeek: 4, version: 1 });
    expect(boon.pending).toBe(false);
    expect(typeof boon.lastMessageAt).toBe("string");

    const ada = byId.get(ids.due);
    expect(ada.program).toMatchObject({ name: "Accumulation", plannedWeeks: 4, week: 4 });
    expect(ada.generation).toMatchObject({ id: ids.draftGen, status: "validated", version: 2 });
    expect(ada.lastMessageAt).toBeNull();

    const mali = byId.get(ids.none);
    expect(mali).toMatchObject({ program: null, generation: null, pending: false, lastMessageAt: null });
    expect(mali.client.sessionsPerWeek).toBeNull();
  });

  test("pending only while the newest draft is younger than the stale cut-off", async () => {
    await setFlag("plan_chat", true, null);
    const res = await get("/v1/plan/threads");
    const byId = new Map<string, any>(res.body.map((r: any) => [r.client.id, r]));
    expect(byId.get(ids.stale)).toMatchObject({ generation: { status: "pending" }, pending: false });
    expect(byId.get(ids.fresh)).toMatchObject({ generation: { status: "pending" }, pending: true });
  });

  test("another trainer's members never appear", async () => {
    await setFlag("plan_chat", true, null);
    const res = await get("/v1/plan/threads");
    expect(res.body.some((r: any) => r.client.id === ids.theirs)).toBe(false);
    expect((await get(`/v1/plan/threads?clientId=${ids.theirs}`)).status).toBe(404);
  });

  test("?clientId= narrows to one member; a bad uuid is a 422", async () => {
    await setFlag("plan_chat", true, null);
    const one = await get(`/v1/plan/threads?clientId=${ids.mid}`);
    expect(one.status).toBe(200);
    expect(one.body.map((r: any) => r.client.id)).toEqual([ids.mid]);
    expect((await get("/v1/plan/threads?clientId=not-a-uuid")).status).toBe(422);
  });
});
