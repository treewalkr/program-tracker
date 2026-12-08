import { afterAll, describe, expect, test } from "bun:test";
import { desc, eq, inArray, like } from "drizzle-orm";
import { clients, db, llmBlobs, llmCalls, programs, trainers } from "@pt/db";
import { addDays, localDateOf, type ProgramWeek } from "@pt/shared";
import { assertTestDatabaseUrl } from "./testing/test-db";
import { getDefaultTrainerId } from "./lib/trainer";
import { app } from "./app";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select().from(trainers).limit(1);
  dbUp = true;
} catch {
  console.warn("Postgres unreachable — skipping next-block length tests");
}

const post = async (path: string, body: unknown) => {
  const res = await app.handle(
    new Request(`http://local${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};

/** The prompt text and context of the call that drafted `generationId`. */
async function promptOf(generationId: string) {
  const [c] = await db.select().from(llmCalls).where(eq(llmCalls.generationId, generationId)).orderBy(desc(llmCalls.createdAt)).limit(1);
  const blobs = await db.select().from(llmBlobs).where(inArray(llmBlobs.sha256, c.requestBlobIds.map((r) => r.sha)));
  const bySha = new Map(blobs.map((b) => [b.sha256, b.content]));
  return { text: c.requestBlobIds.map((r) => bySha.get(r.sha) ?? "").join("\n"), context: c.context as Record<string, any> };
}

const TAG = `ZZ NextBlock ${Date.now()}`;
const week = (n: number): ProgramWeek => ({
  week: n,
  sessions: [{ id: crypto.randomUUID(), name: `Full body ${n}`, seq: 1, weekday: 1, order: 0, kind: "exercises", exercises: [] }],
});
const phasing = (plannedWeeks: number) => ({
  plannedWeeks,
  phase: "accumulation",
  weeks: Array.from({ length: plannedWeeks }, (_, i) => ({ week: i + 1, directive: "base" as const })),
});

/** An active program with `written` weeks and a block plan of `planned`; Week 1 started 15 days ago (week 3 now). */
async function programFor(written: number, planned: number | null) {
  const me = await getDefaultTrainerId();
  const [client] = await db.insert(clients).values({ trainerId: me, name: `${TAG} ${written}/${planned}`, sessionsPerWeek: 3 }).returning();
  const [program] = await db
    .insert(programs)
    .values({
      trainerId: me,
      clientId: client.id,
      name: "Base",
      status: "active",
      startsOn: addDays(localDateOf(Date.now()), -15),
      activatedAt: new Date(),
      sessions: Array.from({ length: written }, (_, i) => week(i + 1)),
      phasing: planned ? phasing(planned) : null,
    })
    .returning();
  return { clientId: client.id, programId: program.id };
}

afterAll(async () => {
  if (dbUp) await db.delete(clients).where(like(clients.name, `${TAG}%`));
});

describe.skipIf(!dbUp)("the block's length on the AI paths (#3)", () => {
  test("the weekly prompt counts the written weeks, not a longer block plan", async () => {
    const { clientId, programId } = await programFor(6, 8);
    const res = await post("/v1/ai/generate", { clientId, basedOnProgramId: programId, targetWeek: 4, providerId: "mock" });
    expect(res.status).toBe(201);
    const { text, context } = await promptOf(res.body.id);
    expect(context.plannedWeeks).toBe(6);
    expect(text).toContain("week 4 of 6");
    expect(text).not.toContain("week 4 of 8");
  });
});
