import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { and, count, desc, eq, inArray, like } from "drizzle-orm";
import {
  appSettings,
  assessments,
  authSessions,
  clients,
  coachingRules,
  db,
  feedbackComments,
  feedbackItems,
  impersonationWrites,
  impersonations,
  kineticChains,
  llmCalls,
  programs,
  requestLogs,
  sessionLogs,
  sessionTypes,
  teamMemberEvents,
  teamMembers,
  trainerFeatures,
  trainers,
  trainingGoals,
} from "@pt/db";
import { DEFAULT_DELOAD, TEAM_CAPABILITIES, TEAM_LIMIT_ERRORS, TEAM_MAX_PEOPLE, TEAM_MAX_WAITING_INVITES, logToInput, unpinnedContext } from "@pt/shared";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { claimTrainer, createSession, resolveSession, sha256, SESSION_COOKIE, type AuthConfig } from "./lib/auth";
import { setFlag } from "./lib/flags";
import * as teamEvents from "./lib/team-events";
import { settleRequestLogs } from "./lib/request-log";
import { Elysia } from "elysia";
import { assertDeclared } from "./lib/permissions";
import { settleImpersonationWrites, trainerContext } from "./lib/trainer-context";
import { app } from "./app";

/**
 * Teams of trainers (docs/teams-plan.md, phase 4a). The one property that matters most:
 * a session never reads or writes an account it isn't a live member of. Each leak case
 * of §5 has its own test below.
 */

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select({ id: trainers.id }).from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping teams DB tests");
}

const ADMIN = "teams-boss@example.com";
const EMAIL = (k: string) => `teams-${k}@example.com`;

