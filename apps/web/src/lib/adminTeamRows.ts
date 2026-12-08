import type { TrainerAccount } from "$lib/api/admin";

/**
 * How Platform → Trainers reads a person's team rows (teams). An owner's invite that waits is not a
 * membership; a team-only row that never signed in and has no team row left is an owner's invite
 * cancelled (or declined) before its first sign-in — it lets no one in, and the admin may remove it.
 */

/** Team-only, signed in before, and in no team: they meet the "no team" page. */
export const strandedOf = (t: TrainerAccount): boolean => !!t.memberOnly && t.access !== "invited" && !(t.teams ?? []).length;

/** An owner's invite whose every team row is gone before the first sign-in: it can't sign in. */
export const leftoverInvite = (t: TrainerAccount): boolean => !!t.memberOnly && t.access === "invited" && !(t.teams ?? []).length;

/** People in each team by its owner's id — members only; an invite still waiting isn't one yet. */
export function teamSizesOf(trainers: TrainerAccount[]): Map<string, number> {
  const n = new Map<string, number>();
  for (const t of trainers) for (const m of t.teams ?? []) if (!m.invited) n.set(m.workspaceId, (n.get(m.workspaceId) ?? 0) + 1);
  return n;
}
