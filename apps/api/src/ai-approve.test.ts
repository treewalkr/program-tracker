import { afterAll, describe, expect, test } from "bun:test";
import { eq, inArray, isNull, sql } from "drizzle-orm";
import { aiGenerations, clients, db, exercises, llmCalls, programs, trainers } from "@pt/db";
import { localDateOf, type AiProgramDraft } from "@pt/shared";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { getDefaultTrainerId } from "./lib/trainer";
import { app } from "./app";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select({ id: trainers.id }).from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping approve race tests");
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

const clientIds: string[] = [];
afterAll(async () => {
  if (!dbUp || clientIds.length === 0) return;
  await db.delete(programs).where(inArray(programs.clientId, clientIds));
  await db.delete(aiGenerations).where(inArray(aiGenerations.clientId, clientIds));
  await db.delete(clients).where(inArray(clients.id, clientIds));
});

const newClient = async (trainerId: string) => {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const [c] = await db
    .insert(clients)
    .values({ trainerId, name: "ZZ-TEST Approve Race", email: `zz-approve-${stamp}@test.dev` })
    .returning();
  clientIds.push(c.id);
  return c;
};

/** A one-week block draft whose only exercise is new, so approve creates a custom exercise. */
const blockDraft = (lift: string): AiProgramDraft => ({
  name: "Race Block",
  rationale: "",
  clientSummary: "",
  weeks: [
    {
      week: 1,
      sessions: [
        {
          name: "Day 1",
          kind: "exercises",
          exercises: [{ exerciseName: lift, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] }],
        },
      ],
    },
  ],
});

