import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { and, eq, inArray, like, ne } from "drizzle-orm";
import { appSettings, clients, db, feedbackComments, feedbackItems, trainers } from "@pt/db";
import { PLATFORM_CAPABILITIES, isPlatformCapability, unpinnedContext, type PlatformCapability } from "@pt/shared";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { claimTrainer, createSession, SESSION_COOKIE, type AuthConfig } from "./lib/auth";
import { setFlag } from "./lib/flags";
import { notifyFeedback, settleFeedbackNotifications } from "./lib/feedback-notify";
import { Elysia } from "elysia";
import { assertDeclared, declaredCapability } from "./lib/permissions";
import { trainerContext } from "./lib/trainer-context";
import { adminRoutes } from "./routes/admin";
import { getDefaultTrainerId } from "./lib/trainer";
import { app } from "./app";

assertTestDatabaseUrl(process.env.DATABASE_URL);

/**
 * Every route that needs a platform capability, and which. A new /v1/admin
 * route fails the first test until it declares one with `requires`; any other
 * route that starts (or stops) needing one fails the second until it's listed.
 */
const EXPECTED: Record<string, PlatformCapability> = {
  "GET /v1/admin/trainers": "trainers.read",
  "POST /v1/admin/trainers": "trainers.manage",
  "PATCH /v1/admin/trainers/:id": "trainers.manage",
  "PUT /v1/admin/trainers/:id/role": "roles.manage",
  "DELETE /v1/admin/trainers/:id": "trainers.manage",
  "GET /v1/admin/trainers/:id/access-log": "trainers.manage",
  "GET /v1/admin/trainers/:id/features": "flags.manage",
  "PUT /v1/admin/trainers/:id/features/:feature": "flags.manage",
  "PUT /v1/admin/trainers/:id/team": "trainers.manage",
  "POST /v1/admin/trainers/:id/team/members": "trainers.manage",
  "PATCH /v1/admin/trainers/:id/team/members/:memberId": "trainers.manage",
  "DELETE /v1/admin/trainers/:id/team/members/:memberId": "trainers.manage",
  "GET /v1/admin/trainers/:id/team/history": "trainers.manage",
  "PUT /v1/admin/login-theme": "platform.settings",
  "GET /v1/admin/clients": "platform.settings",
  "GET /v1/admin/clients/:id": "platform.settings",
  "GET /v1/admin/llm-stats": "platform.settings",
  "GET /v1/admin/email-log": "platform.settings",
  "GET /v1/admin/emails": "platform.settings",
  "POST /v1/admin/impersonate": "impersonate.view",
  "GET /v1/admin/flags": "flags.manage",
  "PUT /v1/admin/flags/:name": "flags.manage",
  "GET /v1/feedback/export": "feedback.manage",
  "PATCH /v1/feedback/:id": "feedback.answer",
  "POST /v1/feedback/:id/comments/:cid/publish": "feedback.answer",
  "DELETE /v1/feedback/:id/comments/:cid": "feedback.manage",
  "PUT /v1/feedback/:id/duplicate": "feedback.manage",
  "DELETE /v1/feedback/:id": "feedback.manage",
  "GET /v1/account/feedback-ai": "feedback.manage",
  "PUT /v1/account/feedback-ai": "feedback.manage",
};

