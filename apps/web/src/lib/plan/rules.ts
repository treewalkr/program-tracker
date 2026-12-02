import { COACHING_RULES_PROMPT_LIMIT } from "@pt/shared";
import type { CoachingRuleDto } from "$lib/api/types";

/** A member's active coaching rules as the AI gets them (`activeRulesFor`). */
export interface ActiveRulesView {
  all: CoachingRuleDto[];
  member: CoachingRuleDto[];
  /** The rules a draft gets: at most `COACHING_RULES_PROMPT_LIMIT`. */
  count: number;
  /** Active rules past the limit, which no draft gets. */
  left: number;
}

/**
 * The coaching rules a member's drafts get, as the plan chat shows them (Read rules, a kept rule's
 * card), in the prompt's order (`loadActiveRules`): only active rules, the member's own first,
 * then all members', each newest first, up to `COACHING_RULES_PROMPT_LIMIT`; the rest are `left`.
 */
export function activeRulesFor(rules: readonly CoachingRuleDto[], clientId: string): ActiveRulesView {
  const on = [...rules].filter((r) => r.status === "active").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const sent = [...on.filter((r) => r.clientId === clientId), ...on.filter((r) => r.clientId === null)];
  const kept = sent.slice(0, COACHING_RULES_PROMPT_LIMIT);
  return {
    member: kept.filter((r) => r.clientId === clientId),
    all: kept.filter((r) => r.clientId === null),
    count: kept.length,
    left: sent.length - kept.length,
  };
}

/** Where a rule came from, in the rules list's words. */
export function ruleOrigin(r: Pick<CoachingRuleDto, "source">): string {
  return r.source === "note" ? "from a note" : r.source === "chat" ? "from chat" : "written by you";
}

/** The list with this rule in it: replaced in place when it is there, else added first (newest). */
export function upsertRule(rules: readonly CoachingRuleDto[], rule: CoachingRuleDto): CoachingRuleDto[] {
  return rules.some((r) => r.id === rule.id) ? rules.map((r) => (r.id === rule.id ? rule : r)) : [rule, ...rules];
}

/**
 * A rule learned or decided on this visit: the list with its new copy (`upsertRule`), and the
 * member's visit set with its id, so its card stays in the thread whatever became of it
 * (`threadRules`): a card from an earlier visit, dismissed or kept for all members, would
 * otherwise drop out of the thread under the trainer's hand.
 */
export function ruleDecided(
  rules: readonly CoachingRuleDto[],
  here: Readonly<Record<string, string[]>>,
  clientId: string,
  rule: CoachingRuleDto,
): { rules: CoachingRuleDto[]; here: Record<string, string[]> } {
  const mine = here[clientId] ?? [];
  return { rules: upsertRule(rules, rule), here: { ...here, [clientId]: mine.includes(rule.id) ? mine : [...mine, rule.id] } };
}
