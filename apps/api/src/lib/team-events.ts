import { desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, teamMemberEvents, trainers } from "@pt/db";
import type { TeamEventAction } from "@pt/shared";

/**
 * A team's history (docs/teams-plan.md, 4b, 4c): every change to a team (the admin's, the owner's, a member's own) writes one row in the same
 * transaction as the change, so a refused or failed change writes none. The member's email and name
 * are copied onto the row so it still reads after the person is deleted.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface TeamEvent {
  workspaceId: string;
  action: TeamEventAction;
  actorId: string;
  /** The member the change is about (none for a team-wide change). */
  member?: { id: string; email: string; name: string | null };
  from?: string | null;
  to?: string | null;
}

/** Write events inside the caller's transaction. */
export async function recordTeamEvents(tx: Tx, events: TeamEvent[]): Promise<void> {
  if (!events.length) return;
  // a millisecond apart, so several from one change (added, then made team-only) read in order
  const at = Date.now();
  await tx.insert(teamMemberEvents).values(
    events.map((e, i) => ({
      createdAt: new Date(at + i),
      workspaceTrainerId: e.workspaceId,
      memberTrainerId: e.member?.id ?? null,
      memberEmail: e.member?.email ?? null,
      memberName: e.member?.name ?? null,
      action: e.action,
      fromValue: e.from ?? null,
      toValue: e.to ?? null,
      actorTrainerId: e.actorId,
    })),
  );
}

const actor = alias(trainers, "event_actor");

/** How many rows the history read answers: plenty for a team's life on one screen. */
export const HISTORY_LIMIT = 200;

/** One team's history, newest first, with who made each change (one query). */
export async function teamHistory(workspaceId: string) {
  const rows = await db
    .select({
      id: teamMemberEvents.id,
      action: teamMemberEvents.action,
      memberId: teamMemberEvents.memberTrainerId,
      memberEmail: teamMemberEvents.memberEmail,
      memberName: teamMemberEvents.memberName,
      from: teamMemberEvents.fromValue,
      to: teamMemberEvents.toValue,
      actorName: actor.name,
      at: teamMemberEvents.createdAt,
    })
    .from(teamMemberEvents)
    .leftJoin(actor, eq(actor.id, teamMemberEvents.actorTrainerId))
    .where(eq(teamMemberEvents.workspaceTrainerId, workspaceId))
    .orderBy(desc(teamMemberEvents.createdAt), desc(teamMemberEvents.id))
    .limit(HISTORY_LIMIT);
  return rows.map((r) => ({ ...r, action: r.action as TeamEventAction, at: r.at.toISOString() }));
}