describe("route capabilities", () => {
  test("every /v1/admin route declares the capability it needs", () => {
    const admin = app.routes.filter((r) => r.path === "/v1/admin" || r.path.startsWith("/v1/admin/"));
    expect(admin.length).toBeGreaterThan(10);
    const missing = admin.filter((r) => !declaredCapability(r)).map((r) => `${r.method} ${r.path}`);
    expect(missing).toEqual([]);
  });

  test("an admin route without a capability stops the API from starting", () => {
    const plugin = () =>
      new Elysia({ prefix: "/v1/admin" })
        .use(trainerContext)
        .get("/declared", () => "ok", { requires: "flags.manage" });
    expect(() => assertDeclared(plugin())).not.toThrow();
    expect(() => assertDeclared(plugin().get("/forgot", () => "open to every role"))).toThrow("GET /v1/admin/forgot");
    // the real console passes the same check
    expect(() => assertDeclared(adminRoutes)).not.toThrow();
  });

  test("the declared capabilities are exactly the expected map", () => {
    // platform capabilities only: team ones (teams.test.ts) share the macro
    const declared = Object.fromEntries(
      app.routes.flatMap((r) => {
        const cap = declaredCapability(r);
        return isPlatformCapability(cap) ? [[`${r.method} ${r.path}`, cap]] : [];
      }),
    );
    expect(declared).toEqual(EXPECTED);
    for (const cap of Object.values(declared)) expect(PLATFORM_CAPABILITIES).toContain(cap);
  });
});

let dbUp = false;
try {
  await db.select({ id: trainers.id }).from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping permission DB tests");
}

const ADMIN = "perm-boss@example.com";
const cfg: AuthConfig = {
  clientId: "cid",
  clientSecret: "secret",
  redirectUri: "http://localhost:5173/v1/auth/google/callback",
  adminEmail: ADMIN,
};

