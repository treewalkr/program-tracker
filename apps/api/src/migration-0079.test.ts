import { afterAll, describe, expect, test } from "bun:test";
import { eq, inArray, sql } from "drizzle-orm";
import { aiGenerations, clients, db, programs, trainers, trainingGoals } from "@pt/db";
import { assertTestDatabaseUrl } from "./testing/test-db";

assertTestDatabaseUrl(process.env.DATABASE_URL);

let dbUp = false;
try {
  await db.select().from(trainers).limit(1);
  dbUp = true;
} catch {
  dbUp = false;
}

const created: string[] = [];
afterAll(async () => {
  if (dbUp && created.length) await db.delete(trainers).where(inArray(trainers.id, created));
});

async function trainer() {
  const [t] = await db
    .insert(trainers)
    .values({ name: "ZZ-TEST 0079", email: `zz-test-0079-${crypto.randomUUID()}@example.com` })
    .returning();
  created.push(t.id);
  return t.id;
}

describe.skipIf(!dbUp)("migration 0079: training goals", () => {
  test("the previous API's inserts, which know no goal, still work and leave nulls", async () => {
    const trainerId = await trainer();
    const [client] = await db.insert(clients).values({ trainerId, name: "ZZ goal" }).returning();
    // the columns v0.1.64 names, and nothing newer
    const [program] = await db.execute<{ id: string }>(sql`
      insert into programs (trainer_id, client_id, name, description, status, version, created_from_program_id, ai_assisted, sessions, phasing, direction, approved_by)
      values (${trainerId}, ${client.id}, 'Old block', null, 'draft', 1, null, false, '[]'::jsonb, null, null, null) returning id`);
    const [gen] = await db.execute<{ id: string }>(sql`
      insert into ai_generations (trainer_id, client_id, based_on_program_id, kind, direction, instructions, provider_id, model, effort, status)
      values (${trainerId}, ${client.id}, ${program.id}, 'block', null, null, 'mock', 'mock', null, 'pending') returning id`);
    const [p] = await db.select().from(programs).where(eq(programs.id, program.id));
    expect([p.goalId, p.goalName]).toEqual([null, null]);
    const [g] = await db.select().from(aiGenerations).where(eq(aiGenerations.id, gen.id));
    expect(g.goalId).toBeNull();
  });

  test("a goal name is unique per trainer in any letter case, not across trainers", async () => {
    const [a, b] = [await trainer(), await trainer()];
    await db.insert(trainingGoals).values({ trainerId: a, name: "Marathon" });
    await db.insert(trainingGoals).values({ trainerId: b, name: "marathon" });
    const again = await db.insert(trainingGoals).values({ trainerId: a, name: "MARATHON" }).onConflictDoNothing().returning();
    expect(again).toEqual([]);
  });
});
