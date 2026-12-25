import { describe, expect, test } from "bun:test";
import {
  ticketBasis,
  feedbackHandle,
  feedbackHandlesIn,
  feedbackMarkdown,
  isMostlyThai,
  parseFeedbackHandle,
  pendingDownvote,
  answerRatingText,
  shippedNote,
  ownedRouteRef,
  snapshotJson,
  toRepoPath,
  unpinnedContext,
  redactContext,
  cleanReport,
  isThinTicket,
  type FeedbackRuntime,
  type FeedbackAnswerRating,
  type FeedbackComment,
  type FeedbackItem,
} from "./feedback";

const item = (over: Partial<FeedbackItem> = {}): FeedbackItem => ({
  id: "u1",
  number: 14,
  author: { id: "t1", name: "Kai", avatarUrl: null },
  status: "accepted",
  kind: null,
  comment: "I can't tell which sets are warm-ups.",
  triageNote: "show warm-up sets with a muted chip",
  route: "/clients/c_31",
  source: "apps/web/src/lib/components/SetChips.svelte:12:4",
  context: {
    route: { path: "/clients/c_31", id: "/clients/[id]", params: { id: "c_31" } },
    target: {
      source: { file: "apps/web/src/lib/components/SetChips.svelte", line: 12, column: 4 },
      chain: [
        { type: "component", file: "apps/web/src/lib/components/SessionCard.svelte", line: 40, column: 6 },
      ],
      tag: "span",
      text: "4×8",
      html: '<span class="chip">4×8</span>',
      headings: ["Ann", "Week 3"],
      selector: "main > section > span.chip",
      rect: { x: 1, y: 2, width: 30, height: 20 },
    },
    pageData: { client: { name: "Ann" } },
    viewport: { width: 390, height: 844, dpr: 3 },
    userAgent: "Safari",
    appVersion: "d8cb841",
  },
  attachments: [{ id: "a-el", kind: "element", mime: "image/png", width: 30, height: 20, position: 0 }],
  reachable: true,
  duplicateOf: null,
  duplicates: [],
  fixPr: null,
  shippedIn: null,
  thread: [],
  editedAt: null,
  editedBy: null,
  unread: false,
  muted: false,
  createdAt: "2026-11-07T10:00:00.000Z",
  updatedAt: "2026-11-07T10:00:00.000Z",
  ...over,
});

describe("toRepoPath", () => {
  test("vite-relative src path gets the web app prefix", () => {
    expect(toRepoPath("src/lib/components/A.svelte")).toBe("apps/web/src/lib/components/A.svelte");
  });
  test("absolute path is cut at apps/web", () => {
    expect(toRepoPath("/Users/x/repo/apps/web/src/routes/+page.svelte?v=1")).toBe(
      "apps/web/src/routes/+page.svelte",
    );
  });
  test("already repo-relative stays", () => {
    expect(toRepoPath("apps/web/src/a.svelte")).toBe("apps/web/src/a.svelte");
  });
});

