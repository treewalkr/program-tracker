import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { Elysia } from "elysia";
import { and, count, eq, inArray, like, ne } from "drizzle-orm";
import {
  aiGenerations,
  aiImports,
  appSettings,
  chatMessages,
  clientMessages,
  clientSessions,
  clients,
  coachingRules,
  db,
  llmCalls,
  llmFeedback,
  programs,
  trainerFeatures,
  trainerPreferences,
  trainers,
} from "@pt/db";
import { featureGlobals, TRAINER_FEATURES, type TrainerFeature } from "@pt/shared";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { claimTrainer, createSession, SESSION_COOKIE, type AuthConfig } from "./lib/auth";
import { claimClient, CLIENT_COOKIE } from "./lib/client-auth";
import { setFlag } from "./lib/flags";
import { declaredFeature, featureOffBody, featuresFor } from "./lib/features";
import { getDefaultTrainerId, oldestTrainerId } from "./lib/trainer";
import { app } from "./app";

assertTestDatabaseUrl(process.env.DATABASE_URL);

/**
 * Every route a per-trainer feature gates, and which. A route that starts (or
 * stops) declaring `{ feature }` fails the first test until it's listed here.
 */
const EXPECTED: Record<string, TrainerFeature> = {
  // AI writing (it costs money): starting a program draft, a weekly message, a preference or rule
  // distillation; reading, editing, approving, rejecting, copying and cancelling what exists stay
  "POST /v1/ai/generate": "ai_drafts",
  "POST /v1/ai/fill": "ai_drafts",
  "POST /v1/ai/generations/:id/revise": "ai_drafts",
  "POST /v1/ai/chat/": "ai_drafts",
  "POST /v1/ai/chat/turn": "ai_drafts",
  "POST /v1/ai/chat/proposals/:messageId/build": "ai_drafts",
  "POST /v1/ai/feedback/notes/:id/apply": "ai_drafts",
  "POST /v1/client-messages/generate": "ai_drafts",
  "POST /v1/ai/preferences/distill": "ai_drafts",
  "POST /v1/ai/rules/extract": "ai_drafts",
  // paste import, all of it
  "POST /v1/ai/imports/": "imports",
  "GET /v1/ai/imports/": "imports",
  "GET /v1/ai/imports/:id": "imports",
  "POST /v1/ai/imports/:id/cancel": "imports",
  "POST /v1/ai/imports/:id/history": "imports",
  "DELETE /v1/ai/imports/:id/history": "imports",
  // the plan chat's thread list (the rest of plan chat rides on the routes above)
  "GET /v1/plan/threads": "plan_chat",
  // the trainer's portal controls; turning a client's portal off stays
  "GET /v1/clients/:id/portal": "client_portal",
  "POST /v1/clients/:id/portal": "client_portal",
  "POST /v1/clients/:id/portal/reset": "client_portal",
  "PATCH /v1/clients/:id/portal/permissions": "client_portal",
};

/**
 * Routes under the feature areas that stay open whatever the features say, each
 * for a reason. With EXPECTED, every route in these areas is classified: a new
 * one fails the second test until it lands in one list or the other.
 */
const AVAILABLE: Record<string, string> = {
  "GET /v1/ai/generations": "reads existing drafts",
  "GET /v1/ai/generations/pending": "reads existing drafts",
  "GET /v1/ai/generations/:id": "reads an existing draft",
  "POST /v1/ai/generations/:id/approve": "approving an existing draft never orphans it",
  "POST /v1/ai/generations/:id/reject": "closes an existing draft",
  "POST /v1/ai/generations/:id/cancel": "stops spend, never starts it",
  "POST /v1/ai/generations/:id/phasing": "hand edit, no AI call",
  "POST /v1/ai/generations/:id/edit": "hand edit, no AI call",
  "GET /v1/ai/chat/": "reads the existing thread",
  "DELETE /v1/ai/chat/": "clears the existing thread",
  "POST /v1/ai/feedback/": "thumbs on existing output",
  "DELETE /v1/ai/feedback/": "thumbs on existing output",
  "POST /v1/ai/feedback/notes": "notes on existing output",
  "GET /v1/ai/feedback/notes": "notes on existing output",
  "GET /v1/ai/feedback/": "reads verdicts",
  "GET /v1/ai/providers": "lists models, no AI call",
  "GET /v1/ai/rules/": "coaching rules, no AI call",
  "POST /v1/ai/rules/": "coaching rules, no AI call",
  "PATCH /v1/ai/rules/:id": "coaching rules, no AI call",
  "POST /v1/ai/rules/:id/confirm": "coaching rules, no AI call",
  "POST /v1/ai/rules/:id/dismiss": "coaching rules, no AI call",
  "DELETE /v1/ai/rules/:id": "coaching rules, no AI call",
  "GET /v1/ai/prompt-templates/": "instruction library, no AI call",
  "POST /v1/ai/prompt-templates/": "instruction library, no AI call",
  "PUT /v1/ai/prompt-templates/:id": "instruction library, no AI call",
  "DELETE /v1/ai/prompt-templates/:id": "instruction library, no AI call",
  "GET /v1/client-messages/": "reads messages",
  "GET /v1/client-messages/:id": "reads a message",
  "POST /v1/client-messages/:id/approve": "approves an existing message",
  "POST /v1/client-messages/:id/reject": "rejects an existing message",
  "GET /v1/ai/preferences/": "reads preferences",
  "DELETE /v1/ai/preferences/:id": "removes a preference",
  "DELETE /v1/clients/:id/portal": "turning a client's portal off works while the feature is off",
};

