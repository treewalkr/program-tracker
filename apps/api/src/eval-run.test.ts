import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { db } from "@pt/db";
import { loadFixtures } from "./lib/eval-fixture";
import { mockBlockDraft } from "./ai/mock";
import { SpendCap, callCostUsd } from "./lib/eval-price";
import { runEval } from "./lib/eval-run";
import * as evalFixture from "./lib/eval-fixture";
import * as settle from "./lib/settle-generation";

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

  // Priced so one mock attempt's worst case (4096 output tokens) is US$1, a run (2 attempts) US$2.
  const mockPrice = { inputPerM: 0, cachedInputPerM: 0, outputPerM: 1e6 / 4096 };

  test("runs that don't fit under the cap wait for a slot instead of being dropped", async () => {
    const suite = loadFixtures(SYNTHETIC);
    // US$2 worst case per run, cap 5: at most 2 in flight at a time, but every run gets its turn (the mock costs nothing).
    const result = await runEval({ suite, provider: "mock", runs: 3, concurrency: 8, capUsd: 5, price: mockPrice });
    const runs = Object.values(result.cases).flatMap((c) => c.runs);
    expect(runs).toHaveLength(12);
    expect(runs.filter((r) => r.skipped)).toHaveLength(0);
    expect(result.stoppedByCap).toBe(false);
  });

  test("a run that could never fit is skipped", async () => {
    const suite = loadFixtures(SYNTHETIC);
    const result = await runEval({ suite, provider: "mock", runs: 1, concurrency: 8, capUsd: 1.5, price: mockPrice });
    const runs = Object.values(result.cases).flatMap((c) => c.runs);
    expect(runs.map((r) => r.failure)).toEqual(["spend cap", "spend cap", "spend cap", "spend cap"]);
    expect(result.stoppedByCap).toBe(true);
  });

  test("counted spend from real usage closes the cap once no run can fit", async () => {
    const before = { key: process.env.DEEPSEEK_API_KEY, model: process.env.DEEPSEEK_MODEL };
    process.env.DEEPSEEK_API_KEY = "test-key";
    delete process.env.DEEPSEEK_MODEL;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      const body = {
        choices: [{ message: { content: JSON.stringify(mockBlockDraft({ plannedWeeks: 6, alternate: true })) }, finish_reason: "stop" }],
        usage: { prompt_tokens: 0, completion_tokens: 65536 },
      };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    try {
      const suite = loadFixtures(SYNTHETIC);
      // Worst case per attempt: 131072 output tokens = US$1, so US$2 a run; each call really costs US$0.5.
      const price = { inputPerM: 0, cachedInputPerM: 0, outputPerM: 1e6 / 131072 };
      const result = await runEval({ suite, provider: "deepseek", only: ["b6-ab"], runs: 4, concurrency: 8, capUsd: 3, price });
      const runs = result.cases["b6-ab"].runs;
      // 0 + 2 fits; then 0.5 + 2, then 1.0 + 2 = 3; then 1.5 + 2 > 3 with nothing in flight → skipped.
      expect(runs.map((r) => (r.skipped ? "skipped" : r.ok ? "ok" : r.failure))).toEqual(["ok", "ok", "ok", "skipped"]);
      expect(calls).toBe(3);
      expect(result.costUsd).toBeCloseTo(1.5);
      expect(result.stoppedByCap).toBe(true);
    } finally {
      if (before.key === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = before.key;
      if (before.model !== undefined) process.env.DEEPSEEK_MODEL = before.model;
    }
  });
});

