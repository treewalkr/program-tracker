import { describe, expect, test } from "bun:test";
import { Elysia, t } from "elysia";
import { isTeamCapability, type Capability, type TeamCapability } from "@pt/shared";
import { PERSONAL_WRITES, assertWritesDeclared, declaredCapability, underTrainerContext } from "./lib/permissions";
import { trainerContext } from "./lib/trainer-context";
import { app } from "./app";

/**
 * Every write route behind the trainer guard, and who may call it (docs/teams-plan.md §4): a
 * capability, or "personal" — the caller's own things, open to every role. A new write route fails
 * the first test until it is classified here, and the API won't start until it declares one.
 */
const WRITES: Record<string, Capability | "personal"> = {
  // logs and assessments: an assistant keeps these
  "POST /v1/logs/sessions": "logs.write",
  "DELETE /v1/logs/sessions/:id": "logs.write",
  "POST /v1/clients/:id/assessments": "assessments.write",
  "PATCH /v1/clients/:id/assessments/:assessmentId": "assessments.write",
  "DELETE /v1/clients/:id/assessments/:assessmentId": "assessments.write",
  // the coach's side of a member
  "PATCH /v1/logs/sessions/:id/review": "clients.write",
  "POST /v1/clients/": "clients.write",
  "PATCH /v1/clients/:id": "clients.write",
  "PUT /v1/clients/:id/deload": "clients.write",
  "DELETE /v1/clients/:id/deload": "clients.write",
  "POST /v1/clients/:id/portal": "clients.write",
  "POST /v1/clients/:id/portal/reset": "clients.write",
  "DELETE /v1/clients/:id/portal": "clients.write",
  "PATCH /v1/clients/:id/portal/permissions": "clients.write",
  "POST /v1/clients/:id/hr-profiles": "clients.write",
  "PUT /v1/notifications/:signalId/snooze": "clients.write",
  // programs and the example library
  "POST /v1/programs/": "programs.write",
  "PUT /v1/programs/:id": "programs.write",
  "PATCH /v1/programs/:id/direction": "programs.write",
  "PATCH /v1/programs/:id/goal": "programs.write",
  "PATCH /v1/programs/:id/status": "programs.write",
  "DELETE /v1/programs/:id": "programs.write",
  "PATCH /v1/programs/:id/starts-on": "programs.write",
  "POST /v1/examples/": "programs.write",
  "PATCH /v1/examples/:id": "programs.write",
  "DELETE /v1/examples/:id": "programs.write",
  // libraries
  "POST /v1/exercises/": "library.write",
  "PATCH /v1/exercises/:id": "library.write",
  "DELETE /v1/exercises/:id": "library.write",
  "POST /v1/schemes/": "library.write",
  "PUT /v1/schemes/presets/:key": "library.write",
  "PUT /v1/schemes/:id": "library.write",
  "DELETE /v1/schemes/:id": "library.write",
  "POST /v1/session-types/": "library.write",
  "PATCH /v1/session-types/:id": "library.write",
  "DELETE /v1/session-types/:id": "library.write",
  "POST /v1/training-goals/": "library.write",
  "PATCH /v1/training-goals/:id": "library.write",
  "DELETE /v1/training-goals/:id": "library.write",
  "POST /v1/modalities/": "library.write",
  "PATCH /v1/modalities/:id": "library.write",
  "DELETE /v1/modalities/:id": "library.write",
  "POST /v1/cardio-templates/": "library.write",
  "PUT /v1/cardio-templates/presets/:key": "library.write",
  "PATCH /v1/cardio-templates/:id": "library.write",
  "DELETE /v1/cardio-templates/:id": "library.write",
  "PUT /v1/chains/:id": "library.write",
  "POST /v1/vocabulary/aliases": "library.write",
  "PATCH /v1/vocabulary/aliases/:id": "library.write",
  "DELETE /v1/vocabulary/aliases/:id": "library.write",
  "POST /v1/vocabulary/glossary": "library.write",
  "PATCH /v1/vocabulary/glossary/:id": "library.write",
  "DELETE /v1/vocabulary/glossary/:id": "library.write",
  "POST /v1/vocabulary/role-labels/": "library.write",
  "PATCH /v1/vocabulary/role-labels/:id": "library.write",
  "DELETE /v1/vocabulary/role-labels/:id": "library.write",
  // AI: every write under /v1/ai and /v1/client-messages
  "POST /v1/ai/generate": "ai.use",
  "POST /v1/ai/fill": "ai.use",
  "POST /v1/ai/generations/:id/approve": "ai.use",
  "POST /v1/ai/generations/:id/reject": "ai.use",
  "POST /v1/ai/generations/:id/cancel": "ai.use",
  "POST /v1/ai/generations/:id/phasing": "ai.use",
  "POST /v1/ai/generations/:id/edit": "ai.use",
  "POST /v1/ai/generations/:id/revise": "ai.use",
  "POST /v1/ai/chat/": "ai.use",
  "POST /v1/ai/chat/turn": "ai.use",
  "POST /v1/ai/chat/proposals/:messageId/build": "ai.use",
  "DELETE /v1/ai/chat/": "ai.use",
  "POST /v1/ai/imports/": "ai.use",
  "POST /v1/ai/imports/:id/cancel": "ai.use",
  "POST /v1/ai/imports/:id/history": "ai.use",
  "DELETE /v1/ai/imports/:id/history": "ai.use",
  "POST /v1/ai/rules/": "ai.use",
  "PATCH /v1/ai/rules/:id": "ai.use",
  "POST /v1/ai/rules/:id/confirm": "ai.use",
  "POST /v1/ai/rules/:id/dismiss": "ai.use",
  "DELETE /v1/ai/rules/:id": "ai.use",
  "POST /v1/ai/rules/extract": "ai.use",
  "POST /v1/ai/feedback/": "ai.use",
  "DELETE /v1/ai/feedback/": "ai.use",
  "POST /v1/ai/feedback/notes": "ai.use",
  "POST /v1/ai/feedback/notes/:id/apply": "ai.use",
  "POST /v1/ai/preferences/distill": "ai.use",
  "DELETE /v1/ai/preferences/:id": "ai.use",
  "POST /v1/ai/prompt-templates/": "ai.use",
  "PUT /v1/ai/prompt-templates/:id": "ai.use",
  "DELETE /v1/ai/prompt-templates/:id": "ai.use",
  "POST /v1/client-messages/generate": "ai.use",
  "POST /v1/client-messages/:id/approve": "ai.use",
  "POST /v1/client-messages/:id/reject": "ai.use",
  // account settings
  "PUT /v1/account/deload": "workspace.manage",
  "DELETE /v1/account/deload": "workspace.manage",
  // the owner's own team (4c)
  "PUT /v1/team/": "workspace.manage",
  "POST /v1/team/members": "workspace.manage",
  "PATCH /v1/team/members/:memberId": "workspace.manage",
  "DELETE /v1/team/members/:memberId": "workspace.manage",
  // personal: the caller's own tickets, prefs and form memory
  "POST /v1/feedback/": "personal",
  "PATCH /v1/feedback/:id/content": "personal",
  "POST /v1/feedback/:id/comments": "personal",
  "PUT /v1/feedback/:id/comments/:cid/rating": "personal",
  "PUT /v1/feedback/:id/comments/:cid/fix-rating": "personal",
  "DELETE /v1/feedback/:id/comments/:cid/rating": "personal",
  "POST /v1/feedback/:id/seen": "personal",
  "PUT /v1/feedback/:id/mute": "personal",
  "DELETE /v1/feedback/:id/mute": "personal",
  "PATCH /v1/account/notifications": "personal",
  "PUT /v1/account/weeks-choice": "personal",
  "PUT /v1/account/units": "personal",
  "DELETE /v1/team/membership": "personal",
  // platform (permissions.test.ts pins these; listed so the set is whole)
  "PATCH /v1/feedback/:id": "feedback.answer",
  "POST /v1/feedback/:id/comments/:cid/publish": "feedback.answer",
  "DELETE /v1/feedback/:id/comments/:cid": "feedback.manage",
  "PUT /v1/feedback/:id/duplicate": "feedback.manage",
  "DELETE /v1/feedback/:id": "feedback.manage",
  "PUT /v1/account/feedback-ai": "feedback.manage",
  "POST /v1/admin/trainers": "trainers.manage",
  "PATCH /v1/admin/trainers/:id": "trainers.manage",
  "PUT /v1/admin/trainers/:id/role": "roles.manage",
  "DELETE /v1/admin/trainers/:id": "trainers.manage",
  "PUT /v1/admin/trainers/:id/team": "trainers.manage",
  "POST /v1/admin/trainers/:id/team/members": "trainers.manage",
  "PATCH /v1/admin/trainers/:id/team/members/:memberId": "trainers.manage",
  "DELETE /v1/admin/trainers/:id/team/members/:memberId": "trainers.manage",
  "PUT /v1/admin/trainers/:id/features/:feature": "flags.manage",
  "PUT /v1/admin/login-theme": "platform.settings",
  "POST /v1/admin/impersonate": "impersonate.view",
  "PUT /v1/admin/flags/:name": "flags.manage",
};