describe("snapshotJson", () => {
  test("small values pass through", () => {
    expect(snapshotJson({ a: 1, d: new Date(0) })).toEqual({ a: 1, d: "1970-01-01T00:00:00.000Z" });
  });
  test("long arrays are capped with a count", () => {
    const out = snapshotJson(Array.from({ length: 25 }, (_, i) => i)) as unknown[];
    expect(out.length).toBe(21);
    expect(out[20]).toBe("[… 5 more]");
  });
  test("circular refs do not throw", () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(snapshotJson(a)).toEqual({ self: "[circular]" });
  });
  test("oversized output collapses to a truncated string", () => {
    const big = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k${i}`, "x".repeat(100)]));
    const out = snapshotJson(big, 500);
    expect(typeof out).toBe("string");
    expect(out as string).toContain("[truncated");
  });
  test("functions are dropped", () => {
    expect(snapshotJson({ f: () => 1, a: 1 })).toEqual({ a: 1 });
  });
});

describe("feedbackMarkdown", () => {
  const md = feedbackMarkdown([item()], {
    imageUrl: (i, a) => (a.kind === "element" ? `feedback/${feedbackHandle(i.number)}.png` : null),
  });

  test("carries the handle, verbatim comment, source and chain", () => {
    expect(md).toContain("## FB-014 · accepted");
    expect(md).toContain("> I can't tell which sets are warm-ups.");
    expect(md).toContain("`apps/web/src/lib/components/SetChips.svelte:12:4`");
    expect(md).toContain("`apps/web/src/lib/components/SessionCard.svelte:40:6`");
    expect(md).toContain("390×844 @3x");
    expect(md).toContain('Under heading:** "Ann" › "Week 3"');
    expect(md).toContain("Triage note (owner):** show warm-up sets");
  });
  test("links only screenshots that exist", () => {
    expect(md).toContain("](feedback/FB-014.png)");
    expect(md).not.toContain("Page screenshot");
  });
  test("lists every image on the ticket and in the thread, by attachment id", () => {
    const img = (id: string, kind: "element" | "page" | "upload", position: number) =>
      ({ id, kind, mime: "image/webp", width: 10, height: 10, position });
    const reply = (id: string, attachments: ReturnType<typeof img>[]) => ({
      id, kind: "reply" as const, author: { id: "t2", name: "Ana", avatarUrl: null }, body: "See these", status: null,
      createdAt: "2026-11-08T00:00:00.000Z", authorKind: "human" as const, visibility: "public" as const, aiMeta: null, aiPublic: null, fixPublic: null, ship: null, silent: false, attachments,
    });
    const out = feedbackMarkdown(
      [
        item({
          attachments: [img("e", "element", 0), img("p", "page", 1), img("u1", "upload", 2), img("u2", "upload", 3)],
          thread: [reply("r1", [img("r1a", "upload", 0)]), reply("r2", [img("r2a", "upload", 0), img("r2b", "upload", 1)])],
        }),
      ],
      { imageUrl: (_, a) => `https://x/att/${a.id}` },
    );
    expect(out).toContain("- **Element screenshot:** ![FB-014 ticket element screenshot](https://x/att/e)");
    expect(out).toContain("- **Page screenshot (element outlined in red):** ![FB-014 ticket page screenshot](https://x/att/p)");
    expect(out).toContain("- **Image 1 of 2:** ![FB-014 ticket image 1 of 2](https://x/att/u1)");
    expect(out).toContain("- **Image 2 of 2:** ![FB-014 ticket image 2 of 2](https://x/att/u2)");
    expect(out).toContain("  - Image: ![FB-014 reply image](https://x/att/r1a)");
    expect(out).toContain("  - Image 2 of 2: ![FB-014 reply image 2 of 2](https://x/att/r2b)");
    // replies' images sit under their reply, after the ticket's
    expect(out.indexOf("att/r1a")).toBeGreaterThan(out.indexOf("See these"));
    expect(out.match(/!\[/g)).toHaveLength(7);
  });
  test("page data block only when there is data", () => {
    expect(md).toContain("Page data at click time");
    const empty = feedbackMarkdown([item({ context: { ...item().context, pageData: {} } })], { imageUrl: () => null });
    expect(empty).not.toContain("Page data at click time");
  });
  test("carries the thread and the shipped version", () => {
    const out = feedbackMarkdown(
      [
        item({
          shippedIn: "0.1.3",
          thread: [
            { id: "c1", kind: "reply", author: { id: "t2", name: "Ana", avatarUrl: null }, body: "Which screen?\nThe log one?", status: null, createdAt: "2026-11-07T11:00:00.000Z", authorKind: "human" as const, visibility: "public" as const, aiMeta: null, aiPublic: null, fixPublic: null, ship: null, silent: false, attachments: [] },
            { id: "c2", kind: "status", author: { id: "t2", name: "Ana", avatarUrl: null }, body: null, status: "done", createdAt: "2026-11-08T09:00:00.000Z", authorKind: "human" as const, visibility: "public" as const, aiMeta: null, aiPublic: null, fixPublic: null, ship: null, silent: false, attachments: [] },
          ],
        }),
      ],
      { imageUrl: () => null },
    );
    expect(out).toContain("- **Shipped in:** v0.1.3");
    expect(out).toContain("- **Ana** (2026-11-07): Which screen?\n  The log one?");
    expect(out).toContain("- _Ana marked it done (2026-11-08)_");
    expect(md).not.toContain("**Thread**");
  });
  test("labels AI entries and drafts; private notes stay out of the thread", () => {
    const meta = { verdict: "exists" as const, confidence: "high" as const, citations: [], basis: "b", model: null, runAt: "2026-11-09T00:00:00.000Z" };
    const ai = (id: string, visibility: "public" | "draft" | "private", body: string) => ({
      id, kind: "reply" as const, author: null, authorKind: "ai" as const, visibility, aiMeta: meta, aiPublic: null, fixPublic: null, ship: null, silent: false, body, status: null, attachments: [], createdAt: "2026-11-09T00:00:00.000Z",
    });
    const out = feedbackMarkdown([item({ thread: [ai("a", "public", "Sent"), ai("b", "draft", "Unsent"), ai("c", "private", "Note")] })], { imageUrl: () => null });
    expect(out).toContain("- **AI assistant** (2026-11-09): Sent");
    expect(out).toContain("- **AI assistant** _(unsent draft)_ (2026-11-09): Unsent");
    expect(out).not.toContain("Note");
  });
  describe("AI triage", () => {
    const at = (day: number) => `2026-11-0${day}T00:00:00.000Z`;
    const note = (id: string, basis: string, day: number, over: Record<string, unknown> = {}) => ({
      id, kind: "reply" as const, author: null, authorKind: "ai" as const, visibility: "private" as const, aiPublic: null, fixPublic: null, ship: null, silent: false, body: `Note ${id}`, status: null, attachments: [], createdAt: at(day),
      aiMeta: { verdict: "bug" as const, confidence: "medium" as const, citations: ["apps/web/src/lib/A.svelte:3"], basis, model: null, runAt: at(day), ...over },
    });
    const current = ticketBasis(item());

    test("shows the latest current note with its plan, risk and citations", () => {
      const out = feedbackMarkdown(
        [item({ thread: [note("old", current, 1), note("new", current, 2, { risk: "low", fixPlan: ["Open A.svelte", "Mute warm-up chips"] })] })],
        { imageUrl: () => null },
      );
      expect(out).toContain("- **AI triage (read the code, 2026-11-02):** bug · medium confidence · low risk");
      expect(out).toContain("  > Note new");
      expect(out).toContain("  - Fix plan:\n    1. Open A.svelte\n    2. Mute warm-up chips");
      expect(out).toContain("  - Citations: `apps/web/src/lib/A.svelte:3`");
      expect(out).not.toContain("Note old");
      expect(out).not.toContain("**Thread**");
    });

    test("skips notes for an older version of the ticket", () => {
      const out = feedbackMarkdown([item({ thread: [note("stale", "deadbeef", 1, { fixPlan: ["Stale step"] })] })], { imageUrl: () => null });
      expect(out).not.toContain("AI triage (");
      expect(out).not.toContain("Stale step");
      expect(out).not.toContain("Note stale");
    });

    test("stays current after the AI's own reply goes out, but not after anyone else's", () => {
      const aiReply = (id: string, day: number) => ({ ...note(id, current, day), visibility: "public" as const, body: `Sent ${id}`, aiMeta: null });
      const human = { ...aiReply("h", 3), authorKind: "human" as const, author: { id: "t1", name: "Kai", avatarUrl: null }, body: "Still broken" };
      const sent = feedbackMarkdown([item({ thread: [note("n", current, 1), aiReply("r", 2)] })], { imageUrl: () => null });
      expect(sent).toContain("> Note n");
      const replied = feedbackMarkdown([item({ thread: [note("n", current, 1), aiReply("r", 2), human] })], { imageUrl: () => null });
      expect(replied).not.toContain("AI triage (");
      // a second round: the note judged the thread with the first AI reply in it
      const round2 = ticketBasis(item({ thread: [aiReply("r", 2), human] }));
      const later = feedbackMarkdown(
        [item({ thread: [note("n", current, 1), aiReply("r", 2), human, note("m", round2, 4), aiReply("s", 5)] })],
        { imageUrl: () => null },
      );
      expect(later).toContain("> Note m");
    });

    test("leaves out risk and plan when the note has none", () => {
      const out = feedbackMarkdown([item({ thread: [note("n", current, 1, { verdict: "how_to" })] })], { imageUrl: () => null });
      expect(out).toContain("**AI triage (read the code, 2026-11-01):** how to · medium confidence\n");
      expect(out).not.toContain("Fix plan");
    });
  });
  test("says when and by whom the ticket was edited", () => {
    expect(md).not.toContain("**Edited:**");
    const out = feedbackMarkdown(
      [item({ editedAt: "2026-11-08T09:30:00.000Z", editedBy: { id: "t0", name: "Ana", avatarUrl: null } })],
      { imageUrl: () => null },
    );
    expect(out).toContain("- **Edited:** 2026-11-08T09:30:00.000Z by Ana");
  });
  test("names the reporter", () => {
    expect(md).toContain("- **Reported by:** Kai");
    const anon = feedbackMarkdown([item({ author: null })], { imageUrl: () => null });
    expect(anon).toContain("- **Reported by:** unknown");
  });
  test("unpinned tickets skip element details", () => {
    const env = { viewport: { width: 1280, height: 900, dpr: 1 }, userAgent: "Safari", appVersion: "0.1.2" };
    const ctx = unpinnedContext("", env);
    const out = feedbackMarkdown([item({ source: null, route: "", context: ctx, attachments: [] })], {
      imageUrl: () => null,
    });
    expect(out).toContain("not pinned to an element");
    expect(out).not.toContain("**Route:**");
    expect(out).not.toContain("**Source:**");
    expect(out).not.toContain("**Element:**");
    expect(out).not.toContain("Element HTML");
    const withPage = feedbackMarkdown([item({ context: unpinnedContext("/clients", env) })], { imageUrl: () => null });
    expect(withPage).toContain("- **Route:** `/clients`");
  });
  test("multi-line comments stay quoted", () => {
    const out = feedbackMarkdown([item({ comment: "line one\nline two" })], { imageUrl: () => null });
    expect(out).toContain("> line one\n> line two");
  });
  test("Runtime: session, errors, failed requests with ids, steps before the report", () => {
    const runtime: FeedbackRuntime = {
      errors: [{ source: "console", message: 'save "failed"\nretry', stack: "at save (a.js:1)", msAgo: 4200 }],
      requests: [
        { method: "POST", path: "/v1/clients/c_31/logs", status: 422, ms: 85, requestId: "ab12cd34", msAgo: 4000 },
        { method: "GET", path: "/v1/meta", status: null, ms: 3, requestId: null, msAgo: 120_000 },
      ],
      breadcrumbs: [
        { kind: "route", detail: "/clients/c_31", msAgo: 30_000 },
        { kind: "click", detail: "main > button.save", msAgo: 500 },
      ],
      session: { role: "trainer", locale: "th-TH", online: true, standalone: true },
    };
    const out = feedbackMarkdown([item({ context: { ...item().context, runtime } })], { imageUrl: () => null });
    expect(out).toContain(
      [
        "- **Runtime:** online · locale th-TH · installed app · role trainer",
        "  - Errors (oldest first):",
        `    - console, 4 s before: "save 'failed' retry"`,
        `      "at save (a.js:1)"`,
        "  - Failed or slow requests (oldest first; `feedback:agent logs <request id>` shows the server's side):",
        "    - `POST /v1/clients/c_31/logs` → 422 in 85 ms · request `ab12cd34` (4 s before)",
        "    - `GET /v1/meta` → no response in 3 ms · no request id (2 min before)",
        "  - Steps before the report (oldest first):",
        "    - route `/clients/c_31` (30 s before)",
        "    - click `main > button.save` (just before)",
      ].join("\n"),
    );
    const quiet = feedbackMarkdown(
      [item({ context: { ...item().context, runtime: { ...runtime, errors: [], requests: [] } } })],
      { imageUrl: () => null },
    );
    expect(quiet).toContain("  - No errors or failed requests recorded before the report");
    expect(feedbackMarkdown([item()], { imageUrl: () => null })).not.toContain("**Runtime:**");
  });

  test("Kind, Expected, Actual and how often", () => {
    const out = feedbackMarkdown(
      [
        item({
          kind: "bug",
          context: { ...item().context, report: { expected: "It saves", actual: "Spinner\nforever", repeat: "sometimes" } },
        }),
      ],
      { imageUrl: () => null },
    );
    expect(out).toContain("- **Kind:** Bug\n- **Expected:** \"It saves\"\n- **Actual:** \"Spinner / forever\"\n- **Happens:** sometimes");
    expect(feedbackMarkdown([item()], { imageUrl: () => null })).not.toContain("**Kind:**");
  });

  test("redactContext masks page data and runtime", () => {
    const c = redactContext({
      ...item().context,
      pageData: { email: "a@b.co" },
      runtime: {
        errors: [{ source: "error", message: "no user a@b.co", msAgo: 0 }],
        requests: [],
        breadcrumbs: [],
        session: { role: null, locale: "en", online: true, standalone: false },
      },
    });
    expect(c.pageData).toEqual({ email: "[redacted]" });
    expect(c.runtime!.errors[0].message).toBe("no user [email]");
  });

  test("redactContext masks a portal access link wherever the ticket carries one; other words stay", () => {
    const secret = "UixGzZJ-dQ3qKi7ybRVaYht1YR4kwpjm_8lCL00MZQs";
    const link = `https://pt.example.com/me/link/${secret}`;
    const base = item().context;
    const c = redactContext({
      ...base,
      route: { path: `/me/link/${secret}`, id: "/me/link/[token]", params: { token: secret } },
      target: {
        ...base.target,
        text: `Access link ${link} mail kai@x.com`,
        html: `<code class="link">${link}</code>`,
        headings: [link],
        anchor: { attr: "data-url", value: link, depth: 0 },
      },
      pageData: { overview: [{ portalLink: link }], note: `see ${link}` },
      runtime: {
        errors: [{ source: "error", message: `failed ${link}`, stack: `at ${link}:1:2`, msAgo: 0 }],
        requests: [{ method: "GET", path: `/v1/portal/link/${secret}`, status: 404, ms: 3, requestId: null, msAgo: 0 }],
        breadcrumbs: [{ kind: "route", detail: `/me/link/${secret}`, msAgo: 0 }],
        session: { role: null, locale: "en", online: true, standalone: false },
      },
      report: { expected: `opens ${link}`, actual: link },
    });
    expect(JSON.stringify(c)).not.toContain(secret);
    expect(c.route).toEqual({ path: "/me/link/[token]", id: "/me/link/[token]", params: { token: "[redacted]" } });
    expect(c.target.text).toBe("Access link https://pt.example.com/me/link/[token] mail kai@x.com");
    expect(c.target.html).toBe('<code class="link">https://pt.example.com/me/link/[token]</code>');
    expect(c.target.source).toEqual(base.target.source);
    expect(c.report!.expected).toBe("opens https://pt.example.com/me/link/[token]");
    // an ordinary page keeps its address and ids
    const route = { path: "/clients/01234567-0123-4abc-8def-0123456789ab/log?d=1", id: "/clients/[id]/log", params: { id: "01234567-0123-4abc-8def-0123456789ab" } };
    expect(redactContext({ ...base, route }).route).toEqual(route);
  });
});

