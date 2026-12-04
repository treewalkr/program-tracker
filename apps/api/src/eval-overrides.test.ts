import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EVAL_OVERRIDES } from "../evals/block/overrides";
import { loadFixtures } from "./lib/eval-fixture";
import { applyOverrides, type EvalOverrides } from "./lib/eval-overrides";

const synthetic = loadFixtures(join(import.meta.dir, "__fixtures__", "eval-synthetic"));
const COMMITTED_DIR = join(import.meta.dir, "..", "evals", "block");
const distinctDates = (log: string | null | undefined) => new Set((log ?? "").match(/^\d{4}-\d{2}-\d{2}(?= )/gm) ?? []).size;

describe("eval fixture overrides", () => {
  const overrides: EvalOverrides = {
    byClient: {
      "Mara Quillon": {
        client: { goals: "Invented goal.", age: 40 },
        replace: [{ pattern: "\\bleft(?=[\\s-]+knee)", flags: "gi", to: "right" }],
        log: [
          { date: "2026-01-05", session: "Session 1 (Lower)", energy: 7, sets: [["Back Squat", 60, 5, 7], ["Back Squat", 60, 5, 7.5], ["Hip CARs", null, 8, null]] },
          {
            date: "2026-01-08",
            session: "Session 2 (Upper)",
            sets: [["Bench Press", 40, 8, 8]],
            flags: [{ exercise: "Seated Cable Row", kind: "skipped", reason: "time", note: "Ran out of time." }],
          },
        ],
      },
    },
  };
  const mara = synthetic.fixtures.find((f) => f.id === "b6-same")!;

  test("client fields, text rewrites (case kept) and an invented log rendered as loadContext would", () => {
    const out = applyOverrides(mara, synthetic.catalog, overrides);
    expect(out.context.client).toMatchObject({ goals: "Invented goal.", age: 40, name: "Mara Quillon" });
    expect(out.context.client.limitations).toStartWith("Right knee gets sore");
    expect(out.context.trainingLog).toContain("2026-01-08 Session 2 (Upper): Bench Press 40×8@8 | skipped (time) Seated Cable Row “Ran out of time.”");
    expect(out.context.trainingLog).toContain("2026-01-05 Session 1 (Lower): Back Squat 60×5@7, 60×5@7.5; Hip CARs bw×8 | energy 7/10");
    expect(out.context.history.map((h) => h.exerciseName)).toEqual(["Back Squat", "Hip CARs", "Bench Press"]);
    expect(out.context.chainBalance).toStartWith("sets touching each chain: Intrinsic ");
  });

  test("applying twice changes nothing; other clients are untouched; an unknown exercise is refused", () => {
    const once = applyOverrides(mara, synthetic.catalog, overrides);
    expect(applyOverrides(once, synthetic.catalog, overrides)).toEqual(once);
    const tobin = synthetic.fixtures.find((f) => f.context.client.name === "Tobin Arkwright")!;
    expect(applyOverrides(tobin, synthetic.catalog, overrides)).toBe(tobin);
    const bad: EvalOverrides = { byClient: { "Mara Quillon": { log: [{ date: "2026-01-05", session: "Session 1", sets: [["Not An Exercise", 10, 5, 7]] }] } } };
    expect(() => applyOverrides(mara, synthetic.catalog, bad)).toThrow('"Not An Exercise" is not in this case\'s catalog');
  });

  test("the owner's invented log for Mara spans 20+ dates with a missed week and skipped exercises", () => {
    const log = EVAL_OVERRIDES.byClient["Mara Quillon"].log!;
    expect(new Set(log.map((s) => s.date)).size).toBeGreaterThanOrEqual(20);
    expect(log.some((s) => s.date.startsWith("2026-01-2") && s.date > "2026-01-25")).toBe(false); // week of 26 Jan missed
    expect(log.flatMap((s) => s.flags ?? []).filter((f) => f.kind === "skipped")).toHaveLength(2);
    expect(log.every((s) => s.date >= "2026-01-05")).toBe(true);
  });
});

describe.skipIf(!existsSync(join(COMMITTED_DIR, "cases")))("the committed frozen cases carry the overrides", () => {
  const suite = existsSync(join(COMMITTED_DIR, "cases")) ? loadFixtures(COMMITTED_DIR) : synthetic;

  test("every case is already as overrides.ts makes it", () => {
    for (const f of suite.fixtures) expect({ id: f.id, f: applyOverrides(f, suite.catalog, EVAL_OVERRIDES) }).toEqual({ id: f.id, f });
  });

  test("Tobin's text is the invented one: no old weight figures, one knee side", () => {
    const tobin = suite.fixtures.filter((f) => f.context.client.name === "Tobin Arkwright");
    expect(tobin.length).toBeGreaterThan(0);
    for (const f of tobin) {
      const text = readFileSync(join(COMMITTED_DIR, "cases", `${f.id}.json`), "utf8");
      expect(`${f.context.client.goals} ${f.context.client.limitations}`).not.toMatch(/84/);
      expect(text).not.toMatch(/\b84\s?kg\b/i);
      expect(text).not.toMatch(/\bright[\s-]+knee/i);
      expect(f.context.client.goals).toBe(EVAL_OVERRIDES.byClient["Tobin Arkwright"].client!.goals as string);
    }
  });

  test("Mara's log is the invented one, 20+ distinct dates", () => {
    const mara = suite.fixtures.filter((f) => f.context.client.name === "Mara Quillon");
    expect(mara.length).toBeGreaterThan(0);
    for (const f of mara) expect(distinctDates(f.context.trainingLog)).toBeGreaterThanOrEqual(20);
  });
});