/** Prefixes with their own guard (sign-in, public pages, email links, the feedback agent, the client portal). */
const OUTSIDE = ["/v1/auth", "/v1/public", "/v1/email", "/v1/agent", "/v1/portal"];
const isWrite = (method: string) => !["GET", "HEAD", "OPTIONS"].includes(method);
const key = (r: { method: string; path: string }) => `${r.method} ${r.path}`;
/** `path` is `prefix` or under it: "/v1/portal" covers "/v1/portal/x", never "/v1/portals". */
const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);
const writes = () => app.routes.filter((r) => isWrite(r.method) && r.path.startsWith("/v1/") && !OUTSIDE.some((p) => under(r.path, p)));

/**
 * Reads behind a team capability. AI is the coach's workspace: every read under /v1/ai and
 * /v1/client-messages needs ai.use, so an assistant sees no chat, rule, template, draft or import;
 * so does the plan chat's thread list, which describes the drafts. Every other read is open to every role, but for TEAM_READS below.
 */
const READS: Record<string, TeamCapability> = {
  "GET /v1/ai/providers": "ai.use",
  "GET /v1/ai/generations": "ai.use",
  "GET /v1/ai/generations/pending": "ai.use",
  "GET /v1/ai/generations/:id": "ai.use",
  "GET /v1/ai/imports/": "ai.use",
  "GET /v1/ai/imports/:id": "ai.use",
  "GET /v1/ai/feedback/": "ai.use",
  "GET /v1/ai/feedback/notes": "ai.use",
  "GET /v1/ai/rules/": "ai.use",
  "GET /v1/ai/preferences/": "ai.use",
  "GET /v1/ai/chat/": "ai.use",
  "GET /v1/ai/prompt-templates/": "ai.use",
  "GET /v1/client-messages/": "ai.use",
  "GET /v1/client-messages/:id": "ai.use",
  "GET /v1/plan/threads": "ai.use",
};
/** The one read outside AI behind a team capability: the owner's team page (members' emails, invites, history). */
const TEAM_READS: Record<string, TeamCapability> = {
  "GET /v1/team/": "workspace.manage",
};
const AI_PREFIXES = ["/v1/ai", "/v1/client-messages", "/v1/plan"];