describe("kinds and thin tickets", () => {
  test("isThinTicket: a bug with no expected text and a short comment", () => {
    expect(isThinTicket("bug", "broken", {})).toBe(true);
    expect(isThinTicket("bug", "broken", { expected: "  " })).toBe(true);
    expect(isThinTicket("bug", "broken", { expected: "it saves" })).toBe(false);
    expect(isThinTicket("bug", "x".repeat(30), {})).toBe(false);
    expect(isThinTicket("behaviour", "broken", {})).toBe(false);
    expect(isThinTicket("idea", "x", undefined)).toBe(false);
  });

  test("cleanReport drops blanks, and everything for kinds without the fields", () => {
    expect(cleanReport("bug", { expected: " a ", actual: "", repeat: "once" })).toEqual({ expected: "a", repeat: "once" });
    expect(cleanReport("bug", { expected: " " })).toBeUndefined();
    expect(cleanReport("idea", { expected: "a" })).toBeUndefined();
    expect(cleanReport(null, { expected: "a" })).toBeUndefined();
  });

  test("expected / actual count toward the basis only when given", () => {
    const base = { comment: "c", triageNote: null, thread: [] };
    expect(ticketBasis({ ...base, context: {} })).toBe(ticketBasis(base));
    expect(ticketBasis({ ...base, context: { report: { repeat: "once" } } })).toBe(ticketBasis(base));
    expect(ticketBasis({ ...base, context: { report: { expected: "x" } } })).not.toBe(ticketBasis(base));
  });
});