describe.skipIf(!dbUp)("POST /v1/ai/generations/:id/approve — at most once", () => {
  test("two concurrent approves of one block draft: one program, one 409", async () => {
    const trainerId = await getDefaultTrainerId();
    const client = await newClient(trainerId);
    const lift = `ZZ Race Lift ${Date.now()}`;
    const [gen] = await db
      .insert(aiGenerations)
      .values({ trainerId, clientId: client.id, kind: "block", providerId: "mock", model: "mock-draft-v1", status: "validated", draft: blockDraft(lift) })
      .returning();

    const results = await Promise.all([
      call("POST", `/v1/ai/generations/${gen.id}/approve`, {}),
      call("POST", `/v1/ai/generations/${gen.id}/approve`, {}),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.error).toBe("This draft was already approved.");

    const made = await db.select().from(programs).where(eq(programs.clientId, client.id));
    expect(made).toHaveLength(1);
    expect((await db.select().from(exercises).where(eq(exercises.name, lift))).length).toBe(1);
    const [after] = await db.select().from(aiGenerations).where(eq(aiGenerations.id, gen.id));
    expect(after.status).toBe("approved");
    expect(after.approvedProgramId).toBe(made[0].id);
  });

  /** A trainer-written program for this client: `n` weeks of one squat session. */
  const writtenProgram = async (clientId: string, n: number) => {
    const [lib] = await db.select().from(exercises).where(isNull(exercises.trainerId)).limit(1);
    const wk = (week: number) => ({
      week,
      sessions: [
        {
          id: crypto.randomUUID(),
          name: "Lower",
          seq: 1,
          order: 0,
          kind: "exercises",
          exercises: [{ id: crypto.randomUUID(), exerciseId: lib.id, order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] }],
        },
      ],
    });
    const p = await call("POST", "/v1/programs", { name: "ZZ Race Program", clientId, weeks: Array.from({ length: n }, (_, i) => wk(i + 1)) });
    expect(p.status).toBe(201);
    return p.body as { id: string; version: number };
  };

  test("two concurrent approves of one fill: one write, one version bump, one 409", async () => {
    const trainerId = await getDefaultTrainerId();
    const client = await newClient(trainerId);
    const p = await writtenProgram(client.id, 4);
    const g = await call("POST", "/v1/ai/fill", { clientId: client.id, basedOnProgramId: p.id, providerId: "mock" });
    expect(g.status).toBe(201);

    const results = await Promise.all([
      call("POST", `/v1/ai/generations/${g.body.id}/approve`, {}),
      call("POST", `/v1/ai/generations/${g.body.id}/approve`, {}),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.error).toBe("This draft was already approved.");
    const [after] = await db.select().from(programs).where(eq(programs.id, p.id));
    expect(after.version).toBe(p.version + 1);
  });

  test("two concurrent approves of one week draft: one version bump, one 409", async () => {
    const trainerId = await getDefaultTrainerId();
    const client = await newClient(trainerId);
    const p = await writtenProgram(client.id, 2);
    expect((await call("PATCH", `/v1/programs/${p.id}/status`, { status: "active" })).status).toBe(200);
    const [active] = await db.select().from(programs).where(eq(programs.id, p.id));
    const lift = `ZZ Race Week Lift ${Date.now()}`;
    const [gen] = await db
      .insert(aiGenerations)
      .values({
        trainerId,
        clientId: client.id,
        kind: "week",
        targetWeek: 2,
        basedOnProgramId: p.id,
        providerId: "mock",
        model: "mock-draft-v1",
        status: "validated",
        draft: blockDraft(lift),
      })
      .returning();

    const results = await Promise.all([
      call("POST", `/v1/ai/generations/${gen.id}/approve`, {}),
      call("POST", `/v1/ai/generations/${gen.id}/approve`, {}),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const [after] = await db.select().from(programs).where(eq(programs.id, p.id));
    expect(after.version).toBe(active.version + 1);
    expect((await db.select().from(exercises).where(eq(exercises.name, lift))).length).toBe(1);
  });

  /** A live two-week program in its week 1, and a way to log its week-2 session or save it again. */
  const liveProgram = async () => {
    const client = await newClient(await getDefaultTrainerId());
    const p = await writtenProgram(client.id, 2);
    expect((await call("PATCH", `/v1/programs/${p.id}/status`, { status: "active" })).status).toBe(200);
    const read = async () => (await db.select().from(programs).where(eq(programs.id, p.id)))[0];
    const ask = () => call("POST", "/v1/ai/generate", { clientId: client.id, basedOnProgramId: p.id, targetWeek: 2, providerId: "mock" });
    const logWeek2 = async () => {
      const s = (await read()).sessions[1].sessions[0];
      const e = s.exercises[0];
      const res = await call("POST", "/v1/logs/sessions", {
        clientId: client.id,
        programId: p.id,
        programSessionId: s.id,
        date: localDateOf(Date.now()),
        sets: [{ exerciseId: e.exerciseId, programExerciseId: e.id, setNumber: 1, type: "working", weightKg: 60, reps: 5 }],
      });
      expect(res.status).toBe(201);
    };
    const save = async () => expect((await call("PUT", `/v1/programs/${p.id}`, { weeks: (await read()).sessions })).status).toBe(200);
    return { client, programId: p.id, read, ask, logWeek2, save };
  };
  const LOGGED = "Week 2 has logged sessions, so a draft can't replace it.";
  const CHANGED = "This program changed after week 2 was drafted. Draft the week again.";

  test("a week draft never replaces a logged week: approve is refused, the week and the draft stay", async () => {
    const x = await liveProgram();
    const g = await x.ask();
    expect(g.status).toBe(201);
    await x.logWeek2();
    const before = await x.read();
    const res = await call("POST", `/v1/ai/generations/${g.body.id}/approve`, {});
    expect(res).toMatchObject({ status: 409, body: { error: LOGGED } });
    expect(await x.read()).toEqual(before);
    expect((await call("GET", `/v1/ai/generations/${g.body.id}`)).body.status).toBe("validated");
  });

  test("a logged week can't be drafted, nor its waiting draft revised: refused before a draft is written", async () => {
    const x = await liveProgram();
    const g = await x.ask();
    await x.logWeek2();
    expect(await x.ask()).toMatchObject({ status: 422, body: { error: LOGGED } });
    expect(await call("POST", `/v1/ai/generations/${g.body.id}/revise`, { message: "less volume" })).toMatchObject({ status: 409, body: { error: LOGGED } });
    expect(await db.select().from(aiGenerations).where(eq(aiGenerations.clientId, x.client.id))).toHaveLength(1);
  });

  test("a chat turn on a week draft that can't be applied any more is refused before the AI is called", async () => {
    const x = await liveProgram();
    const g = await x.ask();
    const turn = () => call("POST", "/v1/ai/chat/turn", { clientId: x.client.id, generationId: g.body.id, message: "make Friday lighter", providerId: "mock" });
    const paid = async () => (await db.select().from(llmCalls).where(eq(llmCalls.clientId, x.client.id))).filter((c) => c.purpose === "proposal_turn").length;
    expect((await turn()).status).toBe(201);
    expect(await paid()).toBe(1);
    await x.save();
    expect(await turn()).toMatchObject({ status: 409, body: { error: CHANGED } });
    expect(await paid()).toBe(1);
  });

  test("a program saved after the week was drafted refuses the draft and its revisions", async () => {
    const x = await liveProgram();
    const g = await x.ask();
    const revised = await call("POST", `/v1/ai/generations/${g.body.id}/revise`, { message: "less volume" });
    expect(revised.status).toBe(201);
    await x.save();
    const before = await x.read();
    for (const id of [g.body.id, revised.body.id]) {
      expect(await call("POST", `/v1/ai/generations/${id}/approve`, {})).toMatchObject({ status: 409, body: { error: CHANGED } });
    }
    expect(await call("POST", `/v1/ai/generations/${revised.body.id}/revise`, { message: "more rest" })).toMatchObject({ status: 409, body: { error: CHANGED } });
    expect(await x.read()).toEqual(before);
    // Drafted again from the saved program, it applies.
    const again = await x.ask();
    expect((await call("POST", `/v1/ai/generations/${again.body.id}/approve`, {})).status).toBe(201);
  });

  test("a week draft from before versions were kept gets the logged-week check only", async () => {
    const x = await liveProgram();
    const g = await x.ask();
    await db.update(aiGenerations).set({ basedOnProgramVersion: null }).where(eq(aiGenerations.id, g.body.id));
    await x.save();
    expect((await call("POST", `/v1/ai/generations/${g.body.id}/approve`, {})).status).toBe(201);
  });

  test("a new exercise spelled in two letter cases makes one library row, on every kind of draft", async () => {
    const trainerId = await getDefaultTrainerId();
    const x = await liveProgram();
    for (const kind of ["block", "week", "fill"] as const) {
      const lift = `ZZ Two Cases ${kind} ${crypto.randomUUID().slice(0, 8)}`;
      const [week] = blockDraft(lift).weeks;
      const [session] = week.sessions;
      // Twice in one session, and once more in a later week (block drafts have one).
      session.exercises.push({ ...session.exercises[0], exerciseName: lift.toUpperCase() });
      const later = { week: 2, sessions: [{ ...session, exercises: [{ ...session.exercises[0], exerciseName: lift.toLowerCase() }] }] };
      const weeks = kind === "block" ? [week, later] : [{ ...week, week: 2 }];
      const [gen] = await db
        .insert(aiGenerations)
        .values({
          trainerId,
          clientId: x.client.id,
          kind,
          ...(kind === "block" ? {} : { basedOnProgramId: x.programId, targetWeek: kind === "week" ? 2 : null }),
          providerId: "mock",
          model: "mock-draft-v1",
          status: "validated",
          draft: { ...blockDraft(lift), weeks },
        })
        .returning();
      const res = await call("POST", `/v1/ai/generations/${gen.id}/approve`, {});
      expect(res.status).toBe(201);
      const rows = await db.select().from(exercises).where(sql`lower(${exercises.name}) = ${lift.toLowerCase()}`);
      expect(rows.map((r) => r.name)).toEqual([lift]);
      const used = (kind === "block" ? res.body.weeks : [res.body.weeks[1]]).flatMap((w: any) => w.sessions.flatMap((s: any) => s.exercises.map((e: any) => e.exerciseId)));
      expect(new Set(used)).toEqual(new Set([rows[0].id]));
    }
  });

  test("approving twice in a row: the second is a 409 and writes nothing", async () => {
    const trainerId = await getDefaultTrainerId();
    const client = await newClient(trainerId);
    const [gen] = await db
      .insert(aiGenerations)
      .values({ trainerId, clientId: client.id, kind: "block", providerId: "mock", model: "mock-draft-v1", status: "validated", draft: blockDraft(`ZZ Seq Lift ${Date.now()}`) })
      .returning();
    expect((await call("POST", `/v1/ai/generations/${gen.id}/approve`, {})).status).toBe(201);
    const again = await call("POST", `/v1/ai/generations/${gen.id}/approve`, {});
    expect(again.status).toBe(409);
    expect(again.body.error).toBe("This draft was already approved.");
    expect(await db.select().from(programs).where(eq(programs.clientId, client.id))).toHaveLength(1);
  });

  test("a write that fails mid-approve rolls everything back: the draft stays validated", async () => {
    const trainerId = await getDefaultTrainerId();
    const client = await newClient(trainerId);
    const lift = `ZZ Rollback Lift ${Date.now()}`;
    const draft = { ...blockDraft(lift), name: "ZZ Boom" };
    const [gen] = await db
      .insert(aiGenerations)
      .values({ trainerId, clientId: client.id, kind: "block", providerId: "mock", model: "mock-draft-v1", status: "validated", draft })
      .returning();
    // The program insert fails after the custom exercise was written.
    await db.execute(sql`create or replace function zz_boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$`);
    await db.execute(sql`create trigger zz_boom before insert on programs for each row when (new.name = 'ZZ Boom') execute function zz_boom()`);
    try {
      const res = await call("POST", `/v1/ai/generations/${gen.id}/approve`, {});
      expect(res.status).toBe(500);
    } finally {
      await db.execute(sql`drop trigger zz_boom on programs`);
      await db.execute(sql`drop function zz_boom()`);
    }
    const [after] = await db.select().from(aiGenerations).where(eq(aiGenerations.id, gen.id));
    expect(after.status).toBe("validated");
    expect(after.approvedProgramId).toBeNull();
    expect(await db.select().from(exercises).where(eq(exercises.name, lift))).toHaveLength(0);

    // Retrying once the fault is gone approves it.
    expect((await call("POST", `/v1/ai/generations/${gen.id}/approve`, {})).status).toBe(201);
  });
});