const call = (method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        ...(token ? { cookie: `${SESSION_COOKIE}=${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
const get = (path: string, token?: string) => call("GET", path, token);

describe.skipIf(!dbUp)("teams", () => {
  const env = {
    AUTH_DISABLED: "false",
    GOOGLE_CLIENT_ID: "cid",
    GOOGLE_CLIENT_SECRET: "secret",
    GOOGLE_REDIRECT_URI: "http://localhost:5173/v1/auth/google/callback",
    ADMIN_EMAIL: ADMIN,
    TEAMS: undefined as string | undefined,
    IMPERSONATION: undefined as string | undefined,
  };
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));

  /** People: Kai owns "Kai's Studio", Bo owns "Bo's Gym"; Mia coaches in both; Lee works only in Kai's; Sol is solo. */
  const id = { admin: "", kai: "", bo: "", mia: "", lee: "", sol: "" };
  /** One client per account. */
  const client = { kai: "", bo: "", mia: "", sol: "" };

  const tokenFor = async (who: keyof typeof id) => (await createSession(id[who])).token;
  const sessionRow = async (token: string) =>
    (await db.select().from(authSessions).where(eq(authSessions.id, await sha256(token))))[0];
  const setWorkspace = async (token: string, workspaceId: string | null) =>
    db.update(authSessions).set({ workspaceTrainerId: workspaceId }).where(eq(authSessions.id, await sha256(token)));
  const clientIds = async (token: string) => ((await (await get("/v1/clients", token)).json()) as { id: string }[]).map((c) => c.id);
  const json = async (res: Response | Promise<Response>) => (await res).json() as Promise<any>;
  const ticketCtx = unpinnedContext("/clients", { viewport: { width: 1, height: 1, dpr: 1 }, userAgent: "t", appVersion: "t" });
  /** Kai's active program for his client (made in his own account), and its one session's ids. */
  const kaiProgram = { id: "", sessionId: crypto.randomUUID(), slotId: crypto.randomUUID(), exerciseId: "" };

  beforeAll(async () => {
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await db.delete(trainers).where(like(trainers.email, "teams-%@example.com"));
    const rows = await db
      .insert(trainers)
      .values([
        { name: "The Boss", email: ADMIN, googleSub: "sub-teams-admin" },
        { name: "Kai Tan", email: EMAIL("kai"), googleSub: "sub-teams-kai", teamName: "Kai's Studio" },
        { name: "Bo Lim", email: EMAIL("bo"), googleSub: "sub-teams-bo", teamName: "Bo's Gym" },
        { name: "Mia Wong", email: EMAIL("mia"), googleSub: "sub-teams-mia" },
        { name: "Lee Ong", email: EMAIL("lee"), googleSub: "sub-teams-lee", memberOnly: true },
        { name: "Sol Ray", email: EMAIL("sol"), googleSub: "sub-teams-sol" },
      ])
      .returning({ id: trainers.id, email: trainers.email });
    const byEmail = new Map(rows.map((r) => [r.email, r.id]));
    id.admin = byEmail.get(ADMIN)!;
    for (const k of ["kai", "bo", "mia", "lee", "sol"] as const) id[k] = byEmail.get(EMAIL(k))!;
    const made = await db
      .insert(clients)
      .values([
        { trainerId: id.kai, name: "ZZ Kai's client" },
        { trainerId: id.bo, name: "ZZ Bo's client" },
        { trainerId: id.mia, name: "ZZ Mia's own client" },
        { trainerId: id.sol, name: "ZZ Sol's client" },
      ])
      .returning({ id: clients.id, trainerId: clients.trainerId });
    for (const c of made) {
      const owner = (Object.keys(id) as (keyof typeof id)[]).find((k) => id[k] === c.trainerId) as keyof typeof client;
      client[owner] = c.id;
    }
    const kai = await tokenFor("kai");
    kaiProgram.exerciseId = (await json(get("/v1/exercises?q=squat", kai)))[0].id;
    const made2 = await call("POST", "/v1/programs", kai, {
      name: "ZZ Kai block",
      clientId: client.kai,
      weeks: [
        {
          week: 1,
          sessions: [
            {
              id: kaiProgram.sessionId,
              name: "Day A",
              seq: 1,
              order: 0,
              kind: "exercises",
              exercises: [
                {
                  id: kaiProgram.slotId,
                  exerciseId: kaiProgram.exerciseId,
                  order: 0,
                  prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }],
                },
              ],
            },
          ],
        },
      ],
    });
    if (made2.status !== 201) throw new Error(`program: ${made2.status} ${await made2.text()}`);
    kaiProgram.id = (await json(made2)).id;
    if ((await call("PATCH", `/v1/programs/${kaiProgram.id}/status`, kai, { status: "active" })).status !== 200) throw new Error("activate");
  });
  afterAll(async () => {
    await db.delete(trainers).where(like(trainers.email, "teams-%@example.com"));
    await db.delete(appSettings).where(like(appSettings.key, "flag:%"));
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  beforeEach(async () => {
    delete process.env.TEAMS;
    delete process.env.IMPERSONATION;
    await setFlag("teams", true, null);
    await db.update(trainers).set({ disabledAt: null }).where(inArray(trainers.id, [id.kai, id.bo]));
    await db.update(trainers).set({ teamName: "Kai's Studio" }).where(eq(trainers.id, id.kai));
    await db.update(trainers).set({ teamName: "Bo's Gym" }).where(eq(trainers.id, id.bo));
    await db.update(trainers).set({ teamName: null, memberOnly: false }).where(inArray(trainers.id, [id.sol, id.mia]));
    await db.delete(trainers).where(inArray(trainers.email, [EMAIL("new"), EMAIL("loner")]));
    await db.update(trainers).set({ memberOnly: true }).where(eq(trainers.id, id.lee));
    await db.update(trainers).set({ platformRole: null }).where(inArray(trainers.id, [id.kai, id.bo, id.mia, id.lee, id.sol]));
    await db.delete(teamMembers).where(inArray(teamMembers.workspaceTrainerId, [id.kai, id.bo, id.mia, id.lee, id.sol, id.admin]));
    await db.insert(teamMembers).values([
      { workspaceTrainerId: id.kai, memberTrainerId: id.mia, role: "coach", createdAt: new Date(Date.now() - 2000) },
      { workspaceTrainerId: id.bo, memberTrainerId: id.mia, role: "coach", createdAt: new Date(Date.now() - 1000) },
      { workspaceTrainerId: id.kai, memberTrainerId: id.lee, role: "coach", createdAt: new Date(Date.now() - 2000) },
    ]);
  });

  describe("the resolver", () => {
    test("a solo trainer resolves exactly as before: own account, owner, one query", async () => {
      const token = await tokenFor("sol");
      const select = spyOn(db, "select");
      try {
        const s = await resolveSession(token);
        expect(select).toHaveBeenCalledTimes(1);
        expect(s?.workspace).toEqual({ id: id.sol, name: "Sol Ray", own: true, role: "owner" });
        expect(s?.workspaceEnded).toBeNull();
        expect(s?.memberOnly).toBe(false);
      } finally {
        select.mockRestore();
      }
    });

    test("an owner with no stored workspace is in their own account, named by the team", async () => {
      const s = await resolveSession(await tokenFor("kai"));
      expect(s?.workspace).toEqual({ id: id.kai, name: "Kai's Studio", own: true, role: "owner" });
    });

    test("a live membership applies, with the row's role; one more read (the flag)", async () => {
      const token = await tokenFor("mia");
      await setWorkspace(token, id.kai);
      const select = spyOn(db, "select");
      try {
        const s = await resolveSession(token);
        expect(select).toHaveBeenCalledTimes(2);
        expect(s?.workspace).toEqual({ id: id.kai, name: "Kai's Studio", own: false, role: "coach" });
        expect(s?.workspaceEnded).toBeNull();
      } finally {
        select.mockRestore();
      }
    });

    test("every invalid stored workspace falls back to the person's own account, never written", async () => {
      const token = await tokenFor("mia");
      await setWorkspace(token, id.sol); // not a member
      expect((await resolveSession(token))?.workspace?.id).toBe(id.mia);
      expect((await resolveSession(token))?.workspaceEnded).toBe("removed");

      await setWorkspace(token, id.kai);
      await setFlag("teams", false, null);
      expect((await resolveSession(token))?.workspaceEnded).toBe("flag_off");
      await setFlag("teams", true, null);
      process.env.TEAMS = "off";
      expect((await resolveSession(token))?.workspaceEnded).toBe("flag_off");
      delete process.env.TEAMS;

      await db.update(trainers).set({ disabledAt: new Date() }).where(eq(trainers.id, id.kai));
      expect((await resolveSession(token))?.workspaceEnded).toBe("disabled");
      await db.update(trainers).set({ disabledAt: null }).where(eq(trainers.id, id.kai));

      await db.update(trainers).set({ teamName: null }).where(eq(trainers.id, id.kai));
      expect((await resolveSession(token))?.workspaceEnded).toBe("removed");
      await db.update(trainers).set({ teamName: "Kai's Studio" }).where(eq(trainers.id, id.kai));

      await db.update(teamMembers).set({ role: "owner" }).where(eq(teamMembers.memberTrainerId, id.mia));
      expect((await resolveSession(token))?.workspace?.id).toBe(id.mia);
      expect((await sessionRow(token)).workspaceTrainerId).toBe(id.kai);
    });

    test("a member-only person with nothing stored lands in their oldest live team; none → nowhere", async () => {
      const token = await tokenFor("lee");
      await setWorkspace(token, null);
      expect((await resolveSession(token))?.workspace).toEqual({ id: id.kai, name: "Kai's Studio", own: false, role: "coach" });
      expect((await sessionRow(token)).workspaceTrainerId).toBeNull();

      await db.delete(teamMembers).where(eq(teamMembers.memberTrainerId, id.lee));
      const gone = await resolveSession(token);
      expect(gone?.workspace).toBeNull();
      expect(gone?.workspaceEnded).toBe("removed");
      expect(gone?.memberOnly).toBe(true);
    });

    test("the flag off leaves a member-only person nowhere, never in an account of their own", async () => {
      const token = await tokenFor("lee");
      await setFlag("teams", false, null);
      const s = await resolveSession(token);
      expect(s?.workspace).toBeNull();
      expect(s?.workspaceEnded).toBe("flag_off");
    });
  });

  describe("requests work in the session's workspace", () => {
    /** Mia's session, inside Kai's Studio. */
    const miaInKai = async () => {
      const token = await tokenFor("mia");
      await setWorkspace(token, id.kai);
      return token;
    };

    test("a coach in a team reads and writes the owner's account", async () => {
      const token = await miaInKai();
      const ids = await clientIds(token);
      expect(ids).toContain(client.kai);
      expect(ids).not.toContain(client.mia);
      expect((await get(`/v1/clients/${client.kai}`, token)).status).toBe(200);
      expect((await get(`/v1/programs/${kaiProgram.id}`, token)).status).toBe(200);

      const added = await call("POST", "/v1/clients", token, { name: "ZZ Added by Mia" });
      expect(added.status).toBe(201);
      const [row] = await db.select().from(clients).where(eq(clients.id, (await json(added)).id));
      expect(row.trainerId).toBe(id.kai);

      const log = await call("POST", "/v1/logs/sessions", token, {
        clientId: client.kai,
        programId: kaiProgram.id,
        programSessionId: kaiProgram.sessionId,
        date: new Date().toISOString().slice(0, 10),
        onDuplicate: "add",
        sets: [{ programExerciseId: kaiProgram.slotId, exerciseId: kaiProgram.exerciseId, setNumber: 1, type: "working", weightKg: 60, reps: 5 }],
      });
      expect(log.status).toBe(201);
      const logId = (await json(log)).id;
      const [saved] = await db.select().from(sessionLogs).where(eq(sessionLogs.id, logId));
      expect(saved.enteredBy).toBe(id.mia);
      expect(saved.clientId).toBe(client.kai);
      await db.delete(sessionLogs).where(eq(sessionLogs.id, logId));
    });

    test("reviewed_by records the person, the log stays the account's", async () => {
      const token = await miaInKai();
      const kai = await tokenFor("kai");
      const log = await call("POST", "/v1/logs/sessions", kai, {
        clientId: client.kai,
        programId: kaiProgram.id,
        programSessionId: kaiProgram.sessionId,
        date: new Date().toISOString().slice(0, 10),
        onDuplicate: "add",
        sets: [{ programExerciseId: kaiProgram.slotId, exerciseId: kaiProgram.exerciseId, setNumber: 1, type: "working", weightKg: 60, reps: 5 }],
      });
      expect(log.status).toBe(201);
      const logId = (await json(log)).id;
      try {
        expect((await db.select().from(sessionLogs).where(eq(sessionLogs.id, logId)))[0].enteredBy).toBe(id.kai);
        const reviewed = await call("PATCH", `/v1/logs/sessions/${logId}/review`, token, { reviewed: true, feedback: "nice" });
        expect(reviewed.status).toBe(200);
        const [row] = await db.select().from(sessionLogs).where(eq(sessionLogs.id, logId));
        expect(row.reviewedBy).toBe(id.mia);
        expect(row.clientId).toBe(client.kai);
      } finally {
        await db.delete(sessionLogs).where(eq(sessionLogs.id, logId));
      }
    });

    test("leak 1: a non-member who sets a workspace sees their own account only", async () => {
      const token = await tokenFor("sol");
      await setWorkspace(token, id.kai);
      const ids = await clientIds(token);
      expect(ids).toContain(client.sol);
      expect(ids).not.toContain(client.kai);
      expect((await get(`/v1/clients/${client.kai}`, token)).status).toBe(404);
      expect((await get(`/v1/programs/${kaiProgram.id}`, token)).status).toBe(404);
      expect((await call("PATCH", `/v1/clients/${client.kai}`, token, { name: "pwned" })).status).toBe(404);
      const created = await call("POST", "/v1/clients", token, { name: "ZZ Sol's new client" });
      expect((await db.select().from(clients).where(eq(clients.id, (await json(created)).id)))[0].trainerId).toBe(id.sol);
    });

    test("leak 2: a removed member is in their own account on the very next request, nothing written", async () => {
      const token = await miaInKai();
      expect(await clientIds(token)).toContain(client.kai);
      await db.delete(teamMembers).where(and(eq(teamMembers.workspaceTrainerId, id.kai), eq(teamMembers.memberTrainerId, id.mia)));
      const ids = await clientIds(token);
      expect(ids).toContain(client.mia);
      expect(ids).not.toContain(client.kai);
      expect((await get(`/v1/clients/${client.kai}`, token)).status).toBe(404);
      expect((await get(`/v1/programs/${kaiProgram.id}`, token)).status).toBe(404);
      expect((await sessionRow(token)).workspaceTrainerId).toBe(id.kai);
    });

    test("leak 3: with the flag off members are back in their own account; member-only gets 403", async () => {
      const token = await miaInKai();
      const lee = await tokenFor("lee");
      expect(await clientIds(lee)).toContain(client.kai);

      await setFlag("teams", false, null);
      expect(await clientIds(token)).not.toContain(client.kai);
      expect((await get(`/v1/clients/${client.kai}`, token)).status).toBe(404);
      const locked = await get("/v1/clients", lee);
      expect(locked.status).toBe(403);
      expect(await locked.json()).toEqual({ error: "no team access" });

      await setFlag("teams", true, null);
      process.env.TEAMS = "off";
      expect(await clientIds(token)).not.toContain(client.kai);
      expect((await get("/v1/clients", lee)).status).toBe(403);
      delete process.env.TEAMS;
      expect(await clientIds(token)).toContain(client.kai);
    });

    test("leak 4: a disabled owner's workspace stops applying for every member", async () => {
      const token = await miaInKai();
      const lee = await tokenFor("lee");
      await db.update(trainers).set({ disabledAt: new Date() }).where(eq(trainers.id, id.kai));
      expect(await clientIds(token)).not.toContain(client.kai);
      expect((await get(`/v1/clients/${client.kai}`, token)).status).toBe(404);
      expect((await get("/v1/clients", lee)).status).toBe(403);
    });

    test("leak 5: a dissolved team (no name, rows left behind) stops applying", async () => {
      const token = await miaInKai();
      await db.update(trainers).set({ teamName: null }).where(eq(trainers.id, id.kai));
      expect(await clientIds(token)).not.toContain(client.kai);
      expect((await get(`/v1/clients/${client.kai}`, token)).status).toBe(404);
    });

    test("leak 6: a member of two teams sees one at a time", async () => {
      const token = await miaInKai();
      let ids = await clientIds(token);
      expect(ids).toContain(client.kai);
      expect(ids).not.toContain(client.bo);
      expect((await get(`/v1/clients/${client.bo}`, token)).status).toBe(404);

      await setWorkspace(token, id.bo);
      ids = await clientIds(token);
      expect(ids).toContain(client.bo);
      expect(ids).not.toContain(client.kai);
      expect((await get(`/v1/clients/${client.kai}`, token)).status).toBe(404);
      expect((await get(`/v1/programs/${kaiProgram.id}`, token)).status).toBe(404);
    });

    test("leak 7: personal data stays personal inside a team", async () => {
      const token = await miaInKai();
      const kai = await tokenFor("kai");
      const [kaiTicket] = await db
        .insert(feedbackItems)
        .values({ trainerId: id.kai, comment: "ZZ teams Kai's ticket", route: "/", context: ticketCtx })
        .returning();
      try {
        const filed = await call("POST", "/v1/feedback", token, { comment: "ZZ teams Mia's ticket", context: ticketCtx });
        expect(filed.status).toBe(200);
        const miaTicket = (await json(filed)).id as string;
        expect((await db.select().from(feedbackItems).where(eq(feedbackItems.id, miaTicket)))[0].trainerId).toBe(id.mia);

        const mine = ((await json(get("/v1/feedback", token))) as { id: string }[]).map((i) => i.id);
        expect(mine).toContain(miaTicket);
        expect(mine).not.toContain(kaiTicket.id);
        expect((await get(`/v1/feedback/${kaiTicket.id}`, token)).status).toBe(404);
        const kais = ((await json(get("/v1/feedback", kai))) as { id: string }[]).map((i) => i.id);
        expect(kais).toContain(kaiTicket.id);
        expect(kais).not.toContain(miaTicket);

        // a mute is the person's
        expect((await call("PUT", `/v1/feedback/${miaTicket}/mute`, token)).status).toBeLessThan(300);
        expect((await json(get("/v1/account/notifications", token))).muted.map((m: { itemId: string }) => m.itemId)).toEqual([miaTicket]);
        expect((await json(get("/v1/account/notifications", kai))).muted).toEqual([]);

        // the unread badge is the person's: Kai's ticket, answered, is unread for Kai only
        await db.insert(feedbackComments).values({ itemId: kaiTicket.id, trainerId: id.admin, kind: "reply", body: "ZZ answered" });
        expect((await json(get("/v1/feedback/unread", kai))).count).toBe(1);
        expect((await json(get("/v1/feedback/unread", token))).count).toBe(0);

        // so is the generate page's last Weeks choice
        expect((await call("PUT", "/v1/account/weeks-choice", token, { choice: "alternate" })).status).toBe(200);
        expect((await json(get("/v1/account/weeks-choice", token))).choice).toBe("alternate");
        expect((await json(get("/v1/account/weeks-choice", kai))).choice).toBe("same");

        // email prefs and units are the person's
        await call("PATCH", "/v1/account/notifications", token, { feedbackEmails: false });
        await call("PUT", "/v1/account/units", token, { weight: "lb", distance: "mi" });
        const [miaRow] = await db.select().from(trainers).where(eq(trainers.id, id.mia));
        const [kaiRow] = await db.select().from(trainers).where(eq(trainers.id, id.kai));
        expect(miaRow.feedbackEmails).toBe(false);
        expect(miaRow.displayUnits).toMatchObject({ weight: "lb" });
        expect(kaiRow.feedbackEmails).toBe(true);
        expect(kaiRow.displayUnits).toBeNull();
        expect((await json(get("/v1/account/units", kai))).weight).toBe("kg");
        await db.delete(feedbackItems).where(eq(feedbackItems.id, miaTicket));
      } finally {
        await db.delete(feedbackItems).where(eq(feedbackItems.id, kaiTicket.id));
        await db.update(trainers).set({ feedbackEmails: true, displayUnits: null, lastWeeksChoice: null }).where(eq(trainers.id, id.mia));
      }
    });

    test("leak 8: account settings stay with the account — a member reads the owner's deload rule and can't change it", async () => {
      const rule = { ...DEFAULT_DELOAD, rpeCap: 7 };
      await db.update(trainers).set({ deloadSettings: rule }).where(eq(trainers.id, id.kai));
      try {
        const token = await miaInKai();
        expect(await json(get("/v1/account/deload", token))).toMatchObject({ rpeCap: 7 });
        const put = await call("PUT", "/v1/account/deload", token, { ...rule, rpeCap: 4 });
        expect(put.status).toBe(403);
        expect(await put.json()).toEqual({ error: "your role can't do that" });
        expect((await call("DELETE", "/v1/account/deload", token)).status).toBe(403);
        expect((await db.select().from(trainers).where(eq(trainers.id, id.kai)))[0].deloadSettings).toMatchObject({ rpeCap: 7 });
        expect((await db.select().from(trainers).where(eq(trainers.id, id.mia)))[0].deloadSettings).toBeNull();
        // the owner still can
        expect((await call("DELETE", "/v1/account/deload", await tokenFor("kai"))).status).toBe(200);
      } finally {
        await db.update(trainers).set({ deloadSettings: null }).where(eq(trainers.id, id.kai));
      }
    });

    test("leak 10: a stale tab (x-pt-workspace names another account) answers 409 and writes nothing", async () => {
      const token = await miaInKai();
      const stale = await call("GET", "/v1/clients", token, undefined, { "x-pt-workspace": id.mia });
      expect(stale.status).toBe(409);
      expect(await stale.json()).toEqual({ error: "workspace changed", workspace: id.kai });
      const write = await call("POST", "/v1/clients", token, { name: "ZZ Stale tab client" }, { "x-pt-workspace": id.mia });
      expect(write.status).toBe(409);
      expect(await db.select().from(clients).where(eq(clients.name, "ZZ Stale tab client"))).toEqual([]);
      expect((await call("GET", "/v1/clients", token, undefined, { "x-pt-workspace": id.kai })).status).toBe(200);
      expect((await get("/v1/clients", token)).status).toBe(200);
    });

    test("leak 11: a view wins over a stored workspace, and after Stop the admin is back in their own account", async () => {
      await setFlag("impersonation", true, null);
      // a row the admin routes now refuse (a platform account never joins a team), as left by a direct edit
      await db.insert(teamMembers).values({ workspaceTrainerId: id.bo, memberTrainerId: id.admin, role: "coach" });
      const token = await tokenFor("admin");
      await setWorkspace(token, id.bo);
      expect(await clientIds(token)).not.toContain(client.bo);

      const started = await call("POST", "/v1/admin/impersonate", token, { trainerId: id.sol });
      expect(started.status).toBe(200);
      const ids = await clientIds(token);
      expect(ids).toContain(client.sol);
      expect(ids).not.toContain(client.bo);
      expect((await get(`/v1/clients/${client.bo}`, token)).status).toBe(404);
      // a tab still claiming the admin's own account during the view: refused
      expect((await call("GET", "/v1/clients", token, undefined, { "x-pt-workspace": id.admin })).status).toBe(409);
      expect((await call("GET", "/v1/clients", token, undefined, { "x-pt-workspace": id.sol })).status).toBe(200);
      expect((await sessionRow(token)).workspaceTrainerId).toBe(id.bo);

      expect((await call("POST", "/v1/auth/impersonate/stop", token)).status).toBe(200);
      const after = await clientIds(token);
      expect(after).not.toContain(client.bo);
      expect(after).not.toContain(client.sol);
      await setFlag("impersonation", false, null);
    });

    test("an assistant row is live, with an assistant's reach and no more", async () => {
      await db.insert(teamMembers).values({ workspaceTrainerId: id.kai, memberTrainerId: id.sol, role: "assistant" });
      const sol = await tokenFor("sol");
      await setWorkspace(sol, id.kai);
      expect(await clientIds(sol)).toContain(client.kai);
      expect((await call("PATCH", `/v1/clients/${client.kai}`, sol, { name: "ZZ assistant edit" })).status).toBe(403);
      const me = await json(get("/v1/auth/me", sol));
      expect(me.workspace).toMatchObject({ id: id.kai, own: false, role: "assistant", capabilities: ["logs.write", "assessments.write"] });
      expect(me.workspaces.map((w: { id: string }) => w.id)).toEqual([id.sol, id.kai]);
      expect((await call("POST", "/v1/auth/workspace", sol, { workspaceId: null })).status).toBe(200);
      expect((await call("POST", "/v1/auth/workspace", sol, { workspaceId: id.kai })).status).toBe(200);
      // a member-only person whose only row is an assistant's works in that team
      await db.update(teamMembers).set({ role: "assistant" }).where(eq(teamMembers.memberTrainerId, id.lee));
      expect((await get("/v1/clients", await tokenFor("lee"))).status).toBe(200);
      // an unknown stored role is still no membership (fail closed)
      await db.update(teamMembers).set({ role: "intern" }).where(eq(teamMembers.memberTrainerId, id.lee));
      expect((await get("/v1/clients", await tokenFor("lee"))).status).toBe(403);
    });

    test("a member-only person never lands in their own account through a self-row", async () => {
      await db.delete(teamMembers).where(eq(teamMembers.memberTrainerId, id.lee));
      // a direct edit: Lee's account made a team, with Lee as its own member
      await db.update(trainers).set({ teamName: "Lee's" }).where(eq(trainers.id, id.lee));
      await db.insert(teamMembers).values({ workspaceTrainerId: id.lee, memberTrainerId: id.lee, role: "coach" });
      try {
        const lee = await tokenFor("lee");
        expect((await sessionRow(lee)).workspaceTrainerId).toBeNull();
        const res = await get("/v1/clients", lee);
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: "no team access" });
        const me = await json(get("/v1/auth/me", lee));
        expect(me.workspace).toBeNull();
        expect(me.workspaces).toEqual([]);
      } finally {
        await db.update(trainers).set({ teamName: null }).where(eq(trainers.id, id.lee));
      }
    });

    test("a platform account never works inside a team as a member, even with a stored row", async () => {
      await db.update(trainers).set({ platformRole: "support" }).where(eq(trainers.id, id.sol));
      await db.insert(teamMembers).values([
        { workspaceTrainerId: id.kai, memberTrainerId: id.sol, role: "coach" },
        { workspaceTrainerId: id.kai, memberTrainerId: id.admin, role: "coach" },
      ]);
      for (const who of ["sol", "admin"] as const) {
        const token = await tokenFor(who);
        await setWorkspace(token, id.kai);
        expect(await clientIds(token)).not.toContain(client.kai);
        expect((await get(`/v1/clients/${client.kai}`, token)).status).toBe(404);
        const me = await json(get("/v1/auth/me", token));
        expect(me.workspace).toMatchObject({ id: id[who], own: true });
        expect(me.workspaceEnded).toBe("removed");
        expect(me.workspaces.map((w: { id: string }) => w.id)).toEqual([id[who]]);
        expect((await call("POST", "/v1/auth/workspace", token, { workspaceId: id.kai })).status).toBe(404);
      }
    });

    test("an invite still waiting (4c) is no membership: not stored, not landed in, not switched to", async () => {
      const invitedAt = new Date("2026-12-01T09:00:00Z");
      // Sol invited to Kai's Studio; Lee's only team is an invite to Bo's Gym
      await db.insert(teamMembers).values({ workspaceTrainerId: id.kai, memberTrainerId: id.sol, role: "coach", invitedAt });
      await db.delete(teamMembers).where(eq(teamMembers.memberTrainerId, id.lee));
      await db.insert(teamMembers).values({ workspaceTrainerId: id.bo, memberTrainerId: id.lee, role: "coach", invitedAt });

      const sol = await tokenFor("sol");
      await setWorkspace(sol, id.kai);
      expect(await clientIds(sol)).not.toContain(client.kai);
      expect((await get(`/v1/clients/${client.kai}`, sol)).status).toBe(404);
      const me = await json(get("/v1/auth/me", sol));
      expect(me.workspace).toMatchObject({ id: id.sol, own: true });
      expect(me.workspaceEnded).toBe("removed");
      expect(me.workspaces.map((w: { id: string }) => w.id)).toEqual([id.sol]);
      expect((await call("POST", "/v1/auth/workspace", sol, { workspaceId: id.kai })).status).toBe(404);

      const lee = await tokenFor("lee");
      expect((await sessionRow(lee)).workspaceTrainerId).toBeNull();
      expect((await get("/v1/clients", lee)).status).toBe(403);

      // the admin's list says so; a waiting invite doesn't stop a platform role (it can never be accepted)
      const admin = await tokenFor("admin");
      const list = await json(get("/v1/admin/trainers", admin));
      expect(list.trainers.find((t: { id: string }) => t.id === id.sol).teams).toEqual([{ workspaceId: id.kai, role: "coach", invited: true }]);
      expect((await call("PUT", `/v1/admin/trainers/${id.sol}/role`, admin, { role: "support" })).status).toBe(200);
      // the admin taking one back cancels the invite: no member was ever removed
      expect((await call("DELETE", `/v1/admin/trainers/${id.bo}/team/members/${id.lee}`, admin)).status).toBe(200);
      const [last] = await db
        .select({ action: teamMemberEvents.action, from: teamMemberEvents.fromValue })
        .from(teamMemberEvents)
        .where(eq(teamMemberEvents.workspaceTrainerId, id.bo))
        .orderBy(desc(teamMemberEvents.createdAt))
        .limit(1);
      expect(last).toEqual({ action: "invite_cancelled", from: "coach" });
    });

    test("a member's failed request is logged with the account and the member", async () => {
      await db.delete(requestLogs);
      const token = await miaInKai();
      const res = await call("PUT", "/v1/account/deload", token, { ...DEFAULT_DELOAD }, { "x-request-id": "teams-req-1" });
      expect(res.status).toBe(403);
      await settleRequestLogs();
      const [row] = await db.select().from(requestLogs).where(eq(requestLogs.requestId, "teams-req-1"));
      expect(row).toMatchObject({ trainerId: id.kai, actorId: id.mia, status: 403 });
    });
  });

  describe("role limits (4b)", () => {
    /** Sol, an assistant in Kai's Studio (Sol keeps a solo account of his own). */
    const solAssistant = async () => {
      await db.insert(teamMembers).values({ workspaceTrainerId: id.kai, memberTrainerId: id.sol, role: "assistant" });
      const token = await tokenFor("sol");
      await setWorkspace(token, id.kai);
      return token;
    };
    const logBody = (extra: Record<string, unknown> = {}) => ({
      clientId: client.kai,
      programId: kaiProgram.id,
      programSessionId: kaiProgram.sessionId,
      date: new Date().toISOString().slice(0, 10),
      onDuplicate: "add",
      sets: [{ programExerciseId: kaiProgram.slotId, exerciseId: kaiProgram.exerciseId, setNumber: 1, type: "working", weightKg: 60, reps: 5 }],
      ...extra,
    });
    const ROLE_REFUSED = { error: "your role can't do that" };

    test("an assistant saves a log and an assessment and is refused one write of each other capability", async () => {
      const sol = await solAssistant();
      const kai = await tokenFor("kai");
      const log = await call("POST", "/v1/logs/sessions", sol, logBody());
      expect(log.status).toBe(201);
      const logId = (await json(log)).id as string;
      const assessment = await call("POST", `/v1/clients/${client.kai}/assessments`, sol, {
        protocol: "cooper_12min",
        testedOn: "2026-10-01",
        inputs: { distanceM: 2400 },
      });
      expect(assessment.status).toBe(201);
      const assessmentId = (await json(assessment)).id as string;
      try {
        expect((await call("PATCH", `/v1/clients/${client.kai}/assessments/${assessmentId}`, sol, { notes: "ZZ retest" })).status).toBe(200);

        // one real write per capability an assistant lacks, each with a body the owner's own call accepts
        const sessionTypeName = `ZZ asst ${crypto.randomUUID().slice(0, 6)}`;
        const refused: [string, string, unknown][] = [
          ["PATCH", `/v1/clients/${client.kai}`, { name: "ZZ assistant edit" }], // clients.write
          ["PATCH", `/v1/logs/sessions/${logId}/review`, { reviewed: true, feedback: "ZZ nice" }], // clients.write (a review)
          ["PATCH", `/v1/programs/${kaiProgram.id}/direction`, { direction: "ZZ assistant direction" }], // programs.write
          ["POST", "/v1/session-types", { name: sessionTypeName, format: "exercises" }], // library.write
          ["POST", "/v1/ai/rules", { text: "ZZ assistant rule" }], // ai.use
          ["PUT", "/v1/account/deload", { ...DEFAULT_DELOAD, rpeCap: 4 }], // workspace.manage
        ];
        for (const [method, path, body] of refused) {
          const res = await call(method, path, sol, body);
          expect([method, path, res.status]).toEqual([method, path, 403]);
          expect(await res.json()).toEqual(ROLE_REFUSED);
        }
        // nothing landed
        const [kaiClient] = await db.select().from(clients).where(eq(clients.id, client.kai));
        expect(kaiClient.name).toBe("ZZ Kai's client");
        const [saved] = await db.select().from(sessionLogs).where(eq(sessionLogs.id, logId));
        expect(saved).toMatchObject({ reviewedAt: null, trainerFeedback: null, enteredBy: id.sol });
        const [program] = await db.select().from(programs).where(eq(programs.id, kaiProgram.id));
        expect(program.direction).toBeNull();
        expect(await db.select().from(sessionTypes).where(eq(sessionTypes.name, sessionTypeName))).toEqual([]);
        expect(await db.select().from(coachingRules).where(eq(coachingRules.text, "ZZ assistant rule"))).toEqual([]);
        expect(await json(get("/v1/account/deload", sol))).toMatchObject({ rpeCap: DEFAULT_DELOAD.rpeCap });

        // the same bodies are valid: the owner's calls go through
        for (const [method, path, body] of refused) {
          const res = await call(method, path, kai, body);
          expect([method, path, res.status < 300]).toEqual([method, path, true]);
        }
        // and an assistant still deletes the assessment; their log, now the owner has reviewed it, is the owner's to delete
        expect((await call("DELETE", `/v1/clients/${client.kai}/assessments/${assessmentId}`, sol)).status).toBe(204);
        expect((await call("DELETE", `/v1/logs/sessions/${logId}`, sol)).status).toBe(403);
        expect((await call("DELETE", `/v1/logs/sessions/${logId}`, kai)).status).toBe(204);
      } finally {
        await db.update(clients).set({ name: "ZZ Kai's client" }).where(eq(clients.id, client.kai));
        await db.update(programs).set({ direction: null }).where(eq(programs.id, kaiProgram.id));
        await db.delete(sessionTypes).where(like(sessionTypes.name, "ZZ asst %"));
        await db.delete(coachingRules).where(eq(coachingRules.text, "ZZ assistant rule"));
        await call("DELETE", "/v1/account/deload", kai);
        await db.delete(sessionLogs).where(eq(sessionLogs.id, logId));
        await db.delete(assessments).where(eq(assessments.id, assessmentId));
      }
    });

    test("an assistant reads the training goals and a program's goal; all four goal writes answer 403", async () => {
      const kai = await tokenFor("kai");
      const goal = await json(call("POST", "/v1/training-goals", kai, { name: `ZZ goal ${crypto.randomUUID().slice(0, 6)}` }));
      expect((await call("PATCH", `/v1/programs/${kaiProgram.id}/goal`, kai, { goalId: goal.id })).status).toBe(200);
      const sol = await solAssistant();
      try {
        const listed = (await json(get("/v1/training-goals", sol))) as { id: string; usedIn: number }[];
        expect(listed.find((g) => g.id === goal.id)).toMatchObject({ name: goal.name, usedIn: 1 });
        expect(await json(get(`/v1/programs/${kaiProgram.id}`, sol))).toMatchObject({ goalId: goal.id, goalName: goal.name });
        const refused: [string, string, unknown?][] = [
          ["POST", "/v1/training-goals", { name: "ZZ assistant goal" }],
          ["PATCH", `/v1/training-goals/${goal.id}`, { name: "ZZ assistant rename" }],
          ["DELETE", `/v1/training-goals/${goal.id}`],
          ["PATCH", `/v1/programs/${kaiProgram.id}/goal`, { goalId: null }],
        ];
        for (const [method, path, body] of refused) {
          const res = await call(method, path, sol, body);
          expect([method, path, res.status]).toEqual([method, path, 403]);
          expect(await res.json()).toEqual(ROLE_REFUSED);
        }
        expect(await json(get(`/v1/programs/${kaiProgram.id}`, kai))).toMatchObject({ goalId: goal.id, goalName: goal.name });
        expect(await db.select().from(trainingGoals).where(eq(trainingGoals.name, "ZZ assistant goal"))).toEqual([]);
      } finally {
        await db.update(programs).set({ goalId: null, goalName: null }).where(eq(programs.id, kaiProgram.id));
        await db.delete(trainingGoals).where(eq(trainingGoals.id, goal.id));
      }
    });

    test("an assistant's AI routes answer 403 and no llm_calls row appears", async () => {
      const sol = await solAssistant();
      const calls = async () => (await db.select({ n: count() }).from(llmCalls).where(eq(llmCalls.trainerId, id.kai)))[0].n;
      const before = await calls();
      const ai: [string, unknown][] = [
        ["/v1/ai/generate", { clientId: client.kai, providerId: "mock" }],
        ["/v1/client-messages/generate", { clientId: client.kai, programId: kaiProgram.id, week: 1, providerId: "mock" }],
        ["/v1/ai/preferences/distill", { clientId: client.kai, providerId: "mock" }],
      ];
      for (const [path, body] of ai) {
        const res = await call("POST", path, sol, body);
        expect([path, res.status]).toEqual([path, 403]);
        expect(await res.json()).toEqual(ROLE_REFUSED);
      }
      expect(await calls()).toBe(before);
      // the body is a real one: the owner's draft does call the (mock) model
      const kai = await tokenFor("kai");
      const drafted = await call("POST", "/v1/ai/generate", kai, ai[0][1]);
      expect(drafted.status).toBeLessThan(300);
      expect(await calls()).toBeGreaterThan(before);
    });

    test("an assistant reads none of the AI workspace; the owner reads all of it", async () => {
      const sol = await solAssistant();
      const kai = await tokenFor("kai");
      const reads = [
        "/v1/ai/providers",
        `/v1/ai/generations?clientId=${client.kai}`,
        "/v1/ai/generations/pending",
        `/v1/ai/imports?clientId=${client.kai}`,
        `/v1/ai/feedback?subjectIds=${crypto.randomUUID()}`,
        `/v1/ai/feedback/notes?subjectIds=${crypto.randomUUID()}`,
        "/v1/ai/rules",
        "/v1/ai/preferences",
        `/v1/ai/chat?clientId=${client.kai}`,
        "/v1/ai/prompt-templates",
        `/v1/client-messages?clientId=${client.kai}`,
        "/v1/plan/threads",
        `/v1/plan/threads?clientId=${client.kai}`,
      ];
      await setFlag("plan_chat", true, null);
      try {
        for (const path of reads) {
          const res = await get(path, sol);
          expect([path, res.status]).toEqual([path, 403]);
          expect(await res.json()).toEqual(ROLE_REFUSED);
          expect([path, (await get(path, kai)).status]).toEqual([path, 200]);
        }
      } finally {
        await db.delete(appSettings).where(eq(appSettings.key, "flag:plan_chat"));
      }
      // and a draft of the account's, by id: the owner reads it, the assistant is refused
      const draft = await json(call("POST", "/v1/ai/generate", kai, { clientId: client.kai, providerId: "mock" }));
      expect((await get(`/v1/ai/generations/${draft.id}`, kai)).status).toBe(200);
      expect((await get(`/v1/ai/generations/${draft.id}`, sol)).status).toBe(403);
    });

    test("an assistant's log can't carry a review; a coach's can", async () => {
      const sol = await solAssistant();
      const mia = await tokenFor("mia");
      await setWorkspace(mia, id.kai);
      const review = { review: { reviewedAt: new Date().toISOString(), trainerFeedback: "ZZ well done" } };
      const ids: string[] = [];
      try {
        const asst = await call("POST", "/v1/logs/sessions", sol, logBody(review));
        expect(asst.status).toBe(201);
        ids.push((await json(asst)).id);
        const coach = await call("POST", "/v1/logs/sessions", mia, logBody(review));
        expect(coach.status).toBe(201);
        ids.push((await json(coach)).id);
        const rows = await db.select().from(sessionLogs).where(inArray(sessionLogs.id, ids));
        const byId = new Map(rows.map((r) => [r.id, r]));
        expect(byId.get(ids[0])).toMatchObject({ reviewedAt: null, reviewedBy: null, trainerFeedback: null });
        expect(byId.get(ids[1])).toMatchObject({ reviewedBy: id.mia, trainerFeedback: "ZZ well done" });
      } finally {
        await db.delete(sessionLogs).where(inArray(sessionLogs.id, ids));
      }
    });

    test("an assistant's Replace then Undo keeps the coach's review, as it was", async () => {
      const sol = await solAssistant();
      const kai = await tokenFor("kai");
      const ids: string[] = [];
      try {
        // the assistant logs it, the owner reviews it
        const first = await json(call("POST", "/v1/logs/sessions", sol, logBody()));
        ids.push(first.id);
        expect((await call("PATCH", `/v1/logs/sessions/${first.id}/review`, kai, { reviewed: true, feedback: "ZZ keep this" })).status).toBe(200);
        const [reviewed] = await db.select().from(sessionLogs).where(eq(sessionLogs.id, first.id));
        // the assistant replaces it: the review carries over
        const replace = await call("POST", "/v1/logs/sessions", sol, logBody({ onDuplicate: "replace" }));
        expect(replace.status).toBe(201);
        const swapped = await json(replace);
        ids.push(swapped.id);
        expect(swapped.replaced.map((l: { id: string }) => l.id)).toEqual([first.id]);
        // Undo, as the web does it: write the removed log back, then delete the new one
        const restore = await call("POST", "/v1/logs/sessions", sol, logToInput(swapped.replaced[0]));
        expect(restore.status).toBe(201);
        const back = await json(restore);
        ids.push(back.id);
        expect((await call("DELETE", `/v1/logs/sessions/${swapped.id}`, sol)).status).toBe(204);
        const [row] = await db.select().from(sessionLogs).where(eq(sessionLogs.id, back.id));
        expect(row).toMatchObject({ trainerFeedback: "ZZ keep this", reviewedAt: reviewed.reviewedAt, reviewedBy: id.kai });
      } finally {
        await db.delete(sessionLogs).where(inArray(sessionLogs.id, ids));
      }
    });

    test("an assistant can't use Replace to remove a log they didn't enter; a second log and their own Replace and Undo work", async () => {
      const sol = await solAssistant();
      const kai = await tokenFor("kai");
      const ids: string[] = [];
      const save = async (token: string, extra = {}) => {
        const log = await json(call("POST", "/v1/logs/sessions", token, logBody(extra)));
        ids.push(log.id);
        return log.id as string;
      };
      const left = async () => (await db.select({ id: sessionLogs.id }).from(sessionLogs).where(inArray(sessionLogs.id, ids))).map((r) => r.id).sort();
      try {
        const member = await save(sol);
        await db.update(sessionLogs).set({ loggedBy: "client", enteredBy: null }).where(eq(sessionLogs.id, member));
        const coachs = await save(kai);
        // named, or every log of the session as an older web build asks
        for (const extra of [{ expectedLogId: member }, { expectedLogId: coachs }, {}]) {
          const res = await call("POST", "/v1/logs/sessions", sol, logBody({ onDuplicate: "replace", ...extra }));
          expect(res.status).toBe(403);
          expect((await json(res)).error).toContain("Only a coach can replace");
        }
        expect(await left()).toEqual([member, coachs].sort());
        // the 409 says who entered it, so the page knows not to offer Replace
        const asked = await call("POST", "/v1/logs/sessions", sol, logBody({ onDuplicate: "reject" }));
        expect(asked.status).toBe(409);
        expect((await json(asked)).existing).toHaveProperty("enteredBy");

        // keep both; then replace their own, and undo that
        const own = await save(sol);
        const swapped = await json(call("POST", "/v1/logs/sessions", sol, logBody({ onDuplicate: "replace", expectedLogId: own })));
        ids.push(swapped.id);
        expect(swapped.replaced.map((l: { id: string }) => l.id)).toEqual([own]);
        const back = await call("POST", "/v1/logs/sessions", sol, logToInput(swapped.replaced[0]));
        expect(back.status).toBe(201);
        ids.push((await json(back)).id);
        expect((await call("DELETE", `/v1/logs/sessions/${swapped.id}`, sol)).status).toBe(204);
        // the owner may replace any
        const byOwner = await json(call("POST", "/v1/logs/sessions", kai, logBody({ onDuplicate: "replace", expectedLogId: member })));
        ids.push(byOwner.id);
        expect(byOwner.replaced.map((l: { id: string }) => l.id)).toEqual([member]);
      } finally {
        await db.delete(sessionLogs).where(inArray(sessionLogs.id, ids));
      }
    });

    test("an assistant can't forge a review: one no log of the session carries is dropped", async () => {
      const sol = await solAssistant();
      const kai = await tokenFor("kai");
      const ids: string[] = [];
      try {
        const first = await json(call("POST", "/v1/logs/sessions", kai, logBody()));
        ids.push(first.id);
        await call("PATCH", `/v1/logs/sessions/${first.id}/review`, kai, { reviewed: true, feedback: "ZZ real note" });
        const [real] = await db.select().from(sessionLogs).where(eq(sessionLogs.id, first.id));
        // the real note at another time, and another note at the real time: neither is a restore
        const forged = [
          { reviewedAt: new Date(real.reviewedAt!.getTime() + 1000).toISOString(), trainerFeedback: "ZZ real note" },
          { reviewedAt: real.reviewedAt!.toISOString(), trainerFeedback: "ZZ made up" },
        ];
        for (const review of forged) {
          const res = await json(call("POST", "/v1/logs/sessions", sol, logBody({ review })));
          ids.push(res.id);
          const [row] = await db.select().from(sessionLogs).where(eq(sessionLogs.id, res.id));
          expect(row).toMatchObject({ reviewedAt: null, reviewedBy: null, trainerFeedback: null });
        }
      } finally {
        await db.delete(sessionLogs).where(inArray(sessionLogs.id, ids));
      }
    });

    test("an assistant deletes only a log they entered: never another's, a reviewed one or the member's", async () => {
      const sol = await solAssistant();
      const kai = await tokenFor("kai");
      const ids: string[] = [];
      const save = async (token: string) => {
        const log = await json(call("POST", "/v1/logs/sessions", token, logBody()));
        ids.push(log.id);
        return log.id as string;
      };
      try {
        const kais = await save(kai);
        const reviewed = await save(sol);
        await call("PATCH", `/v1/logs/sessions/${reviewed}/review`, kai, { reviewed: true, feedback: "ZZ seen" });
        const portal = await save(sol);
        await db.update(sessionLogs).set({ loggedBy: "client" }).where(eq(sessionLogs.id, portal));
        const own = await save(sol);
        for (const logId of [kais, reviewed, portal]) {
          const res = await call("DELETE", `/v1/logs/sessions/${logId}`, sol);
          expect([logId, res.status]).toEqual([logId, 403]);
          expect(await res.json()).toEqual(ROLE_REFUSED);
        }
        expect((await db.select().from(sessionLogs).where(inArray(sessionLogs.id, [kais, reviewed, portal]))).length).toBe(3);
        expect((await call("DELETE", `/v1/logs/sessions/${own}`, sol)).status).toBe(204);
        expect((await call("DELETE", `/v1/logs/sessions/${crypto.randomUUID()}`, sol)).status).toBe(404);
        // the owner deletes any of them
        for (const logId of [kais, reviewed, portal]) expect((await call("DELETE", `/v1/logs/sessions/${logId}`, kai)).status).toBe(204);
      } finally {
        await db.delete(sessionLogs).where(inArray(sessionLogs.id, ids));
      }
    });

    test("an assistant never sees a member's portal link: it signs the member in", async () => {
      const sol = await solAssistant();
      const kai = await tokenFor("kai");
      try {
        const on = await json(call("POST", `/v1/clients/${client.kai}/portal`, kai));
        expect(on.link).toContain("/me/link/");
        const asst = await json(get(`/v1/clients/${client.kai}/portal`, sol));
        expect(asst).toMatchObject({ enabled: true, link: null });
        const linkOf = async (token: string) =>
          ((await json(get("/v1/clients/overview", token))) as { client: { id: string }; portalLink: string | null }[]).find((r) => r.client.id === client.kai)!.portalLink;
        expect(await linkOf(sol)).toBeNull();
        expect(await linkOf(kai)).toBe(on.link);
        expect((await json(get(`/v1/clients/${client.kai}/portal`, kai))).link).toBe(on.link);
      } finally {
        await call("DELETE", `/v1/clients/${client.kai}/portal`, kai);
      }
    });

    test("an assistant's reads don't seed the libraries", async () => {
      // Bo's Gym has never opened its chains, session types or modalities
      await db.insert(teamMembers).values({ workspaceTrainerId: id.bo, memberTrainerId: id.sol, role: "assistant" });
      await db.delete(kineticChains).where(eq(kineticChains.trainerId, id.bo));
      await db.delete(sessionTypes).where(eq(sessionTypes.trainerId, id.bo));
      await db.delete(trainingGoals).where(eq(trainingGoals.trainerId, id.bo));
      const sol = await tokenFor("sol");
      await setWorkspace(sol, id.bo);
      for (const path of ["/v1/chains", "/v1/session-types", "/v1/modalities", "/v1/training-goals"]) expect((await get(path, sol)).status).toBe(200);
      expect(await db.select().from(kineticChains).where(eq(kineticChains.trainerId, id.bo))).toEqual([]);
      expect(await db.select().from(sessionTypes).where(eq(sessionTypes.trainerId, id.bo))).toEqual([]);
      expect(await db.select().from(trainingGoals).where(eq(trainingGoals.trainerId, id.bo))).toEqual([]);
      // a coach's read does (as the owner's always has)
      const mia = await tokenFor("mia");
      await setWorkspace(mia, id.bo);
      expect((await get("/v1/chains", mia)).status).toBe(200);
      expect((await db.select().from(kineticChains).where(eq(kineticChains.trainerId, id.bo))).length).toBeGreaterThan(0);
    });

    test("approved_by is whoever last put content live: activating, or editing the live program", async () => {
      const mia = await tokenFor("mia");
      await setWorkspace(mia, id.kai);
      const kai = await tokenFor("kai");
      expect((await call("PATCH", `/v1/programs/${kaiProgram.id}/status`, mia, { status: "active" })).status).toBe(200);
      const read = async () => (await db.select().from(programs).where(eq(programs.id, kaiProgram.id)))[0];
      expect((await read()).approvedBy).toBe(id.mia);
      const before = await json(get(`/v1/programs/${kaiProgram.id}`, kai));
      expect(before).toMatchObject({ approvedBy: id.mia, approvedByName: "Mia Wong" });
      // the owner's hand edit of the live program changes what the member trains: the owner approved it
      const edited = await call("PUT", `/v1/programs/${kaiProgram.id}`, kai, { weeks: before.weeks });
      expect(edited.status).toBe(200);
      expect(await json(edited)).toMatchObject({ approvedBy: id.kai, approvedByName: "Kai Tan" });
      expect((await read()).approvedBy).toBe(id.kai);
      // the coach activating again restamps it
      expect((await call("PATCH", `/v1/programs/${kaiProgram.id}/status`, mia, { status: "active" })).status).toBe(200);
      expect((await read()).approvedBy).toBe(id.mia);
      // an edit to a draft puts nothing live: no stamp
      await db.update(programs).set({ status: "draft" }).where(eq(programs.id, kaiProgram.id));
      try {
        expect((await call("PUT", `/v1/programs/${kaiProgram.id}`, kai, { weeks: before.weeks })).status).toBe(200);
        expect((await read()).approvedBy).toBe(id.mia);
      } finally {
        await db.update(programs).set({ status: "active" }).where(eq(programs.id, kaiProgram.id));
      }
    });

    test("every program write the page makes answers the approver's name with it", async () => {
      const mia = await tokenFor("mia");
      await setWorkspace(mia, id.kai);
      const kai = await tokenFor("kai");
      const named = { approvedBy: id.mia, approvedByName: "Mia Wong" };
      expect(await json(call("PATCH", `/v1/programs/${kaiProgram.id}/status`, mia, { status: "active" }))).toMatchObject(named);
      const today = new Date().toISOString().slice(0, 10);
      expect(await json(call("PATCH", `/v1/programs/${kaiProgram.id}/starts-on`, kai, { startsOn: today }))).toMatchObject(named);
      expect(await json(call("PATCH", `/v1/programs/${kaiProgram.id}/direction`, kai, { direction: null }))).toMatchObject(named);
      const { weeks } = await json(get(`/v1/programs/${kaiProgram.id}`, kai));
      expect(await json(call("PUT", `/v1/programs/${kaiProgram.id}`, mia, { weeks }))).toMatchObject(named);
      // nobody approved: the name is null, not missing
      await db.update(programs).set({ approvedBy: null }).where(eq(programs.id, kaiProgram.id));
      expect(await json(call("PATCH", `/v1/programs/${kaiProgram.id}/direction`, kai, { direction: null }))).toMatchObject({ approvedBy: null, approvedByName: null });
    });

    test("approving an AI draft records the coach who approved it", async () => {
      const mia = await tokenFor("mia");
      await setWorkspace(mia, id.kai);
      const drafted = await call("POST", "/v1/ai/generate", mia, { clientId: client.kai, providerId: "mock" });
      expect(drafted.status).toBe(201);
      const gen = await json(drafted);
      expect(gen.status).toBe("validated");
      const approved = await call("POST", `/v1/ai/generations/${gen.id}/approve`, mia);
      expect(approved.status).toBe(201);
      const program = await json(approved);
      try {
        expect(program).toMatchObject({ trainerId: id.kai, approvedBy: id.mia, status: "draft" });
      } finally {
        await db.delete(programs).where(eq(programs.id, program.id));
      }
    });

    test("the admin adds an assistant and the row acts at once", async () => {
      const admin = await tokenFor("admin");
      const added = await call("POST", `/v1/admin/trainers/${id.kai}/team/members`, admin, { trainerId: id.sol, role: "assistant" });
      expect(added.status).toBe(201);
      const sol = await tokenFor("sol");
      expect((await call("POST", "/v1/auth/workspace", sol, { workspaceId: id.kai })).status).toBe(200);
      expect((await json(get("/v1/auth/me", sol))).workspace).toMatchObject({ id: id.kai, role: "assistant" });
      expect((await call("POST", "/v1/clients", sol, { name: "ZZ by an assistant" })).status).toBe(403);
    });
  });

  describe("team history (4b)", () => {
    const adminCall = async (method: string, path: string, body?: unknown) => call(method, path, await tokenFor("admin"), body);
    const events = async (workspaceId: string) =>
      db.select().from(teamMemberEvents).where(eq(teamMemberEvents.workspaceTrainerId, workspaceId)).orderBy(teamMemberEvents.createdAt);
    beforeEach(async () => {
      await db.delete(teamMemberEvents).where(inArray(teamMemberEvents.workspaceTrainerId, [id.kai, id.bo, id.sol]));
    });

    test("each change writes exactly one event, with the admin as its actor", async () => {
      let seen = 0;
      /** Run one change; exactly one new event, matching `want`. */
      const step = async (res: Promise<Response>, ok: number, want: Record<string, unknown>) => {
        const r = await res;
        expect(r.status).toBe(ok);
        const rows = await events(id.sol);
        expect(rows.length).toBe(seen + 1);
        seen = rows.length;
        expect(rows.at(-1)).toMatchObject({ actorTrainerId: id.admin, ...want });
        return r;
      };
      const members = `/v1/admin/trainers/${id.sol}/team/members`;
      await step(adminCall("PUT", `/v1/admin/trainers/${id.sol}/team`, { name: "Sol's Box" }), 200, { action: "team_created", fromValue: null, toValue: "Sol's Box" });
      await step(adminCall("PUT", `/v1/admin/trainers/${id.sol}/team`, { name: "Sol's Barn" }), 200, { action: "team_renamed", fromValue: "Sol's Box", toValue: "Sol's Barn" });
      await step(adminCall("POST", members, { trainerId: id.mia, role: "coach" }), 201, {
        action: "member_added",
        memberTrainerId: id.mia,
        memberEmail: EMAIL("mia"),
        memberName: "Mia Wong",
        toValue: "coach",
      });
      await step(adminCall("PATCH", `${members}/${id.mia}`, { role: "assistant" }), 200, { action: "role_changed", memberTrainerId: id.mia, fromValue: "coach", toValue: "assistant" });
      const added = await step(adminCall("POST", members, { email: EMAIL("new"), name: "New Person", role: "assistant" }), 201, {
        action: "member_added",
        memberEmail: EMAIL("new"),
        toValue: "assistant",
      });
      const fresh = ((await added.json()) as { trainers: { id: string; email: string }[] }).trainers.find((t) => t.email === EMAIL("new"))!;
      await step(adminCall("PATCH", `/v1/admin/trainers/${fresh.id}`, { memberOnly: true }), 200, { action: "member_only_set", memberTrainerId: fresh.id });
      await step(adminCall("PATCH", `/v1/admin/trainers/${fresh.id}`, { memberOnly: false }), 200, { action: "member_only_cleared", memberTrainerId: fresh.id });
      await step(adminCall("DELETE", `${members}/${id.mia}`), 200, { action: "member_removed", memberTrainerId: id.mia, fromValue: "assistant" });
      // deleting an unused invite takes them out of the team too: the row keeps their name
      await step(adminCall("DELETE", `/v1/admin/trainers/${fresh.id}`), 204, {
        action: "member_removed",
        memberTrainerId: null,
        memberEmail: EMAIL("new"),
        memberName: "New Person",
        fromValue: "assistant",
      });
      await step(adminCall("PUT", `/v1/admin/trainers/${id.sol}/team`, { name: null }), 200, { action: "team_closed", fromValue: "Sol's Barn", toValue: null });
    });

    test("adding a new team-only person records both changes", async () => {
      const res = await adminCall("POST", `/v1/admin/trainers/${id.kai}/team/members`, { email: EMAIL("new"), name: "New Person", role: "coach", memberOnly: true });
      expect(res.status).toBe(201);
      expect((await events(id.kai)).map((e) => e.action)).toEqual(["member_added", "member_only_set"]);
    });

    test("turning a team owner's access off and on pauses and resumes the team in its history", async () => {
      try {
        expect((await adminCall("PATCH", `/v1/admin/trainers/${id.kai}`, { disabled: true })).status).toBe(200);
        expect((await adminCall("PATCH", `/v1/admin/trainers/${id.kai}`, { disabled: true })).status).toBe(200); // already off
        expect((await adminCall("PATCH", `/v1/admin/trainers/${id.mia}`, { disabled: true })).status).toBe(200); // a member, not the owner
        expect((await adminCall("PATCH", `/v1/admin/trainers/${id.kai}`, { disabled: false })).status).toBe(200);
        expect((await events(id.kai)).map((e) => [e.action, e.toValue, e.actorTrainerId])).toEqual([
          ["team_paused", "Kai's Studio", id.admin],
          ["team_resumed", "Kai's Studio", id.admin],
        ]);
      } finally {
        await db.update(trainers).set({ disabledAt: null }).where(inArray(trainers.id, [id.kai, id.mia]));
      }
    });

    test("an unused invite that owns a team can't be deleted: its members and history would go unrecorded", async () => {
      const made = await adminCall("POST", "/v1/admin/trainers", { name: "Owner Invite", email: EMAIL("owner-invite") });
      expect(made.status).toBeLessThan(300);
      const [invite] = await db.select().from(trainers).where(eq(trainers.email, EMAIL("owner-invite")));
      try {
        await adminCall("PUT", `/v1/admin/trainers/${invite.id}/team`, { name: "Invite's Team" });
        const empty = await adminCall("DELETE", `/v1/admin/trainers/${invite.id}`);
        expect(empty.status).toBe(409);
        expect(await empty.json()).toEqual({ error: "dissolve the team first" });
        await adminCall("POST", `/v1/admin/trainers/${invite.id}/team/members`, { trainerId: id.bo, role: "coach" });
        const full = await adminCall("DELETE", `/v1/admin/trainers/${invite.id}`);
        expect(full.status).toBe(409);
        expect(await full.json()).toEqual({ error: "remove the team's members or invites first" });
        expect((await events(invite.id)).map((e) => e.action)).toEqual(["team_created", "member_added"]);
        expect((await db.select().from(trainers).where(eq(trainers.id, invite.id))).length).toBe(1);
      } finally {
        await db.delete(trainers).where(eq(trainers.id, invite.id));
      }
    });

    test("a refused or failed change writes none", async () => {
      const before = await events(id.kai);
      const kaiMembers = `/v1/admin/trainers/${id.kai}/team/members`;
      expect((await adminCall("POST", kaiMembers, { trainerId: id.kai, role: "coach" })).status).toBe(409); // the owner
      expect((await adminCall("POST", kaiMembers, { trainerId: id.mia, role: "coach" })).status).toBe(409); // already in
      expect((await adminCall("POST", kaiMembers, { trainerId: id.sol, role: "owner" })).status).toBe(422); // unknown role
      expect((await adminCall("PATCH", `${kaiMembers}/${id.sol}`, { role: "coach" })).status).toBe(404); // not a member
      expect((await adminCall("PATCH", `${kaiMembers}/${id.mia}`, { role: "coach" })).status).toBe(200); // no change
      expect((await adminCall("PUT", `/v1/admin/trainers/${id.kai}/team`, { name: null })).status).toBe(409); // has members
      expect((await adminCall("PUT", `/v1/admin/trainers/${id.kai}/team`, { name: "Kai's Studio" })).status).toBe(200); // same name
      expect((await adminCall("DELETE", `${kaiMembers}/${id.sol}`)).status).toBe(404);
      expect((await adminCall("PATCH", `/v1/admin/trainers/${id.lee}`, { memberOnly: true })).status).toBe(200); // already team-only
      // support may read the trainer list but not change a team
      await db.update(trainers).set({ platformRole: "support" }).where(eq(trainers.id, id.bo));
      try {
        expect((await call("POST", kaiMembers, await tokenFor("bo"), { trainerId: id.sol, role: "coach" })).status).toBe(403);
      } finally {
        await db.update(trainers).set({ platformRole: null }).where(eq(trainers.id, id.bo));
      }
      // one transaction: when the event can't be written, the change itself rolls back
      const failing = spyOn(teamEvents, "recordTeamEvents").mockImplementationOnce(async () => {
        throw new Error("event write failed");
      });
      const quiet = spyOn(console, "error").mockImplementation(() => {});
      try {
        expect((await adminCall("DELETE", `${kaiMembers}/${id.mia}`)).status).toBe(500);
        expect(failing).toHaveBeenCalledTimes(1);
      } finally {
        failing.mockRestore();
        quiet.mockRestore();
      }
      expect(await events(id.kai)).toEqual(before);
      expect((await db.select().from(teamMembers).where(eq(teamMembers.memberTrainerId, id.mia))).length).toBe(2);
    });

    test("the admin reads a team's history newest first; support is refused it", async () => {
      await adminCall("POST", `/v1/admin/trainers/${id.kai}/team/members`, { trainerId: id.sol, role: "coach" });
      await adminCall("PATCH", `/v1/admin/trainers/${id.kai}/team/members/${id.sol}`, { role: "assistant" });
      const read = await adminCall("GET", `/v1/admin/trainers/${id.kai}/team/history`);
      expect(read.status).toBe(200);
      const body = (await read.json()) as { events: Record<string, unknown>[] };
      expect(body.events).toMatchObject([
        { action: "role_changed", memberId: id.sol, memberName: "Sol Ray", from: "coach", to: "assistant", actorName: "The Boss" },
        { action: "member_added", memberId: id.sol, to: "coach", actorName: "The Boss" },
      ]);
      await db.update(trainers).set({ platformRole: "support" }).where(eq(trainers.id, id.bo));
      try {
        expect((await call("GET", `/v1/admin/trainers/${id.kai}/team/history`, await tokenFor("bo"))).status).toBe(403);
      } finally {
        await db.update(trainers).set({ platformRole: null }).where(eq(trainers.id, id.bo));
      }
      // a coach of the team gets nothing either (no platform role)
      expect((await call("GET", `/v1/admin/trainers/${id.kai}/team/history`, await tokenFor("mia"))).status).toBe(403);
      await setFlag("teams", false, null);
      expect((await adminCall("GET", `/v1/admin/trainers/${id.kai}/team/history`)).status).toBe(404);
    });
  });

  describe("/auth/me and switching", () => {
    const me = async (token: string) => json(get("/v1/auth/me", token));
    const switchTo = (token: string, workspaceId: string | null) => call("POST", "/v1/auth/workspace", token, { workspaceId });

    test("a solo trainer: one workspace, their own, as owner with every team capability", async () => {
      const body = await me(await tokenFor("sol"));
      expect(body.trainer.id).toBe(id.sol);
      expect(body.workspace).toEqual({ id: id.sol, name: "Sol Ray", own: true, role: "owner", capabilities: [...TEAM_CAPABILITIES] });
      expect(body.workspaces).toEqual([{ id: id.sol, name: "Sol Ray", own: true, role: "owner" }]);
      expect(body.memberOnly).toBe(false);
      expect(body.workspaceEnded).toBeNull();
      expect(body.flags.teams).toBe(true);
      expect(body.capabilities).toEqual([]);
    });

    test("a member sees their own account first, then their teams; trainer stays the person", async () => {
      const token = await tokenFor("mia");
      await setWorkspace(token, id.kai);
      const body = await me(token);
      expect(body.trainer.id).toBe(id.mia);
      expect(body.workspace).toMatchObject({ id: id.kai, name: "Kai's Studio", own: false, role: "coach" });
      expect(body.workspace.capabilities).not.toContain("workspace.manage");
      expect(body.workspaces.map((w: { id: string }) => w.id)).toEqual([id.mia, id.kai, id.bo]);
    });

    test("a member in a team gets the owner account's features, not their own", async () => {
      await db.insert(trainerFeatures).values([
        { trainerId: id.mia, feature: "imports", value: "off" },
        { trainerId: id.mia, feature: "client_portal", value: "off" },
      ]);
      try {
        const token = await tokenFor("mia");
        expect((await me(token)).features).toMatchObject({ imports: false, clientPortal: false });
        await setWorkspace(token, id.kai);
        expect((await me(token)).features).toMatchObject({ imports: true, clientPortal: true });
        // a route behind a feature follows the account too
        expect((await get(`/v1/clients/${client.kai}/portal`, token)).status).toBe(200);
        await db.insert(trainerFeatures).values({ trainerId: id.kai, feature: "client_portal", value: "off" });
        expect((await me(token)).features.clientPortal).toBe(false);
        expect((await get(`/v1/clients/${client.kai}/portal`, token)).status).toBe(404);
      } finally {
        await db.delete(trainerFeatures).where(inArray(trainerFeatures.trainerId, [id.mia, id.kai]));
      }
    });

    test("a member-only person lands in their team at sign-in", async () => {
      const token = await tokenFor("lee");
      expect((await sessionRow(token)).workspaceTrainerId).toBe(id.kai);
      const body = await me(token);
      expect(body.memberOnly).toBe(true);
      expect(body.workspace).toMatchObject({ id: id.kai, own: false, role: "coach" });
      expect(body.workspaces).toEqual([{ id: id.kai, name: "Kai's Studio", own: false, role: "coach" }]);
      expect(await clientIds(token)).toContain(client.kai);
    });

    test("a member-only person is locked out, not given an account, when the team is gone or the flag is off", async () => {
      const token = await tokenFor("lee");
      await db.delete(teamMembers).where(eq(teamMembers.memberTrainerId, id.lee));
      let body = await me(token);
      expect(body.workspace).toBeNull();
      expect(body.workspaceEnded).toBe("removed");
      expect(body.workspaces).toEqual([]);
      expect((await get("/v1/clients", token)).status).toBe(403);
      expect((await get("/v1/account/units", token)).status).toBe(403);

      await db.insert(teamMembers).values({ workspaceTrainerId: id.kai, memberTrainerId: id.lee, role: "coach" });
      await setFlag("teams", false, null);
      body = await me(token);
      expect(body.workspace).toBeNull();
      expect(body.workspaceEnded).toBe("flag_off");
      expect((await get("/v1/clients", token)).status).toBe(403);
      // signing in again with the flag off still lands nowhere
      const fresh = await tokenFor("lee");
      expect((await sessionRow(fresh)).workspaceTrainerId).toBeNull();
      expect((await get("/v1/clients", fresh)).status).toBe(403);
    });

    test("switch: to a team, back to your own, and the row remembers it", async () => {
      const token = await tokenFor("mia");
      const res = await switchTo(token, id.bo);
      expect(res.status).toBe(200);
      expect((await json(res)).workspace).toMatchObject({ id: id.bo, name: "Bo's Gym", own: false, role: "coach" });
      expect((await sessionRow(token)).workspaceTrainerId).toBe(id.bo);
      expect(await clientIds(token)).toContain(client.bo);

      const back = await switchTo(token, null);
      expect((await json(back)).workspace).toMatchObject({ id: id.mia, own: true, role: "owner" });
      expect((await sessionRow(token)).workspaceTrainerId).toBeNull();
      expect(await clientIds(token)).toContain(client.mia);
    });

    test("switch: 404 for a team you're not in, 409 during a view, 409 to your own account when member-only", async () => {
      const sol = await tokenFor("sol");
      const notIn = await switchTo(sol, id.kai);
      expect(notIn.status).toBe(404);
      expect(await json(notIn)).toEqual({ error: "team not found" });
      expect((await switchTo(sol, crypto.randomUUID())).status).toBe(404);
      expect((await sessionRow(sol)).workspaceTrainerId).toBeNull();

      // a team whose owner is disabled is no team to switch to
      const mia = await tokenFor("mia");
      await db.update(trainers).set({ disabledAt: new Date() }).where(eq(trainers.id, id.bo));
      expect((await switchTo(mia, id.bo)).status).toBe(404);
      expect((await sessionRow(mia)).workspaceTrainerId).toBeNull();

      // leak 9: a member-only person can't reach an account of their own
      const lee = await tokenFor("lee");
      expect((await switchTo(lee, null)).status).toBe(409);
      expect((await switchTo(lee, id.lee)).status).toBe(409);
      expect((await sessionRow(lee)).workspaceTrainerId).toBe(id.kai);

      await setFlag("impersonation", true, null);
      const admin = await tokenFor("admin");
      expect((await call("POST", "/v1/admin/impersonate", admin, { trainerId: id.sol })).status).toBe(200);
      expect((await switchTo(admin, null)).status).toBe(409);
      await call("POST", "/v1/auth/impersonate/stop", admin);
      await setFlag("impersonation", false, null);
    });

    test("a dead stored workspace, once cleared, stays cleared: re-adding the member doesn't move the old session", async () => {
      const token = await tokenFor("mia");
      await setWorkspace(token, id.kai);
      await db.delete(teamMembers).where(and(eq(teamMembers.workspaceTrainerId, id.kai), eq(teamMembers.memberTrainerId, id.mia)));
      const me = await json(get("/v1/auth/me", token));
      expect(me.workspace).toMatchObject({ id: id.mia, own: true });
      expect(me.workspaceEnded).toBe("removed");
      // what the web does on seeing workspaceEnded: switch to where it is now
      expect((await switchTo(token, null)).status).toBe(200);
      expect((await sessionRow(token)).workspaceTrainerId).toBeNull();
      expect((await json(get("/v1/auth/me", token))).workspaceEnded).toBeNull();
      // added back: the old session stays in Mia's own account until she switches
      await db.insert(teamMembers).values({ workspaceTrainerId: id.kai, memberTrainerId: id.mia, role: "coach" });
      expect(await clientIds(token)).not.toContain(client.kai);
      expect((await json(get("/v1/auth/me", token))).workspace).toMatchObject({ id: id.mia, own: true });
    });

    test("switch with the flag off: a team answers 404, your own account still works", async () => {
      const token = await tokenFor("mia");
      await setWorkspace(token, id.kai);
      await setFlag("teams", false, null);
      expect((await switchTo(token, id.kai)).status).toBe(404);
      expect((await switchTo(token, null)).status).toBe(200);
      expect((await sessionRow(token)).workspaceTrainerId).toBeNull();
    });
  });

  describe("the admin's team routes", () => {
    type Row = { id: string; email: string; teamName: string | null; memberOnly: boolean; teams: { workspaceId: string; role: string; invited: boolean }[] };
    const rowOf = (body: { trainers: Row[] }, who: string) => body.trainers.find((t) => t.id === who)!;
    const adminCall = async (method: string, path: string, body?: unknown) => call(method, path, await tokenFor("admin"), body);

    test("the admin makes a team, adds a member by id and by email, changes a role, removes them", async () => {
      const made = await adminCall("PUT", `/v1/admin/trainers/${id.sol}/team`, { name: "  Sol's Box " });
      expect(made.status).toBe(200);
      expect(rowOf(await json(made), id.sol).teamName).toBe("Sol's Box");

      const byId = await adminCall("POST", `/v1/admin/trainers/${id.sol}/team/members`, { trainerId: id.mia, role: "coach" });
      expect(byId.status).toBe(201);
      expect(rowOf(await json(byId), id.mia).teams).toContainEqual({ workspaceId: id.sol, role: "coach", invited: false });
      const [row] = await db
        .select()
        .from(teamMembers)
        .where(and(eq(teamMembers.workspaceTrainerId, id.sol), eq(teamMembers.memberTrainerId, id.mia)));
      expect(row.addedBy).toBe(id.admin);

      const byEmail = await adminCall("POST", `/v1/admin/trainers/${id.sol}/team/members`, {
        email: EMAIL("new"),
        name: "New Person",
        role: "coach",
        memberOnly: true,
      });
      expect(byEmail.status).toBe(201);
      const fresh = (await json(byEmail)).trainers.find((t: Row) => t.email === EMAIL("new")) as Row;
      expect(fresh).toMatchObject({ memberOnly: true, teams: [{ workspaceId: id.sol, role: "coach" }] });

      expect((await adminCall("PATCH", `/v1/admin/trainers/${id.sol}/team/members/${id.mia}`, { role: "coach" })).status).toBe(200);
      const demoted = await adminCall("PATCH", `/v1/admin/trainers/${id.sol}/team/members/${id.mia}`, { role: "assistant" });
      expect(demoted.status).toBe(200);
      expect(rowOf(await json(demoted), id.mia).teams).toContainEqual({ workspaceId: id.sol, role: "assistant", invited: false });
      expect((await adminCall("PATCH", `/v1/admin/trainers/${id.sol}/team/members/${id.mia}`, { role: "owner" })).status).toBe(422);
      expect((await adminCall("PATCH", `/v1/admin/trainers/${id.sol}/team/members/${id.kai}`, { role: "coach" })).status).toBe(404);

      // a team with members can't be dissolved
      expect((await adminCall("PUT", `/v1/admin/trainers/${id.sol}/team`, { name: null })).status).toBe(409);

      const removed = await adminCall("DELETE", `/v1/admin/trainers/${id.sol}/team/members/${id.mia}`);
      expect(removed.status).toBe(200);
      expect((await json(removed)).lockedOut).toBe(false);
      const gone = await adminCall("DELETE", `/v1/admin/trainers/${id.sol}/team/members/${fresh.id}`);
      expect((await json(gone)).lockedOut).toBe(true);
      expect((await adminCall("DELETE", `/v1/admin/trainers/${id.sol}/team/members/${fresh.id}`)).status).toBe(404);

      const dissolved = await adminCall("PUT", `/v1/admin/trainers/${id.sol}/team`, { name: null });
      expect(dissolved.status).toBe(200);
      expect(rowOf(await json(dissolved), id.sol).teamName).toBeNull();
    });

    test("refusals: the owner, a repeat, no team yet, a team-only owner, an unknown role, an email that exists", async () => {
      const add = (team: string, body: unknown) => adminCall("POST", `/v1/admin/trainers/${team}/team/members`, body);
      expect((await add(id.kai, { trainerId: id.kai, role: "coach" })).status).toBe(409);
      expect((await add(id.kai, { trainerId: id.mia, role: "coach" })).status).toBe(409);
      expect((await add(id.sol, { trainerId: id.mia, role: "coach" })).status).toBe(409);
      expect((await add(id.kai, { trainerId: id.sol, role: "owner" })).status).toBe(422);
      expect((await add(id.kai, { role: "coach" })).status).toBe(422);
      expect((await add(id.kai, { email: EMAIL("sol"), name: "Sol again", role: "coach" })).status).toBe(409);
      expect((await adminCall("PUT", `/v1/admin/trainers/${id.lee}/team`, { name: "Lee's" })).status).toBe(409);
      expect(await db.select().from(teamMembers).where(eq(teamMembers.memberTrainerId, id.sol))).toEqual([]);
    });

    test("member-only is refused for a platform role, a team owner and a trainer with clients", async () => {
      await db.insert(teamMembers).values({ workspaceTrainerId: id.kai, memberTrainerId: id.sol, role: "coach" });
      await db.update(trainers).set({ platformRole: "support" }).where(eq(trainers.id, id.bo));
      try {
        const patch = (who: string) => adminCall("PATCH", `/v1/admin/trainers/${who}`, { memberOnly: true });
        // a trainer with clients of their own (Sol, in Kai's team)
        expect((await patch(id.sol)).status).toBe(409);
        // a team owner
        expect((await patch(id.kai)).status).toBe(409);
        // a platform role (Bo is support now) — also when added to a team
        expect((await patch(id.bo)).status).toBe(409);
        expect(
          (await adminCall("POST", `/v1/admin/trainers/${id.kai}/team/members`, { trainerId: id.bo, role: "coach", memberOnly: true })).status,
        ).toBe(409);
        // the env admin
        expect((await patch(id.admin)).status).toBe(409);
        // someone in no team
        const [loner] = await db.insert(trainers).values({ name: "Loner", email: EMAIL("loner") }).returning();
        expect((await patch(loner.id)).status).toBe(409);
        // and a team-only person can't be given a platform role
        expect((await adminCall("PUT", `/v1/admin/trainers/${id.lee}/role`, { role: "support" })).status).toBe(409);
        const rows = await db.select({ memberOnly: trainers.memberOnly }).from(trainers).where(inArray(trainers.id, [id.sol, id.kai, id.bo, id.admin, loner.id]));
        expect(rows.every((r) => !r.memberOnly)).toBe(true);
        // clearing it always works, even with the flag off: the way out of a lockout
        await setFlag("teams", false, null);
        const cleared = await adminCall("PATCH", `/v1/admin/trainers/${id.lee}`, { memberOnly: false });
        expect(cleared.status).toBe(200);
        expect((await json(cleared)).memberOnly).toBe(false);
      } finally {
        await db.update(trainers).set({ platformRole: null }).where(eq(trainers.id, id.bo));
      }
    });

    test("support reads teams on the trainer list and is refused the rest", async () => {
      await db.update(trainers).set({ platformRole: "support" }).where(eq(trainers.id, id.sol));
      try {
        const sol = await tokenFor("sol");
        const list = await get("/v1/admin/trainers", sol);
        expect(list.status).toBe(200);
        const body = await json(list);
        expect(rowOf(body, id.kai).teamName).toBe("Kai's Studio");
        expect(rowOf(body, id.lee)).toMatchObject({ memberOnly: true, teams: [{ workspaceId: id.kai, role: "coach" }] });
        expect(rowOf(body, id.mia).teams.map((t) => t.workspaceId)).toEqual([id.kai, id.bo]);
        expect((await call("PUT", `/v1/admin/trainers/${id.mia}/team`, sol, { name: "Nope" })).status).toBe(403);
        expect((await call("POST", `/v1/admin/trainers/${id.kai}/team/members`, sol, { trainerId: id.mia, role: "coach" })).status).toBe(403);
        expect((await call("PATCH", `/v1/admin/trainers/${id.kai}/team/members/${id.mia}`, sol, { role: "coach" })).status).toBe(403);
        expect((await call("DELETE", `/v1/admin/trainers/${id.kai}/team/members/${id.mia}`, sol)).status).toBe(403);
        expect((await call("PATCH", `/v1/admin/trainers/${id.lee}`, sol, { memberOnly: false })).status).toBe(403);
        // a team member without a platform role never gets past the admin floor
        expect((await get("/v1/admin/trainers", await tokenFor("mia"))).status).toBe(403);
      } finally {
        await db.update(trainers).set({ platformRole: null }).where(eq(trainers.id, id.sol));
      }
    });

    test("member-only needs a live team: a row in a team whose owner is disabled doesn't count", async () => {
      await db.insert(teamMembers).values({ workspaceTrainerId: id.bo, memberTrainerId: id.sol, role: "coach" });
      await db.delete(clients).where(eq(clients.trainerId, id.sol));
      await db.update(trainers).set({ disabledAt: new Date() }).where(eq(trainers.id, id.bo));
      try {
        const res = await adminCall("PATCH", `/v1/admin/trainers/${id.sol}`, { memberOnly: true });
        expect(res.status).toBe(409);
        expect((await json(res)).error).toBe("add them to a team first");
        expect((await db.select().from(trainers).where(eq(trainers.id, id.sol)))[0].memberOnly).toBe(false);
        // the owner back: the same request goes through
        await db.update(trainers).set({ disabledAt: null }).where(eq(trainers.id, id.bo));
        expect((await adminCall("PATCH", `/v1/admin/trainers/${id.sol}`, { memberOnly: true })).status).toBe(200);
      } finally {
        await db.update(trainers).set({ memberOnly: false }).where(eq(trainers.id, id.sol));
        const [again] = await db.insert(clients).values({ trainerId: id.sol, name: "ZZ Sol's client" }).returning({ id: clients.id });
        client.sol = again.id;
      }
    });

    test("platform accounts and teams don't mix: no adding yourself or a platform account, no role for a member", async () => {
      const add = (team: string, body: unknown) => adminCall("POST", `/v1/admin/trainers/${team}/team/members`, body);
      // yourself (the env admin here)
      const self = await add(id.kai, { trainerId: id.admin, role: "coach" });
      expect(self.status).toBe(409);
      expect((await json(self)).error).toBe("you can't add yourself to a team");
      // another platform account: support, and the env admin added by another admin
      await db.update(trainers).set({ platformRole: "support" }).where(eq(trainers.id, id.sol));
      await db.update(trainers).set({ platformRole: "admin" }).where(eq(trainers.id, id.bo));
      const support = await add(id.kai, { trainerId: id.sol, role: "coach" });
      expect(support.status).toBe(409);
      expect((await json(support)).error).toContain("can't join a team");
      expect((await call("POST", `/v1/admin/trainers/${id.kai}/team/members`, await tokenFor("bo"), { trainerId: id.admin, role: "coach" })).status).toBe(409);
      expect(await db.select().from(teamMembers).where(inArray(teamMembers.memberTrainerId, [id.sol, id.admin]))).toEqual([]);
      // a platform account may still own a team: the owner has no member row
      expect((await adminCall("PUT", `/v1/admin/trainers/${id.sol}/team`, { name: "Sol's Box" })).status).toBe(200);
      // the reverse door: no platform role for someone in a team
      const role = await adminCall("PUT", `/v1/admin/trainers/${id.mia}/role`, { role: "support" });
      expect(role.status).toBe(409);
      expect((await json(role)).error).toContain("remove them from the team first");
      expect((await db.select().from(trainers).where(eq(trainers.id, id.mia)))[0].platformRole).toBeNull();
      // clearing a role is never refused
      expect((await adminCall("PUT", `/v1/admin/trainers/${id.sol}/role`, { role: null })).status).toBe(200);
    });

    test("every team route answers 404 with the flag off", async () => {
      await setFlag("teams", false, null);
      expect((await adminCall("PUT", `/v1/admin/trainers/${id.sol}/team`, { name: "Off" })).status).toBe(404);
      expect((await adminCall("POST", `/v1/admin/trainers/${id.kai}/team/members`, { trainerId: id.sol, role: "coach" })).status).toBe(404);
      expect((await adminCall("PATCH", `/v1/admin/trainers/${id.kai}/team/members/${id.mia}`, { role: "coach" })).status).toBe(404);
      expect((await adminCall("DELETE", `/v1/admin/trainers/${id.kai}/team/members/${id.mia}`)).status).toBe(404);
      expect((await db.select().from(trainers).where(eq(trainers.id, id.sol)))[0].teamName).toBeNull();
      expect(await db.select().from(teamMembers).where(eq(teamMembers.memberTrainerId, id.mia))).toHaveLength(2);
    });
  });

  test("a platform route may not require a team capability: the API refuses to start", () => {
    const plugin = () => new Elysia({ prefix: "/v1/admin" }).use(trainerContext).get("/declared", () => "ok", { requires: "trainers.read" });
    expect(() => assertDeclared(plugin())).not.toThrow();
    // every team owner holds workspace.manage: on an admin route it would open the console to them
    expect(() => assertDeclared(plugin().get("/team-cap", () => "owners too", { requires: "workspace.manage" }))).toThrow(
      "platform routes may only require a platform capability: GET /v1/admin/team-cap",
    );
  });

  describe("the owner's team (4c)", () => {
    const kaiCall = async (method: string, path: string, body?: unknown) => call(method, path, await tokenFor("kai"), body);
    type Member = { id: string; name: string | null; email: string; role: string; status: string; memberOnly: boolean; since: string };
    type View = { team: { id: string; name: string }; members: Member[]; events: { action: string; memberName: string | null; memberEmail: string | null; actorName: string | null; from: string | null; to: string | null }[] };
    const memberOf = (view: View, email: string) => view.members.find((m) => m.email === email)!;
    const lastEvent = async (workspaceId: string) =>
      (
        await db
          .select({ action: teamMemberEvents.action, actor: teamMemberEvents.actorTrainerId, memberName: teamMemberEvents.memberName, memberEmail: teamMemberEvents.memberEmail, from: teamMemberEvents.fromValue, to: teamMemberEvents.toValue })
          .from(teamMemberEvents)
          .where(eq(teamMemberEvents.workspaceTrainerId, workspaceId))
          .orderBy(desc(teamMemberEvents.createdAt))
          .limit(1)
      )[0];
    const eventCount = async (workspaceId: string) =>
      Number((await db.select({ n: count() }).from(teamMemberEvents).where(eq(teamMemberEvents.workspaceTrainerId, workspaceId)))[0].n);
    const SAMPLE = "teams-ana@example.com";
    /** A regular trainer the admin added who hasn't signed in yet. */
    const ZED = "teams-zed@example.com";
    const cfg: AuthConfig = { clientId: "cid", clientSecret: "secret", redirectUri: env.GOOGLE_REDIRECT_URI, adminEmail: ADMIN };
    const signIn = (email: string, name: string) =>
      claimTrainer(cfg, { sub: `sub-${email}`, email, emailVerified: true, name, picture: null });
    const waitingFor = async (personId: string) =>
      (await db.select({ ws: teamMembers.workspaceTrainerId, invitedAt: teamMembers.invitedAt }).from(teamMembers).where(eq(teamMembers.memberTrainerId, personId)))
        .map((r) => `${r.ws === id.kai ? "kai" : r.ws === id.bo ? "bo" : r.ws}:${r.invitedAt ? "waiting" : "member"}`)
        .sort();
    beforeEach(async () => {
      await db.delete(trainers).where(inArray(trainers.email, [SAMPLE, ZED]));
      await db.delete(teamMemberEvents).where(inArray(teamMemberEvents.workspaceTrainerId, [id.kai, id.bo]));
    });

    test("the owner reads the team in one call: name, members and history", async () => {
      const res = await kaiCall("GET", "/v1/team");
      expect(res.status).toBe(200);
      const view = (await res.json()) as View;
      expect(view.team).toEqual({ id: id.kai, name: "Kai's Studio" });
      expect(view.members.map((m) => m.email).sort()).toEqual([EMAIL("lee"), EMAIL("mia")]);
      expect(memberOf(view, EMAIL("mia"))).toMatchObject({ id: id.mia, name: "Mia Wong", role: "coach", status: "active", memberOnly: false });
      expect(memberOf(view, EMAIL("lee"))).toMatchObject({ id: id.lee, name: "Lee Ong", status: "active", memberOnly: true });
      expect(view.events).toEqual([]);
    });

    test("a coach or an assistant is refused every team route; teams off or a solo account is not found", async () => {
      const mia = await tokenFor("mia");
      await setWorkspace(mia, id.kai);
      const routes: [string, string, unknown?][] = [
        ["GET", "/v1/team"],
        ["PUT", "/v1/team", { name: "Mia's now" }],
        ["POST", "/v1/team/members", { email: SAMPLE, role: "coach" }],
        ["PATCH", `/v1/team/members/${id.lee}`, { role: "assistant" }],
        ["DELETE", `/v1/team/members/${id.lee}`],
      ];
      for (const role of ["coach", "assistant"] as const) {
        await db.update(teamMembers).set({ role }).where(and(eq(teamMembers.workspaceTrainerId, id.kai), eq(teamMembers.memberTrainerId, id.mia)));
        for (const [method, path, body] of routes) {
          const res = await call(method, path, mia, body);
          expect(`${role} ${method} ${path} ${res.status}`).toBe(`${role} ${method} ${path} 403`);
          expect(await res.json()).toEqual({ error: "your role can't do that" });
        }
      }
      // a solo trainer owns their account but it isn't a team: making one stays with the admin
      const sol = await tokenFor("sol");
      for (const [method, path, body] of routes) expect((await call(method, path, sol, body)).status).toBe(404);
      // teams off: nothing here for anyone, owners included
      await setFlag("teams", false, null);
      for (const token of [sol, await tokenFor("kai")]) {
        for (const [method, path, body] of routes) expect((await call(method, path, token, body)).status).toBe(404);
      }
      expect(await eventCount(id.kai)).toBe(0);
      expect((await db.select().from(teamMembers).where(eq(teamMembers.workspaceTrainerId, id.kai))).length).toBe(2);
      expect((await db.select({ name: trainers.teamName }).from(trainers).where(eq(trainers.id, id.kai)))[0].name).toBe("Kai's Studio");
    });

    test("an unknown email and an existing trainer's look the same to the owner until they answer", async () => {
      const invite = (email: string) => kaiCall("POST", "/v1/team/members", { email, role: "coach" });
      const fresh = await invite(SAMPLE.toUpperCase());
      const known = await invite(EMAIL("sol"));
      expect([fresh.status, known.status]).toEqual([201, 201]);
      const view = (await known.json()) as View;
      const shape = (m: Member) => ({ ...m, id: "x", email: "x", since: "x" });
      const a = memberOf(view, SAMPLE);
      const b = memberOf(view, EMAIL("sol"));
      expect(shape(a)).toEqual(shape(b));
      expect(a).toMatchObject({ name: null, role: "coach", status: "invited", memberOnly: false });
      // the history names each by the email typed, nothing more
      const lines = view.events.filter((e) => e.action === "member_invited");
      const line = (e: (typeof lines)[number]) => ({ ...e, id: "x", memberId: "x", memberEmail: "x", at: "x" });
      expect(lines.map(line)).toEqual([line(lines[0]), line(lines[0])]);
      expect(lines.map((e) => e.memberName)).toEqual([null, null]);

      // behind the scenes: the new email got a team-only account (it can sign in); Sol keeps his own
      const [made] = await db.select().from(trainers).where(eq(trainers.email, SAMPLE));
      expect(made).toMatchObject({ memberOnly: true, googleSub: null, teamName: null, platformRole: null });
      expect((await db.select({ memberOnly: trainers.memberOnly }).from(trainers).where(eq(trainers.id, id.sol)))[0].memberOnly).toBe(false);
      // neither is a member yet: Sol can't work in Kai's Studio
      const sol = await tokenFor("sol");
      expect((await json(get("/v1/auth/me", sol))).workspaces.map((w: { id: string }) => w.id)).toEqual([id.sol]);
      expect((await call("POST", "/v1/auth/workspace", sol, { workspaceId: id.kai })).status).toBe(404);
      const rows = await db.select().from(teamMembers).where(and(eq(teamMembers.workspaceTrainerId, id.kai), inArray(teamMembers.memberTrainerId, [made.id, id.sol])));
      expect(rows.map((r) => ({ role: r.role, addedBy: r.addedBy, waiting: r.invitedAt !== null }))).toEqual([
        { role: "coach", addedBy: id.kai, waiting: true },
        { role: "coach", addedBy: id.kai, waiting: true },
      ]);
    });

    test("a platform account's invite looks like any other and never becomes a membership", async () => {
      await db.update(trainers).set({ platformRole: "support" }).where(eq(trainers.id, id.sol));
      for (const email of [ADMIN, EMAIL("sol")]) {
        const res = await kaiCall("POST", "/v1/team/members", { email, role: "assistant" });
        expect(res.status).toBe(201);
        expect(memberOf((await res.json()) as View, email)).toMatchObject({ name: null, role: "assistant", status: "invited", memberOnly: false });
      }
      for (const who of ["admin", "sol"] as const) {
        const token = await tokenFor(who);
        await setWorkspace(token, id.kai);
        expect(await clientIds(token)).not.toContain(client.kai);
        expect((await call("POST", "/v1/auth/workspace", token, { workspaceId: id.kai })).status).toBe(404);
      }
    });

    test("refusals the owner can see anyway: their own email, someone already in, someone already invited", async () => {
      const invite = (email: string) => kaiCall("POST", "/v1/team/members", { email, role: "coach" });
      expect(await json(invite(EMAIL("kai")))).toEqual({ error: "that's your own email: you own this team" });
      expect((await invite(EMAIL("mia"))).status).toBe(409);
      expect((await invite(SAMPLE)).status).toBe(201);
      const again = await invite(SAMPLE);
      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ error: `${SAMPLE} is already invited` });
      expect((await kaiCall("POST", "/v1/team/members", { email: "not-an-email", role: "coach" })).status).toBe(422);
      expect((await kaiCall("POST", "/v1/team/members", { email: SAMPLE, role: "owner" })).status).toBe(422);
      // one invite, one line
      expect(await eventCount(id.kai)).toBe(1);
    });

    test("the owner renames, changes roles and removes; each change writes one line with the owner as actor", async () => {
      const renamed = await kaiCall("PUT", "/v1/team", { name: "  Kai's Gym " });
      expect(renamed.status).toBe(200);
      expect(((await renamed.json()) as View).team.name).toBe("Kai's Gym");
      expect(await lastEvent(id.kai)).toMatchObject({ action: "team_renamed", actor: id.kai, from: "Kai's Studio", to: "Kai's Gym" });
      // the same name again: no change, no line
      expect((await kaiCall("PUT", "/v1/team", { name: "Kai's Gym" })).status).toBe(200);
      expect((await kaiCall("PUT", "/v1/team", { name: "   " })).status).toBe(422);
      expect(await eventCount(id.kai)).toBe(1);

      const re = await kaiCall("PATCH", `/v1/team/members/${id.mia}`, { role: "assistant" });
      expect(re.status).toBe(200);
      expect(memberOf((await re.json()) as View, EMAIL("mia")).role).toBe("assistant");
      expect(await lastEvent(id.kai)).toMatchObject({ action: "role_changed", actor: id.kai, memberName: "Mia Wong", from: "coach", to: "assistant" });
      expect((await kaiCall("PATCH", `/v1/team/members/${id.mia}`, { role: "assistant" })).status).toBe(200);
      expect(await eventCount(id.kai)).toBe(2);
      // Mia works as an assistant from her next request
      const mia = await tokenFor("mia");
      await setWorkspace(mia, id.kai);
      expect((await json(get("/v1/auth/me", mia))).workspace).toMatchObject({ id: id.kai, role: "assistant" });

      const gone = await kaiCall("DELETE", `/v1/team/members/${id.mia}`);
      expect(gone.status).toBe(200);
      expect(((await gone.json()) as View).members.map((m) => m.email)).toEqual([EMAIL("lee")]);
      expect(await lastEvent(id.kai)).toMatchObject({ action: "member_removed", actor: id.kai, memberName: "Mia Wong", from: "assistant" });
      expect(await clientIds(mia)).not.toContain(client.kai);
      // Mia keeps her own account and her place in Bo's Gym
      expect(await db.select({ w: teamMembers.workspaceTrainerId }).from(teamMembers).where(eq(teamMembers.memberTrainerId, id.mia))).toEqual([{ w: id.bo }]);

      // a waiting invite: its role and its taking back name only the typed email
      await kaiCall("POST", "/v1/team/members", { email: EMAIL("sol"), role: "coach" });
      await kaiCall("PATCH", `/v1/team/members/${id.sol}`, { role: "assistant" });
      expect(await lastEvent(id.kai)).toMatchObject({ action: "role_changed", memberName: null, memberEmail: EMAIL("sol"), to: "assistant" });
      expect((await kaiCall("DELETE", `/v1/team/members/${id.sol}`)).status).toBe(200);
      expect(await lastEvent(id.kai)).toMatchObject({ action: "invite_cancelled", actor: id.kai, memberName: null, memberEmail: EMAIL("sol"), from: "assistant" });
    });

    test("an owner reaches only their own team: another team's member or any other id answers 404", async () => {
      await db.insert(teamMembers).values({ workspaceTrainerId: id.bo, memberTrainerId: id.sol, role: "coach" });
      for (const memberId of [id.sol, id.bo, id.kai, crypto.randomUUID()]) {
        expect((await kaiCall("PATCH", `/v1/team/members/${memberId}`, { role: "assistant" })).status).toBe(404);
        expect((await kaiCall("DELETE", `/v1/team/members/${memberId}`)).status).toBe(404);
      }
      expect((await kaiCall("DELETE", "/v1/team/members/not-a-uuid")).status).toBe(422);
      // Bo removing Mia takes her out of Bo's Gym only
      expect((await call("DELETE", `/v1/team/members/${id.mia}`, await tokenFor("bo"))).status).toBe(200);
      expect(await db.select({ w: teamMembers.workspaceTrainerId }).from(teamMembers).where(eq(teamMembers.memberTrainerId, id.mia))).toEqual([{ w: id.kai }]);
      expect(await eventCount(id.kai)).toBe(0);
      expect(await db.select().from(teamMembers).where(eq(teamMembers.memberTrainerId, id.sol))).toHaveLength(1);
    });

    test("a stale tab changes nothing: the request names another account", async () => {
      const kai = await tokenFor("kai");
      const res = await call("DELETE", `/v1/team/members/${id.mia}`, kai, undefined, { "x-pt-workspace": id.bo });
      expect(res.status).toBe(409);
      expect(await db.select().from(teamMembers).where(eq(teamMembers.workspaceTrainerId, id.kai))).toHaveLength(2);
    });

    test("the admin viewing the owner: read-only refuses, Allow edits goes through, records the admin and the write", async () => {
      await setFlag("impersonation", true, null);
      try {
        const admin = await tokenFor("admin");
        expect((await call("POST", "/v1/admin/impersonate", admin, { trainerId: id.kai })).status).toBe(200);
        expect((await call("GET", "/v1/team", admin)).status).toBe(200);
        expect((await call("PATCH", `/v1/team/members/${id.mia}`, admin, { role: "assistant" })).status).toBe(403);
        expect((await call("POST", "/v1/auth/impersonate/allow-edits", admin, { confirm: "Kai" })).status).toBe(200);
        expect((await call("PATCH", `/v1/team/members/${id.mia}`, admin, { role: "assistant" })).status).toBe(200);
        // the history says who was at the keyboard
        expect(await lastEvent(id.kai)).toMatchObject({ action: "role_changed", actor: id.admin, memberName: "Mia Wong" });
        await settleImpersonationWrites();
        const writes = await db
          .select({ method: impersonationWrites.method, route: impersonationWrites.route, status: impersonationWrites.status })
          .from(impersonationWrites)
          .innerJoin(impersonations, eq(impersonations.id, impersonationWrites.impersonationId))
          .where(eq(impersonations.trainerId, id.kai));
        expect(writes).toContainEqual({ method: "PATCH", route: "/v1/team/members/:memberId", status: 200 });
        await call("POST", "/v1/auth/impersonate/stop", admin);
      } finally {
        await setFlag("impersonation", false, null);
      }
    });

    test("a member leaves the team they work in: any role, one line, every session of theirs moves out", async () => {
      await db.update(teamMembers).set({ role: "assistant" }).where(and(eq(teamMembers.workspaceTrainerId, id.kai), eq(teamMembers.memberTrainerId, id.mia)));
      const mia = await tokenFor("mia");
      const other = await tokenFor("mia");
      const inBo = await tokenFor("mia");
      await setWorkspace(mia, id.kai);
      await setWorkspace(other, id.kai);
      await setWorkspace(inBo, id.bo);
      const res = await call("DELETE", "/v1/team/membership", mia);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ lockedOut: false });
      expect(await lastEvent(id.kai)).toMatchObject({ action: "member_left", actor: id.mia, memberName: "Mia Wong", from: "assistant" });
      expect(await db.select({ w: teamMembers.workspaceTrainerId }).from(teamMembers).where(eq(teamMembers.memberTrainerId, id.mia))).toEqual([{ w: id.bo }]);
      // both sessions in Kai's Studio are back in her own account, with nothing to explain; Bo's stays
      expect((await sessionRow(mia)).workspaceTrainerId).toBeNull();
      expect((await sessionRow(other)).workspaceTrainerId).toBeNull();
      expect((await sessionRow(inBo)).workspaceTrainerId).toBe(id.bo);
      const me = await json(get("/v1/auth/me", other));
      expect(me.workspace).toMatchObject({ id: id.mia, own: true });
      expect(me.workspaceEnded).toBeNull();
      expect(await clientIds(mia)).not.toContain(client.kai);
      // nothing left to leave there
      expect((await call("DELETE", "/v1/team/membership", mia)).status).toBe(409);
    });

    test("a team-only person who leaves their only team is locked out, and is told so", async () => {
      const lee = await tokenFor("lee");
      expect((await sessionRow(lee)).workspaceTrainerId).toBe(id.kai);
      const res = await call("DELETE", "/v1/team/membership", lee);
      expect(await res.json()).toEqual({ lockedOut: true });
      const after = await get("/v1/clients", lee);
      expect(after.status).toBe(403);
      expect(await after.json()).toEqual({ error: "no team access" });
      expect((await json(get("/v1/auth/me", lee))).workspace).toBeNull();
      // in another team too: they land there instead
      await db.insert(teamMembers).values([
        { workspaceTrainerId: id.kai, memberTrainerId: id.lee, role: "coach", createdAt: new Date("2026-11-01T00:00:00Z") },
        { workspaceTrainerId: id.bo, memberTrainerId: id.lee, role: "coach", createdAt: new Date("2026-11-02T00:00:00Z") },
      ]);
      const again = await tokenFor("lee");
      expect(await json(call("DELETE", "/v1/team/membership", again))).toEqual({ lockedOut: false });
      expect((await json(get("/v1/auth/me", again))).workspace).toMatchObject({ id: id.bo });
    });

    test("leave: your own account 409, an owner in their team 409, a view 409, teams off 404", async () => {
      const sol = await tokenFor("sol");
      expect((await call("DELETE", "/v1/team/membership", sol)).status).toBe(409);
      expect((await call("DELETE", "/v1/team/membership", await tokenFor("kai"))).status).toBe(409);
      await setFlag("impersonation", true, null);
      try {
        const admin = await tokenFor("admin");
        expect((await call("POST", "/v1/admin/impersonate", admin, { trainerId: id.mia })).status).toBe(200);
        expect((await call("POST", "/v1/auth/impersonate/allow-edits", admin, { confirm: "Mia" })).status).toBe(200);
        expect((await call("DELETE", "/v1/team/membership", admin)).status).toBe(409);
        await call("POST", "/v1/auth/impersonate/stop", admin);
      } finally {
        await setFlag("impersonation", false, null);
      }
      const mia = await tokenFor("mia");
      await setWorkspace(mia, id.kai);
      await setFlag("teams", false, null);
      expect((await call("DELETE", "/v1/team/membership", mia)).status).toBe(404);
      expect(await db.select().from(teamMembers).where(eq(teamMembers.memberTrainerId, id.mia))).toHaveLength(2);
      expect(await eventCount(id.kai)).toBe(0);
    });

    test("an existing trainer sees the invite and accepts it: a member, working in the team, one line by them", async () => {
      await kaiCall("POST", "/v1/team/members", { email: EMAIL("sol"), role: "coach" });
      const sol = await tokenFor("sol");
      const me = await json(get("/v1/auth/me", sol));
      expect(me.invites).toEqual([{ workspaceId: id.kai, name: "Kai's Studio", role: "coach", at: expect.any(String) }]);
      expect(me.inTeam).toBe(false);
      const res = await call("POST", `/v1/auth/invites/${id.kai}`, sol);
      expect(res.status).toBe(200);
      expect((await json(res)).workspace).toMatchObject({ id: id.kai, name: "Kai's Studio", own: false, role: "coach" });
      expect((await sessionRow(sol)).workspaceTrainerId).toBe(id.kai);
      expect(await clientIds(sol)).toContain(client.kai);
      const after = await json(get("/v1/auth/me", sol));
      expect(after.invites).toEqual([]);
      expect(after.inTeam).toBe(true);
      expect(await lastEvent(id.kai)).toMatchObject({ action: "invite_accepted", actor: id.sol, memberName: "Sol Ray", to: "coach" });
      // now the owner sees who it is
      expect(memberOf(await json(kaiCall("GET", "/v1/team")), EMAIL("sol"))).toMatchObject({ name: "Sol Ray", status: "active", memberOnly: false });
      // answered: nothing left to accept
      expect((await call("POST", `/v1/auth/invites/${id.kai}`, sol)).status).toBe(404);
    });

    test("declining takes the invite away, with one line", async () => {
      await kaiCall("POST", "/v1/team/members", { email: EMAIL("sol"), role: "assistant" });
      const sol = await tokenFor("sol");
      const res = await call("DELETE", `/v1/auth/invites/${id.kai}`, sol);
      expect(res.status).toBe(200);
      expect((await json(get("/v1/auth/me", sol))).invites).toEqual([]);
      expect(await db.select().from(teamMembers).where(eq(teamMembers.memberTrainerId, id.sol))).toEqual([]);
      expect(await lastEvent(id.kai)).toMatchObject({ action: "invite_declined", actor: id.sol, memberName: null, memberEmail: EMAIL("sol"), from: "assistant" });
      expect((await call("DELETE", `/v1/auth/invites/${id.kai}`, sol)).status).toBe(404);
    });

    test("an invite answers 404 unless it waits for you in a live team; 409 during a view", async () => {
      await kaiCall("POST", "/v1/team/members", { email: EMAIL("sol"), role: "coach" });
      const sol = await tokenFor("sol");
      const mia = await tokenFor("mia");
      // someone else's invite, no invite at all, a team you're already in
      expect((await call("POST", `/v1/auth/invites/${id.kai}`, mia)).status).toBe(404);
      expect((await call("POST", `/v1/auth/invites/${id.bo}`, sol)).status).toBe(404);
      expect((await call("POST", `/v1/auth/invites/${crypto.randomUUID()}`, sol)).status).toBe(404);
      // the owner's access off: the invite waits, unanswerable and unlisted
      await db.update(trainers).set({ disabledAt: new Date("2026-12-01T00:00:00Z") }).where(eq(trainers.id, id.kai));
      expect((await json(get("/v1/auth/me", sol))).invites).toEqual([]);
      expect((await call("POST", `/v1/auth/invites/${id.kai}`, sol)).status).toBe(404);
      await db.update(trainers).set({ disabledAt: null }).where(eq(trainers.id, id.kai));
      // teams off
      await setFlag("teams", false, null);
      expect((await call("POST", `/v1/auth/invites/${id.kai}`, sol)).status).toBe(404);
      expect((await call("DELETE", `/v1/auth/invites/${id.kai}`, sol)).status).toBe(404);
      await setFlag("teams", true, null);
      // a platform account never joins
      await db.update(trainers).set({ platformRole: "support" }).where(eq(trainers.id, id.sol));
      expect((await json(get("/v1/auth/me", sol))).invites).toEqual([]);
      expect((await call("POST", `/v1/auth/invites/${id.kai}`, sol)).status).toBe(404);
      await db.update(trainers).set({ platformRole: null }).where(eq(trainers.id, id.sol));
      // during a view
      await setFlag("impersonation", true, null);
      try {
        await kaiCall("POST", "/v1/team/members", { email: ADMIN, role: "coach" });
        const admin = await tokenFor("admin");
        expect((await call("POST", "/v1/admin/impersonate", admin, { trainerId: id.sol })).status).toBe(200);
        expect((await call("POST", `/v1/auth/invites/${id.kai}`, admin)).status).toBe(409);
        await call("POST", "/v1/auth/impersonate/stop", admin);
      } finally {
        await setFlag("impersonation", false, null);
      }
      const waiting = await db.select({ invitedAt: teamMembers.invitedAt }).from(teamMembers).where(eq(teamMembers.memberTrainerId, id.sol));
      expect(waiting.map((w) => w.invitedAt !== null)).toEqual([true]);
    });

    test("a new email's first sign-in accepts its invite: the team-only person lands in the team", async () => {
      await kaiCall("POST", "/v1/team/members", { email: SAMPLE, role: "assistant" });
      await kaiCall("POST", "/v1/team/members", { email: EMAIL("sol"), role: "coach" });
      const claim = await claimTrainer(cfg, { sub: "sub-teams-ana", email: SAMPLE, emailVerified: true, name: "Ana Lim", picture: null });
      if (!("trainerId" in claim)) throw new Error("claim");
      const token = (await createSession(claim.trainerId)).token;
      expect((await sessionRow(token)).workspaceTrainerId).toBe(id.kai);
      expect((await json(get("/v1/auth/me", token))).workspace).toMatchObject({ id: id.kai, role: "assistant" });
      expect(await lastEvent(id.kai)).toMatchObject({ action: "invite_accepted", actor: claim.trainerId, memberName: "Ana Lim", to: "assistant" });
      // an account that has signed in before answers in the app: Sol signing in again changes nothing
      await claimTrainer(cfg, { sub: "sub-teams-sol", email: EMAIL("sol"), emailVerified: true, name: "Sol Ray", picture: null });
      const sol = await db.select({ invitedAt: teamMembers.invitedAt }).from(teamMembers).where(eq(teamMembers.memberTrainerId, id.sol));
      expect(sol[0].invitedAt).not.toBeNull();
    });

    test("an admin-added trainer's first sign-in accepts nothing: they Join or Decline in the app", async () => {
      const [zed] = await db.insert(trainers).values({ name: "Zed Ito", email: ZED }).returning({ id: trainers.id });
      expect((await kaiCall("POST", "/v1/team/members", { email: ZED, role: "assistant" })).status).toBe(201);
      const claim = await signIn(ZED, "Zed Ito");
      expect(claim).toEqual({ trainerId: zed.id });
      expect(await waitingFor(zed.id)).toEqual(["kai:waiting"]);
      const token = (await createSession(zed.id)).token;
      const me = await json(get("/v1/auth/me", token));
      expect(me.workspace).toMatchObject({ id: zed.id, own: true });
      expect(me.invites).toEqual([expect.objectContaining({ workspaceId: id.kai, role: "assistant" })]);
      expect(await lastEvent(id.kai)).toMatchObject({ action: "member_invited", memberName: null });
    });

    test("two owners invite the same new email: the first sign-in accepts only the oldest; the other waits", async () => {
      expect((await kaiCall("POST", "/v1/team/members", { email: SAMPLE, role: "coach" })).status).toBe(201);
      expect((await call("POST", "/v1/team/members", await tokenFor("bo"), { email: SAMPLE, role: "assistant" })).status).toBe(201);
      const claim = await signIn(SAMPLE, "Ana Lim");
      if (!("trainerId" in claim)) throw new Error("claim");
      expect(await waitingFor(claim.trainerId)).toEqual(["bo:waiting", "kai:member"]);
      const token = (await createSession(claim.trainerId)).token;
      const me = await json(get("/v1/auth/me", token));
      expect(me.workspace).toMatchObject({ id: id.kai, role: "coach" });
      // inside a live team /auth/me lists no invites; Bo's still answers in the app
      expect((await call("POST", `/v1/auth/invites/${id.bo}`, token)).status).toBe(200);
      expect(await waitingFor(claim.trainerId)).toEqual(["bo:member", "kai:member"]);
    });

    test("a first sign-in with teams off accepts nothing; turned on, the invite is still there to answer", async () => {
      await kaiCall("POST", "/v1/team/members", { email: SAMPLE, role: "coach" });
      await setFlag("teams", false, null);
      const claim = await signIn(SAMPLE, "Ana Lim");
      if (!("trainerId" in claim)) throw new Error("claim");
      expect(await waitingFor(claim.trainerId)).toEqual(["kai:waiting"]);
      await setFlag("teams", true, null);
      // signed in before now: a second sign-in doesn't accept it either
      await signIn(SAMPLE, "Ana Lim");
      expect(await waitingFor(claim.trainerId)).toEqual(["kai:waiting"]);
      const token = (await createSession(claim.trainerId)).token;
      const me = await json(get("/v1/auth/me", token));
      expect(me.workspace).toBeNull();
      expect(me.invites).toEqual([expect.objectContaining({ workspaceId: id.kai, role: "coach" })]);
      expect((await call("POST", `/v1/auth/invites/${id.kai}`, token)).status).toBe(200);
      expect((await json(get("/v1/auth/me", token))).workspace).toMatchObject({ id: id.kai });
    });

    test("an invite cancelled before the first sign-in leaves a row that lets no one in", async () => {
      const view = (await json(kaiCall("POST", "/v1/team/members", { email: SAMPLE, role: "coach" }))) as View;
      const made = memberOf(view, SAMPLE).id;
      expect((await kaiCall("DELETE", `/v1/team/members/${made}`)).status).toBe(200);
      // the row stays (an id never tells a new email from an existing one) but signs no one in
      expect(await db.select({ id: trainers.id }).from(trainers).where(eq(trainers.email, SAMPLE))).toEqual([{ id: made }]);
      expect(await signIn(SAMPLE, "Ana Lim")).toEqual({ rejection: "not_allowed" });
      expect(await signIn("teams-nobody@example.com", "Nobody")).toEqual({ rejection: "not_allowed" });
      expect((await db.select({ sub: trainers.googleSub }).from(trainers).where(eq(trainers.id, made)))[0].sub).toBeNull();
      // invited again: it signs in, and the new invite is the one accepted
      await kaiCall("POST", "/v1/team/members", { email: SAMPLE, role: "assistant" });
      expect(await signIn(SAMPLE, "Ana Lim")).toEqual({ trainerId: made });
      expect(await waitingFor(made)).toEqual(["kai:member"]);
    });

    test("the admin sees a withdrawn invite's row for what it is, and can remove it", async () => {
      const view = (await json(kaiCall("POST", "/v1/team/members", { email: SAMPLE, role: "coach" }))) as View;
      const made = memberOf(view, SAMPLE).id;
      const admin = await tokenFor("admin");
      const listed = async () => ((await json(get("/v1/admin/trainers", admin))).trainers as { id: string; access: string; memberOnly: boolean; teams: unknown[] }[]).find((r) => r.id === made);
      // waiting: an invite, not a member
      expect(await listed()).toMatchObject({ access: "invited", memberOnly: true, teams: [{ workspaceId: id.kai, role: "coach", invited: true }] });
      await kaiCall("DELETE", `/v1/team/members/${made}`);
      expect(await listed()).toMatchObject({ access: "invited", memberOnly: true, teams: [] });
      expect((await call("DELETE", `/v1/admin/trainers/${made}`, admin)).status).toBe(204);
      expect(await listed()).toBeUndefined();
      // signed in once: never removed, only disabled
      const [zed] = await db.insert(trainers).values({ name: "Zed Ito", email: ZED, googleSub: "sub-teams-zed", memberOnly: true }).returning({ id: trainers.id });
      expect((await call("DELETE", `/v1/admin/trainers/${zed.id}`, admin)).status).toBe(409);
    });

    test("the admin's changes to a waiting invite name it only by the email the owner typed", async () => {
      const admin = await tokenFor("admin");
      const adminCall = (method: string, path: string, body?: unknown) => call(method, path, admin, body);
      const invite = async (email: string) => memberOf((await json(kaiCall("POST", "/v1/team/members", { email, role: "coach" }))) as View, email).id;
      const made = await invite(SAMPLE);
      await invite(EMAIL("sol"));
      // the admin knows a name the owner never typed
      expect((await adminCall("PATCH", `/v1/admin/trainers/${made}`, { name: "Ana Secret" })).status).toBe(200);
      expect((await adminCall("PATCH", `/v1/admin/trainers/${made}`, { memberOnly: false })).status).toBe(200);
      expect((await adminCall("PATCH", `/v1/admin/trainers/${id.kai}/team/members/${made}`, { role: "assistant" })).status).toBe(200);
      expect((await adminCall("PATCH", `/v1/admin/trainers/${id.kai}/team/members/${id.sol}`, { role: "assistant" })).status).toBe(200);
      expect((await adminCall("DELETE", `/v1/admin/trainers/${id.kai}/team/members/${id.sol}`)).status).toBe(200);
      // an unused row removed outright while its invite waits: the invite is taken back
      expect((await adminCall("DELETE", `/v1/admin/trainers/${made}`)).status).toBe(204);

      const view = (await json(kaiCall("GET", "/v1/team"))) as View;
      const lines = view.events.map((e) => [e.action, e.memberEmail, e.memberName, e.from, e.to]);
      expect(lines).toEqual([
        ["invite_cancelled", SAMPLE, null, "assistant", null],
        ["invite_cancelled", EMAIL("sol"), null, "assistant", null],
        ["role_changed", EMAIL("sol"), null, "coach", "assistant"],
        ["role_changed", SAMPLE, null, "coach", "assistant"],
        ["member_invited", EMAIL("sol"), null, null, "coach"],
        ["member_invited", SAMPLE, null, null, "coach"],
      ]);
      expect(JSON.stringify(view)).not.toContain("Ana Secret");
      expect(JSON.stringify(view)).not.toContain("Sol Ray");
    });

    test("for the admin a waiting invite is an invite: adding them, viewing as them, dissolving the team", async () => {
      const admin = await tokenFor("admin");
      const adminCall = (method: string, path: string, body?: unknown) => call(method, path, admin, body);
      // Bo invites first (the older row), then the admin adds the same person to Kai's Studio
      const made = memberOf((await json(call("POST", "/v1/team/members", await tokenFor("bo"), { email: SAMPLE, role: "coach" }))) as View, SAMPLE).id;
      const again = await adminCall("POST", `/v1/admin/trainers/${id.bo}/team/members`, { trainerId: made, role: "coach", memberOnly: true });
      expect(again.status).toBe(409);
      expect(await again.json()).toEqual({ error: "teams-ana is already invited — cancel the invite first" });
      expect((await adminCall("POST", `/v1/admin/trainers/${id.kai}/team/members`, { trainerId: made, role: "coach", memberOnly: true })).status).toBe(201);
      // view as names the team they work in, not the one that only invited them
      await setFlag("impersonation", true, null);
      try {
        const view = await adminCall("POST", "/v1/admin/impersonate", { trainerId: made });
        expect(view.status).toBe(409);
        expect(await view.json()).toMatchObject({ ownerId: id.kai, error: expect.stringContaining("Kai's Studio") });
      } finally {
        await setFlag("impersonation", false, null);
      }
      // a team with only an invite left still has someone to take back before it closes
      await db.delete(teamMembers).where(and(eq(teamMembers.workspaceTrainerId, id.bo), eq(teamMembers.memberTrainerId, id.mia)));
      const close = await adminCall("PUT", `/v1/admin/trainers/${id.bo}/team`, { name: null });
      expect(close.status).toBe(409);
      expect(await close.json()).toEqual({ error: "remove the team's members or invites first" });
    });

    test("the env admin's email with no account yet: the same answer, an invite that never applies", async () => {
      const ENV_ADMIN = "teams-envboss@example.com";
      const saved = process.env.ADMIN_EMAIL;
      process.env.ADMIN_EMAIL = ENV_ADMIN;
      try {
        await db.delete(trainers).where(eq(trainers.email, ENV_ADMIN));
        const fresh = await kaiCall("POST", "/v1/team/members", { email: SAMPLE, role: "coach" });
        const boss = await kaiCall("POST", "/v1/team/members", { email: ENV_ADMIN, role: "coach" });
        expect([fresh.status, boss.status]).toEqual([201, 201]);
        const view = (await boss.json()) as View;
        const shape = (m: Member) => ({ ...m, id: "x", email: "x", since: "x" });
        expect(shape(memberOf(view, ENV_ADMIN))).toEqual(shape(memberOf(view, SAMPLE)));
        expect(view.events.filter((e) => e.action === "member_invited").map((e) => e.memberName)).toEqual([null, null]);
        // the row their first sign-in would have made: regular, never team-only
        const [row] = await db.select().from(trainers).where(eq(trainers.email, ENV_ADMIN));
        expect(row).toMatchObject({ memberOnly: false, googleSub: null, platformRole: null });
        const claim = await claimTrainer({ ...cfg, adminEmail: ENV_ADMIN }, { sub: "sub-teams-envboss", email: ENV_ADMIN, emailVerified: true, name: "Env Boss", picture: null });
        expect(claim).toEqual({ trainerId: row.id });
        // a platform account: the invite waits, unlisted, never accepted
        const token = (await createSession(row.id)).token;
        const me = await json(get("/v1/auth/me", token));
        expect(me.workspace).toMatchObject({ id: row.id, own: true });
        expect(me.invites).toEqual([]);
        expect((await call("POST", `/v1/auth/invites/${id.kai}`, token)).status).toBe(404);
        expect(await waitingFor(row.id)).toEqual(["kai:waiting"]);
      } finally {
        process.env.ADMIN_EMAIL = saved;
        await db.delete(trainers).where(eq(trainers.email, ENV_ADMIN));
      }
    });

    test("a team holds 10 invites waiting and 50 people: one refusal each, whatever the email", async () => {
      const filler = (n: number, from = 0) =>
        Array.from({ length: n }, (_, i) => ({ name: `Cap ${from + i}`, email: `teams-cap-${from + i}@example.com`, memberOnly: true }));
      try {
        const waiting = await db.insert(trainers).values(filler(TEAM_MAX_WAITING_INVITES)).returning({ id: trainers.id });
        await db.insert(teamMembers).values(
          waiting.map((w) => ({ workspaceTrainerId: id.kai, memberTrainerId: w.id, role: "coach" as const, addedBy: id.kai, invitedAt: new Date("2026-12-01T00:00:00Z") })),
        );
        const before = await eventCount(id.kai);
        for (const email of [SAMPLE, EMAIL("sol"), ADMIN]) {
          const res = await kaiCall("POST", "/v1/team/members", { email, role: "coach" });
          expect(`${email} ${res.status}`).toBe(`${email} 409`);
          expect(await res.json()).toEqual({ error: TEAM_LIMIT_ERRORS.invites });
        }
        expect(await db.select().from(trainers).where(eq(trainers.email, SAMPLE))).toEqual([]);
        // cancelling one makes room
        expect((await kaiCall("DELETE", `/v1/team/members/${waiting[0].id}`)).status).toBe(200);
        expect((await kaiCall("POST", "/v1/team/members", { email: EMAIL("sol"), role: "coach" })).status).toBe(201);

        // 50 people, members and invites together (Mia and Lee are two): full for the owner and the admin
        const members = await db.insert(trainers).values(filler(TEAM_MAX_PEOPLE - 2 - TEAM_MAX_WAITING_INVITES, 100)).returning({ id: trainers.id });
        await db.insert(teamMembers).values(members.map((m) => ({ workspaceTrainerId: id.kai, memberTrainerId: m.id, role: "assistant" as const, addedBy: id.kai })));
        const n = Number((await db.select({ n: count() }).from(teamMembers).where(eq(teamMembers.workspaceTrainerId, id.kai)))[0].n);
        expect(n).toBe(TEAM_MAX_PEOPLE);
        for (const email of [SAMPLE, EMAIL("bo")]) {
          const res = await kaiCall("POST", "/v1/team/members", { email, role: "coach" });
          expect(res.status).toBe(409);
          expect(await res.json()).toEqual({ error: TEAM_LIMIT_ERRORS.full });
        }
        const admin = await tokenFor("admin");
        const byAdmin = await call("POST", `/v1/admin/trainers/${id.kai}/team/members`, admin, { email: SAMPLE, name: "Ana Lim", role: "coach", memberOnly: true });
        expect(byAdmin.status).toBe(409);
        expect(await byAdmin.json()).toEqual({ error: TEAM_LIMIT_ERRORS.full });
        expect(await db.select().from(trainers).where(eq(trainers.email, SAMPLE))).toEqual([]);
        expect(await eventCount(id.kai)).toBe(before + 2);
      } finally {
        await db.delete(trainers).where(like(trainers.email, "teams-cap-%@example.com"));
        await db.delete(teamMembers).where(and(eq(teamMembers.workspaceTrainerId, id.kai), eq(teamMembers.memberTrainerId, id.sol)));
      }
    });

    test("/auth/me says whether this session works in a team", async () => {
      expect((await json(get("/v1/auth/me", await tokenFor("kai")))).inTeam).toBe(true);
      expect((await json(get("/v1/auth/me", await tokenFor("sol")))).inTeam).toBe(false);
      const mia = await tokenFor("mia");
      expect((await json(get("/v1/auth/me", mia))).inTeam).toBe(false);
      await setWorkspace(mia, id.kai);
      expect((await json(get("/v1/auth/me", mia))).inTeam).toBe(true);
    });
  });

  describe("view as knows about teams", () => {
    test("viewing a team owner: /auth/me names their account by the team", async () => {
      await setFlag("impersonation", true, null);
      const admin = await tokenFor("admin");
      expect((await call("POST", "/v1/admin/impersonate", admin, { trainerId: id.kai })).status).toBe(200);
      const me = await json(get("/v1/auth/me", admin));
      expect(me.trainer.id).toBe(id.kai);
      expect(me.workspace).toMatchObject({ id: id.kai, name: "Kai's Studio", own: true, role: "owner" });
      expect(me.workspaces).toEqual([{ id: id.kai, name: "Kai's Studio", own: true, role: "owner" }]);
      expect((await call("POST", "/v1/auth/impersonate/stop", admin)).status).toBe(200);
    });

    test("nobody views as a member-only person; the error names the owner", async () => {
      await setFlag("impersonation", true, null);
      const res = await call("POST", "/v1/admin/impersonate", await tokenFor("admin"), { trainerId: id.lee });
      expect(res.status).toBe(409);
      expect(await json(res)).toEqual({ error: "Lee works only inside Kai's Studio — view Kai Tan instead", ownerId: id.kai });
      expect((await db.select().from(authSessions).where(eq(authSessions.trainerId, id.admin))).every((r) => r.actingAsTrainerId === null)).toBe(true);
    });

    test("view as from a member's ticket filed in a team opens the owner's account on that page", async () => {
      await setFlag("impersonation", true, null);
      const mia = await tokenFor("mia");
      await setWorkspace(mia, id.kai);
      const route = `/clients/${client.kai}`;
      const filed = await call("POST", "/v1/feedback", mia, { comment: "ZZ teams team ticket", context: { ...ticketCtx, route: { ...ticketCtx.route, path: route } } });
      expect(filed.status).toBe(200);
      const ticketId = (await json(filed)).id as string;
      const own = await call("POST", "/v1/feedback", await tokenFor("mia"), { comment: "ZZ teams own ticket", context: ticketCtx });
      const ownId = (await json(own)).id as string;
      try {
        const [row] = await db.select().from(feedbackItems).where(eq(feedbackItems.id, ticketId));
        expect(row).toMatchObject({ trainerId: id.mia, workspaceTrainerId: id.kai });
        expect((await db.select().from(feedbackItems).where(eq(feedbackItems.id, ownId)))[0].workspaceTrainerId).toBeNull();

        const admin = await tokenFor("admin");
        expect((await json(get(`/v1/feedback/${ticketId}`, admin))).workspaceId).toBe(id.kai);
        // the member sees no team ids on their own ticket, and can open its page from inside the team
        const mine = await json(get(`/v1/feedback/${ticketId}`, mia));
        expect(mine.workspaceId).toBeNull();
        expect(mine.reachable).toBe(true);

        const started = await call("POST", "/v1/admin/impersonate", admin, { trainerId: id.kai, ticketId });
        expect(started.status).toBe(200);
        expect((await json(started)).returnTo).toBe(route);
        expect(await clientIds(admin)).toContain(client.kai);
        await call("POST", "/v1/auth/impersonate/stop", admin);

        // the reporter's own account still opens from it; a ticket filed outside the team doesn't open Kai's
        expect((await call("POST", "/v1/admin/impersonate", admin, { trainerId: id.mia, ticketId })).status).toBe(200);
        await call("POST", "/v1/auth/impersonate/stop", admin);
        expect((await call("POST", "/v1/admin/impersonate", admin, { trainerId: id.kai, ticketId: ownId })).status).toBe(422);
      } finally {
        await db.delete(feedbackItems).where(inArray(feedbackItems.id, [ticketId, ownId]));
      }
    });
  });
});