describe("ticketBasis", () => {
  const reply = (body: string, visibility: "public" | "draft" | "private" = "public") => ({ kind: "reply" as const, body, visibility });
  const base = { comment: "c", triageNote: null };

  test("changes with public replies", () => {
    expect(ticketBasis({ ...base, thread: [reply("a")] })).not.toBe(ticketBasis({ ...base, thread: [] }));
  });
  test("ignores drafts, private notes and status entries", () => {
    const plain = ticketBasis({ ...base, thread: [reply("a")] });
    const noisy = ticketBasis({
      ...base,
      thread: [reply("a"), reply("draft", "draft"), reply("note", "private"), { kind: "status" as const, body: null, visibility: "public" as const }],
    });
    expect(noisy).toBe(plain);
  });
});

describe("ticketBasis with images", () => {
  /** The function as it was before images counted — the basis every stored AI answer was recorded against. */
  function textOnlyBasis(i: { comment: string; triageNote: string | null; thread: { kind: string; body: string | null; visibility: string }[] }) {
    const replies = i.thread.filter((c) => c.kind === "reply" && (c.visibility ?? "public") === "public");
    const text = [i.comment, i.triageNote ?? "", ...replies.map((c) => c.body ?? "")].join("\u0000");
    let h = 0x811c9dc5;
    for (let k = 0; k < text.length; k++) h = Math.imul(h ^ text.charCodeAt(k), 0x01000193) >>> 0;
    return h.toString(16).padStart(8, "0");
  }
  const img = (id: string, kind: "element" | "page" | "upload" = "upload") => ({ id, kind });
  const reply = (body: string, attachments: ReturnType<typeof img>[] = [], visibility: "public" | "draft" = "public") => ({
    kind: "reply" as const,
    body,
    visibility,
    attachments,
  });
  const base = { comment: "Rest timer is tiny", triageNote: "bigger digits" };

  test("a ticket without uploads keeps exactly the old hash, captured screenshots or not", () => {
    for (const t of [
      { ...base, thread: [] },
      { ...base, attachments: [img("e", "element"), img("p", "page")], thread: [reply("which screen?"), reply("log")] },
      { ...base, triageNote: null, attachments: [], thread: [reply("draft with image", [img("d")], "draft")] },
    ]) {
      expect(ticketBasis(t)).toBe(textOnlyBasis(t));
    }
    expect(ticketBasis(item())).toBe(textOnlyBasis(item()));
  });
  test("changes when uploads are added, removed or swapped, on the ticket or a public reply", () => {
    const plain = ticketBasis({ ...base, thread: [] });
    const one = ticketBasis({ ...base, attachments: [img("u1")], thread: [] });
    const other = ticketBasis({ ...base, attachments: [img("u2")], thread: [] });
    const onReply = ticketBasis({ ...base, thread: [reply("see", [img("u3")])] });
    expect(one).not.toBe(plain);
    expect(other).not.toBe(one);
    expect(onReply).not.toBe(ticketBasis({ ...base, thread: [reply("see")] }));
  });
  test("drafts' images don't count", () => {
    expect(ticketBasis({ ...base, thread: [reply("d", [img("u")], "draft")] })).toBe(ticketBasis({ ...base, thread: [reply("d", [], "draft")] }));
  });
});

