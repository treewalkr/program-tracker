import { Elysia } from "elysia";
import { and, asc, desc, eq, inArray, isNull, max, ne, sql } from "drizzle-orm";
import { chatMessages, clients, db, programs, sessionLogs } from "@pt/db";
import { planBlockPosition, STALE_PENDING_MS, type GenerationKind, type GenerationStatus } from "@pt/shared";
import { trainerContext } from "../lib/trainer-context";
import { PlanModel, PlanThreads } from "../models/plan";
import { ErrorBody } from "../models/shared";

/** The newest AI draft per member with its revision-chain length, in one recursive query. */
async function latestGenerations(trainerId: string, clientIds: string[]) {
  const ids = sql.join(clientIds.map((id) => sql`${id}`), sql`, `);
  const rows = await db.execute<{
    id: string;
    client_id: string;
    kind: GenerationKind;
    status: GenerationStatus;
    target_week: number | null;
    created_at: string | Date;
    version: number;
  }>(sql`
    with recursive latest as (
      select distinct on (client_id) id, client_id, kind, status, target_week, created_at
      from ai_generations
      where trainer_id = ${trainerId} and client_id in (${ids})
      order by client_id, created_at desc
    ), chain as (
      select l.id as leaf, g.parent_generation_id as parent, 1 as depth
      from latest l join ai_generations g on g.id = l.id
      union all
      select c.leaf, g.parent_generation_id, c.depth + 1
      from chain c join ai_generations g on g.id = c.parent
      where c.depth < 200
    )
    select l.*, (select max(depth) from chain where chain.leaf = l.id)::int as version
    from latest l`);
  return new Map(
    rows.map((r) => [
      r.client_id,
      {
        id: r.id,
        kind: r.kind,
        status: r.status,
        targetWeek: r.target_week,
        createdAt: new Date(r.created_at),
        version: Number(r.version),
      },
    ]),
  );
}

/**
 * The plan chat's thread list: every member who isn't archived with their program, newest AI draft
 * and last message time. Four set queries for the whole roster, never one per member.
 */
async function planThreads(trainerId: string, clientId?: string) {
  const roster = await db
    .select({ id: clients.id, name: clients.name, status: clients.status, sessionsPerWeek: clients.sessionsPerWeek })
    .from(clients)
    .where(and(eq(clients.trainerId, trainerId), ne(clients.status, "archived"), clientId ? eq(clients.id, clientId) : undefined))
    .orderBy(asc(clients.name));
  if (roster.length === 0) return [];
  const ids = roster.map((c) => c.id);

  const [progs, gens, last] = await Promise.all([
    db
      .selectDistinctOn([programs.clientId], {
        id: programs.id,
        clientId: programs.clientId,
        name: programs.name,
        status: programs.status,
        startsOn: programs.startsOn,
        activatedAt: programs.activatedAt,
        createdAt: programs.createdAt,
        plannedWeeks: sql<number>`jsonb_array_length(${programs.sessions})::int`,
        // The legacy anchor (no startsOn) reads the program's first log.
        firstLog: sql<string | null>`case when ${programs.startsOn} is null then (select min(${sessionLogs.date})::text from ${sessionLogs} where ${sessionLogs.programId} = ${programs.id}) end`,
      })
      .from(programs)
      .where(and(eq(programs.trainerId, trainerId), inArray(programs.clientId, ids)))
      .orderBy(
        programs.clientId,
        sql`case ${programs.status} when 'active' then 0 when 'draft' then 1 else 2 end`,
        desc(programs.createdAt),
      ),
    latestGenerations(trainerId, ids),
    db
      .select({ clientId: chatMessages.clientId, at: max(chatMessages.createdAt) })
      .from(chatMessages)
      .where(and(inArray(chatMessages.clientId, ids), isNull(chatMessages.hiddenAt)))
      .groupBy(chatMessages.clientId),
  ]);

  const programOf = new Map(progs.map((p) => [p.clientId, p]));
  const lastOf = new Map(last.map((m) => [m.clientId, m.at]));
  const now = Date.now();
  return roster.map((c) => {
    const p = programOf.get(c.id);
    const g = gens.get(c.id) ?? null;
    let program = null;
    if (p) {
      const plannedWeeks = Number(p.plannedWeeks);
      const pos =
        p.status === "active"
          ? planBlockPosition(
              { id: p.id, startsOn: p.startsOn, activatedAt: p.activatedAt?.toISOString() ?? null, createdAt: p.createdAt.toISOString(), plannedWeeks },
              p.firstLog,
              now,
            )
          : null;
      program = {
        id: p.id,
        name: p.name,
        status: p.status,
        startsOn: p.startsOn,
        plannedWeeks,
        week: pos?.week ?? null,
        endsOn: pos?.endsOn ?? null,
      };
    }
    return { client: c, program, generation: g, pending: g?.status === "pending" && now - g.createdAt.getTime() < STALE_PENDING_MS, lastMessageAt: lastOf.get(c.id) ?? null };
  });
}

export const planRoutes = new Elysia({ prefix: "/v1/plan", tags: ["plan"] })
  .use(trainerContext)
  .get(
    "/threads",
    ({ query, trainerId }) => planThreads(trainerId, query.clientId),
    {
      feature: "plan_chat",
      // it describes the drafts, so it needs what reading them does (the web keeps an assistant off /plan)
      requires: "ai.use",
      query: PlanModel.threadsQuery,
      response: { 200: PlanThreads, 404: ErrorBody },
      detail: {
        summary: "The plan chat's thread list",
        description:
          "Each member who isn't archived, with their program (active, else newest draft, else newest archived), newest AI draft and its version, and last message time. 404 while plan chat is off for this account (the plan_chat flag, or the trainer's override); 403 without ai.use, like the drafts.",
      },
    },
  );
