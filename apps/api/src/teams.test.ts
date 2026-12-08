import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { and, eq, inArray, like } from "drizzle-orm";
import { appSettings, authSessions, clients, db, teamMembers, trainers } from "@pt/db";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { createSession, resolveSession, sha256, SESSION_COOKIE } from "./lib/auth";
import { setFlag } from "./lib/flags";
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
    await db.update(trainers).set({ memberOnly: true }).where(eq(trainers.id, id.lee));
    await db.delete(teamMembers).where(inArray(teamMembers.workspaceTrainerId, [id.kai, id.bo, id.mia, id.sol]));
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
});
