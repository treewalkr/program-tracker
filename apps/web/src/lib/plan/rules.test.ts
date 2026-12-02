import { describe, expect, test } from "bun:test";
import type { CoachingRuleDto } from "$lib/api/types";
import { activeRulesFor, ruleDecided, ruleOrigin, upsertRule } from "./rules";
import { threadRules } from "./thread";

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
  test("only active rules, in the prompt's order: this member's first, then all members', newest first; other members' and waiting ones left out", () => {
    const rules = [
      rule("old-all", { createdAt: "2026-11-01T10:00:00.000Z" }),
      rule("ada", { clientId: "c1" }),
      rule("new-all", { createdAt: "2026-12-02T10:00:00.000Z" }),
      rule("boon", { clientId: "c2" }),
      rule("waiting", { clientId: "c1", status: "proposed" }),
      rule("retired", { status: "retired" }),
    ];
    const got = activeRulesFor(rules, "c1");
    expect(got.member.map((r) => r.id)).toEqual(["ada"]);
    expect(got.all.map((r) => r.id)).toEqual(["new-all", "old-all"]);
    expect(got.count).toBe(3);
    expect(got.left).toBe(0);
  });

  test("up to the prompt's 30: the member's own fill it first, the oldest all-member rules are left", () => {
    const day = (i: number) => `2026-11-${String(i + 1).padStart(2, "0")}T10:00:00.000Z`;
    const mine = Array.from({ length: 25 }, (_, i) => rule(`m${i}`, { clientId: "c1", createdAt: day(i) }));
    const everyone = Array.from({ length: 8 }, (_, i) => rule(`a${i}`, { createdAt: day(i) }));
    const got = activeRulesFor([...everyone, ...mine], "c1");
    expect(got.member).toHaveLength(25);
    expect(got.all.map((r) => r.id)).toEqual(["a7", "a6", "a5", "a4", "a3"]);
    expect(got.count).toBe(30);
    expect(got.left).toBe(3);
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

describe("ruleDecided", () => {
  test("a waiting card from an earlier visit stays in the thread when dismissed or kept for all members", () => {
    const waiting = rule("w", { clientId: "c1", source: "chat", status: "proposed" });
    const start = { rules: [waiting], here: {} as Record<string, string[]> };
    expect(threadRules(start.rules, "c1", new Set(start.here.c1 ?? [])).map((r) => r.id)).toEqual(["w"]);

    const dismissed = ruleDecided(start.rules, start.here, "c1", { ...waiting, status: "retired" });
    expect(threadRules(dismissed.rules, "c1", new Set(dismissed.here.c1)).map((r) => `${r.id}:${r.status}`)).toEqual(["w:retired"]);

    const forAll = ruleDecided(start.rules, start.here, "c1", { ...waiting, status: "active", clientId: null });
    expect(threadRules(forAll.rules, "c1", new Set(forAll.here.c1)).map((r) => `${r.id}:${r.clientId}`)).toEqual(["w:null"]);
  });

  test("adds the id once, and only to that member", () => {
    const r = rule("a", { clientId: "c1" });
    const once = ruleDecided([], { c2: ["x"] }, "c1", r);
    const twice = ruleDecided(once.rules, once.here, "c1", { ...r, status: "retired" });
    expect(twice.here).toEqual({ c2: ["x"], c1: ["a"] });
    expect(twice.rules.map((x) => `${x.id}:${x.status}`)).toEqual(["a:retired"]);
  });
});
