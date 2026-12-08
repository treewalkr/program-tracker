import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { clients, db, programs, signalOutbox, signalSnoozes, trainers } from "@pt/db";
import { addDays, localDateOf } from "@pt/shared";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { openSignals, queueSignalsForOutbox } from "./lib/signals-service";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select({ id: trainers.id }).from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping block-ended signal tests");
}

const RUN = `block-ended-${Date.now()}`;

describe.skipIf(!dbUp)("Block ended has its own signal id (#2)", () => {
  let trainerId = "";
  let clientId = "";
  let programId = "";

  beforeAll(async () => {
    const [tr] = await db.insert(trainers).values({ name: "Coach End", email: `${RUN}@coach.dev` }).returning();
    trainerId = tr.id;
    const [c] = await db.insert(clients).values({ trainerId, name: "Fah" }).returning();
    clientId = c.id;
    // one written week that started two weeks ago: the block ended a week ago
    const session = { id: crypto.randomUUID(), name: "Full body", seq: 1, order: 0, weekday: 1, kind: "exercises", exercises: [] };
    const [p] = await db
      .insert(programs)
      .values({
        trainerId,
        clientId,
        name: "Fah block",
        status: "active",
        activatedAt: new Date(Date.now() - 14 * 86400_000),
        startsOn: addDays(localDateOf(Date.now()), -14),
        phasing: { plannedWeeks: 1, phase: "accumulation", nextPhase: "intensification" },
        sessions: [{ week: 1, sessions: [session] }] as never,
      })
      .returning();
    programId = p.id;
  });
  afterAll(async () => {
    await db.delete(signalOutbox).where(eq(signalOutbox.signalId, `block-ended:${programId}`));
    await db.delete(trainers).where(eq(trainers.id, trainerId));
  });

  test("a snooze on the milder block-ending card doesn't hide Block ended", async () => {
    await db.insert(signalSnoozes).values({ signalId: `block-ending:${programId}`, trainerId, snoozedUntil: new Date(Date.now() + 7 * 86400_000) });
    const open = await openSignals(trainerId);
    const ended = open.find((s) => s.programId === programId && s.kind === "block-ending");
    expect(ended?.id).toBe(`block-ended:${programId}`);
    expect(ended?.severity).toBe("urgent");
    expect(ended?.title).toStartWith("Block ended");
  });

  test("the outbox takes the ended signal once, however often it runs", async () => {
    await queueSignalsForOutbox(trainerId, clientId);
    await queueSignalsForOutbox(trainerId, clientId);
    const rows = await db.select().from(signalOutbox).where(eq(signalOutbox.signalId, `block-ended:${programId}`));
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe("block-ending");
    expect(rows[0].payload).toMatchObject({ severity: "urgent", programId, clientId });
  });
});
