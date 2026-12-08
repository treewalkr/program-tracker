import { and, asc, eq } from "drizzle-orm";
import { db, teamMembers, trainers } from "@pt/db";
import type { MemberRole } from "@pt/shared";
import { teamHistory } from "./team-events";

/**
 * The owner's own team page (docs/teams-plan.md 4c): one read answers the team, its members and its
 * history, so Settings → Team makes one request however many people are in it.
 *
 * **No directory leak.** An owner invites by email; whether that email already had an account must
 * not show until the person answers. So an invite still waiting (`invited_at` set) shows only what
 * the owner typed — the email and the role — never the account's name, access or team-only flag,
 * and its history line carries the typed email alone.
 */

/** A member as the owner sees them. `name` is null while the invite waits (the owner only knows the email). */
export interface TeamMemberView {
  id: string;
  name: string | null;
  email: string;
  role: MemberRole;
  /** invited = the invite waits, or they never signed in; active = signed in; disabled = their access is off. */
  status: "invited" | "active" | "disabled";
  /** Works only in teams (no account of their own); false while the invite waits. */
  memberOnly: boolean;
  /** When they were added or invited. */
  since: string;
}

/** The account's team, when the account is one; null otherwise (making a team stays with the admin). */
export async function teamOf(trainerId: string): Promise<{ id: string; name: string; email: string } | null> {
  const [row] = await db
    .select({ id: trainers.id, name: trainers.teamName, email: trainers.email })
    .from(trainers)
    .where(eq(trainers.id, trainerId));
  const name = row?.name?.trim();
  return row && name ? { id: row.id, name, email: row.email } : null;
}

/** The team's members and invites, oldest first (one query). */
export async function teamMembersOf(workspaceId: string): Promise<TeamMemberView[]> {
  const rows = await db
    .select({
      id: trainers.id,
      name: trainers.name,
      email: trainers.email,
      googleSub: trainers.googleSub,
      disabledAt: trainers.disabledAt,
      memberOnly: trainers.memberOnly,
      role: teamMembers.role,
      invitedAt: teamMembers.invitedAt,
      createdAt: teamMembers.createdAt,
    })
    .from(teamMembers)
    .innerJoin(trainers, eq(trainers.id, teamMembers.memberTrainerId))
    .where(eq(teamMembers.workspaceTrainerId, workspaceId))
    .orderBy(asc(teamMembers.createdAt), asc(trainers.email));
  return rows.map((r) => {
    const waiting = r.invitedAt !== null;
    return {
      id: r.id,
      name: waiting ? null : r.name,
      email: r.email,
      role: r.role as MemberRole,
      status: waiting ? "invited" : r.disabledAt ? "disabled" : r.googleSub ? "active" : "invited",
      memberOnly: waiting ? false : r.memberOnly,
      since: r.createdAt.toISOString(),
    };
  });
}

/** What GET /v1/team answers, and every owner's change answers too, so the page swaps it in. */
export async function teamView(team: { id: string; name: string }) {
  const [members, events] = await Promise.all([teamMembersOf(team.id), teamHistory(team.id)]);
  return { team: { id: team.id, name: team.name }, members, events };
}

/** One row of the team, locked for the change (or undefined). */
export async function lockedMember(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], workspaceId: string, memberId: string) {
  const [row] = await tx
    .select({
      id: trainers.id,
      email: trainers.email,
      name: trainers.name,
      role: teamMembers.role,
      invitedAt: teamMembers.invitedAt,
    })
    .from(teamMembers)
    .innerJoin(trainers, eq(trainers.id, teamMembers.memberTrainerId))
    .where(and(eq(teamMembers.workspaceTrainerId, workspaceId), eq(teamMembers.memberTrainerId, memberId)))
    .for("update", { of: teamMembers });
  return row;
}

/** The person as a waiting invite's history line names them: the email the owner typed, nothing more. */
export const asInvited = (m: { id: string; email: string }) => ({ id: m.id, email: m.email, name: null });
