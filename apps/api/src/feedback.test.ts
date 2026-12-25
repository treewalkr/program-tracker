import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { feedbackComments, clients, db, feedbackItems, trainers } from "@pt/db";
import type { FeedbackContext } from "@pt/shared";
import { parseStatuses } from "./lib/feedback";
import { createSession, SESSION_COOKIE } from "./lib/auth";
import { getDefaultTrainerId } from "./lib/trainer";
import { API_VERSION } from "./lib/build";
import { settleFeedbackNotifications } from "./lib/feedback-notify";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { app } from "./app";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select({ id: feedbackItems.id }).from(feedbackItems).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping feedback DB tests");
}

// 1×1 transparent PNG
const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const context: FeedbackContext = {
  route: { path: "/clients/c1", id: "/clients/[id]", params: { id: "c1" } },
  target: {
    source: { file: "apps/web/src/lib/components/SetChips.svelte", line: 12, column: 4 },
    chain: [{ type: "component", file: "apps/web/src/routes/clients/[id]/+page.svelte", line: 80, column: 2 }],
    tag: "span",
    text: "4×8",
    html: "<span>4×8</span>",
    headings: ["Ann"],
    selector: "main > span",
    rect: { x: 0, y: 0, width: 10, height: 10 },
  },
  pageData: { client: { name: "Ann" } },
  viewport: { width: 1280, height: 800, dpr: 2 },
  userAgent: "test",
  appVersion: "abc1234",
};

/**
 * No token: AUTH_DISABLED (the preload default) — the oldest trainer, as admin.
 * With a token: the guard is switched on for that one request.
 */
const call = async (method: string, path: string, body?: unknown, token?: string) => {
  const prev = process.env.AUTH_DISABLED;
  if (token) process.env.AUTH_DISABLED = "false";
  try {
    return await app.handle(
      new Request(`http://local${path}`, {
        method,
        headers: {
          // FormData sets its own multipart boundary
          ...(body instanceof FormData ? {} : { "content-type": "application/json" }),
          ...(token ? { cookie: `${SESSION_COOKIE}=${token}` } : {}),
        },
        body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      }),
    );
  } finally {
    process.env.AUTH_DISABLED = prev;
  }
};
const json = async (res: Response) => (await res.json()) as any;
const png = () => new File([Buffer.from(PNG_B64, "base64")], "shot.png", { type: "image/png" });
/** Multipart body the way Eden builds it: objects as JSON, files as parts. */
const form = (fields: Record<string, unknown>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    for (const x of Array.isArray(v) ? v : [v]) f.append(k, x instanceof File ? x : typeof x === "object" ? JSON.stringify(x) : String(x));
  }
  return f;
};

describe("feedback helpers", () => {
  test("parseStatuses keeps only known statuses", () => {
    expect(parseStatuses("accepted,bogus,new")).toEqual(["new", "accepted"]);
    expect(parseStatuses(undefined)).toBeNull();
  });
});