describe("ownedRouteRef", () => {
  const env = { viewport: { width: 1, height: 1, dpr: 1 }, userAgent: "t", appVersion: "x" };
  const routed = (path: string, id: string | null, params: Record<string, string> = {}) => ({
    ...unpinnedContext(path, env),
    route: { path, id, params },
  });

  test("client and program pages name their record", () => {
    expect(ownedRouteRef(routed("/clients/c1/log", "/clients/[id]/log", { id: "c1" }))).toEqual({ kind: "client", id: "c1" });
    expect(ownedRouteRef(routed("/programs/p1", "/programs/[id]", { id: "p1" }))).toEqual({ kind: "program", id: "p1" });
  });

  test("pages without an owned record have none", () => {
    expect(ownedRouteRef(routed("/clients", "/clients"))).toBeNull();
    expect(ownedRouteRef(routed("/clients/new", "/clients/new"))).toBeNull();
    expect(ownedRouteRef(routed("/admin/clients/c1", "/admin/clients/[id]", { id: "c1" }))).toBeNull();
  });

  test("unpinned tickets fall back to the typed path", () => {
    expect(ownedRouteRef(unpinnedContext("/clients/c9/generate?x=1", env))).toEqual({ kind: "client", id: "c9" });
    expect(ownedRouteRef(unpinnedContext("/clients/new", env))).toBeNull();
    expect(ownedRouteRef(unpinnedContext("", env))).toBeNull();
  });
});