/** Routes classified by path: everything under /v1/ai, the plan chat, client messages, the portal controls. */
const inArea = (path: string) =>
  /^\/v1\/(ai|plan|client-messages)(\/|$)/.test(path) || /^\/v1\/clients\/:id\/portal/.test(path);

/**
 * Routes classified by what they can reach: every route in a route file that imports, at any
 * depth, the model-calling layer. ai/provider.ts is the one file that talks to a model API
 * (pinned below by who calls fetch); ai/llm.ts is the wrapper every AI feature goes through.
 */
const SRC = import.meta.dir;
const LLM_LAYER = new Set(["ai/llm.ts", "ai/provider.ts"].map((f) => join(SRC, f)));
const transpiler = new Bun.Transpiler({ loader: "ts" });
const resolveLocal = (from: string, spec: string): string | null => {
  if (!spec.startsWith(".")) return null;
  const base = resolve(dirname(from), spec);
  return [`${base}.ts`, join(base, "index.ts"), base].find((c) => c.endsWith(".ts") && existsSync(c)) ?? null;
};
const reachesLlm = (file: string, seen = new Set<string>()): boolean => {
  if (LLM_LAYER.has(file)) return true;
  if (seen.has(file)) return false;
  seen.add(file);
  return transpiler.scanImports(readFileSync(file, "utf8")).some((i) => {
    const next = resolveLocal(file, i.path);
    return next !== null && reachesLlm(next, seen);
  });
};
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(join(dir, e.name)) : e.name.endsWith(".ts") && !e.name.includes(".test.") ? [join(dir, e.name)] : [],
  );
const ROUTE_FILES = sourceFiles(join(SRC, "routes"));
const LLM_ROUTE_FILES = ROUTE_FILES.filter((f) => reachesLlm(f));