describe.skipIf(!dbUp)("feedback routes", () => {
  let id = "";
  let handle = "";

  test("submit stores the item with its source", async () => {
    const res = await call(
      "POST",
      "/v1/feedback",
      form({ comment: "  I can't tell which sets are warm-ups.  ", context, images: [png()], kinds: "element" }),
    );
    expect(res.status).toBe(200);
    const body = await json(res);
    id = body.id;
    handle = body.handle;
    expect(handle).toMatch(/^FB-\d{3,}$/);

    const item = await json(await call("GET", `/v1/feedback/${id}`));
    expect(item.status).toBe("new");
    expect(item.comment).toBe("I can't tell which sets are warm-ups.");
    expect(item.source).toBe("apps/web/src/lib/components/SetChips.svelte:12:4");
    expect(item.attachments).toEqual([
      { id: expect.any(String), kind: "element", mime: "image/png", width: 1, height: 1, position: 0 },
    ]);
    const [me] = await db.select().from(trainers).where(eq(trainers.id, await getDefaultTrainerId()));
    expect(item.author).toEqual({ id: me.id, name: me.name, avatarUrl: me.avatarUrl });
  });

  test("redacts page data on ingest, whatever the client sent", async () => {
    const leaky = { ...context, pageData: { client: { name: "Ann", email: "ann@x.com", note: "call 081-234-5678" } } };
    const res = await call("POST", "/v1/feedback", { comment: "redact me", context: leaky });
    expect(res.status).toBe(200);
    const created = await json(res);
    const item = await json(await call("GET", `/v1/feedback/${created.id}`));
    expect(item.context.pageData).toEqual({ client: { name: "Ann", email: "[redacted]", note: "call [phone]" } });
    await db.delete(feedbackItems).where(eq(feedbackItems.id, created.id));
  });

  test("a ticket stored before links were masked doesn't hand one out", async () => {
    const secret = "OldzZJ-dQ3qKi7ybRVaYht1YR4kwpjm_8lCL00MZQs";
    const link = `https://pt.example.com/me/link/${secret}`;
    const res = await call("POST", "/v1/feedback", { comment: "Old ticket", kind: "bug", context });
    const { id: ticket } = await json(res);
    try {
      await call("POST", `/v1/feedback/${ticket}/comments`, { body: "Old reply" });
      // as an older build stored them
      await db.update(feedbackComments).set({ body: `Try ${link}` }).where(eq(feedbackComments.itemId, ticket));
      await db
        .update(feedbackItems)
        .set({
          comment: `Broken: ${link}`,
          route: `/me/link/${secret}`,
          context: { ...context, route: { path: `/me/link/${secret}`, id: "/me/link/[token]", params: { token: secret } }, target: { ...context.target, text: link, html: `<code>${link}</code>` } },
        })
        .where(eq(feedbackItems.id, ticket));
      const one = JSON.stringify(await json(await call("GET", `/v1/feedback/${ticket}`)));
      expect(one).toContain("Broken: https://pt.example.com/me/link/[token]");
      expect(one).toContain("Try https://pt.example.com/me/link/[token]");
      expect(one).not.toContain(secret);
      expect(JSON.stringify(await json(await call("GET", "/v1/feedback")))).not.toContain(secret);
    } finally {
      await db.delete(feedbackItems).where(eq(feedbackItems.id, ticket));
    }
  });

  test("stores no portal access link: comment, edit, reply, address or element, whatever the client sent", async () => {
    const secret = "UixGzZJ-dQ3qKi7ybRVaYht1YR4kwpjm_8lCL00MZQs";
    const link = `https://pt.example.com/me/link/${secret}`;
    const leaky = {
      ...context,
      route: { path: `/me/link/${secret}`, id: "/me/link/[token]", params: { token: secret } },
      target: { ...context.target, text: link, html: `<code>${link}</code>` },
      pageData: { portalLink: link },
      report: { expected: `${link} opens`, actual: link },
    };
    const res = await call("POST", "/v1/feedback", { comment: `Broken: ${link}`, kind: "bug", context: leaky });
    expect(res.status).toBe(200);
    const { id: ticket } = await json(res);
    try {
      const stored = async () => (await db.select().from(feedbackItems).where(eq(feedbackItems.id, ticket)))[0];
      const row = await stored();
      expect(JSON.stringify(row)).not.toContain(secret);
      expect(row.comment).toBe("Broken: https://pt.example.com/me/link/[token]");
      expect(row.route).toBe("/me/link/[token]");
      const edited = await call("PATCH", `/v1/feedback/${ticket}/content`, {
        comment: `Still broken: ${link}`,
        report: { actual: link },
        version: row.createdAt.toISOString(),
        layout: [],
      });
      expect(edited.status).toBe(200);
      const reply = await call("POST", `/v1/feedback/${ticket}/comments`, { body: `Try ${link}` });
      expect((await json(reply)).body).toBe("Try https://pt.example.com/me/link/[token]");
      const after = await stored();
      expect(after.comment).toBe("Still broken: https://pt.example.com/me/link/[token]");
      expect(JSON.stringify(after)).not.toContain(secret);
    } finally {
      await db.delete(feedbackItems).where(eq(feedbackItems.id, ticket));
    }
  });

  test("stores the runtime snapshot redacted, and refuses a malformed one", async () => {
    const runtime = {
      errors: [{ source: "console", message: "no client kai@x.com", msAgo: 10 }],
      requests: [{ method: "GET", path: "/v1/clients/c1", status: 500, ms: 40, requestId: "ab12cd34", msAgo: 5 }],
      breadcrumbs: [{ kind: "route", detail: "/clients/c1", msAgo: 100 }],
      session: { role: "trainer", locale: "en-US", online: true, standalone: false },
    };
    const res = await call("POST", "/v1/feedback", { comment: "runtime", context: { ...context, runtime } });
    expect(res.status).toBe(200);
    const created = await json(res);
    const item = await json(await call("GET", `/v1/feedback/${created.id}`));
    expect(item.context.runtime.errors[0].message).toBe("no client [email]");
    expect(item.context.runtime.requests[0].requestId).toBe("ab12cd34");
    await db.delete(feedbackItems).where(eq(feedbackItems.id, created.id));

    const bad = await call("POST", "/v1/feedback", {
      comment: "runtime",
      context: { ...context, runtime: { ...runtime, errors: [{ source: "nope", message: "x", msAgo: 1 }] } },
    });
    expect(bad.status).toBe(422);
    expect((await json(bad)).error).toBe("invalid runtime");
  });

  test("rejects an empty comment", async () => {
    const res = await call("POST", "/v1/feedback", { comment: "", context });
    expect(res.status).toBe(422);
  });

  test("serves the screenshot bytes by attachment", async () => {
    const [shot] = (await json(await call("GET", `/v1/feedback/${id}`))).attachments;
    const res = await call("GET", `/v1/feedback/${id}/attachments/${shot.id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await res.arrayBuffer()).equals(Buffer.from(PNG_B64, "base64"))).toBe(true);
  });

  test("new items stay out of the default export until accepted", async () => {
    const before = await (await call("GET", "/v1/feedback/export")).text();
    expect(before).not.toContain(handle);

    const patched = await json(
      await call("PATCH", `/v1/feedback/${id}`, { status: "accepted", triageNote: "muted chip for warm-ups" }),
    );
    expect(patched.status).toBe("accepted");

    const md = await (await call("GET", "/v1/feedback/export")).text();
    expect(md).toContain(`## ${handle} · accepted`);
    expect(md).toContain("> I can't tell which sets are warm-ups.");
    const [shot] = (await json(await call("GET", `/v1/feedback/${id}`))).attachments;
    expect(md).toContain(`http://local/v1/feedback/${id}/attachments/${shot.id}`);
    expect(md).toContain("muted chip for warm-ups");

    const asJson = await json(await call("GET", "/v1/feedback/export?format=json"));
    expect(asJson.some((i: { id: string }) => i.id === id)).toBe(true);
  });

  test("list filters by status", async () => {
    const accepted = await json(await call("GET", "/v1/feedback?status=accepted"));
    expect(accepted.every((i: { status: string }) => i.status === "accepted")).toBe(true);
    const done = await json(await call("GET", "/v1/feedback?status=done"));
    expect(done.some((i: { id: string }) => i.id === id)).toBe(false);
  });

  test("rejects an unknown status", async () => {
    expect((await call("PATCH", `/v1/feedback/${id}`, { status: "maybe" })).status).toBe(422);
  });

  test("delete removes it; missing ids 404", async () => {
    expect((await call("DELETE", `/v1/feedback/${id}`)).status).toBe(200);
    expect((await call("GET", `/v1/feedback/${id}`)).status).toBe(404);
    expect((await call("PATCH", `/v1/feedback/${id}`, { status: "done" })).status).toBe(404);
  });
});

describe.skipIf(!dbUp)("feedback visibility", () => {
  const EMAILS = ["fb-kai@example.com", "fb-mo@example.com"];
  let kai = "";
  let mo = "";
  let kaiItem = "";
  let adminItem = "";

  beforeAll(async () => {
    await db.delete(trainers).where(inArray(trainers.email, EMAILS));
    const rows = await db
      .insert(trainers)
      .values([
        { name: "Kai", email: EMAILS[0] },
        { name: "Mo", email: EMAILS[1] },
      ])
      .returning({ id: trainers.id });
    kai = (await createSession(rows[0].id)).token;
    mo = (await createSession(rows[1].id)).token;
    kaiItem = (await json(await call("POST", "/v1/feedback", form({ comment: "Kai's note", context, images: [png()], kinds: "element" }), kai))).id;
    adminItem = (await json(await call("POST", "/v1/feedback", { comment: "Admin's note", context }))).id;
  });
  afterAll(async () => {
    await db.delete(feedbackItems).where(inArray(feedbackItems.id, [kaiItem, adminItem]));
    await db.delete(trainers).where(inArray(trainers.email, EMAILS));
  });

  test("a trainer lists only their own items; the admin lists all", async () => {
    const mine = await json(await call("GET", "/v1/feedback", undefined, kai));
    expect(mine.map((i: { id: string }) => i.id)).toEqual([kaiItem]);
    expect(mine[0].author.name).toBe("Kai");
    expect(await json(await call("GET", "/v1/feedback", undefined, mo))).toEqual([]);
    const all = (await json(await call("GET", "/v1/feedback"))).map((i: { id: string }) => i.id);
    expect(all).toContain(kaiItem);
    expect(all).toContain(adminItem);
  });

  test("someone else's item and its screenshot are 404", async () => {
    expect((await call("GET", `/v1/feedback/${kaiItem}`, undefined, kai)).status).toBe(200);
    expect((await call("GET", `/v1/feedback/${kaiItem}`, undefined, mo)).status).toBe(404);
    const [shot] = (await json(await call("GET", `/v1/feedback/${kaiItem}`, undefined, kai))).attachments;
    expect((await call("GET", `/v1/feedback/${kaiItem}/attachments/${shot.id}`, undefined, kai)).status).toBe(200);
    expect((await call("GET", `/v1/feedback/${kaiItem}/attachments/${shot.id}`, undefined, mo)).status).toBe(404);
  });

  test("reporter and admin talk on the thread; strangers cannot", async () => {
    const res = await call("POST", `/v1/feedback/${kaiItem}/comments`, { body: "  It's the log screen.  " }, kai);
    expect(res.status).toBe(201);
    const reply = await json(res);
    expect(reply).toMatchObject({ kind: "reply", body: "It's the log screen.", status: null });
    expect(reply.author.name).toBe("Kai");

    expect((await call("POST", `/v1/feedback/${kaiItem}/comments`, { body: "Got it" })).status).toBe(201);
    expect((await call("POST", `/v1/feedback/${kaiItem}/comments`, { body: "me too" }, mo)).status).toBe(404);
    expect((await call("POST", `/v1/feedback/${kaiItem}/comments`, { body: "   " }, kai)).status).toBe(422);

    const item = await json(await call("GET", `/v1/feedback/${kaiItem}`, undefined, kai));
    expect(item.thread.map((c: { body: string }) => c.body)).toEqual(["It's the log screen.", "Got it"]);
  });

  test("the triage note stays private: the reporter never sees it", async () => {
    await call("PATCH", `/v1/feedback/${kaiItem}`, { triageNote: "agent: check the log screen" });
    const own = await json(await call("GET", `/v1/feedback/${kaiItem}`, undefined, kai));
    expect(own.triageNote).toBeNull();
    const listed = await json(await call("GET", "/v1/feedback", undefined, kai));
    expect(listed.find((i: { id: string }) => i.id === kaiItem).triageNote).toBeNull();
    expect((await json(await call("GET", `/v1/feedback/${kaiItem}`))).triageNote).toBe("agent: check the log screen");
    await call("PATCH", `/v1/feedback/${kaiItem}`, { triageNote: null });
  });

  test("over-length or null text is refused; a note-only triage keeps the status", async () => {
    const before = (await json(await call("GET", `/v1/feedback/${kaiItem}`))).status;
    expect((await call("PATCH", `/v1/feedback/${kaiItem}`, { triageNote: "x".repeat(5001) })).status).toBe(422);
    expect((await call("POST", `/v1/feedback/${kaiItem}/comments`, { body: null }, kai)).status).toBe(422);
    expect((await call("POST", `/v1/feedback/${kaiItem}/comments`, { body: "x".repeat(5001) }, kai)).status).toBe(422);
    const noted = await json(await call("PATCH", `/v1/feedback/${kaiItem}`, { triageNote: "still looking" }));
    expect(noted.status).toBe(before);
    await call("PATCH", `/v1/feedback/${kaiItem}`, { triageNote: null });
  });

  test("status changes land in the thread; done stamps the version", async () => {
    await call("PATCH", `/v1/feedback/${adminItem}`, { triageNote: "note only" });
    let item = await json(await call("GET", `/v1/feedback/${adminItem}`));
    expect(item.thread).toEqual([]);

    item = await json(await call("PATCH", `/v1/feedback/${adminItem}`, { status: "done" }));
    expect(item.shippedIn).toBe(API_VERSION);
    expect(item.thread.at(-1)).toMatchObject({ kind: "status", status: "done", body: null });

    item = await json(await call("PATCH", `/v1/feedback/${adminItem}`, { status: "done" }));
    expect(item.thread.filter((c: { kind: string }) => c.kind === "status")).toHaveLength(1);

    item = await json(await call("PATCH", `/v1/feedback/${adminItem}`, { status: "new" }));
    expect(item.shippedIn).toBeNull();
    expect(item.thread.map((c: { status: string }) => c.status)).toEqual(["done", "new"]);
  });

  test("unread follows the other side's activity", async () => {
    const unread = async (token?: string) => (await json(await call("GET", "/v1/feedback/unread", undefined, token))).count;
    const isUnread = async (token?: string) =>
      (await json(await call("GET", `/v1/feedback/${kaiItem}`, undefined, token))).unread;

    // The admin replied last (previous test), so Kai has news; the admin does not.
    expect(await isUnread(kai)).toBe(true);
    expect(await unread(kai)).toBe(1);
    expect(await isUnread()).toBe(false);

    expect((await call("POST", `/v1/feedback/${kaiItem}/seen`, undefined, kai)).status).toBe(200);
    expect(await unread(kai)).toBe(0);
    expect((await call("POST", `/v1/feedback/${kaiItem}/seen`, undefined, mo)).status).toBe(404);

    // Kai's own reply is not news to Kai, but is to the admin.
    await call("POST", `/v1/feedback/${kaiItem}/comments`, { body: "Thanks!" }, kai);
    expect(await isUnread(kai)).toBe(false);
    expect(await isUnread()).toBe(true);

    // An admin status change is news to Kai again.
    await call("PATCH", `/v1/feedback/${kaiItem}`, { status: "accepted" });
    expect(await isUnread(kai)).toBe(true);
    expect(await isUnread()).toBe(false);
  });

  test("mute is per viewer, needs visibility, and leaves unread alone", async () => {
    const get = async (token?: string) => json(await call("GET", `/v1/feedback/${kaiItem}`, undefined, token));
    expect((await get(kai)).muted).toBe(false);
    expect((await call("PUT", `/v1/feedback/${kaiItem}/mute`, undefined, kai)).status).toBe(200);
    expect((await call("PUT", `/v1/feedback/${kaiItem}/mute`, undefined, kai)).status).toBe(200);
    expect((await get(kai)).muted).toBe(true);
    expect((await get()).muted).toBe(false);
    const listed = await json(await call("GET", "/v1/feedback", undefined, kai));
    expect(listed[0].muted).toBe(true);

    // muted still shows news
    await call("POST", `/v1/feedback/${kaiItem}/comments`, { body: "ping" });
    expect((await get(kai)).unread).toBe(true);

    expect((await call("PUT", `/v1/feedback/${kaiItem}/mute`, undefined, mo)).status).toBe(404);
    expect((await call("DELETE", `/v1/feedback/${kaiItem}/mute`, undefined, mo)).status).toBe(404);
    expect(await json(await call("DELETE", `/v1/feedback/${kaiItem}/mute`, undefined, kai))).toEqual({ muted: false });
    expect((await get(kai)).muted).toBe(false);
  });

  test("triage, delete and export are admin only", async () => {
    for (const res of [
      await call("PATCH", `/v1/feedback/${kaiItem}`, { status: "accepted" }, kai),
      await call("DELETE", `/v1/feedback/${kaiItem}`, undefined, kai),
      await call("GET", "/v1/feedback/export", undefined, kai),
    ]) {
      expect(res.status).toBe(403);
      expect(await json(res)).toEqual({ error: "admin only" });
    }
    expect((await call("PATCH", `/v1/feedback/${kaiItem}`, { status: "accepted" })).status).toBe(200);
  });
});

describe.skipIf(!dbUp)("feedback reachability", () => {
  const EMAIL = "fb-reach@example.com";
  let kai = "";
  let mine = "";
  let theirs = "";
  const items: string[] = [];
  const onPage = (clientId: string, path = "/log"): FeedbackContext => ({
    ...context,
    route: { path: `/clients/${clientId}${path}`, id: `/clients/[id]${path}`, params: { id: clientId } },
  });
  const file = async (ctx: FeedbackContext, token?: string) => {
    const id = (await json(await call("POST", "/v1/feedback", { comment: "where is it", context: ctx }, token))).id;
    items.push(id);
    return id as string;
  };
  const reachable = async (id: string, token?: string) =>
    (await json(await call("GET", `/v1/feedback/${id}`, undefined, token))).reachable;

  beforeAll(async () => {
    await db.delete(trainers).where(eq(trainers.email, EMAIL));
    const [row] = await db.insert(trainers).values({ name: "Kai", email: EMAIL }).returning({ id: trainers.id });
    kai = (await createSession(row.id)).token;
    const admin = await getDefaultTrainerId();
    [{ id: mine }] = await db.insert(clients).values({ trainerId: admin, name: "Admin's client" }).returning({ id: clients.id });
    [{ id: theirs }] = await db.insert(clients).values({ trainerId: row.id, name: "Kai's client" }).returning({ id: clients.id });
  });
  afterAll(async () => {
    await db.delete(feedbackItems).where(inArray(feedbackItems.id, items));
    await db.delete(clients).where(inArray(clients.id, [mine, theirs]));
    await db.delete(trainers).where(eq(trainers.email, EMAIL));
  });

  test("the admin can open their own client's page, not another trainer's", async () => {
    expect(await reachable(await file(onPage(mine)))).toBe(true);
    const kaiTicket = await file(onPage(theirs), kai);
    expect(await reachable(kaiTicket)).toBe(false);
    expect(await reachable(kaiTicket, kai)).toBe(true);
    const listed = await json(await call("GET", "/v1/feedback"));
    expect(listed.find((i: { id: string }) => i.id === kaiTicket).reachable).toBe(false);
  });

  test("pages without a client, and unknown ids", async () => {
    expect(await reachable(await file({ ...context, route: { path: "/clients", id: "/clients", params: {} } }))).toBe(true);
    expect(await reachable(await file(onPage("not-a-uuid", "")))).toBe(false);
  });

  test("the stable anchor round-trips; old contexts without one still save", async () => {
    const anchor = { attr: "data-set-id", value: "s1", depth: 1 };
    const id = await file({ ...onPage(mine), target: { ...context.target, anchor } });
    expect((await json(await call("GET", `/v1/feedback/${id}`))).context.target.anchor).toEqual(anchor);
    const old = await file(onPage(mine));
    expect((await json(await call("GET", `/v1/feedback/${old}`))).context.target.anchor).toBeUndefined();
  });
});

describe.skipIf(!dbUp)("feedback emails", () => {
  const EMAIL = "fb-ren@example.com";
  const ENV = { RESEND_API_KEY: "re_test", EMAIL_FROM: "PT <fb@pinroj.com>", APP_URL: "https://pt.test" };
  const saved: Record<string, string | undefined> = {};
  const origFetch = globalThis.fetch;
  let sent: { to: string; subject: string; text?: string }[] = [];
  let lastUnsubscribe: string | undefined;
  let lastText: string | undefined;
  let ren = "";
  let item = "";

  beforeAll(async () => {
    for (const k of [...Object.keys(ENV), "ADMIN_EMAIL"]) saved[k] = process.env[k];
    Object.assign(process.env, ENV);
    const [admin] = await db.select().from(trainers).where(eq(trainers.id, await getDefaultTrainerId()));
    process.env.ADMIN_EMAIL = admin.email;
    globalThis.fetch = (async (input: any, init?: RequestInit) => {
      if (!String(input).startsWith("https://api.resend.com/")) return origFetch(input, init);
      const b = JSON.parse(String(init?.body));
      sent.push({ to: b.to[0], subject: b.subject });
      lastText = b.text;
      lastUnsubscribe = b.headers?.["List-Unsubscribe"];
      return Response.json({ id: crypto.randomUUID() });
    }) as typeof fetch;
    await db.delete(trainers).where(eq(trainers.email, EMAIL));
    const [row] = await db.insert(trainers).values({ name: "Ren", email: EMAIL }).returning({ id: trainers.id });
    ren = (await createSession(row.id)).token;
  });
  afterAll(async () => {
    globalThis.fetch = origFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (item) await db.delete(feedbackItems).where(eq(feedbackItems.id, item));
    await db.delete(trainers).where(eq(trainers.email, EMAIL));
  });
  const flush = async () => {
    await settleFeedbackNotifications();
    const out = sent;
    sent = [];
    return out;
  };

  test("new item, reply and status change each email the other side", async () => {
    const adminEmail = process.env.ADMIN_EMAIL!;
    item = (await json(await call("POST", "/v1/feedback", { comment: "Rest timer is too small", context }, ren))).id;
    expect(await flush()).toEqual([{ to: adminEmail, subject: expect.stringMatching(/^\[FB-\d+\] New feedback from Ren: "Rest timer is too small"$/) }]);

    await call("POST", `/v1/feedback/${item}/comments`, { body: "On which screen?" });
    expect((await flush()).map((e) => e.to)).toEqual([EMAIL]);

    await call("POST", `/v1/feedback/${item}/comments`, { body: "The log screen" }, ren);
    expect((await flush()).map((e) => e.to)).toEqual([adminEmail]);

    await call("PATCH", `/v1/feedback/${item}`, { status: "accepted" });
    const accepted = await flush();
    expect(accepted.map((e) => e.to)).toEqual([EMAIL]);
    expect(accepted[0].subject).toMatch(/Accepted — on the build list$/);

    // the admin log keeps each send, masked and content-free
    const { sends } = await json(await call("GET", "/v1/admin/email-log?limit=10"));
    const mine = sends.filter((s: any) => s.recipient?.name === "Ren");
    expect(mine.map((s: any) => s.kind)).toEqual(["feedback.status", "feedback.reply"]);
    expect(mine[0]).toMatchObject({ label: expect.stringMatching(/^FB-\d+ · Accepted$/), error: null, recipient: { email: "f•••@example.com" } });
    expect(JSON.stringify(sends)).not.toContain(EMAIL);
    expect(JSON.stringify(sends)).not.toContain("Rest timer");
  });

  test("a muted ticket and an event pref stop the email; links carry a token", async () => {
    await call("PUT", `/v1/feedback/${item}/mute`, undefined, ren);
    await call("POST", `/v1/feedback/${item}/comments`, { body: "Muted?" });
    expect(await flush()).toEqual([]);
    await call("DELETE", `/v1/feedback/${item}/mute`, undefined, ren);

    await db.update(trainers).set({ feedbackEmailPrefs: { newTickets: true, replies: "off", status: true } }).where(eq(trainers.email, EMAIL));
    await call("POST", `/v1/feedback/${item}/comments`, { body: "Replies off?" });
    expect(await flush()).toEqual([]);
    await db.update(trainers).set({ feedbackEmailPrefs: { newTickets: true, replies: "all", status: true } }).where(eq(trainers.email, EMAIL));

    const [{ token }] = await db.select({ token: trainers.emailToken }).from(trainers).where(eq(trainers.email, EMAIL));
    expect(token).toBeTruthy();
    await call("POST", `/v1/feedback/${item}/comments`, { body: "Back on" });
    const [mail] = await flush();
    expect(mail.to).toBe(EMAIL);
    expect(lastUnsubscribe).toContain(`t=${token}&scope=all`);
  });

  test("won't fix with a reason: a reply before the status entry, one email quoting it", async () => {
    const other = (await json(await call("POST", "/v1/feedback", { comment: "Bigger buttons", context }, ren))).id;
    try {
      await flush();
      expect((await call("PATCH", `/v1/feedback/${other}`, { status: "accepted", reason: "nope" })).status).toBe(422);
      expect((await call("PATCH", `/v1/feedback/${other}`, { reason: "nope" })).status).toBe(422);

      const closed = await json(
        await call("PATCH", `/v1/feedback/${other}`, { status: "wontfix", reason: "  They match the platform size.  " }),
      );
      expect(closed.status).toBe("wontfix");
      expect(closed.thread.map((c: any) => [c.kind, c.body ?? c.status])).toEqual([
        ["reply", "They match the platform size."],
        ["status", "wontfix"],
      ]);
      const mails = await flush();
      expect(mails.map((e) => e.subject)).toEqual([expect.stringMatching(/Won't fix$/)]);
      expect(lastText).toContain("Reason: They match the platform size.");

      // Reporter sees the reason as a normal reply.
      const seen = await json(await call("GET", `/v1/feedback/${other}`, undefined, ren));
      expect(seen.thread[0]).toMatchObject({ kind: "reply", visibility: "public", body: "They match the platform size." });

      await call("PATCH", `/v1/feedback/${other}`, { status: "new" });
      await flush();
      const bare = await json(await call("PATCH", `/v1/feedback/${other}`, { status: "wontfix", reason: "   " }));
      expect(bare.thread.filter((c: any) => c.kind === "reply")).toHaveLength(1);
      expect((await flush()).map((e) => e.to)).toEqual([EMAIL]);
      expect(lastText).toContain("Reply on the item if you want to talk it through.");
    } finally {
      await db.delete(feedbackItems).where(eq(feedbackItems.id, other));
    }
  });

  test("a silent status change: no email, no news for the reporter, tagged silent for the admin only", async () => {
    const other = (await json(await call("POST", "/v1/feedback", { comment: "Quiet one", context }, ren))).id;
    try {
      await flush();
      await call("POST", `/v1/feedback/${other}/seen`, undefined, ren);
      expect((await json(await call("GET", `/v1/feedback/${other}`, undefined, ren))).unread).toBe(false);

      const started = await json(await call("PATCH", `/v1/feedback/${other}`, { status: "in_progress", silent: true }));
      expect(started.status).toBe("in_progress");
      expect(started.thread.at(-1)).toMatchObject({ kind: "status", status: "in_progress", silent: true });
      expect(await flush()).toEqual([]);

      const reporter = await json(await call("GET", `/v1/feedback/${other}`, undefined, ren));
      expect(reporter.unread).toBe(false);
      expect(reporter.thread.at(-1)).toMatchObject({ kind: "status", status: "in_progress", silent: false });

      // Won't fix with a reason: both rows silent, still no email and no news.
      const closed = await json(
        await call("PATCH", `/v1/feedback/${other}`, { status: "wontfix", reason: "Out of scope", silent: true }),
      );
      expect(closed.thread.slice(-2).map((c: any) => [c.kind, c.silent])).toEqual([
        ["reply", true],
        ["status", true],
      ]);
      expect(await flush()).toEqual([]);
      expect((await json(await call("GET", `/v1/feedback/${other}`, undefined, ren))).unread).toBe(false);

      // Not silent: the reporter hears about it again.
      await call("PATCH", `/v1/feedback/${other}`, { status: "in_progress" });
      expect((await flush()).map((e) => e.subject)).toEqual([expect.stringMatching(/In progress$/)]);
      expect((await json(await call("GET", `/v1/feedback/${other}`, undefined, ren))).unread).toBe(true);
    } finally {
      await db.delete(feedbackItems).where(eq(feedbackItems.id, other));
    }
  });

  test("note edits, unchanged status and deletes send nothing", async () => {
    const noted = await json(await call("PATCH", `/v1/feedback/${item}`, { triageNote: "bigger digits" }));
    expect(noted.status).toBe("accepted"); // a note alone never moves the status
    await call("PATCH", `/v1/feedback/${item}`, { status: "accepted" });
    await call("DELETE", `/v1/feedback/${item}`);
    item = "";
    expect(await flush()).toEqual([]);
  });
});