describe("feedbackHandlesIn", () => {
  test("reads padded and unpadded handles", () => {
    expect(feedbackHandlesIn("fix: clearer rest timer (FB-012)")).toEqual([12]);
    expect(feedbackHandlesIn("fix: clearer rest timer (FB-12)")).toEqual([12]);
  });
  test("reads several, in order, once each", () => {
    expect(feedbackHandlesIn("fix: tidy log (FB-3, FB-014) and FB-3 again")).toEqual([3, 14]);
  });
  test("finds none in a plain subject", () => {
    expect(feedbackHandlesIn("fix: deload index")).toEqual([]);
  });
  test("ignores lower case, FB-0 and handles glued to a word", () => {
    expect(feedbackHandlesIn("fix: x (fb-12) (Fb-13)")).toEqual([]);
    expect(feedbackHandlesIn("fix: x (FB-0) XFB-12 FB-12a")).toEqual([]);
  });
});

describe("shippedNote", () => {
  test("English unless the ticket is clearly Thai", () => {
    expect(shippedNote("0.1.18", "The rest timer is hard to read")).toBe("Shipped in v0.1.18 — reload the app to get it.");
    expect(shippedNote("0.1.18", "ตัวจับเวลาพักอ่านยาก")).toContain("v0.1.18");
    expect(shippedNote("0.1.18", "ตัวจับเวลาพักอ่านยาก")).not.toContain("Shipped");
  });
  test("mixed text goes by which script dominates", () => {
    expect(isMostlyThai("ปุ่ม Save กดไม่ได้ในหน้าลูกค้า")).toBe(true);
    expect(isMostlyThai("The ปุ่ม on the Save screen is broken")).toBe(false);
    expect(isMostlyThai("")).toBe(false);
  });
});

