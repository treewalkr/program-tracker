import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { authSessions, clients, db, exercises, impersonations, programs, sessionLogs, trainers } from "@pt/db";
import { addDays, localDateOf, type PortalPermission, type PortalPermissions } from "@pt/shared";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { CLIENT_COOKIE, createClientSession } from "./lib/client-auth";
import { createSession, sha256, SESSION_COOKIE } from "./lib/auth";
import { flagEnabled, setFlag } from "./lib/flags";
import { getDefaultTrainerId } from "./lib/trainer";
import { declaredPortalPermission, PORTAL_REFUSED } from "./lib/portal-permissions";
import { app } from "./app";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select({ id: trainers.id }).from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping portal permission tests");
}

/** A request as a portal client (`pt_client`), or as a trainer (`pt_session`, or AUTH_DISABLED with none). */
const call = async (method: string, path: string, opts: { client?: string; trainer?: string; body?: unknown } = {}) => {
  const cookies = [
    ...(opts.client ? [`${CLIENT_COOKIE}=${opts.client}`] : []),
    ...(opts.trainer ? [`${SESSION_COOKIE}=${opts.trainer}`] : []),
  ];
  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        ...(cookies.length ? { cookie: cookies.join("; ") } : {}),
        ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  );
  const text = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body, text };
};

describe("portal route → permission map", () => {
  // Every portal route, and what it needs. A new portal route fails here until it's classified:
  // add `{ portal: "<permission>" }` to it, or list it as open (null) on purpose.
  // GET /week is open: without `nextWeek` it answers the same DTO minus next week.
  const EXPECTED: Record<string, PortalPermission | null> = {
    "GET /v1/portal/link/:token": null,
    "POST /v1/portal/link/:token": null,
    "POST /v1/portal/logout": null,
    "GET /v1/portal/me": null,
    "GET /v1/portal/settings": null,
    "PUT /v1/portal/settings": null,
    "GET /v1/portal/week": null,
    "GET /v1/portal/progress": "history",
    "POST /v1/portal/logs": "log",
    "DELETE /v1/portal/logs/:id": "log",
  };

  test("exactly these routes, each with exactly this permission", () => {
    const actual = Object.fromEntries(
      app.routes
        .filter((r) => r.path.startsWith("/v1/portal") && r.method !== "HEAD")
        .map((r) => [`${r.method} ${r.path}`, declaredPortalPermission(r)]),
    );
    expect(actual).toEqual(EXPECTED);
  });

  test("every refusal has a short plain message", () => {
    for (const msg of Object.values(PORTAL_REFUSED)) expect(msg.length).toBeLessThan(60);
  });
});

