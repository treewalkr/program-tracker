import { BUILTIN_ROLE_LABELS, blockDraftSchema, type AiProgramDraft, type RoleLabel } from "@pt/shared";
import { callLlm, isMockRuntime, llmCallsOf, type LlmAttempt } from "../ai/llm";
import { mockBlockDraft, mockFillDraft } from "../ai/mock";
import { completionParams } from "../ai/provider";
import { providerRuntime, resolveEffort } from "../ai/runtime";
import { API_BUILD } from "./build";
import { scoreDraft, type DraftScore } from "./eval-blocks";
import { catalogFor, draftRulesOf, lockedDraftWeeks, messagesFor, type EvalFixture, type EvalSuite } from "./eval-fixture";
import { SpendCap, callCostUsd, estimateTokens, priceOf, worstCallUsd, type ModelPrice } from "./eval-price";
import { completeFill } from "./fill";
import { roleHintsFrom } from "./role-labels";
import { roleCheckedDraft } from "./settle-generation";

/**
 * eval:block's runner (AI roadmap P1): every frozen case, `runs` times, through
 * the same pieces as the routes — the real prompt builders, callLlm with the
 * block schema, its one retry and the block output ceiling, the fill merge and
 * the role check — but with `log: false`, so it touches no database. A spend
 * cap holds a run back while the counted spend plus the worst case of the runs
 * in flight (its own included) would pass it, and skips it only when it could
 * never fit.
 */

export interface EvalRunOptions {
  suite: EvalSuite;
  provider: string;
  model?: string;
  effort?: string;
  /** Case ids to run; absent = all. */
  only?: string[];
  runs: number;
  concurrency: number;
  capUsd: number;
  /** Price override (tests); default: the model's row in eval-price.ts. */
  price?: ModelPrice;
  /** Progress lines (default: none). */
  log?: (line: string) => void;
}

export interface EvalRun {
  run: number;
  ok: boolean;
  firstTry: boolean;
  attempts: number;
  /** Why the run failed; "spend cap" when it could never fit under the cap. */
  failure: string | null;
  skipped: boolean;
  tokensIn: number;
  tokensOut: number;
  tokensReasoning: number;
  latencyMs: number;
  finish: string;
  costUsd: number;
  score: DraftScore | null;
  calls: LlmAttempt[];
  /** The validated draft (fill merged, roles checked); kept out of committed results. */
  draft: AiProgramDraft | null;
}