describe("parseFeedbackHandle", () => {
  test("handles, bare numbers and hash links", () => {
    expect(parseFeedbackHandle("FB-012")).toBe(12);
    expect(parseFeedbackHandle("fb-12")).toBe(12);
    expect(parseFeedbackHandle(" #FB-7 ")).toBe(7);
    expect(parseFeedbackHandle("FB12")).toBe(12);
    expect(parseFeedbackHandle("42")).toBe(42);
  });
  test("anything else is null", () => {
    for (const bad of ["", "FB-", "FB-0", "0", "FB-1a", "12 13", "-3", "FB-1234567890"]) {
      expect(parseFeedbackHandle(bad)).toBeNull();
    }
  });
});

describe("feedbackMarkdown duplicate links", () => {
  const md = (over: Partial<FeedbackItem>) => feedbackMarkdown([item(over)], { imageUrl: () => null });
  test("a duplicate names its original, an original its duplicates", () => {
    expect(md({ duplicateOf: { number: 12, status: "accepted" } })).toContain(
      "- **Duplicate of:** FB-012 (accepted) — it closes when that ticket does",
    );
    expect(md({ duplicates: [{ number: 15, status: "new" }, { number: 20, status: "done" }] })).toContain(
      "- **Duplicates:** FB-015 (new), FB-020 (done) — they close with this ticket",
    );
    expect(md({})).not.toContain("Duplicate");
  });
  test("in progress reads as words, not the raw value", () => {
    const thread = [
      { id: "c1", kind: "status" as const, author: { id: "t2", name: "Ana", avatarUrl: null }, body: null, status: "in_progress" as const, createdAt: "2026-11-08T09:00:00.000Z", authorKind: "human" as const, visibility: "public" as const, aiMeta: null, aiPublic: null, fixPublic: null, ship: null, silent: false, attachments: [] },
    ];
    const out = md({ status: "in_progress", thread, duplicateOf: { number: 12, status: "in_progress" } });
    expect(out).toContain("## FB-");
    expect(out).toContain(" · in progress\n");
    expect(out).toContain("- _Ana marked it in progress (2026-11-08)_");
    expect(out).toContain("- **Duplicate of:** FB-012 (in progress)");
    expect(out).not.toContain("in_progress");
  });
});

