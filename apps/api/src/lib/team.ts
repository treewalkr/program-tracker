import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, teamMembers, trainers } from "@pt/db";
import { isMemberRole, TEAM_LIMIT_ERRORS, TEAM_MAX_PEOPLE, TEAM_MAX_WAITING_INVITES, type MemberRole } from "@pt/shared";
import { recordTeamEvents, teamHistory } from "./team-events";
import type { TeamPerson } from "./workspace";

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

/** An owner's invite waiting for this person: the team, the role offered, who sent it. */
export interface TeamInvite {
  workspaceId: string;
  /** The team's name. */
  name: string;
  role: MemberRole;
  /** Who invited them (the owner, or the admin during a view); null once that account is gone. */
  invitedBy: string | null;
  at: string;
}

const inviter = alias(trainers, "inviter");

/**
 * The invites this person may answer now: waiting rows in a live team (owner enabled, still a team,
 * a known role), oldest first. None for a platform account: they never join a team, so their invites
 * stay unanswerable. The caller checks the `teams` flag.
 */
export async function invitesOf(person: TeamPerson, workspaceId?: string): Promise<TeamInvite[]> {
  if (person.platform) return [];
  const rows = await db
    .select({
      workspaceId: teamMembers.workspaceTrainerId,
      name: trainers.teamName,
      role: teamMembers.role,
      invitedBy: inviter.name,
      at: teamMembers.invitedAt,
    })
    .from(teamMembers)
    .innerJoin(trainers, eq(trainers.id, teamMembers.workspaceTrainerId))
    .leftJoin(inviter, eq(inviter.id, teamMembers.addedBy))
    .where(
      and(
        eq(teamMembers.memberTrainerId, person.id),
        workspaceId ? eq(teamMembers.workspaceTrainerId, workspaceId) : undefined,
        isNotNull(teamMembers.invitedAt),
        isNull(trainers.disabledAt),
        isNotNull(trainers.teamName),
      ),
    )
    .orderBy(asc(teamMembers.invitedAt));
  return rows.flatMap((r) =>
    r.name?.trim() && isMemberRole(r.role) && r.at && r.workspaceId !== person.id
      ? [{ workspaceId: r.workspaceId, name: r.name.trim(), role: r.role, invitedBy: r.invitedBy, at: r.at.toISOString() }]
      : [],
  );
}

/**
 * Answer one invite: accept (a member from now on) or decline (the row goes). One history line,
 * the person its actor. false = no such invite waiting (the caller has checked it is answerable).
 */
export async function answerInvite(personId: string, workspaceId: string, accept: boolean): Promise<boolean> {
  return db.transaction(async (tx) => {
    const current = await lockedMember(tx, workspaceId, personId);
    if (!current?.invitedAt) return false;
    const where = and(eq(teamMembers.workspaceTrainerId, workspaceId), eq(teamMembers.memberTrainerId, personId));
    if (accept) {
      await tx.update(teamMembers).set({ invitedAt: null }).where(where);
      await recordTeamEvents(tx, [{ workspaceId, action: "invite_accepted", actorId: personId, member: current, to: current.role }]);
    } else {
      await tx.delete(teamMembers).where(where);
      await recordTeamEvents(tx, [{ workspaceId, action: "invite_declined", actorId: personId, member: asInvited(current), from: current.role }]);
    }
    return true;
  });
}

/**
 * A team-only person's first sign-in accepts the invite that made their row — the oldest one
 * waiting: signing in is how they say yes to it. Any other owner's invite of the same email waits
 * for Join / Decline in the app, as an existing trainer's does. The caller checks the flag and that
 * this is a team-only row's first sign-in; nothing is accepted when that oldest invite can't be
 * answered now (the owner's access off, the team closed).
 */
export async function acceptOnFirstSignIn(person: TeamPerson): Promise<void> {
  const [oldest] = await db
    .select({ workspaceId: teamMembers.workspaceTrainerId })
    .from(teamMembers)
    .where(and(eq(teamMembers.memberTrainerId, person.id), isNotNull(teamMembers.invitedAt)))
    .orderBy(asc(teamMembers.invitedAt))
    .limit(1);
  if (!oldest || !(await invitesOf(person, oldest.workspaceId)).length) return;
  await answerInvite(person.id, oldest.workspaceId, true);
}

/**
 * Whether one more person fits in the team: an invite also needs room among the invites waiting.
 * Locks the owner's row first, so two adds at once count one after the other. null = it fits, else
 * the refusal (the same whatever the email).
 */
export async function teamLimitProblem(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], workspaceId: string, invite: boolean): Promise<string | null> {
  await tx.select({ id: trainers.id }).from(trainers).where(eq(trainers.id, workspaceId)).for("update");
  const rows = await tx.select({ invitedAt: teamMembers.invitedAt }).from(teamMembers).where(eq(teamMembers.workspaceTrainerId, workspaceId));
  if (rows.length >= TEAM_MAX_PEOPLE) return TEAM_LIMIT_ERRORS.full;
  if (invite && rows.filter((r) => r.invitedAt).length >= TEAM_MAX_WAITING_INVITES) return TEAM_LIMIT_ERRORS.invites;
  return null;
}