describe("eval:block runner edge cases", () => {
  test("attempts billed before an unexpected throw still count as spend", async () => {
    const before = { key: process.env.DEEPSEEK_API_KEY, model: process.env.DEEPSEEK_MODEL };
    process.env.DEEPSEEK_API_KEY = "test-key";
    delete process.env.DEEPSEEK_MODEL;
    let n = 0;
    globalThis.fetch = (async () => {
      // A 200 whose body is not JSON makes the provider throw a SyntaxError, not a ProviderError: callLlm rethrows it.
      if (n++ > 0) return new Response("<html>gateway hiccup</html>", { status: 200 });
      const body = { choices: [{ message: { content: "not json" }, finish_reason: "stop" }], usage: { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 } };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    try {
      const suite = loadFixtures(SYNTHETIC);
      const price = { inputPerM: 0.5, cachedInputPerM: 0.1, outputPerM: 2 };
      const result = await runEval({ suite, provider: "deepseek", only: ["b6-ab"], runs: 1, concurrency: 1, capUsd: 1000, price });
      const run = result.cases["b6-ab"].runs[0];
      expect(run.failure).toMatch(/^threw: /);
      expect(run.calls.map((c) => c.status)).toEqual(["parse_error"]);
      expect(run.costUsd).toBeCloseTo(2.5);
      expect(result.costUsd).toBeCloseTo(2.5);
    } finally {
      if (before.key === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = before.key;
      if (before.model !== undefined) process.env.DEEPSEEK_MODEL = before.model;
    }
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

  test("acquire waits for a call in flight to finish, and refuses only what can never fit", async () => {
    const cap = new SpendCap(3);
    expect(await cap.acquire(1.5)).toBe(true);
    expect(await cap.acquire(1.5)).toBe(true);
    let third: boolean | undefined;
    const waiting = cap.acquire(1).then((ok) => (third = ok));
    await Promise.resolve();
    expect(third).toBeUndefined(); // 3 in flight: waits
    cap.finish(1.5, 0.4);
    await waiting;
    expect(third).toBe(true); // 0.4 + 1.5 + 1 = 2.9
    expect(await cap.acquire(2.7)).toBe(false); // 0.4 + 2.7 > 3 however much finishes
    cap.finish(1.5, 0.1);
    cap.finish(1, 0.1);
    expect(await cap.acquire(2.4)).toBe(true); // 0.6 + 2.4 = 3
  });

  test("a call's cost bills cached input at the cache rate", () => {
    const price = { inputPerM: 1, cachedInputPerM: 0.1, outputPerM: 2 };
    expect(callCostUsd(price, { tokensIn: 1_000_000, tokensCached: 500_000, tokensOut: 1_000_000 })).toBeCloseTo(0.5 + 0.05 + 2);
    expect(callCostUsd(price, { tokensIn: null, tokensCached: null, tokensOut: null })).toBe(0);
  });
});

describe("eval:block script", () => {
  const script = join(import.meta.dir, "..", "scripts", "eval-block.ts");
  test("refuses bad numeric flags before running anything", () => {
    for (const [flag, value] of [["--concurrency", "0"], ["--concurrency", "abc"], ["--runs", "1.5"], ["--cap-usd", "-1"], ["--probe", "lots"]]) {
      const proc = Bun.spawnSync([process.execPath, script, "--provider", "mock", "--cases", SYNTHETIC, "--out", tmpdir(), flag, value]);
      expect({ flag, value, code: proc.exitCode }).toEqual({ flag, value, code: 1 });
      expect(proc.stderr.toString()).toContain(flag);
    }
  });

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

describe("eval:block runner: throws after the reservation", () => {
  test("a throw after a paid call (the role check here) still counts that call's cost", async () => {
    const before = { key: process.env.DEEPSEEK_API_KEY, model: process.env.DEEPSEEK_MODEL };
    process.env.DEEPSEEK_API_KEY = "test-key";
    delete process.env.DEEPSEEK_MODEL;
    globalThis.fetch = (async () => {
      const body = {
        choices: [{ message: { content: JSON.stringify(mockBlockDraft({ plannedWeeks: 6, alternate: true })) }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 },
      };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const spy = spyOn(settle, "roleCheckedDraft").mockImplementation(() => {
      throw new Error("role check blew up");
    });
    try {
      const suite = loadFixtures(SYNTHETIC);
      const price = { inputPerM: 0.5, cachedInputPerM: 0.1, outputPerM: 2 };
      const result = await runEval({ suite, provider: "deepseek", only: ["b6-ab"], runs: 1, concurrency: 1, capUsd: 1000, price });
      const run = result.cases["b6-ab"].runs[0];
      expect(run.failure).toBe("threw: role check blew up");
      expect(run.calls).toHaveLength(1);
      expect(run.costUsd).toBeCloseTo(2.5);
      expect(result.costUsd).toBeCloseTo(2.5);
    } finally {
      spy.mockRestore();
      if (before.key === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = before.key;
      if (before.model !== undefined) process.env.DEEPSEEK_MODEL = before.model;
    }
  });

  test("a setup throw gives the reservation back, so the next run still starts", async () => {
    const spy = spyOn(evalFixture, "draftRulesOf").mockImplementationOnce(() => {
      throw new Error("bad case");
    });
    try {
      const suite = loadFixtures(SYNTHETIC);
      // One run's worst case fits, two don't: a leaked reservation would leave the second run waiting for ever.
      const price = { inputPerM: 0, cachedInputPerM: 0, outputPerM: 1e6 / 4096 };
      const result = await runEval({ suite, provider: "mock", only: ["b6-ab"], runs: 2, concurrency: 1, capUsd: 3, price });
      expect(result.cases["b6-ab"].runs.map((r) => (r.ok ? "ok" : r.failure))).toEqual(["threw: bad case", "ok"]);
    } finally {
      spy.mockRestore();
    }
  }, 5000);
});