describe("pendingDownvote", () => {
  const kai = { id: "t1", name: "Kai", avatarUrl: null };
  const ana = { id: "t0", name: "Ana", avatarUrl: null };
  const at = (min: number) => `2026-11-10T10:${String(min).padStart(2, "0")}:00.000Z`;
  const down = (min: number, over: Partial<FeedbackAnswerRating> = {}): FeedbackAnswerRating => ({
    score: -1, tags: ["wrong"], comment: "It's not under Settings", at: at(min), ...over,
  });
  const entry = (over: Partial<FeedbackComment>): FeedbackComment => ({
    id: crypto.randomUUID(), kind: "reply", author: null, authorKind: "human", visibility: "public", aiMeta: null,
    aiPublic: null, fixPublic: null, ship: null, silent: false, body: "x", status: null, attachments: [], createdAt: at(0), ...over,
  });
  const answer = (min: number, rating: FeedbackAnswerRating | null, id = `a${min}`) =>
    entry({ id, authorKind: "ai", createdAt: at(min), aiPublic: { confidence: "medium", rating, canRate: false } });

  test("a 👎 on the latest sent answer, with nothing after it, is pending", () => {
    const out = pendingDownvote(item({ thread: [answer(1, down(2))] }));
    expect(out?.commentId).toBe("a1");
    expect(out?.rating.comment).toBe("It's not under Settings");
  });
  test("👍, no rating, or a 👎 on an older answer is not", () => {
    expect(pendingDownvote(item({ thread: [answer(1, down(2, { score: 1 }))] }))).toBeNull();
    expect(pendingDownvote(item({ thread: [answer(1, null)] }))).toBeNull();
    expect(pendingDownvote(item({ thread: [answer(1, down(5)), answer(3, null)] }))).toBeNull();
  });
  test("an AI entry or an owner reply after the 👎 settles it — once per 👎", () => {
    const rated = answer(1, down(2));
    expect(pendingDownvote(item({ thread: [rated, entry({ authorKind: "ai", visibility: "draft", createdAt: at(3) })] }))).toBeNull();
    expect(pendingDownvote(item({ thread: [rated, entry({ authorKind: "ai", visibility: "private", createdAt: at(3) })] }))).toBeNull();
    expect(pendingDownvote(item({ thread: [rated, entry({ author: ana, createdAt: at(3) })] }))).toBeNull();
    // the reporter's own reply doesn't settle it (it re-queues the ticket on its own)
    expect(pendingDownvote(item({ thread: [rated, entry({ author: kai, createdAt: at(3) })] }))).not.toBeNull();
    // a fresh 👎 after the draft counts again
    expect(
      pendingDownvote(item({ thread: [answer(1, down(4)), entry({ authorKind: "ai", visibility: "private", createdAt: at(3) })] })),
    ).not.toBeNull();
  });
  test("Markdown flags the 👎 for the agent and shows each rating in the thread", () => {
    const md = feedbackMarkdown([item({ thread: [answer(1, down(2, { tags: ["wrong", "unclear"] }))] })], { imageUrl: () => null });
    expect(md).toContain("**Reporter rated the last AI answer 👎 Wrong, Unclear — “It's not under Settings”** (2026-11-10)");
    expect(md).toContain("this answer waits as a draft for the owner");
    expect(md).toContain("  - _Reporter's rating (2026-11-10):_ 👎 Wrong, Unclear — “It's not under Settings”");
    const settled = feedbackMarkdown([item({ thread: [answer(1, down(2)), entry({ author: ana, createdAt: at(3) })] })], { imageUrl: () => null });
    expect(settled).not.toContain("Reporter rated the last AI answer");
    expect(settled).toContain("_Reporter's rating");
  });
  test("answerRatingText reads plainly", () => {
    expect(answerRatingText({ score: 1, tags: [], comment: null, at: at(0) })).toBe("👍");
    expect(answerRatingText({ score: -1, tags: [], comment: null, at: at(0) })).toBe("👎");
    expect(answerRatingText({ score: -1, tags: ["missed_question"], comment: "a\nb", at: at(0) })).toBe("👎 Didn't answer my question — “a b”");
  });
});