describe("route features", () => {
  test("the declared features are exactly the expected map", () => {
    const declared = Object.fromEntries(
      app.routes.flatMap((r) => {
        const f = declaredFeature(r);
        return f ? [[`${r.method} ${r.path}`, f]] : [];
      }),
    );
    expect(declared).toEqual(EXPECTED);
    for (const f of Object.values(declared)) expect(TRAINER_FEATURES).toContain(f);
  });

  test("only ai/provider.ts calls a model API (the other fetches are Google sign-in and mail)", () => {
    const fetching = sourceFiles(SRC)
      .filter((f) => /\bfetch\(/.test(readFileSync(f, "utf8")))
      .map((f) => relative(SRC, f))
      .sort();
    expect(fetching).toEqual(["ai/provider.ts", "lib/auth.ts", "lib/mailer.ts"]);
  });

  test("the route files that reach the model-calling layer are exactly these", () => {
    expect(LLM_ROUTE_FILES.map((f) => relative(SRC, f)).sort()).toEqual([
      "routes/ai.ts",
      "routes/chat.ts",
      "routes/client-messages.ts",
      "routes/coaching-rules.ts",
      "routes/imports.ts",
      "routes/llm-feedback.ts",
      "routes/preferences.ts",
    ]);
  });

  test("every route in a feature area or an AI route file is classified: gated by a feature, or open for a reason", async () => {
    const mounted = new Set(app.routes.map((r) => `${r.method} ${r.path}`));
    const fromLlmFiles: string[] = [];
    for (const file of LLM_ROUTE_FILES) {
      const plugins = Object.values(await import(file)).filter((v): v is Elysia => v instanceof Elysia);
      expect(plugins.length, relative(SRC, file)).toBeGreaterThan(0);
      for (const p of plugins) for (const r of p.routes) fromLlmFiles.push(`${r.method} ${r.path}`);
    }
    // the plugins' own paths are the app's: classifying them classifies what's served
    for (const k of fromLlmFiles) expect(mounted.has(k), k).toBe(true);
    const area = [...new Set([...app.routes.filter((r) => inArea(r.path)).map((r) => `${r.method} ${r.path}`), ...fromLlmFiles])];
    expect(area.length).toBeGreaterThan(20);
    const unclassified = area.filter((k) => !(k in EXPECTED) && !(k in AVAILABLE));
    expect(unclassified).toEqual([]);
    // no stale entries either
    for (const k of Object.keys(AVAILABLE)) expect(area).toContain(k);
    for (const k of Object.keys(AVAILABLE)) expect(EXPECTED[k]).toBeUndefined();
  });
});

let dbUp = false;
try {
  await db.select({ id: trainers.id }).from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping feature DB tests");
}

const ADMIN = "feat-boss@example.com";
const cfg: AuthConfig = {
  clientId: "cid",
  clientSecret: "secret",
  redirectUri: "http://localhost:5173/v1/auth/google/callback",
  adminEmail: ADMIN,
};

type Res = { status: number; body: any; setCookie: string | null };
const call = async (method: string, path: string, opts: { token?: string; client?: string; body?: unknown } = {}): Promise<Res> => {
  const cookie = [opts.token && `${SESSION_COOKIE}=${opts.token}`, opts.client && `${CLIENT_COOKIE}=${opts.client}`].filter(Boolean).join("; ");
  const res = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: { ...(cookie ? { cookie } : {}), ...(opts.body !== undefined ? { "content-type": "application/json" } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  );
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // not JSON
  }
  return { status: res.status, body, setCookie: res.headers.get("set-cookie") };
};

describe.skipIf(!dbUp)("per-trainer features", () => {
  const env = {
    AUTH_DISABLED: "false",
    GOOGLE_CLIENT_ID: cfg.clientId,
    GOOGLE_CLIENT_SECRET: cfg.clientSecret,
    GOOGLE_REDIRECT_URI: cfg.redirectUri,
    ADMIN_EMAIL: ADMIN,
    IMPERSONATION: undefined as string | undefined,
    PLAN_CHAT: undefined as string | undefined,
    AI_DRAFTS: undefined as string | undefined,
    IMPORTS: undefined as string | undefined,
    CLIENT_PORTAL: undefined as string | undefined,
  };
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  const EMAILS = { sue: "feat-sue@example.com", kai: "feat-kai@example.com", ann: "feat-ann@example.com" };
  const ids = { sue: "", kai: "", ann: "" };
  const clientOf = { kai: "", ann: "" };
  let adminId = "";
  let adminBefore: typeof trainers.$inferSelect;
  let kaiGenId = "";
  let kaiProgramId = "";

  const adminToken = async () => {
    const claim = await claimTrainer(cfg, { sub: "sub-feat-boss", email: ADMIN, emailVerified: true, name: "Feature Boss", picture: null });
    if (!("trainerId" in claim)) throw new Error("admin claim failed");
    return (await createSession(claim.trainerId)).token;
  };
  const tokenFor = async (who: keyof typeof ids) => (await createSession(ids[who])).token;
  const override = (who: "kai" | "ann", feature: TrainerFeature, value: string | null) =>
    value === null
      ? db.delete(trainerFeatures).where(and(eq(trainerFeatures.trainerId, ids[who]), eq(trainerFeatures.feature, feature)))
      : db.insert(trainerFeatures).values({ trainerId: ids[who], feature, value }).onConflictDoUpdate({
          target: [trainerFeatures.trainerId, trainerFeatures.feature],
          set: { value },
        });
  const me = async (token: string) =>
    (await call("GET", "/v1/auth/me", { token })).body as {
      flags: { planChat: boolean; planChatMode: string };
      features: { aiDrafts: boolean; imports: boolean; clientPortal: boolean };
    };
  const imports = (who: "kai" | "ann", token: string) => call("GET", `/v1/ai/imports?clientId=${clientOf[who]}`, { token });
  /** Turns the client's portal on and signs in from the link: the link token and the session cookie. */
  const openPortal = async (who: "kai" | "ann") => {
    const on = await call("POST", `/v1/clients/${clientOf[who]}/portal`, { token: await tokenFor(who) });
    expect(on.status).toBe(200);
    const linkToken = decodeURIComponent((on.body.link as string).split("/me/link/")[1]);
    const signIn = await call("POST", `/v1/portal/link/${linkToken}`);
    expect(signIn.status).toBe(200);
    return { linkToken, session: /pt_client=([^;]+)/.exec(signIn.setCookie ?? "")![1] };
  };
  /** Rows of every table an AI start (or a paste import) writes. */
  const WRITTEN = { aiGenerations, chatMessages, aiImports, clientMessages, trainerPreferences, coachingRules, llmCalls, llmFeedback };
  const writtenCounts = async () =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(WRITTEN).map(async ([name, table]) => [name, (await db.select({ n: count() }).from(table as typeof aiGenerations))[0].n]),
      ),
    );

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
        { name: "Sue Support", email: EMAILS.sue, googleSub: "sub-feat-sue", platformRole: "support" },
        { name: "Kai Tan", email: EMAILS.kai, googleSub: "sub-feat-kai" },
        { name: "Ann Lee", email: EMAILS.ann, googleSub: "sub-feat-ann" },
      ])
      .returning();
    [ids.sue, ids.kai, ids.ann] = rows.map((r) => r.id);
    const cs = await db
      .insert(clients)
      .values([
        { trainerId: ids.kai, name: "ZZ Feat Kai's client" },
        { trainerId: ids.ann, name: "ZZ Feat Ann's client" },
      ])
      .returning();
    [clientOf.kai, clientOf.ann] = cs.map((c) => c.id);
    [{ id: kaiProgramId }] = await db
      .insert(programs)
      .values({ trainerId: ids.kai, clientId: clientOf.kai, name: "ZZ Feat block", sessions: [] })
      .returning();
    [{ id: kaiGenId }] = await db
      .insert(aiGenerations)
      .values({ trainerId: ids.kai, clientId: clientOf.kai, providerId: "mock", model: "mock", status: "pending" })
      .returning();
  });
  afterAll(async () => {
    await db.delete(trainers).where(inArray(trainers.email, Object.values(EMAILS)));
    await db.delete(trainers).where(and(eq(trainers.email, ADMIN), ne(trainers.id, adminId)));
    await db.update(trainers).set(adminBefore).where(eq(trainers.id, adminId));
    await db.delete(trainerFeatures);
    await db.delete(appSettings).where(like(appSettings.key, "flag:%"));
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  beforeEach(async () => {
    await db.delete(trainerFeatures);
    await db.delete(appSettings).where(like(appSettings.key, "flag:%"));
    for (const k of ["PLAN_CHAT", "AI_DRAFTS", "IMPORTS", "CLIENT_PORTAL"]) delete process.env[k];
  });

  test("an empty overrides table answers as before: the new features on, plan chat as its flag", async () => {
    const kai = await tokenFor("kai");
    expect(await me(kai)).toMatchObject({
      flags: { planChat: false, planChatMode: "off" },
      features: { aiDrafts: true, imports: true, clientPortal: true },
    });
    expect((await imports("kai", kai)).status).toBe(200);
    expect((await call("GET", "/v1/plan/threads", { token: kai })).status).toBe(404);
    await setFlag("plan_chat", "only", null);
    expect((await me(kai)).flags).toEqual({ impersonation: false, planChat: true, planChatMode: "only", teams: false } as never);
    expect((await call("GET", "/v1/plan/threads", { token: kai })).status).toBe(200);
  });

  test("an override on one trainer never touches another; clearing it restores the global value", async () => {
    const [kai, ann] = [await tokenFor("kai"), await tokenFor("ann")];
    await override("kai", "imports", "off");
    const off = await imports("kai", kai);
    expect(off.status).toBe(404);
    expect(off.body).toEqual(featureOffBody("imports"));
    expect((await me(kai)).features.imports).toBe(false);
    expect((await imports("ann", ann)).status).toBe(200);
    expect((await me(ann)).features).toEqual({ aiDrafts: true, imports: true, clientPortal: true });

    await override("kai", "imports", null);
    expect((await imports("kai", kai)).status).toBe(200);
    expect((await me(kai)).features.imports).toBe(true);
  });

  test("ai_drafts off: starting AI drafting 404s; reading, cancelling and hand edits stay", async () => {
    const kai = await tokenFor("kai");
    await override("kai", "ai_drafts", "off");
    const [msg] = await db.insert(chatMessages).values({ trainerId: ids.kai, clientId: clientOf.kai, role: "assistant", content: "ZZ" }).returning();
    const [note] = await db
      .insert(llmFeedback)
      .values({ trainerId: ids.kai, clientId: clientOf.kai, subjectKind: "generation", subjectId: kaiGenId, signal: "note" })
      .returning();
    const refused: [string, string, unknown?][] = [
      ["POST", "/v1/ai/generate", { clientId: clientOf.kai }],
      ["POST", "/v1/ai/fill", { clientId: clientOf.kai, basedOnProgramId: kaiProgramId }],
      ["POST", `/v1/ai/generations/${kaiGenId}/revise`, { message: "more squats" }],
      ["POST", "/v1/ai/chat", { clientId: clientOf.kai, message: "how is she doing?" }],
      ["POST", "/v1/ai/chat/turn", { clientId: clientOf.kai, message: "swap the bench" }],
      ["POST", `/v1/ai/chat/proposals/${msg.id}/build`, {}],
      ["POST", `/v1/ai/feedback/notes/${note.id}/apply`],
    ];
    for (const [method, path, body] of refused) {
      const r = await call(method, path, { token: kai, body });
      expect(r.status, `${method} ${path}`).toBe(404);
      expect(r.body, `${method} ${path}`).toEqual(featureOffBody("ai_drafts"));
    }
    expect((await me(kai)).features.aiDrafts).toBe(false);

    expect((await call("GET", `/v1/ai/generations?clientId=${clientOf.kai}`, { token: kai })).status).toBe(200);
    expect((await call("GET", "/v1/ai/generations/pending", { token: kai })).status).toBe(200);
    expect((await call("GET", `/v1/ai/generations/${kaiGenId}`, { token: kai })).status).toBe(200);
    expect((await call("GET", `/v1/ai/chat?clientId=${clientOf.kai}`, { token: kai })).status).toBe(200);
    // approve / reject / hand edits reach their own checks (a pending draft can't be approved), never the feature's 404
    for (const [path, body] of [
      [`/v1/ai/generations/${kaiGenId}/approve`, {}],
      [`/v1/ai/generations/${kaiGenId}/edit`, { ops: [{}] }],
      [`/v1/ai/generations/${kaiGenId}/phasing`, { phasing: {} }],
    ] as const) {
      const r = await call("POST", path, { token: kai, body });
      expect(r.body, path).not.toEqual(featureOffBody("ai_drafts"));
    }
    const cancelled = await call("POST", `/v1/ai/generations/${kaiGenId}/cancel`, { token: kai });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe("cancelled");
  });

  test("plan chat: global off with an override of both → on for that trainer only; the env kill beats the override", async () => {
    const [kai, ann] = [await tokenFor("kai"), await tokenFor("ann")];
    await override("kai", "plan_chat", "both");
    expect((await call("GET", "/v1/plan/threads", { token: kai })).status).toBe(200);
    expect((await me(kai)).flags).toMatchObject({ planChat: true, planChatMode: "both" });
    expect((await call("GET", "/v1/plan/threads", { token: ann })).status).toBe(404);
    expect((await me(ann)).flags).toMatchObject({ planChat: false, planChatMode: "off" });

    process.env.PLAN_CHAT = "off";
    expect((await call("GET", "/v1/plan/threads", { token: kai })).status).toBe(404);
    expect((await me(kai)).flags).toMatchObject({ planChat: false, planChatMode: "off" });
    delete process.env.PLAN_CHAT;

    // an override can also turn it off for one trainer while it's on for everyone
    await setFlag("plan_chat", "only", null);
    await override("kai", "plan_chat", "off");
    expect((await call("GET", "/v1/plan/threads", { token: kai })).status).toBe(404);
    expect((await call("GET", "/v1/plan/threads", { token: ann })).status).toBe(200);
  });

  test("every new feature has an env kill switch that beats an override of on", async () => {
    const kai = await tokenFor("kai");
    await override("kai", "imports", "on");
    process.env.IMPORTS = "off";
    process.env.AI_DRAFTS = "off";
    expect((await imports("kai", kai)).status).toBe(404);
    expect((await me(kai)).features).toEqual({ aiDrafts: false, imports: false, clientPortal: true });
  });

  test("client portal off: the session 401s and the link is refused, and both work again once it's back on", async () => {
    const kai = await tokenFor("kai");
    const on = await call("POST", `/v1/clients/${clientOf.kai}/portal`, { token: kai });
    expect(on.status).toBe(200);
    const linkToken = decodeURIComponent((on.body.link as string).split("/me/link/")[1]);
    const signIn = await call("POST", `/v1/portal/link/${linkToken}`);
    expect(signIn.status).toBe(200);
    const session = /pt_client=([^;]+)/.exec(signIn.setCookie ?? "")![1];
    expect((await call("GET", "/v1/portal/me", { client: session })).status).toBe(200);

    await override("kai", "client_portal", "off");
    expect((await me(kai)).features.clientPortal).toBe(false);
    expect((await call("GET", "/v1/portal/me", { client: session })).status).toBe(401);
    expect((await call("GET", `/v1/portal/link/${linkToken}`)).status).toBe(404);
    expect((await call("POST", `/v1/portal/link/${linkToken}`)).status).toBe(404);
    for (const [method, path, body] of [
      ["GET", `/v1/clients/${clientOf.kai}/portal`],
      ["POST", `/v1/clients/${clientOf.kai}/portal`],
      ["POST", `/v1/clients/${clientOf.kai}/portal/reset`],
      ["PATCH", `/v1/clients/${clientOf.kai}/portal/permissions`, { log: false }],
    ] as [string, string, unknown?][]) {
      const r = await call(method, path, { token: kai, body });
      expect(r.status, `${method} ${path}`).toBe(404);
      expect(r.body).toEqual(featureOffBody("client_portal"));
    }
    // nothing was cleared: the client's portal and session are as they were
    const [row] = await db.select().from(clients).where(eq(clients.id, clientOf.kai));
    expect(row.portalEnabledAt).not.toBeNull();
    expect(await db.select().from(clientSessions).where(eq(clientSessions.clientId, clientOf.kai))).toHaveLength(1);

    // the env kill closes it too, for everyone
    await override("kai", "client_portal", null);
    process.env.CLIENT_PORTAL = "off";
    expect((await call("GET", "/v1/portal/me", { client: session })).status).toBe(401);
    delete process.env.CLIENT_PORTAL;

    // back on: the same session works
    expect((await call("GET", "/v1/portal/me", { client: session })).status).toBe(200);

    // off again: the trainer can still turn the client's portal off
    await override("kai", "client_portal", "off");
    const offForClient = await call("DELETE", `/v1/clients/${clientOf.kai}/portal`, { token: kai });
    expect(offForClient.status).toBe(200);
    expect(offForClient.body.enabled).toBe(false);
    await override("kai", "client_portal", null);
    expect((await call("GET", "/v1/portal/me", { client: session })).status).toBe(401);
  });

  test("during a view, /auth/me and the routes follow the viewed trainer's features", async () => {
    await setFlag("impersonation", true, null);
    await override("kai", "imports", "off");
    await override("kai", "plan_chat", "both");
    const token = await adminToken();
    expect((await me(token)).features.imports).toBe(true);
    expect((await call("POST", "/v1/admin/impersonate", { token, body: { trainerId: ids.kai } })).status).toBe(200);
    try {
      expect(await me(token)).toMatchObject({ flags: { planChatMode: "both" }, features: { imports: false } });
      expect((await imports("kai", token)).status).toBe(404);
      expect((await call("GET", "/v1/plan/threads", { token })).status).toBe(200);
    } finally {
      await call("POST", "/v1/auth/impersonate/stop", { token });
    }
    expect(await me(token)).toMatchObject({ flags: { planChatMode: "off" }, features: { imports: true } });
  });

  test("admin reads and sets a trainer's features; support is refused; values are checked", async () => {
    const boss = await adminToken();
    const sue = await tokenFor("sue");
    const path = `/v1/admin/trainers/${ids.kai}/features`;
    expect((await call("GET", path, { token: sue })).status).toBe(403);
    expect((await call("PUT", `${path}/imports`, { token: sue, body: { value: "off" } })).status).toBe(403);
    expect(await db.select().from(trainerFeatures)).toHaveLength(0);

    const read = await call("GET", path, { token: boss });
    expect(read.status).toBe(200);
    expect(read.body.trainer).toEqual({ id: ids.kai, name: "Kai Tan" });
    expect(read.body.features.map((f: { feature: string }) => f.feature)).toEqual([...TRAINER_FEATURES]);
    expect(read.body.features.find((f: { feature: string }) => f.feature === "imports")).toMatchObject({
      value: "on",
      override: null,
      global: "on",
      killed: false,
      values: ["off", "on"],
    });

    const set = await call("PUT", `${path}/imports`, { token: boss, body: { value: "off" } });
    expect(set.status).toBe(200);
    expect(set.body.features.find((f: { feature: string }) => f.feature === "imports")).toMatchObject({ value: "off", override: "off" });
    const [row] = await db.select().from(trainerFeatures).where(eq(trainerFeatures.trainerId, ids.kai));
    expect(row).toMatchObject({ feature: "imports", value: "off" });
    expect(row.updatedBy).not.toBeNull();
    // the list carries each row's overrides, in the same call
    const list = await call("GET", "/v1/admin/trainers", { token: boss });
    const rows = list.body.trainers as { id: string; featureOverrides: Record<string, string> }[];
    expect(rows.find((r) => r.id === ids.kai)?.featureOverrides).toEqual({ imports: "off" });
    expect(rows.find((r) => r.id === ids.ann)?.featureOverrides).toEqual({});

    const pilot = await call("PUT", `${path}/plan_chat`, { token: boss, body: { value: "only" } });
    expect(pilot.body.features.find((f: { feature: string }) => f.feature === "plan_chat")).toMatchObject({ value: "only", override: "only", global: "off" });

    expect((await call("PUT", `${path}/imports`, { token: boss, body: { value: "both" } })).status).toBe(422);
    expect((await call("PUT", `${path}/plan_chat`, { token: boss, body: { value: "on" } })).status).toBe(422);
    expect((await call("PUT", `${path}/impersonation`, { token: boss, body: { value: "on" } })).status).toBe(422);
    expect((await call("PUT", `/v1/admin/trainers/${crypto.randomUUID()}/features/imports`, { token: boss, body: { value: "off" } })).status).toBe(404);

    const cleared = await call("PUT", `${path}/imports`, { token: boss, body: { value: null } });
    expect(cleared.status).toBe(200);
    expect(cleared.body.features.find((f: { feature: string }) => f.feature === "imports")).toMatchObject({ value: "on", override: null });
    expect(await featuresFor(ids.kai)).toEqual({ plan_chat: "only", ai_drafts: "on", imports: "on", client_portal: "on" });

    process.env.AI_DRAFTS = "off";
    const killed = await call("GET", path, { token: boss });
    expect(killed.body.features.find((f: { feature: string }) => f.feature === "ai_drafts")).toMatchObject({ value: "off", killed: true, global: "on" });
  });

  test("a refused start writes nothing: no draft, message, import, rule, preference or model call", async () => {
    const kai = await tokenFor("kai");
    await override("kai", "ai_drafts", "off");
    await override("kai", "imports", "off");
    const [msg] = await db.insert(chatMessages).values({ trainerId: ids.kai, clientId: clientOf.kai, role: "assistant", content: "ZZ" }).returning();
    const [note] = await db
      .insert(llmFeedback)
      .values({ trainerId: ids.kai, clientId: clientOf.kai, subjectKind: "generation", subjectId: kaiGenId, signal: "note" })
      .returning();
    const before = await writtenCounts();
    const refused: [string, string, TrainerFeature, unknown?][] = [
      ["POST", "/v1/ai/generate", "ai_drafts", { clientId: clientOf.kai }],
      ["POST", "/v1/ai/fill", "ai_drafts", { clientId: clientOf.kai, basedOnProgramId: kaiProgramId }],
      ["POST", `/v1/ai/generations/${kaiGenId}/revise`, "ai_drafts", { message: "more squats" }],
      ["POST", "/v1/ai/chat", "ai_drafts", { clientId: clientOf.kai, message: "how is she doing?" }],
      ["POST", "/v1/ai/chat/turn", "ai_drafts", { clientId: clientOf.kai, message: "swap the bench" }],
      ["POST", `/v1/ai/chat/proposals/${msg.id}/build`, "ai_drafts", {}],
      ["POST", `/v1/ai/feedback/notes/${note.id}/apply`, "ai_drafts"],
      ["POST", "/v1/client-messages/generate", "ai_drafts", { clientId: clientOf.kai, programId: kaiProgramId, week: 1 }],
      ["POST", "/v1/ai/preferences/distill", "ai_drafts", { clientId: clientOf.kai }],
      ["POST", "/v1/ai/rules/extract", "ai_drafts", { generationId: kaiGenId }],
      ["POST", "/v1/ai/imports", "imports", { clientId: clientOf.kai, text: "Squat 3x5 100kg" }],
    ];
    for (const [method, path, feature, body] of refused) {
      const r = await call(method, path, { token: kai, body });
      expect(r.status, `${method} ${path}`).toBe(404);
      expect(r.body, `${method} ${path}`).toEqual(featureOffBody(feature));
    }
    expect(await writtenCounts()).toEqual(before);
  });

  test("AI writing off: weekly messages, preferences and rules that exist still read, edit and approve", async () => {
    const kai = await tokenFor("kai");
    await override("kai", "ai_drafts", "off");
    const [m] = await db
      .insert(clientMessages)
      .values({ trainerId: ids.kai, clientId: clientOf.kai, programId: kaiProgramId, week: 1, providerId: "mock", model: "mock", status: "pending" } as typeof clientMessages.$inferInsert)
      .returning();
    expect((await call("GET", `/v1/client-messages?clientId=${clientOf.kai}`, { token: kai })).status).toBe(200);
    expect((await call("GET", `/v1/client-messages/${m.id}`, { token: kai })).status).toBe(200);
    const approved = await call("POST", `/v1/client-messages/${m.id}/approve`, { token: kai, body: { text: "Great week!" } });
    expect(approved.body).not.toEqual(featureOffBody("ai_drafts"));
    expect((await call("GET", "/v1/ai/preferences", { token: kai })).status).toBe(200);
    expect((await call("GET", "/v1/ai/rules", { token: kai })).status).toBe(200);
    const rule = await call("POST", "/v1/ai/rules", { token: kai, body: { text: "No barbell back squats", scope: "trainer" } });
    expect(rule.body).not.toEqual(featureOffBody("ai_drafts"));
  });

  test("AI writing off, for the account or everywhere: a note and a 👎 are saved, no model is called and no rule proposed", async () => {
    const kai = await tokenFor("kai");
    const [broken] = await db
      .insert(coachingRules)
      .values({ trainerId: ids.kai, text: "ZZ No barbell squats", category: "style", status: "active", source: "manual" } as typeof coachingRules.$inferInsert)
      .returning();
    const words = { comment: "Too heavy", correction: "Belt squat 3×8", scope: "always", violatedRuleId: broken.id };
    // a drafted one: extraction follows the model that wrote the output (the mock)
    const drafted = await call("POST", "/v1/ai/generate", { token: kai, body: { clientId: clientOf.kai, providerId: "mock" } });
    const subject = { subjectKind: "generation", subjectId: drafted.body.id };
    const sends: [string, unknown][] = [
      ["/v1/ai/feedback/notes", { ...subject, anchor: { type: "text", quote: "Back squat", start: 0, end: 10 }, ...words }],
      ["/v1/ai/feedback", { ...subject, signal: "thumbs_down", ...words }],
    ];
    const off = [() => override("kai", "ai_drafts", "off"), async () => void (process.env.AI_DRAFTS = "off")];
    for (const turnOff of off) {
      await db.delete(trainerFeatures);
      await turnOff();
      for (const [path, body] of sends) {
        const before = await writtenCounts();
        const r = await call("POST", path, { token: kai, body });
        expect(r.status, path).toBe(201);
        expect(r.body, path).toMatchObject({ rule: null, ruleError: featureOffBody("ai_drafts").error });
        // the feedback row is the only thing written: no llm_calls row, no proposed rule
        expect(await writtenCounts(), path).toEqual({ ...before, llmFeedback: before.llmFeedback + 1 });
      }
    }
    // the broken-rule count needs no AI
    expect((await db.select().from(coachingRules).where(eq(coachingRules.id, broken.id)))[0].violatedCount).toBe(4);
    // back on, the same note proposes a rule
    delete process.env.AI_DRAFTS;
    await db.delete(trainerFeatures);
    const on = await call("POST", sends[0][0], { token: kai, body: sends[0][1] });
    expect(on.body.rule).toMatchObject({ status: "proposed" });
  });

  test("one trainer's client portal off never closes another's: B's session and link still work", async () => {
    const kaiPortal = await openPortal("kai");
    const annPortal = await openPortal("ann");
    await override("kai", "client_portal", "off");
    expect((await call("GET", "/v1/portal/me", { client: kaiPortal.session })).status).toBe(401);
    expect((await call("GET", `/v1/portal/link/${kaiPortal.linkToken}`)).status).toBe(404);
    expect((await call("GET", "/v1/portal/me", { client: annPortal.session })).status).toBe(200);
    expect((await call("GET", `/v1/portal/link/${annPortal.linkToken}`)).status).toBe(200);
    expect((await call("POST", `/v1/portal/link/${annPortal.linkToken}`)).status).toBe(200);
    expect((await call("GET", `/v1/clients/${clientOf.ann}/portal`, { token: await tokenFor("ann") })).status).toBe(200);
  });

  test("Google client sign-in is refused while the trainer's client portal is off, and works again after", async () => {
    const email = "feat-kai-member@example.com";
    await db.update(clients).set({ email, portalEnabledAt: new Date(), portalGoogleSub: null }).where(eq(clients.id, clientOf.kai));
    const profile = { sub: "sub-feat-kai-member", email, emailVerified: true, name: "Kai's member", picture: null };
    try {
      // invited by email, not linked yet: refused while off, nothing linked
      await override("kai", "client_portal", "off");
      expect(await claimClient(profile)).toEqual({ rejection: "not_allowed" });
      expect((await db.select().from(clients).where(eq(clients.id, clientOf.kai)))[0].portalGoogleSub).toBeNull();
      await override("kai", "client_portal", null);
      expect(await claimClient(profile)).toEqual({ clientId: clientOf.kai });
      // linked by Google now: still refused while off
      await override("kai", "client_portal", "off");
      expect(await claimClient(profile)).toEqual({ rejection: "not_allowed" });
      await override("kai", "client_portal", null);
      expect(await claimClient(profile)).toEqual({ clientId: clientOf.kai });
    } finally {
      await db.update(clients).set({ email: null, portalGoogleSub: null }).where(eq(clients.id, clientOf.kai));
    }
  });

  test("the overview carries no portal link while the trainer's client portal is off", async () => {
    const kai = await tokenFor("kai");
    await openPortal("kai");
    await openPortal("ann");
    const linkOf = async (who: "kai" | "ann", token: string) => {
      const r = await call("GET", "/v1/clients/overview", { token });
      expect(r.status).toBe(200);
      return (r.body as { client: { id: string }; portalLink: string | null }[]).find((row) => row.client.id === clientOf[who])!.portalLink;
    };
    expect(await linkOf("kai", kai)).toContain("/me/link/");
    await override("kai", "client_portal", "off");
    expect(await linkOf("kai", kai)).toBeNull();
    expect(await linkOf("ann", await tokenFor("ann"))).toContain("/me/link/");
    process.env.CLIENT_PORTAL = "off";
    expect(await linkOf("ann", await tokenFor("ann"))).toBeNull();
    delete process.env.CLIENT_PORTAL;
    await override("kai", "client_portal", null);
    expect(await linkOf("kai", kai)).toContain("/me/link/");
  });

  test("AUTH_DISABLED: /auth/me answers the oldest trainer's features in the usual shape, and never writes", async () => {
    process.env.AUTH_DISABLED = "true";
    try {
      const oldest = (await oldestTrainerId())!;
      expect(oldest).toBeTruthy();
      const [{ n: trainersBefore }] = await db.select({ n: count() }).from(trainers);
      await override("kai", "imports", "off"); // not the oldest: no effect
      await db.insert(trainerFeatures).values({ trainerId: oldest, feature: "ai_drafts", value: "off" });
      await setFlag("plan_chat", "both", null);
      const r = await call("GET", "/v1/auth/me");
      expect(r.status).toBe(200);
      expect(r.body).toEqual({
        trainer: null,
        authDisabled: true,
        impersonator: null,
        platformRole: "admin",
        capabilities: expect.any(Array),
        flags: { impersonation: false, planChat: true, planChatMode: "both" },
        features: { aiDrafts: false, imports: true, clientPortal: true },
      });
      expect((await db.select({ n: count() }).from(trainers))[0].n).toBe(trainersBefore);
      // no trainer at all (an empty database): the global values, without seeding one
      expect(await featuresFor(null)).toEqual(featureGlobals("both"));
    } finally {
      process.env.AUTH_DISABLED = "false";
    }
  });

  test("an unknown stored value reads as inherit, in the resolver and in the portal's SQL alike", async () => {
    // only a direct DB edit can store one: the admin route checks values
    const kai = await tokenFor("kai");
    await override("kai", "imports", "sometimes");
    expect((await imports("kai", kai)).status).toBe(200);
    expect((await featuresFor(ids.kai)).imports).toBe("on");

    // client_portal goes through both paths: resolveFeature (the controls, the overview, /auth/me)
    // and client-auth's SQL (sessions, links, Google sign-in). They must agree.
    const portal = await openPortal("kai");
    await override("kai", "client_portal", "sometimes");
    expect((await featuresFor(ids.kai)).client_portal).toBe("on");
    expect((await me(kai)).features.clientPortal).toBe(true);
    expect((await call("GET", `/v1/clients/${clientOf.kai}/portal`, { token: kai })).status).toBe(200);
    expect((await call("GET", "/v1/portal/me", { client: portal.session })).status).toBe(200);
    expect((await call("GET", `/v1/portal/link/${portal.linkToken}`)).status).toBe(200);
  });
});
