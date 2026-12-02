import type { CoachingRuleDto } from "$lib/api/types";

/**
 * The coaching rules a member's drafts get, as the plan chat shows them (Read rules, a kept rule's
 * card): only active rules reach a prompt, all-member rules first, then the member's own, each
 * newest first, as the API sends them (`loadActiveRules`).
 */
export function activeRulesFor(rules: readonly CoachingRuleDto[], clientId: string): { all: CoachingRuleDto[]; member: CoachingRuleDto[]; count: number } {
  const on = [...rules].filter((r) => r.status === "active").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const all = on.filter((r) => r.clientId === null);
  const member = on.filter((r) => r.clientId === clientId);
  return { all, member, count: all.length + member.length };
}

/** Where a rule came from, in the rules list's words. */
export function ruleOrigin(r: Pick<CoachingRuleDto, "source">): string {
  return r.source === "note" ? "from a note" : r.source === "chat" ? "from chat" : "written by you";
}

/** The list with this rule in it: replaced in place when it is there, else added first (newest). */
export function upsertRule(rules: readonly CoachingRuleDto[], rule: CoachingRuleDto): CoachingRuleDto[] {
  return rules.some((r) => r.id === rule.id) ? rules.map((r) => (r.id === rule.id ? rule : r)) : [rule, ...rules];
}

/** A rule decided in the thread (kept, dismissed, reworded): the list with its new copy. */
export function ruleDecided(
  rules: readonly CoachingRuleDto[],
  here: Readonly<Record<string, string[]>>,
  _clientId: string,
  rule: CoachingRuleDto,
): { rules: CoachingRuleDto[]; here: Record<string, string[]> } {
  return { rules: upsertRule(rules, rule), here: { ...here } };
}