describe("team permissions: AI reads", () => {
  test("every read under the AI prefixes is listed and declares the capability the map expects", () => {
    const reads = app.routes.filter((r) => r.method === "GET" && AI_PREFIXES.some((p) => under(r.path, p)));
    expect(Object.fromEntries(reads.map((r) => [key(r), declaredCapability(r) ?? "none"]))).toEqual(READS);
  });

  test("every declared read is one of them: no other read is closed to a role", () => {
    const declared = app.routes.filter((r) => r.method === "GET" && underTrainerContext(r) && isTeamCapability(declaredCapability(r)));
    expect(Object.fromEntries(declared.map((r) => [key(r), declaredCapability(r)]))).toEqual({ ...READS, ...TEAM_READS });
  });
});

describe("team permissions: every write route", () => {
  test("a guarded prefix covers its own paths only", () => {
    expect(under("/v1/portal", "/v1/portal")).toBe(true);
    expect(under("/v1/portal/me", "/v1/portal")).toBe(true);
    expect(under("/v1/portals", "/v1/portal")).toBe(false);
    expect(under("/v1/authors/x", "/v1/auth")).toBe(false);
  });

  test("every write route says who may call it", () => {
    expect(writes().map(key).sort()).toEqual(Object.keys(WRITES).sort());
  });

  test("the guarded writes are exactly the ones behind trainerContext", () => {
    const guarded = app.routes.filter((r) => isWrite(r.method) && underTrainerContext(r)).map(key).sort();
    expect(guarded).toEqual(Object.keys(WRITES).sort());
  });

  test("each route declares the capability the map expects", () => {
    const declared = Object.fromEntries(writes().map((r) => [key(r), declaredCapability(r) ?? "personal"]));
    expect(declared).toEqual(WRITES);
    // the personal list in the boot check is the same set
    expect([...PERSONAL_WRITES].sort()).toEqual(Object.entries(WRITES).filter(([, c]) => c === "personal").map(([k]) => k).sort());
  });

  test("a write route that declares nothing stops the API from starting", () => {
    const plugin = () =>
      new Elysia({ prefix: "/v1/things" })
        .use(trainerContext)
        .get("/", () => "reads need none")
        .post("/", () => "ok", { requires: "clients.write", body: t.Object({}) });
    expect(() => assertWritesDeclared(plugin())).not.toThrow();
    expect(() => assertWritesDeclared(plugin().delete("/:id", () => "open to an assistant"))).toThrow("DELETE /v1/things/:id");
    // outside the guard (its own credential) the check doesn't apply
    expect(() => assertWritesDeclared(new Elysia().post("/v1/public/x", () => "ok"))).not.toThrow();
    // the real API passes
    expect(() => assertWritesDeclared(app)).not.toThrow();
  });
});