export interface EvalResult {
  provider: string;
  model: string;
  effort: string | null;
  appBuild: string;
  createdAt: string;
  runsPerCase: number;
  capUsd: number;
  costUsd: number;
  stoppedByCap: boolean;
  cases: Record<string, { about: string; kind: EvalFixture["kind"]; runs: EvalRun[] }>;
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(Math.max(1, n), items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

const MAX_ATTEMPTS = 2;

/** eval:block's numeric flags, checked: whole runs and concurrency ≥ 1, a positive cap. Throws a message naming the flag. */
export function parseRunFlags(v: { runs?: string; capUsd?: string; concurrency?: string }): { runs: number; capUsd: number; concurrency: number } {
  const wholeAtLeast1 = (flag: string, s: string | undefined) => {
    const n = Number(s);
    if (!s?.trim() || !Number.isInteger(n) || n < 1) throw new Error(`${flag} must be a whole number ≥ 1 (got "${s ?? ""}")`);
    return n;
  };
  const cap = Number(v.capUsd);
  if (!v.capUsd?.trim() || !Number.isFinite(cap) || cap <= 0) throw new Error(`--cap-usd must be a positive number (got "${v.capUsd ?? ""}")`);
  return { runs: wholeAtLeast1("--runs", v.runs), capUsd: cap, concurrency: wholeAtLeast1("--concurrency", v.concurrency) };
}

export async function runEval(opts: EvalRunOptions): Promise<EvalResult> {
  const log = opts.log ?? (() => {});
  const rt = providerRuntime(opts.provider, opts.model);
  const effort = resolveEffort(rt, opts.effort);
  const price = opts.price ?? priceOf(rt.model);
  const mock = isMockRuntime(rt);
  const maxOut = completionParams(rt, { long: true }).maxTokens;
  const cap = new SpendCap(opts.capUsd);

  const fixtures = opts.suite.fixtures.filter((f) => !opts.only?.length || opts.only.includes(f.id));
  const unknown = opts.only?.filter((id) => !opts.suite.fixtures.some((f) => f.id === id)) ?? [];
  if (unknown.length) throw new Error(`unknown case${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}`);
  // Run 1 of every case first, so a cap that bites still leaves each case one run.
  const jobs = Array.from({ length: opts.runs }, (_, r) => fixtures.map((f) => ({ f, run: r + 1 }))).flat();
  let stoppedByCap = false;

  const runOne = async ({ f, run }: { f: EvalFixture; run: number }): Promise<EvalRun> => {
    const m = messagesFor(f, opts.suite.catalog);
    const catalog = catalogFor(f, opts.suite.catalog);
    const worst = MAX_ATTEMPTS * worstCallUsd(price, estimateTokens(m.system + m.user), maxOut);
    const empty = { run, ok: false, firstTry: false, attempts: 0, tokensIn: 0, tokensOut: 0, tokensReasoning: 0, latencyMs: 0, finish: "—", costUsd: 0, score: null, calls: [], draft: null };
    if (!(await cap.acquire(worst))) {
      stoppedByCap = true;
      log(`· ${f.id}#${run} not started: spend cap US$${opts.capUsd} (spent ${cap.spentUsd.toFixed(2)}, in flight up to ${cap.inFlightWorstUsd.toFixed(2)})`);
      return { ...empty, failure: "spend cap", skipped: true };
    }
    log(`▶ ${f.id}#${run}`);
    const started = performance.now();
    // Everything after acquire sits inside try/finally, so a throw anywhere gives the reservation back.
    let cost = 0;
    let paid: LlmAttempt[] = [];
    try {
      const rules = draftRulesOf(f, { mock });
      const locked = lockedDraftWeeks(f);
      const out = await callLlm({
        purpose: m.purpose,
        builder: m.builder,
        links: {},
        messages: [
          { role: "system", content: m.system },
          { role: "user", content: m.user },
        ],
        rt,
        effort,
        mode: "json",
        long: true,
        maxAttempts: MAX_ATTEMPTS,
        schema: blockDraftSchema(rules),
        mock: () =>
          JSON.stringify(
            f.kind === "fill"
              ? mockFillDraft(locked, { plannedWeeks: rules.plannedWeeks, alternate: rules.alternate, lockedWeeks: rules.lockedWeeks ?? [], phasing: f.fill!.plan })
              : mockBlockDraft({ plannedWeeks: rules.plannedWeeks, alternate: rules.alternate }),
          ),
        log: false,
      });
      paid = out.calls;
      cost = out.calls.reduce((n, c) => n + callCostUsd(price, c), 0);
      const sum = (k: "tokensIn" | "tokensOut" | "tokensReasoning") => out.calls.reduce((n, c) => n + (c[k] ?? 0), 0);
      let draft: AiProgramDraft | null = null;
      let merged: AiProgramDraft | null = null;
      if (out.ok) {
        const whole = f.fill ? completeFill(out.data, { name: f.fill.programName, phasing: f.fill.plan }, locked) : out.data;
        merged = whole;
        draft = roleCheckedDraft(whole, (f.context.roleLabels as RoleLabel[] | undefined) ?? BUILTIN_ROLE_LABELS, roleHintsFrom(catalog));
      }
      const failure = out.ok ? null : out.kind === "provider" ? `provider: ${out.error.message}` : out.kind === "validation" ? `validation: ${out.error}` : "aborted";
      log(`■ ${f.id}#${run} ${out.ok ? "ok" : "FAIL"} in ${Math.round((performance.now() - started) / 1000)} s${failure ? ` — ${failure.slice(0, 200)}` : ""}`);
      return {
        run,
        ok: out.ok,
        firstTry: out.ok && out.attempts === 1,
        attempts: out.attempts,
        failure,
        skipped: false,
        tokensIn: sum("tokensIn"),
        tokensOut: sum("tokensOut"),
        tokensReasoning: sum("tokensReasoning"),
        latencyMs: out.calls.reduce((n, c) => n + (c.latencyMs ?? 0), 0),
        finish: out.calls.map((c) => c.finishReason ?? c.status).join(",") || "—",
        costUsd: cost,
        score: draft ? scoreDraft(draft, f, catalog, { lockedFrom: merged ?? undefined }) : null,
        calls: out.calls,
        draft,
      };
    } catch (err) {
      // Attempts billed before the throw still count against the cap: the ones the error carries when callLlm
      // itself threw, else the finished call's (completeFill, the role check or scoring threw after it was paid).
      const carried = llmCallsOf(err);
      const billed = carried.length ? carried : paid;
      cost = billed.reduce((n, c) => n + callCostUsd(price, c), 0);
      log(`■ ${f.id}#${run} threw: ${(err as Error).message}`);
      return {
        ...empty,
        failure: `threw: ${(err as Error).message}`,
        skipped: false,
        attempts: billed.length,
        calls: billed,
        costUsd: cost,
        tokensIn: billed.reduce((n, c) => n + (c.tokensIn ?? 0), 0),
        tokensOut: billed.reduce((n, c) => n + (c.tokensOut ?? 0), 0),
        tokensReasoning: billed.reduce((n, c) => n + (c.tokensReasoning ?? 0), 0),
        latencyMs: Math.round(performance.now() - started),
      };
    } finally {
      cap.finish(worst, cost);
    }
  };

  const runs = await pool(jobs, opts.concurrency, runOne);
  const cases: EvalResult["cases"] = {};
  for (const f of fixtures) cases[f.id] = { about: f.about, kind: f.kind, runs: [] };
  jobs.forEach((j, i) => cases[j.f.id].runs.push(runs[i]));
  return {
    provider: rt.providerId ?? opts.provider,
    model: rt.model,
    effort: effort ?? rt.defaultEffort ?? null,
    appBuild: API_BUILD,
    createdAt: new Date().toISOString(),
    runsPerCase: opts.runs,
    capUsd: opts.capUsd,
    costUsd: cap.spentUsd,
    stoppedByCap,
    cases,
  };
}
