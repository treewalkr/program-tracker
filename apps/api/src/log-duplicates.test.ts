import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db, exercises, sessionLogs, trainers } from "@pt/db";
import { logToInput } from "@pt/shared";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { app } from "./app";
import { createSessionLog, SessionLogInput } from "./lib/log-service";
import { getDefaultTrainerId } from "./lib/trainer";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select().from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping log duplicate tests");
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

describe.skipIf(!dbUp)("session log duplicates", () => {
  let clientId = "";
  let programId = "";
  let squatId = "";
  const sessionA = crypto.randomUUID();
  const sessionB = crypto.randomUUID();
  const slotA = crypto.randomUUID();
  const slotB = crypto.randomUUID();

  const session = (id: string, slot: string, name: string, seq: number) => ({
    id,
    name,
    seq,
    order: seq - 1,
    kind: "exercises",
    exercises: [
      { id: slot, exerciseId: squatId, order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false }] },
    ],
  });

  const mine = (programSessionId: string) =>
    call("GET", `/v1/logs/sessions?clientId=${clientId}`).then((r) =>
      r.body.filter((l: any) => l.programSessionId === programSessionId)
    );

  test("setup: client, active program", async () => {
    expect(await getDefaultTrainerId()).toBeTruthy();
    const c = await call("POST", "/v1/clients", { name: "Dupe Client", email: `dupes-${Date.now()}@test.dev`, sessionsPerWeek: 2 });
    expect(c.status).toBe(201);
    clientId = c.body.id;
    squatId = (await call("GET", "/v1/exercises?q=squat")).body[0].id;
    const p = await call("POST", "/v1/programs", {
      name: "Dupe Block",
      clientId,
      weeks: [{ week: 1, sessions: [session(sessionA, slotA, "Day A", 1), session(sessionB, slotB, "Day B", 2)] }],
    });
    expect(p.status).toBe(201);
    programId = p.body.id;
  });

  test("two concurrent reject-mode saves of one session: one lands, one is a 409", async () => {
    const body = {
      clientId,
      programId,
      programSessionId: sessionA,
      date: "2026-11-07",
      sets: [{ programExerciseId: slotA, exerciseId: squatId, setNumber: 1, type: "working", weightKg: 100, reps: 5 }],
    };
    const results = await Promise.all([call("POST", "/v1/logs/sessions", body), call("POST", "/v1/logs/sessions", body)]);
    const codes = results.map((r) => r.status).sort();
    expect(codes).toEqual([201, 409]);
    const created = results.find((r) => r.status === 201)!;
    const conflict = results.find((r) => r.status === 409)!;
    expect(conflict.body).toEqual({ error: "already logged", existing: { id: created.body.id, date: "2026-11-07", setCount: 1, loggedBy: "trainer", enteredBy: created.body.enteredBy, others: 0 } });
    expect(await mine(sessionA)).toHaveLength(1);
  });

  test("replace returns the removed log; posting it back with logToInput restores every field", async () => {
    const strip = (l: any) => {
      const { id, createdAt, sets, restore, ...rest } = l;
      return { ...rest, sets: sets.map(({ id, sessionLogId, createdAt, ...s }: any) => s) };
    };
    const original = await call("POST", "/v1/logs/sessions", {
      clientId,
      programId,
      programSessionId: sessionB,
      date: "2026-11-05",
      notes: "grindy last set",
      perceivedEnergy: 6,
      readiness: { sleep: 2, soreness: 4 },
      flags: [
        { programExerciseId: slotB, exerciseId: squatId, kind: "pain", note: "left knee" },
        { programExerciseId: null, exerciseId: squatId, kind: "skipped", reason: "time" },
      ],
      sets: [
        { programExerciseId: slotB, exerciseId: squatId, setNumber: 1, type: "backoff", weightKg: 60, reps: 5 },
        { programExerciseId: slotB, exerciseId: squatId, setNumber: 2, type: "working", weightKg: 102.5, reps: 4, rpe: 8.5 },
        { programExerciseId: null, exerciseId: squatId, setNumber: 3, type: "working", reps: 12, rpe: 7 },
      ],
    });
    expect(original.status).toBe(201);
    expect(original.body.replaced).toEqual([]);
    const [before] = await mine(sessionB);

    const replacing = await call("POST", "/v1/logs/sessions", {
      clientId,
      programId,
      programSessionId: sessionB,
      onDuplicate: "replace",
      date: "2026-11-07",
      sets: [{ programExerciseId: slotB, exerciseId: squatId, setNumber: 1, type: "working", weightKg: 110, reps: 3 }],
    });
    expect(replacing.status).toBe(201);
    expect(replacing.body.replaced).toHaveLength(1);
    expect(replacing.body.replaced[0].id).toBe(original.body.id);
    expect(strip(replacing.body.replaced[0])).toEqual(strip(before));

    // Undo: write the replaced log back, then remove the new one.
    const restored = await call("POST", "/v1/logs/sessions", logToInput(replacing.body.replaced[0]));
    expect(restored.status).toBe(201);
    expect((await call("DELETE", `/v1/logs/sessions/${replacing.body.id}`)).status).toBe(204);

    const after = await mine(sessionB);
    expect(after).toHaveLength(1);
    const byKey = (l: any) => ({ ...strip(l), sets: [...strip(l).sets].sort((a: any, b: any) => a.setNumber - b.setNumber) });
    expect(byKey(after[0])).toEqual(byKey(before));
  });

  test("Replace removes only the log it names; the session's other log stays", async () => {
    const sid = crypto.randomUUID();
    const body = (date: string, weightKg: number, extra = {}) => ({
      clientId, programId, programSessionId: sid, date, ...extra,
      sets: [{ programExerciseId: null, exerciseId: squatId, setNumber: 1, type: "working", weightKg, reps: 5 }],
    });
    const first = await call("POST", "/v1/logs/sessions", body("2026-12-14", 100));
    const second = await call("POST", "/v1/logs/sessions", body("2026-12-16", 102.5, { onDuplicate: "add" }));
    // the dialog is told about the newest, and that there's one more
    const asked = await call("POST", "/v1/logs/sessions", body("2026-12-16", 105));
    expect(asked.body.existing).toMatchObject({ id: second.body.id, date: "2026-12-16", others: 1 });
    const fixed = await call("POST", "/v1/logs/sessions", body("2026-12-16", 105, { onDuplicate: "replace", expectedLogId: asked.body.existing.id }));
    expect(fixed.status).toBe(201);
    expect(fixed.body.replaced.map((l: any) => l.id)).toEqual([second.body.id]);
    expect((await mine(sid)).map((l: any) => l.id).sort()).toEqual([first.body.id, fixed.body.id].sort());

    // that log is gone now: a replace naming it is a 409 and removes nothing
    const stale = await call("POST", "/v1/logs/sessions", body("2026-12-16", 110, { onDuplicate: "replace", expectedLogId: second.body.id }));
    expect(stale.status).toBe(409);
    expect(await mine(sid)).toHaveLength(2);

    // an older web build names none: every log of the session, as before
    const old = await call("POST", "/v1/logs/sessions", body("2026-12-16", 110, { onDuplicate: "replace" }));
    expect(old.body.replaced).toHaveLength(2);
    expect((await mine(sid)).map((l: any) => l.id)).toEqual([old.body.id]);
  });

  test("two logs on one day: the dialog names the one saved last, and the list has it first", async () => {
    const sid = crypto.randomUUID();
    const body = (extra = {}) => ({
      clientId, programId, programSessionId: sid, date: "2026-12-17", ...extra,
      sets: [{ programExerciseId: null, exerciseId: squatId, setNumber: 1, type: "working", weightKg: 80, reps: 5 }],
    });
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await call("POST", "/v1/logs/sessions", body({ onDuplicate: "add" }))).body.id);
    expect((await call("POST", "/v1/logs/sessions", body())).body.existing).toMatchObject({ id: ids[3], others: 3 });
    expect((await mine(sid)).map((l: any) => l.id)).toEqual([...ids].reverse());
  });

  test("a trainer replace keeps the coach's note and mark; Undo restores them on the original, once", async () => {
    const strip = (l: any) => {
      const { id, createdAt, sets, restore, ...rest } = l;
      return { ...rest, sets: sets.map(({ id, sessionLogId, createdAt, ...s }: any) => s) };
    };
    const sessionC = crypto.randomUUID();
    const base = { clientId, programId, programSessionId: sessionC, sets: [{ programExerciseId: null, exerciseId: squatId, setNumber: 1, type: "working", weightKg: 90, reps: 5 }] };
    const original = await call("POST", "/v1/logs/sessions", { ...base, date: "2026-11-10", notes: "first" });
    expect(original.status).toBe(201);
    const review = await call("PATCH", `/v1/logs/sessions/${original.body.id}/review`, { reviewed: true, feedback: "Bar speed looked good" });
    expect(review.status).toBe(200);
    const [before] = await mine(sessionC);
    expect(before).toMatchObject({ trainerFeedback: "Bar speed looked good", reviewedBy: review.body.reviewedBy });
    expect(before.reviewedAt).toBeTruthy();

    const replacing = await call("POST", "/v1/logs/sessions", { ...base, date: "2026-11-10", notes: "fixed", onDuplicate: "replace" });
    expect(replacing.status).toBe(201);
    // the coach replacing their own reviewed log keeps both (D5 is about the member's edit)
    expect(replacing.body).toMatchObject({ trainerFeedback: "Bar speed looked good", reviewedAt: before.reviewedAt, reviewedBy: before.reviewedBy });
    expect(strip(replacing.body.replaced[0])).toEqual(strip(before));

    // Undo: write the original back, then remove the replacement
    const restored = await call("POST", "/v1/logs/sessions", logToInput(replacing.body.replaced[0]));
    expect(restored.status).toBe(201);
    expect((await call("DELETE", `/v1/logs/sessions/${replacing.body.id}`)).status).toBe(204);
    const after = await mine(sessionC);
    expect(after).toHaveLength(1);
    expect(strip(after[0])).toEqual(strip(before));
  });

  test("Undo restores feedback on a log whose mark a member edit cleared, and no feedback means none", async () => {
    const sessionD = crypto.randomUUID();
    const base = { clientId, programId, programSessionId: sessionD, date: "2026-11-11", sets: [{ programExerciseId: null, exerciseId: squatId, setNumber: 1, type: "working", reps: 8 }] };
    const first = await call("POST", "/v1/logs/sessions", base);
    expect(first.body).toMatchObject({ trainerFeedback: null, reviewedAt: null, reviewedBy: null });
    const swapped = await call("POST", "/v1/logs/sessions", { ...base, onDuplicate: "replace" });
    expect(swapped.body).toMatchObject({ trainerFeedback: null, reviewedAt: null, reviewedBy: null });
    expect("review" in logToInput(swapped.body.replaced[0])).toBe(false);

    await call("PATCH", `/v1/logs/sessions/${swapped.body.id}/review`, { reviewed: false, feedback: "Note only" });
    const [noted] = await mine(sessionD);
    const back = await call("POST", "/v1/logs/sessions", logToInput(noted));
    expect(back.body).toMatchObject({ trainerFeedback: "Note only", reviewedAt: null, reviewedBy: null });
  });

  describe("Undo after replacing the member's own log", () => {
    const sid = crypto.randomUUID();
    const slot = crypto.randomUUID();
    let blockId = "";
    const weeks = (targetWeightKg: number) => [
      { week: 1, sessions: [{ ...session(sid, slot, "Day M", 1), exercises: [{ id: slot, exerciseId: squatId, order: 0, prescribedSets: [{ setNumber: 1, type: "working", reps: 5, amrap: false, targetWeightKg }] }] }] },
    ];
    const set = { programExerciseId: slot, exerciseId: squatId, setNumber: 1, type: "working", weightKg: 100, reps: 5, rpe: 8 };
    const body = (extra: object = {}) => ({ clientId, programId: blockId, programSessionId: sid, date: "2026-12-21", sets: [{ ...set, exerciseId: squatId }], ...extra });
    /** What the portal route does with the member's own save. */
    const byMember = async (extra: object = {}) => {
      const input = SessionLogInput.parse(body({ durationMin: 52, notes: "felt heavy", sets: [{ ...set, exerciseId: squatId, asPlanned: true }], ...extra }));
      return createSessionLog({ trainerId: (await getDefaultTrainerId())!, input, loggedBy: "client", replacePolicy: "own" });
    };
    const mineRow = async () => (await mine(sid)) as any[];

    test("it comes back exactly as it was, and the member can edit it again", async () => {
      blockId = (await call("POST", "/v1/programs", { name: "Undo Block", clientId, weeks: weeks(100) })).body.id;
      expect((await byMember()).outcome).toBe("created");
      const [before] = await mineRow();
      expect(before).toMatchObject({ loggedBy: "client", enteredBy: null, durationMin: 52, sets: [{ asPlanned: true }] });
      // the plan changes after the member logged: the snapshot must still be the one they trained to
      expect((await call("PUT", `/v1/programs/${blockId}`, { weeks: weeks(120) })).status).toBe(200);

      const replacing = await call("POST", "/v1/logs/sessions", body({ onDuplicate: "replace", expectedLogId: before.id }));
      expect(replacing.status).toBe(201);
      const undo = logToInput(replacing.body.replaced[0]);
      const back = await call("POST", "/v1/logs/sessions", undo);
      expect(back.status).toBe(201);
      // a second tap (the first answer got lost) changes nothing
      expect((await call("POST", "/v1/logs/sessions", undo)).status).toBe(201);
      expect((await call("DELETE", `/v1/logs/sessions/${replacing.body.id}`)).status).toBe(204);
      expect(await mineRow()).toEqual([before]);
      expect(before.prescription.session.exercises[0].prescribedSets[0].targetWeightKg).toBe(100);

      expect((await byMember({ onDuplicate: "replace", notes: "fixed" })).outcome).toBe("created");
      expect(await mineRow()).toMatchObject([{ loggedBy: "client", notes: "fixed" }]);
    });

    test("a save can't claim the member logged it: not in its body, not with a changed copy", async () => {
      const claimed = await call("POST", "/v1/logs/sessions", body({ onDuplicate: "add", loggedBy: "client", enteredBy: null }));
      expect(claimed.body.loggedBy).toBe("trainer");
      const replacing = await call("POST", "/v1/logs/sessions", body({ onDuplicate: "replace", expectedLogId: claimed.body.id }));
      const [payload, mac] = replacing.body.replaced[0].restore.split(".");
      const forged = JSON.parse(Buffer.from(payload, "base64url").toString());
      forged.log = { ...forged.log, id: crypto.randomUUID(), loggedBy: "client" };
      const byMemberNow = async () => (await mineRow()).filter((l) => l.loggedBy === "client").length;
      const before = await byMemberNow();
      for (const restore of [`${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${mac}`, payload, "", "a.b"]) {
        // it counts for nothing: what's left is an ordinary save, and that is the trainer's
        const res = await call("POST", "/v1/logs/sessions", { ...body({ onDuplicate: "add" }), restore });
        expect(res).toMatchObject({ status: 201, body: { loggedBy: "trainer" } });
        expect(res.body.id).not.toBe(forged.log.id);
        await call("DELETE", `/v1/logs/sessions/${res.body.id}`);
      }
      expect(await byMemberNow()).toBe(before);
    });

    test("a copy whose exercise is gone, or whose session the member has logged again, isn't put back", async () => {
      await db.delete(sessionLogs).where(eq(sessionLogs.programId, blockId));
      expect((await byMember()).outcome).toBe("created");
      const [mine] = await mineRow();
      const replacing = await call("POST", "/v1/logs/sessions", body({ onDuplicate: "replace", expectedLogId: mine.id }));
      const undo = logToInput(replacing.body.replaced[0]);
      expect((await call("POST", "/v1/logs/sessions", undo)).status).toBe(201);
      expect((await call("DELETE", `/v1/logs/sessions/${replacing.body.id}`)).status).toBe(204);
      expect((await byMember({ onDuplicate: "replace", notes: "newer" })).outcome).toBe("created");
      expect((await call("POST", "/v1/logs/sessions", undo)).status).toBe(422);
      expect(await mineRow()).toMatchObject([{ notes: "newer" }]);

      const [gone] = await db.insert(exercises).values({ trainerId: await getDefaultTrainerId(), name: `ZZ Gone ${crypto.randomUUID()}`, primaryMuscleGroup: "quads", equipment: "barbell" } as never).returning();
      const made = await call("POST", "/v1/logs/sessions", body({ onDuplicate: "add", sets: [{ programExerciseId: null, exerciseId: gone.id, setNumber: 1, type: "working", reps: 5 }] }));
      expect(made.status).toBe(201);
      const over = await call("POST", "/v1/logs/sessions", body({ onDuplicate: "replace", expectedLogId: made.body.id }));
      await db.delete(exercises).where(eq(exercises.id, gone.id));
      expect((await call("POST", "/v1/logs/sessions", logToInput(over.body.replaced[0]))).status).toBe(422);
    });
  });

  test("a review restore that isn't a timestamp is a 422", async () => {
    const r = await call("POST", "/v1/logs/sessions", {
      clientId,
      programId,
      date: "2026-11-12",
      review: { reviewedAt: "yesterday", trainerFeedback: null },
      sets: [{ programExerciseId: null, exerciseId: squatId, setNumber: 1, type: "working", reps: 8 }],
    });
    expect(r.status).toBe(422);
  });

  test("a cardio log round-trips too", async () => {
    const cardio = { modality: "Bike", durationMin: 30, hrZone: 2, distanceKm: 12.5, rpe: 6 };
    const first = await call("POST", "/v1/logs/sessions", { clientId, programId, date: "2026-11-04", kind: "cardio", cardio, sets: [] });
    expect(first.status).toBe(201);
    const again = await call("POST", "/v1/logs/sessions", logToInput(first.body));
    expect(again.status).toBe(201);
    expect(again.body.kind).toBe("cardio");
    expect(again.body.cardio).toEqual({ ...cardio, durationSec: 1800 });
    expect(again.body.date).toBe("2026-11-04");
  });
});