describe.skipIf(!dbUp)("portal permissions", () => {
  const RUN = `pperm-${Date.now()}`;
  const today = localDateOf(Date.now());
  let trainerId = "";
  let otherTrainerId = "";
  let clientId = "";
  let strangerId = "";
  let token = "";
  let squatId = "";
  const s1 = crypto.randomUUID();
  const s2 = crypto.randomUUID();
  const next1 = crypto.randomUUID();
  const slot1 = crypto.randomUUID();

  const session = (id: string, slot: string, name: string, weekday: number) => ({
    id,
    name,
    seq: 1,
    order: 0,
    weekday,
    kind: "exercises" as const,
    exercises: [
      {
        id: slot,
        exerciseId: squatId,
        order: 0,
        role: "primary" as const,
        prescribedSets: [{ setNumber: 1, type: "working" as const, reps: 5, amrap: false, targetWeightKg: 60 }],
      },
    ],
  });
  const logBody = (programSessionId: string) => ({
    programSessionId,
    date: today,
    sets: [{ programExerciseId: slot1, exerciseId: squatId, setNumber: 1, weightKg: 60, reps: 5 }],
  });
  /** Store a value straight in the column (null = never set). */
  const store = (value: PortalPermissions | null) => db.update(clients).set({ portalPermissions: value }).where(eq(clients.id, clientId));
  const week = () => call("GET", `/v1/portal/week?today=${today}`, { client: token });
  const progress = () => call("GET", `/v1/portal/progress?today=${today}`, { client: token });

  beforeAll(async () => {
    [{ id: squatId }] = await db.select({ id: exercises.id }).from(exercises).limit(1);
    // the AUTH_DISABLED trainer owns the client, so the trainer routes reach it; another trainer owns the stranger
    trainerId = await getDefaultTrainerId();
    const [other] = await db.insert(trainers).values({ name: "Coach Other", email: `${RUN}-o@coach.dev` }).returning();
    otherTrainerId = other.id;
    const [c] = await db.insert(clients).values({ trainerId, name: "ZZ Perm Pim", portalEnabledAt: new Date() }).returning();
    clientId = c.id;
    const [stranger] = await db.insert(clients).values({ trainerId: otherTrainerId, name: "ZZ Stranger", portalEnabledAt: new Date() }).returning();
    strangerId = stranger.id;
    await db.insert(programs).values({
      trainerId,
      clientId,
      name: "Perm Block",
      status: "active",
      activatedAt: new Date(),
      sessions: [
        { week: 1, sessions: [session(s1, slot1, "Lower A", 1), session(s2, crypto.randomUUID(), "Upper A", 3)] },
        { week: 2, sessions: [session(next1, crypto.randomUUID(), "Lower B", 1)] },
      ],
    });
    token = (await createClientSession(clientId)).token;
  });
  afterAll(async () => {
    await db.delete(clients).where(inArray(clients.id, [clientId, strangerId]));
    await db.delete(trainers).where(eq(trainers.id, otherTrainerId));
  });

  test("null (never set): /me as before, next week shown, progress and logging work", async () => {
    await store(null);
    const me = await call("GET", "/v1/portal/me", { client: token });
    expect(me.status).toBe(200);
    expect(me.body).toEqual({ client: { id: clientId, name: "ZZ Perm Pim" }, trainer: { name: expect.any(String) } });
    const w = await week();
    expect(w.body.weeks.map((x: any) => x.week)).toEqual([1, 2]);
    expect((await progress()).status).toBe(200);
    const saved = await call("POST", "/v1/portal/logs", { client: token, body: logBody(s1) });
    expect(saved.status).toBe(201);
    expect((await call("DELETE", `/v1/portal/logs/${saved.body.id}?today=${today}`, { client: token })).status).toBe(204);
  });

  test("null and everything-on answer identically on /week and /progress", async () => {
    await store(null);
    const [w0, p0] = [await week(), await progress()];
    await store({ log: true, nextWeek: true, history: true });
    const [w1, p1] = [await week(), await progress()];
    expect(w1.text).toBe(w0.text);
    expect(p1.text).toBe(p0.text);
    // once set, /me carries the full set
    expect((await call("GET", "/v1/portal/me", { client: token })).body.permissions).toEqual({ log: true, nextWeek: true, history: true });
    await store(null);
  });

  test("log off: logging and removing answer 403 with a plain message; the rest still works", async () => {
    await store(null);
    const saved = await call("POST", "/v1/portal/logs", { client: token, body: logBody(s1) });
    expect(saved.status).toBe(201);
    await store({ log: false });
    const refused = await call("POST", "/v1/portal/logs", { client: token, body: logBody(s2) });
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ error: PORTAL_REFUSED.log });
    const del = await call("DELETE", `/v1/portal/logs/${saved.body.id}?today=${today}`, { client: token });
    expect(del.status).toBe(403);
    expect(await db.select({ id: sessionLogs.id }).from(sessionLogs).where(eq(sessionLogs.id, saved.body.id))).toHaveLength(1);
    // reading is untouched: the week (with next week and the log's done state) and progress
    const w = await week();
    expect(w.status).toBe(200);
    expect(w.body.weeks.map((x: any) => x.week)).toEqual([1, 2]);
    expect(w.body.weeks[0].sessions.find((s: any) => s.id === s1).log?.id).toBe(saved.body.id);
    expect((await progress()).status).toBe(200);
    await store(null);
    expect((await call("DELETE", `/v1/portal/logs/${saved.body.id}?today=${today}`, { client: token })).status).toBe(204);
  });

  test("nextWeek off: the same week DTO minus next week; logging and progress still work", async () => {
    await store(null);
    const before = (await week()).body;
    await store({ nextWeek: false });
    const after = await week();
    expect(after.status).toBe(200);
    expect(after.body).toEqual({ ...before, weeks: before.weeks.filter((x: any) => x.week === before.currentWeek) });
    expect(after.text).not.toContain(next1);
    expect((await progress()).status).toBe(200);
    const saved = await call("POST", "/v1/portal/logs", { client: token, body: logBody(s1) });
    expect(saved.status).toBe(201);
    expect((await call("DELETE", `/v1/portal/logs/${saved.body.id}?today=${today}`, { client: token })).status).toBe(204);
    await store(null);
  });

  test("history off: progress answers 403; the week and logging still work", async () => {
    await store({ history: false });
    const p = await progress();
    expect(p.status).toBe(403);
    expect(p.body).toEqual({ error: PORTAL_REFUSED.history });
    expect((await week()).body.weeks.map((x: any) => x.week)).toEqual([1, 2]);
    const saved = await call("POST", "/v1/portal/logs", { client: token, body: logBody(s1) });
    expect(saved.status).toBe(201);
    expect((await call("DELETE", `/v1/portal/logs/${saved.body.id}?today=${today}`, { client: token })).status).toBe(204);
    await store(null);
  });

  test("a stored partial object leaves the other permissions on", async () => {
    await store({ log: false });
    expect((await call("GET", "/v1/portal/me", { client: token })).body.permissions).toEqual({ log: false, nextWeek: true, history: true });
    expect((await week()).body.weeks.map((x: any) => x.week)).toEqual([1, 2]);
    expect((await progress()).status).toBe(200);
    expect((await call("GET", `/v1/clients/${clientId}/portal`)).body.permissions).toEqual({ log: false, nextWeek: true, history: true });
    await store(null);
  });

  test("the trainer's change applies to the client's live session on its next request", async () => {
    await store(null);
    expect((await progress()).status).toBe(200);
    const off = await call("PATCH", `/v1/clients/${clientId}/portal/permissions`, { body: { history: false } });
    expect(off.status).toBe(200);
    expect(off.body).toEqual({ permissions: { log: true, nextWeek: true, history: false } });
    // same cookie, no sign-in again
    expect((await progress()).status).toBe(403);
    expect((await call("PATCH", `/v1/clients/${clientId}/portal/permissions`, { body: { history: true } })).status).toBe(200);
    expect((await progress()).status).toBe(200);
    await store(null);
  });

  test("trainer: the portal status carries the permissions; a change merges over what's stored", async () => {
    await store(null);
    expect((await call("GET", `/v1/clients/${clientId}/portal`)).body.permissions).toEqual({ log: true, nextWeek: true, history: true });
    await call("PATCH", `/v1/clients/${clientId}/portal/permissions`, { body: { log: false } });
    const r = await call("PATCH", `/v1/clients/${clientId}/portal/permissions`, { body: { nextWeek: false } });
    expect(r.body.permissions).toEqual({ log: false, nextWeek: false, history: true });
    expect((await call("GET", `/v1/clients/${clientId}/portal`)).body.permissions).toEqual({ log: false, nextWeek: false, history: true });
    // the portal stays on; nothing about the link or sign-in changes
    expect((await call("GET", `/v1/clients/${clientId}/portal`)).body.enabled).toBe(true);
    await store(null);
  });

  test("trainer: an invalid body is 422 and stores nothing", async () => {
    await store(null);
    for (const body of [{ log: "off" }, { message: true }, [true], "log"]) {
      const r = await call("PATCH", `/v1/clients/${clientId}/portal/permissions`, { body });
      expect([JSON.stringify(body), r.status]).toEqual([JSON.stringify(body), 422]);
    }
    const [row] = await db.select({ p: clients.portalPermissions }).from(clients).where(eq(clients.id, clientId));
    expect(row.p).toBeNull();
  });

  test("trainer: another trainer's client can't be read or set (404)", async () => {
    expect((await call("GET", `/v1/clients/${strangerId}/portal`)).status).toBe(404);
    expect((await call("PATCH", `/v1/clients/${strangerId}/portal/permissions`, { body: { log: false } })).status).toBe(404);
    const [row] = await db.select({ p: clients.portalPermissions }).from(clients).where(eq(clients.id, strangerId));
    expect(row.p).toBeNull();
  });

  test("trainer: two switches flipped at once both stick (one atomic merge, no lost update)", async () => {
    for (let i = 0; i < 10; i++) {
      await store(null);
      const [a, b] = await Promise.all([
        call("PATCH", `/v1/clients/${clientId}/portal/permissions`, { body: { log: false } }),
        call("PATCH", `/v1/clients/${clientId}/portal/permissions`, { body: { nextWeek: false } }),
      ]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect((await call("GET", `/v1/clients/${clientId}/portal`)).body.permissions).toEqual({ log: false, nextWeek: false, history: true });
    }
    await store(null);
  });

  test("trainer: client rows never carry the stored permissions (the portal status does)", async () => {
    await store({ log: false });
    const list = await call("GET", "/v1/clients");
    expect(list.body.find((c: any) => c.id === clientId)).not.toHaveProperty("portalPermissions");
    const overview = await call("GET", "/v1/clients/overview");
    expect(overview.text).not.toContain("portalPermissions");
    const detail = await call("GET", `/v1/clients/${clientId}`);
    expect(detail.body.client).not.toHaveProperty("portalPermissions");
    await store(null);
  });

  test("a stored non-boolean (only a direct DB edit makes one) is off only when literally false", async () => {
    await db.update(clients).set({ portalPermissions: { log: "no", nextWeek: 0, history: false } as never }).where(eq(clients.id, clientId));
    expect((await call("GET", "/v1/portal/me", { client: token })).body.permissions).toEqual({ log: true, nextWeek: true, history: false });
    expect((await week()).body.weeks.map((x: any) => x.week)).toEqual([1, 2]);
    expect((await progress()).status).toBe(403);
    // a trainer's change over it stores a clean value
    const r = await call("PATCH", `/v1/clients/${clientId}/portal/permissions`, { body: { log: false } });
    expect(r.body.permissions).toEqual({ log: false, nextWeek: true, history: false });
    // and a stored array (not an object) is replaced, not appended to
    await db.update(clients).set({ portalPermissions: [false] as never }).where(eq(clients.id, clientId));
    expect((await call("PATCH", `/v1/clients/${clientId}/portal/permissions`, { body: { history: false } })).body.permissions).toEqual({ log: true, nextWeek: true, history: false });
    const [row] = await db.select({ p: clients.portalPermissions }).from(clients).where(eq(clients.id, clientId));
    expect(row.p).toEqual({ history: false });
    await store(null);
  });

  test("nextWeek off and the phone's date: a day ahead is the time-zone slack (accepted), two days ahead is ignored", async () => {
    // Week 1 ends today: the phone's "tomorrow" opens Week 2 as this week — the known ±1 day
    // slack — but nothing past it, and never the week after
    const [c] = await db.insert(clients).values({ trainerId, name: "ZZ Perm Edge", portalEnabledAt: new Date(), portalPermissions: { nextWeek: false } }).returning();
    try {
      await db.insert(programs).values({
        trainerId,
        clientId: c.id,
        name: "Edge Block",
        status: "active",
        activatedAt: new Date(),
        startsOn: addDays(today, -6),
        sessions: [1, 2, 3].map((week) => ({ week, sessions: [session(crypto.randomUUID(), crypto.randomUUID(), `W${week}`, 1)] })),
      });
      const t = (await createClientSession(c.id)).token;
      const weeksOn = async (day?: string) =>
        (await call("GET", `/v1/portal/week${day ? `?today=${day}` : ""}`, { client: t })).body.weeks.map((x: any) => x.week);
      expect(await weeksOn()).toEqual([1]);
      expect(await weeksOn(today)).toEqual([1]);
      expect(await weeksOn(addDays(today, 1))).toEqual([2]);
      expect(await weeksOn(addDays(today, 2))).toEqual([1]);
      expect(await weeksOn(addDays(today, 8))).toEqual([1]);
    } finally {
      await db.delete(clients).where(eq(clients.id, c.id));
    }
  });

  describe("during a view as trainer", () => {
    const saved = { AUTH_DISABLED: process.env.AUTH_DISABLED };
    let flagWas = false;
    let viewerId = "";
    let viewerToken = "";

    beforeAll(async () => {
      process.env.AUTH_DISABLED = "false";
      flagWas = await flagEnabled("impersonation");
      await setFlag("impersonation", true, null);
      const [viewer] = await db
        .insert(trainers)
        .values({ name: "ZZ Support", email: `${RUN}-s@coach.dev`, platformRole: "support" })
        .returning();
      viewerId = viewer.id;
      viewerToken = (await createSession(viewerId)).token;
      const [row] = await db.insert(impersonations).values({ adminId: viewerId, trainerId: otherTrainerId }).returning({ id: impersonations.id });
      await db
        .update(authSessions)
        .set({ actingAsTrainerId: otherTrainerId, actingUntil: new Date(Date.now() + 30 * 60_000), impersonationId: row.id })
        .where(eq(authSessions.id, await sha256(viewerToken)));
    });
    afterAll(async () => {
      process.env.AUTH_DISABLED = saved.AUTH_DISABLED;
      await setFlag("impersonation", flagWas, null);
      await db.delete(trainers).where(eq(trainers.id, viewerId));
    });

    test("reads the viewed trainer's client's permissions; setting them is read-only (403)", async () => {
      const read = await call("GET", `/v1/clients/${strangerId}/portal`, { trainer: viewerToken });
      expect(read.status).toBe(200);
      expect(read.body.permissions).toEqual({ log: true, nextWeek: true, history: true });
      const write = await call("PATCH", `/v1/clients/${strangerId}/portal/permissions`, { trainer: viewerToken, body: { log: false } });
      expect(write.status).toBe(403);
      expect(write.body.error).toContain("read-only");
      const [row] = await db.select({ p: clients.portalPermissions }).from(clients).where(eq(clients.id, strangerId));
      expect(row.p).toBeNull();
    });
  });
});