const call = (method: string, path: string, token: string, body?: unknown) =>
  app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: { cookie: `${SESSION_COOKIE}=${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
const get = (path: string, token: string) => call("GET", path, token);

describe.skipIf(!dbUp)("platform roles", () => {
  const env = {
    AUTH_DISABLED: "false",
    GOOGLE_CLIENT_ID: cfg.clientId,
    GOOGLE_CLIENT_SECRET: cfg.clientSecret,
    GOOGLE_REDIRECT_URI: cfg.redirectUri,
    ADMIN_EMAIL: ADMIN,
    IMPERSONATION: undefined as string | undefined,
  };
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  let adminId = "";
  let adminBefore: typeof trainers.$inferSelect;
  const ids = { sue: "", dee: "", kai: "" };
  const EMAILS = { sue: "perm-sue@example.com", dee: "perm-dee@example.com", kai: "perm-kai@example.com" };
  let kaiClientId = "";
  const ticketCtx = unpinnedContext("/clients", { viewport: { width: 1, height: 1, dpr: 1 }, userAgent: "t", appVersion: "t" });

  const adminToken = async () => {
    const claim = await claimTrainer(cfg, { sub: "sub-perm-boss", email: ADMIN, emailVerified: true, name: "The Boss", picture: null });
    if (!("trainerId" in claim)) throw new Error("admin claim failed");
    return (await createSession(claim.trainerId)).token;
  };
  const tokenFor = async (who: keyof typeof ids) => (await createSession(ids[who])).token;
  const setRole = (who: keyof typeof ids, role: "admin" | "support" | null) =>
    db.update(trainers).set({ platformRole: role }).where(eq(trainers.id, ids[who]));
  const me = async (token: string) =>
    (await (await get("/v1/auth/me", token)).json()) as {
      trainer: { id: string; isAdmin: boolean };
      platformRole: string | null;
      capabilities: string[];
      impersonator: { ended: string | null; canAllowEdits: boolean; writesUntil: string | null } | null;
      flags: { impersonation: boolean };
    };
  const clientIds = async (token: string) => ((await (await get("/v1/clients", token)).json()) as { id: string }[]).map((c) => c.id);

  beforeAll(async () => {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    adminId = await getDefaultTrainerId();
    [adminBefore] = await db.select().from(trainers).where(eq(trainers.id, adminId));
    await db.delete(trainers).where(inArray(trainers.email, Object.values(EMAILS)));
    const rows = await db
      .insert(trainers)
      .values([
        { name: "Sue Support", email: EMAILS.sue, googleSub: "sub-perm-sue", platformRole: "support" },
        { name: "Dee Admin", email: EMAILS.dee, googleSub: "sub-perm-dee", platformRole: "admin" },
        { name: "Kai Tan", email: EMAILS.kai, googleSub: "sub-perm-kai" },
      ])
      .returning();
    [ids.sue, ids.dee, ids.kai] = rows.map((r) => r.id);
    [{ id: kaiClientId }] = await db.insert(clients).values({ trainerId: ids.kai, name: "ZZ Perm Kai's client" }).returning();
  });
  afterAll(async () => {
    await db.delete(trainers).where(inArray(trainers.email, [...Object.values(EMAILS), "perm-new@example.com"]));
    // the env admin's sign-in claims the oldest row when it's unlinked, else makes one: drop that one
    await db.delete(trainers).where(and(eq(trainers.email, ADMIN), ne(trainers.id, adminId)));
    await db.update(trainers).set(adminBefore).where(eq(trainers.id, adminId));
    await db.delete(appSettings).where(like(appSettings.key, "flag:%"));
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  beforeEach(async () => {
    await setFlag("impersonation", true, null);
    await setRole("sue", "support");
    await setRole("dee", "admin");
    await setRole("kai", null);
  });

  test("/auth/me reports each person's role and capabilities", async () => {
    const boss = await me(await adminToken());
    expect(boss).toMatchObject({ platformRole: "admin", capabilities: [...PLATFORM_CAPABILITIES], trainer: { isAdmin: true } });
    const sue = await me(await tokenFor("sue"));
    expect(sue).toMatchObject({ platformRole: "support", trainer: { isAdmin: false }, flags: { impersonation: true } });
    expect(sue.capabilities.sort()).toEqual(["feedback.answer", "impersonate.view", "trainers.read"]);
    expect(await me(await tokenFor("dee"))).toMatchObject({ platformRole: "admin", trainer: { isAdmin: true } });
    expect(await me(await tokenFor("kai"))).toMatchObject({ platformRole: null, capabilities: [], flags: { impersonation: false } });
  });

  test("the env admin stays admin whatever the column says", async () => {
    await db.update(trainers).set({ platformRole: "support" }).where(eq(trainers.email, ADMIN));
    try {
      expect(await me(await adminToken())).toMatchObject({ platformRole: "admin", trainer: { isAdmin: true } });
    } finally {
      await db.update(trainers).set({ platformRole: null }).where(eq(trainers.email, ADMIN));
    }
  });

  test("support reads the trainer list with roles, and is refused everything else on the platform", async () => {
    const token = await tokenFor("sue");
    const list = await get("/v1/admin/trainers", token);
    expect(list.status).toBe(200);
    const { trainers: rows } = (await list.json()) as { trainers: { id: string; platformRole: string | null; isAdmin: boolean }[] };
    expect(rows.find((r) => r.id === ids.sue)?.platformRole).toBe("support");
    expect(rows.find((r) => r.id === ids.dee)?.platformRole).toBe("admin");
    expect(rows.find((r) => r.id === ids.kai)?.platformRole).toBeNull();
    expect(rows.find((r) => r.id === adminId)).toMatchObject({ platformRole: "admin", isAdmin: true });

    const refused: [string, string, unknown?][] = [
      ["GET", "/v1/admin/flags"],
      ["PUT", "/v1/admin/flags/impersonation", { on: false }],
      ["POST", "/v1/admin/trainers", { name: "ZZ Nope", email: "perm-nope@example.com" }],
      ["PATCH", `/v1/admin/trainers/${ids.kai}`, { disabled: true }],
      ["DELETE", `/v1/admin/trainers/${ids.kai}`],
      ["PUT", `/v1/admin/trainers/${ids.kai}/role`, { role: "support" }],
      ["PUT", "/v1/admin/login-theme", { variant: "split", accent: "blue" }],
      ["GET", `/v1/admin/trainers/${ids.kai}/access-log`],
      ["GET", "/v1/admin/clients"],
      ["GET", "/v1/admin/llm-stats"],
      ["GET", "/v1/admin/email-log"],
      ["GET", "/v1/admin/emails"],
      ["GET", "/v1/account/feedback-ai"],
      ["PUT", "/v1/account/feedback-ai", { mode: "off" }],
      ["GET", "/v1/feedback/export"],
    ];
    for (const [method, path, body] of refused) {
      expect((await call(method, path, token, body)).status, `${method} ${path}`).toBe(403);
    }
    const [kai] = await db.select().from(trainers).where(eq(trainers.id, ids.kai));
    expect(kai).toMatchObject({ disabledAt: null, platformRole: null });
    expect((await db.select().from(trainers).where(eq(trainers.email, "perm-nope@example.com"))).length).toBe(0);
  });

  test("support sees every ticket, replies and moves its status, but can't delete, link or edit it", async () => {
    const [ticket] = await db
      .insert(feedbackItems)
      .values({ trainerId: ids.kai, comment: "ZZ perm ticket", route: "/", context: ticketCtx })
      .returning();
    const [other] = await db
      .insert(feedbackItems)
      .values({ trainerId: ids.kai, comment: "ZZ perm other", route: "/", context: ticketCtx })
      .returning();
    try {
      const token = await tokenFor("sue");
      const list = (await (await get("/v1/feedback", token)).json()) as { id: string }[];
      expect(list.map((i) => i.id)).toEqual(expect.arrayContaining([ticket.id, other.id]));
      expect((await call("POST", `/v1/feedback/${ticket.id}/comments`, token, { body: "On it" })).status).toBe(201);
      const triaged = await call("PATCH", `/v1/feedback/${ticket.id}`, token, { status: "accepted" });
      expect(triaged.status).toBe(200);
      expect(((await triaged.json()) as { status: string }).status).toBe("accepted");

      expect((await call("DELETE", `/v1/feedback/${ticket.id}`, token)).status).toBe(403);
      expect((await call("PUT", `/v1/feedback/${other.id}/duplicate`, token, { of: ticket.number })).status).toBe(403);
      expect((await call("DELETE", `/v1/feedback/${ticket.id}/comments/${crypto.randomUUID()}`, token)).status).toBe(403);
      expect((await db.select().from(feedbackItems).where(eq(feedbackItems.id, ticket.id))).length).toBe(1);
      // editing someone else's ticket is the admin's: support gets the trainer's 404
      const content = { comment: "ZZ perm rewritten", version: ticket.createdAt.toISOString(), layout: [] };
      expect((await call("PATCH", `/v1/feedback/${other.id}/content`, token, content)).status).toBe(404);
      expect((await db.select().from(feedbackItems).where(eq(feedbackItems.id, other.id)))[0].comment).toBe("ZZ perm other");
      const byAdmin = await call("PATCH", `/v1/feedback/${other.id}/content`, await tokenFor("dee"), { ...content, version: other.createdAt.toISOString() });
      expect(byAdmin.status).toBe(200);

      // a plain trainer still sees only their own
      const deeList = (await (await get("/v1/feedback", await tokenFor("dee"))).json()) as { id: string }[];
      expect(deeList.map((i) => i.id)).toContain(ticket.id);
      await setRole("sue", null);
      const mine = (await (await get("/v1/feedback", token)).json()) as { id: string }[];
      expect(mine.map((i) => i.id)).not.toContain(ticket.id);
    } finally {
      await db.delete(feedbackItems).where(inArray(feedbackItems.id, [ticket.id, other.id]));
    }
  });

  test("support views as a trainer read-only: Allow edits is refused", async () => {
    const token = await tokenFor("sue");
    const start = await call("POST", "/v1/admin/impersonate", token, { trainerId: ids.kai });
    expect(start.status).toBe(200);
    expect(await clientIds(token)).toContain(kaiClientId);
    const view = await me(token);
    expect(view.impersonator).toMatchObject({ ended: null, canAllowEdits: false });
    expect(view.capabilities).toEqual([]);
    expect((await call("POST", "/v1/auth/impersonate/allow-edits", token, { confirm: "Kai" })).status).toBe(403);
    expect((await call("PATCH", `/v1/clients/${kaiClientId}`, token, { name: "x" })).status).toBe(403);
    expect((await call("POST", "/v1/auth/impersonate/stop", token)).status).toBe(200);
  });

  test("a second DB admin can do what the env admin can, except change the env admin", async () => {
    const token = await tokenFor("dee");
    expect((await get("/v1/admin/flags", token)).status).toBe(200);
    expect((await get(`/v1/admin/trainers/${ids.kai}/access-log`, token)).status).toBe(200);
    expect((await get("/v1/admin/clients", token)).status).toBe(200);
    expect((await get("/v1/account/feedback-ai", token)).status).toBe(200);

    // trainers: add, disable and re-enable, remove
    const added = await call("POST", "/v1/admin/trainers", token, { name: "ZZ Perm New", email: "perm-new@example.com" });
    expect(added.status).toBe(201);
    const { id: newId } = (await added.json()) as { id: string };
    expect((await call("PATCH", `/v1/admin/trainers/${ids.kai}`, token, { disabled: true })).status).toBe(200);
    expect((await call("PATCH", `/v1/admin/trainers/${ids.kai}`, token, { disabled: false })).status).toBe(200);
    expect((await call("DELETE", `/v1/admin/trainers/${newId}`, token)).status).toBe(204);

    // roles: grant and clear someone else's
    const granted = await call("PUT", `/v1/admin/trainers/${ids.kai}/role`, token, { role: "support" });
    expect(granted.status).toBe(200);
    expect(await granted.json()).toMatchObject({ id: ids.kai, platformRole: "support" });
    expect(await (await call("PUT", `/v1/admin/trainers/${ids.kai}/role`, token, { role: null })).json()).toMatchObject({ platformRole: null });
    expect((await call("PUT", `/v1/admin/trainers/${ids.kai}/role`, token, { role: "owner" })).status).toBe(422);

    // the AI answers mode is one platform setting, kept on the env admin's row
    expect((await call("PUT", "/v1/account/feedback-ai", token, { mode: "off" })).status).toBe(200);
    expect(await (await get("/v1/account/feedback-ai", await adminToken())).json()).toEqual({ mode: "off" });
    await call("PUT", "/v1/account/feedback-ai", token, { mode: adminBefore.feedbackAiMode });

    // views with Allow edits
    expect((await call("POST", "/v1/admin/impersonate", token, { trainerId: ids.kai })).status).toBe(200);
    expect((await me(token)).impersonator?.canAllowEdits).toBe(true);
    expect((await call("POST", "/v1/auth/impersonate/allow-edits", token, { confirm: "Kai" })).status).toBe(200);
    await call("POST", "/v1/auth/impersonate/stop", token);

    // never the env admin, never themself
    const envAdminId = (await me(await adminToken())).trainer.id;
    expect((await call("PUT", `/v1/admin/trainers/${envAdminId}/role`, token, { role: "support" })).status).toBe(409);
    expect((await call("PATCH", `/v1/admin/trainers/${envAdminId}`, token, { disabled: true })).status).toBe(409);
    expect((await call("PUT", `/v1/admin/trainers/${ids.dee}/role`, token, { role: null })).status).toBe(409);
    expect((await call("PATCH", `/v1/admin/trainers/${ids.dee}`, token, { disabled: true })).status).toBe(409);
  });

  test("the env admin can't be demoted, even by themself", async () => {
    const token = await adminToken();
    const envAdminId = (await me(token)).trainer.id;
    expect((await call("PUT", `/v1/admin/trainers/${envAdminId}/role`, token, { role: null })).status).toBe(409);
    expect((await call("PUT", `/v1/admin/trainers/${ids.dee}/role`, token, { role: "support" })).status).toBe(200);
    expect((await me(await tokenFor("dee"))).platformRole).toBe("support");
  });

  test("a role removed mid-session applies from the next request, and ends a live view", async () => {
    const token = await tokenFor("sue");
    expect((await get("/v1/admin/trainers", token)).status).toBe(200);
    await setRole("sue", null);
    expect((await get("/v1/admin/trainers", token)).status).toBe(403);

    await setRole("sue", "support");
    await call("POST", "/v1/admin/impersonate", token, { trainerId: ids.kai });
    expect(await clientIds(token)).toContain(kaiClientId);
    await setRole("sue", null);
    expect(await clientIds(token)).not.toContain(kaiClientId);
    expect((await me(token)).impersonator?.ended).toBe("expired");
    await call("POST", "/v1/auth/impersonate/stop", token);

    // promoted mid-session: admin rights from the next request
    await setRole("sue", "admin");
    expect((await get("/v1/admin/flags", token)).status).toBe(200);
  });

  test("nobody views as an account with a platform role", async () => {
    const boss = await adminToken();
    const envAdminId = (await me(boss)).trainer.id;
    expect((await call("POST", "/v1/admin/impersonate", boss, { trainerId: ids.sue })).status).toBe(409);
    expect((await call("POST", "/v1/admin/impersonate", boss, { trainerId: ids.dee })).status).toBe(409);
    expect((await call("POST", "/v1/admin/impersonate", await tokenFor("dee"), { trainerId: envAdminId })).status).toBe(409);
    expect((await call("POST", "/v1/admin/impersonate", await tokenFor("sue"), { trainerId: ids.dee })).status).toBe(409);

    // a live view ends once its trainer gains a role
    await call("POST", "/v1/admin/impersonate", boss, { trainerId: ids.kai });
    expect(await clientIds(boss)).toContain(kaiClientId);
    await setRole("kai", "support");
    expect(await clientIds(boss)).not.toContain(kaiClientId);
    await call("POST", "/v1/auth/impersonate/stop", boss);
  });

  test("new tickets email everyone who answers feedback, by their own prefs", async () => {
    const ENV = { RESEND_API_KEY: "re_test", EMAIL_FROM: "PT <fb@pinroj.com>", APP_URL: "https://pt.test" };
    const savedEnv = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
    const origFetch = globalThis.fetch;
    const to: string[] = [];
    Object.assign(process.env, ENV);
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes("resend.com")) {
        to.push(...[(JSON.parse(String(init?.body)) as { to: string | string[] }).to].flat());
        return new Response(JSON.stringify({ id: "x" }), { status: 200 });
      }
      return origFetch(input, init);
    }) as typeof fetch;
    await adminToken(); // the env admin's row exists
    const [ticket] = await db
      .insert(feedbackItems)
      .values({ trainerId: ids.kai, comment: "ZZ perm email", route: "/", context: ticketCtx })
      .returning();
    try {
      notifyFeedback({ kind: "created", itemId: ticket.id });
      await settleFeedbackNotifications();
      expect(to).toEqual(expect.arrayContaining([ADMIN, EMAILS.sue, EMAILS.dee]));
      expect(to).not.toContain(EMAILS.kai);

      // Sue turns new-ticket emails off; Dee loses access
      to.length = 0;
      await db.update(trainers).set({ feedbackEmailPrefs: { newTickets: false, replies: "all", status: true } }).where(eq(trainers.id, ids.sue));
      await db.update(trainers).set({ disabledAt: new Date() }).where(eq(trainers.id, ids.dee));
      notifyFeedback({ kind: "created", itemId: ticket.id });
      await settleFeedbackNotifications();
      expect(to).toContain(ADMIN);
      expect(to).not.toContain(EMAILS.sue);
      expect(to).not.toContain(EMAILS.dee);
    } finally {
      globalThis.fetch = origFetch;
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await db.update(trainers).set({ disabledAt: null }).where(eq(trainers.id, ids.dee));
      await db.delete(feedbackItems).where(eq(feedbackItems.id, ticket.id));
    }
  });

  test("a view as trainer has no platform rights, whoever started it", async () => {
    const token = await tokenFor("dee");
    await call("POST", "/v1/admin/impersonate", token, { trainerId: ids.kai });
    try {
      expect((await get("/v1/admin/trainers", token)).status).toBe(403);
      expect((await me(token)).capabilities).toEqual([]);
    } finally {
      await call("POST", "/v1/auth/impersonate/stop", token);
    }
  });
  test("an admin demoted mid-view loses Allow edits at once, and the view stays live", async () => {
    const token = await tokenFor("dee");
    await call("POST", "/v1/admin/impersonate", token, { trainerId: ids.kai });
    try {
      expect((await call("POST", "/v1/auth/impersonate/allow-edits", token, { confirm: "Kai" })).status).toBe(200);
      expect((await call("PATCH", `/v1/clients/${kaiClientId}`, token, { name: "ZZ Perm Kai's client" })).status).toBe(200);
      await setRole("dee", "support");
      const res = await call("PATCH", `/v1/clients/${kaiClientId}`, token, { name: "ZZ Perm renamed" });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "read-only while viewing as Kai" });
      const view = await me(token);
      expect(view.impersonator).toMatchObject({ ended: null, writesUntil: null, canAllowEdits: false });
      expect(await clientIds(token)).toContain(kaiClientId);
    } finally {
      await call("POST", "/v1/auth/impersonate/stop", token);
    }
  });
  test("support moves a ticket's status but can't write the triage note (the owner's note to the coding agent)", async () => {
    const [ticket] = await db
      .insert(feedbackItems)
      .values({ trainerId: ids.kai, comment: "ZZ perm note", route: "/", context: ticketCtx, triageNote: "owner's plan" })
      .returning();
    try {
      const token = await tokenFor("sue");
      expect((await call("PATCH", `/v1/feedback/${ticket.id}`, token, { triageNote: "support's plan" })).status).toBe(403);
      expect((await call("PATCH", `/v1/feedback/${ticket.id}`, token, { status: "accepted", triageNote: "x" })).status).toBe(403);
      const [row] = await db.select().from(feedbackItems).where(eq(feedbackItems.id, ticket.id));
      expect(row).toMatchObject({ triageNote: "owner's plan", status: "new" });
      expect((await call("PATCH", `/v1/feedback/${ticket.id}`, token, { status: "accepted" })).status).toBe(200);
      // an admin still writes it
      expect((await call("PATCH", `/v1/feedback/${ticket.id}`, await tokenFor("dee"), { triageNote: "admin's plan" })).status).toBe(200);
      const [after] = await db.select().from(feedbackItems).where(eq(feedbackItems.id, ticket.id));
      expect(after).toMatchObject({ triageNote: "admin's plan", status: "accepted" });
    } finally {
      await db.delete(feedbackItems).where(eq(feedbackItems.id, ticket.id));
    }
  });
  test("someone who replied as support stops getting reply emails once they lose the role or access", async () => {
    const ENV = { RESEND_API_KEY: "re_test", EMAIL_FROM: "PT <fb@pinroj.com>", APP_URL: "https://pt.test" };
    const savedEnv = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
    const origFetch = globalThis.fetch;
    const to: string[] = [];
    Object.assign(process.env, ENV);
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes("resend.com")) {
        to.push(...[(JSON.parse(String(init?.body)) as { to: string | string[] }).to].flat());
        return new Response(JSON.stringify({ id: "x" }), { status: 200 });
      }
      return origFetch(input, init);
    }) as typeof fetch;
    const [ticket] = await db
      .insert(feedbackItems)
      .values({ trainerId: ids.kai, comment: "ZZ perm replies", route: "/", context: ticketCtx })
      .returning();
    const kaiReplies = async () => {
      to.length = 0;
      expect((await call("POST", `/v1/feedback/${ticket.id}/comments`, await tokenFor("kai"), { body: "still broken" })).status).toBe(201);
      await settleFeedbackNotifications();
      return [...to];
    };
    try {
      await db.update(trainers).set({ feedbackEmailPrefs: { newTickets: true, replies: "all", status: true } }).where(eq(trainers.id, ids.sue));
      expect((await call("POST", `/v1/feedback/${ticket.id}/comments`, await tokenFor("sue"), { body: "On it" })).status).toBe(201);
      await settleFeedbackNotifications();
      expect(await kaiReplies()).toContain(EMAILS.sue);

      await setRole("sue", null);
      expect(await kaiReplies()).not.toContain(EMAILS.sue);

      await setRole("sue", "support");
      await db.update(trainers).set({ disabledAt: new Date() }).where(eq(trainers.id, ids.sue));
      expect(await kaiReplies()).not.toContain(EMAILS.sue);
    } finally {
      globalThis.fetch = origFetch;
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await db.update(trainers).set({ disabledAt: null }).where(eq(trainers.id, ids.sue));
      await db.delete(feedbackItems).where(eq(feedbackItems.id, ticket.id));
    }
  });
  test("the AI answers mode answers 409 while the env admin has no account to keep it on", async () => {
    const token = await tokenFor("dee");
    process.env.ADMIN_EMAIL = "perm-nobody@example.com";
    try {
      const res = await call("PUT", "/v1/account/feedback-ai", token, { mode: "off" });
      expect(res.status).toBe(409);
      const [dee] = await db.select().from(trainers).where(eq(trainers.id, ids.dee));
      expect(dee.feedbackAiMode).not.toBe("off");
    } finally {
      process.env.ADMIN_EMAIL = ADMIN;
    }
  });
  test("support sends an AI draft (it's a reply)", async () => {
    const [ticket] = await db
      .insert(feedbackItems)
      .values({ trainerId: ids.kai, comment: "ZZ perm draft", route: "/", context: ticketCtx })
      .returning();
    try {
      const [draft] = await db
        .insert(feedbackComments)
        .values({ itemId: ticket.id, kind: "reply", authorKind: "ai", visibility: "draft", body: "Try reloading." })
        .returning();
      const res = await call("POST", `/v1/feedback/${ticket.id}/comments/${draft.id}/publish`, await tokenFor("sue"), {});
      expect(res.status).toBe(200);
      const [sent] = await db.select().from(feedbackComments).where(eq(feedbackComments.id, draft.id));
      expect(sent.visibility).toBe("public");
    } finally {
      await db.delete(feedbackItems).where(eq(feedbackItems.id, ticket.id));
    }
  });

  test("/auth/me with AUTH_DISABLED: the oldest trainer, as admin with every capability", async () => {
    process.env.AUTH_DISABLED = "true";
    try {
      const res = await app.handle(new Request("http://localhost/v1/auth/me"));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        trainer: null,
        authDisabled: true,
        impersonator: null,
        platformRole: "admin",
        capabilities: [...PLATFORM_CAPABILITIES],
      });
    } finally {
      process.env.AUTH_DISABLED = "false";
    }
  });
  test("tickets say when their reporter has a platform role (no view as them), to those who see every ticket", async () => {
    const [fromDee, fromKai] = await db
      .insert(feedbackItems)
      .values([
        { trainerId: ids.dee, comment: "ZZ perm from dee", route: "/", context: ticketCtx },
        { trainerId: ids.kai, comment: "ZZ perm from kai", route: "/", context: ticketCtx },
      ])
      .returning();
    try {
      const list = (await (await get("/v1/feedback", await tokenFor("sue"))).json()) as { id: string; authorIsPlatform: boolean }[];
      expect(list.find((i) => i.id === fromDee.id)?.authorIsPlatform).toBe(true);
      expect(list.find((i) => i.id === fromKai.id)?.authorIsPlatform).toBe(false);
      const own = (await (await get("/v1/feedback", await tokenFor("kai"))).json()) as { id: string; authorIsPlatform: boolean }[];
      expect(own.find((i) => i.id === fromKai.id)?.authorIsPlatform).toBe(false);
    } finally {
      await db.delete(feedbackItems).where(inArray(feedbackItems.id, [fromDee.id, fromKai.id]));
    }
  });
});
