import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { db } from "@pt/db";
import { loadFixtures } from "./lib/eval-fixture";
import { SpendCap, callCostUsd } from "./lib/eval-price";
import { runEval } from "./lib/eval-run";

const SYNTHETIC = join(import.meta.dir, "__fixtures__", "eval-synthetic");
const COMMITTED = join(import.meta.dir, "..", "evals", "block");
const suiteDirs = [SYNTHETIC, ...(existsSync(join(COMMITTED, "cases")) ? [COMMITTED] : [])];

const origFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = origFetch;
});

describe("eval:block runner on the mock provider", () => {
  for (const dir of suiteDirs)
    test(`every case of ${dir.split("/apps/api/")[1]} runs and scores, with no network and no database`, async () => {
      let fetches = 0;
      globalThis.fetch = (async () => {
        fetches++;
        throw new Error("no network in eval tests");
      }) as unknown as typeof fetch;
      const spies = (["select", "insert", "update", "delete", "execute", "transaction"] as const).map((m) => spyOn(db, m));
      try {
        const suite = loadFixtures(dir);
        const result = await runEval({ suite, provider: "mock", runs: 1, concurrency: 4, capUsd: 3 });
        expect(Object.keys(result.cases).sort()).toEqual(suite.fixtures.map((f) => f.id).sort());
        expect(Object.keys(result.cases).length).toBeGreaterThanOrEqual(4);
        for (const [id, c] of Object.entries(result.cases)) {
          expect({ id, runs: c.runs.length }).toEqual({ id, runs: 1 });
          const r = c.runs[0];
          expect({ id, ok: r.ok, firstTry: r.firstTry, failure: r.failure }).toEqual({ id, ok: true, firstTry: true, failure: null });
          expect(r.score).toMatchObject({ weeksOk: true, rotationOk: true, jumps: 0 });
          if (c.kind === "fill") expect(r.score!.lockedOk).toBe(true);
        }
        expect(result).toMatchObject({ provider: "mock", model: "mock-draft-v1", costUsd: 0, stoppedByCap: false });
        expect(fetches).toBe(0);
        for (const s of spies) expect(s).not.toHaveBeenCalled();
      } finally {
        for (const s of spies) s.mockRestore();
      }
    });

  test("a fill's own weeks count as kept when the role check labels them", async () => {
    const suite = loadFixtures(SYNTHETIC);
    const fill = structuredClone(suite.fixtures.find((f) => f.id === "fill-ab")!);
    // The trainer left the roles blank: the role check fills them in on every week, the trainer's included.
    for (const w of fill.fill!.program.sessions) for (const s of w.sessions) for (const e of s.exercises) delete e.role;
    const result = await runEval({ suite: { ...suite, fixtures: [fill] }, provider: "mock", runs: 1, concurrency: 1, capUsd: 3 });
    const run = result.cases["fill-ab"].runs[0];
    expect(run.ok).toBe(true);
    expect(run.draft!.weeks[0].sessions[0].exercises[0].role).toBeDefined();
    expect(run.score!.lockedOk).toBe(true);
  });

  test("the spend cap stops starting runs once spend plus the in-flight worst case would pass it", async () => {
    const suite = loadFixtures(SYNTHETIC);
    // Priced so one mock attempt's worst case (4096 output tokens) is US$1, a run (2 attempts) US$2.
    const price = { inputPerM: 0, cachedInputPerM: 0, outputPerM: 1e6 / 4096 };
    const result = await runEval({ suite, provider: "mock", runs: 1, concurrency: 4, capUsd: 5, price });
    const runs = Object.values(result.cases).flatMap((c) => c.runs);
    expect(runs.filter((r) => !r.skipped)).toHaveLength(2);
    expect(runs.filter((r) => r.skipped).map((r) => r.failure)).toEqual(["spend cap", "spend cap"]);
    expect(result.stoppedByCap).toBe(true);
  });
});

describe("spend cap", () => {
  test("counts real spend and the worst case of calls in flight", () => {
    const cap = new SpendCap(3);
    expect(cap.tryStart(1.5)).toBe(true);
    expect(cap.tryStart(1.5)).toBe(true);
    expect(cap.tryStart(0.01)).toBe(false); // 0 spent + 3 in flight
    cap.finish(1.5, 0.4);
    expect(cap.tryStart(1.5)).toBe(false); // 0.4 spent + 1.5 in flight + 1.5 = 3.4
    expect(cap.tryStart(1.1)).toBe(true); // = 3.0
    expect(cap.tryStart(0.01)).toBe(false);
    expect(cap.spentUsd).toBeCloseTo(0.4);
  });

  test("a call's cost bills cached input at the cache rate", () => {
    const price = { inputPerM: 1, cachedInputPerM: 0.1, outputPerM: 2 };
    expect(callCostUsd(price, { tokensIn: 1_000_000, tokensCached: 500_000, tokensOut: 1_000_000 })).toBeCloseTo(0.5 + 0.05 + 2);
    expect(callCostUsd(price, { tokensIn: null, tokensCached: null, tokensOut: null })).toBe(0);
  });
});

describe("eval:block script", () => {
  test("runs on the mock with DATABASE_URL unset and writes its report", () => {
    const out = mkdtempSync(join(tmpdir(), "pt-eval-test-"));
    try {
      const env = { ...process.env };
      delete env.DATABASE_URL;
      const proc = Bun.spawnSync([process.execPath, join(import.meta.dir, "..", "scripts", "eval-block.ts"), "--provider", "mock", "--cases", SYNTHETIC, "--runs", "1", "--out", out], { env });
      const stdout = proc.stdout.toString();
      const stderr = proc.stderr.toString();
      expect({ code: proc.exitCode, stderr: stderr.slice(0, 2000) }).toEqual({ code: 0, stderr: "" });
      expect(stdout).toContain("provider calls 4");
      const result = JSON.parse(readFileSync(join(out, "result.json"), "utf8"));
      expect(Object.keys(result.cases)).toHaveLength(4);
      expect(existsSync(join(out, "report.md"))).toBe(true);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
