import { describe, expect, test } from "bun:test";
import type { CoachingRuleDto } from "$lib/api/types";
import { activeRulesFor, ruleOrigin, upsertRule } from "./rules";

const rule = (id: string, over: Partial<CoachingRuleDto> = {}): CoachingRuleDto => ({
  id,
  clientId: null,
  clientName: null,
  text: id,
  category: "style",
  status: "active",
  source: "manual",
  appliedCount: 0,
  violatedCount: 0,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  ...over,
});

describe("activeRulesFor", () => {
  test("only active rules: all members' first, then this member's, newest first; other members' and waiting ones left out", () => {
    const rules = [
      rule("old-all", { createdAt: "2026-11-01T10:00:00.000Z" }),
      rule("ada", { clientId: "c1" }),
      rule("new-all", { createdAt: "2026-12-02T10:00:00.000Z" }),
      rule("boon", { clientId: "c2" }),
      rule("waiting", { clientId: "c1", status: "proposed" }),
      rule("retired", { status: "retired" }),
    ];
    const got = activeRulesFor(rules, "c1");
    expect(got.all.map((r) => r.id)).toEqual(["new-all", "old-all"]);
    expect(got.member.map((r) => r.id)).toEqual(["ada"]);
    expect(got.count).toBe(3);
  });
});

describe("ruleOrigin / upsertRule", () => {
  test("where a rule came from", () => {
    expect(ruleOrigin({ source: "note" })).toBe("from a note");
    expect(ruleOrigin({ source: "chat" })).toBe("from chat");
    expect(ruleOrigin({ source: "manual" })).toBe("written by you");
  });

  test("a changed rule replaces its old copy in place; a new one goes first", () => {
    const list = [rule("a"), rule("b")];
    expect(upsertRule(list, rule("b", { status: "retired" })).map((r) => `${r.id}:${r.status}`)).toEqual(["a:active", "b:retired"]);
    expect(upsertRule(list, rule("c")).map((r) => r.id)).toEqual(["c", "a", "b"]);
  });
});
