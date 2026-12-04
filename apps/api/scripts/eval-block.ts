/**
 * Whole-block AI draft evaluation (FB-013, AI roadmap P1) — run by hand
 * against a real provider; never in CI with a key. Costs money: every run of
 * a case is one full block call (plus at most one retry).
 *
 * Reads the frozen cases (apps/api/evals/block, written once by eval:freeze;
 * `--cases <dir>` for another set) and needs no database: the prompt is
 * rendered by the real builders, the call goes through callLlm with the block
 * schema, its one retry and the block output ceiling, but logs nothing.
 * Per case and run it reports the outcome, latency, tokens, finish_reason
 * and attempts, then scores the draft (scoreDraft): weeks returned vs asked,
 * A/B letters, A and B routines differ, same-letter weeks progress without
 * wild jumps, on a fill the trainer's weeks unchanged, and the session-block
 * checks (prep out of the totals, one Primary in main work, the caps).
 *
 * Usage: bun --env-file=.env.local run eval:block [--provider deepseek]
 *        [--model deepseek-flash] [--effort max] [--only b6-ab,fill-ab]
 *        [--runs 3] [--cap-usd 3] [--concurrency 8] [--out /tmp/pt-eval]
 *        [--cases apps/api/evals/block] [--probe 131072,65536]
 * Free check of the wiring: bun run eval:block --provider mock --cases apps/api/src/__fixtures__/eval-synthetic
 * --cap-usd: no new call starts once the counted spend plus the worst case of
 * the calls in flight would pass it (prices: src/lib/eval-price.ts).
 * --probe sends one tiny "long" call per max_tokens value and exits — checks
 * a provider accepts a block output ceiling.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { AiProgramDraft } from "@pt/shared";
import { chatText } from "../src/ai/provider";
import { providerRuntime, resolveEffort } from "../src/ai/runtime";
import { blockEvalCell, scorePasses } from "../src/lib/eval-blocks";
import { loadFixtures } from "../src/lib/eval-fixture";
import { parseRunFlags, runEval, type EvalResult } from "../src/lib/eval-run";

const DEFAULT_CASES = resolve(import.meta.dir, "../evals/block");

const { values } = parseArgs({
  options: {
    provider: { type: "string", default: "deepseek" },
    model: { type: "string" },
    effort: { type: "string" },
    only: { type: "string" },
    runs: { type: "string", default: "3" },
    "cap-usd": { type: "string", default: "3" },
    concurrency: { type: "string", default: "8" },
    out: { type: "string", default: "/tmp/pt-eval" },
    cases: { type: "string", default: DEFAULT_CASES },
    probe: { type: "string" },
  },
});

if (values.provider!.includes(",")) {
  console.error("eval:block runs one provider at a time (--provider deepseek)");
  process.exit(1);
}

// --- probe mode: is a max_tokens value accepted? ---------------------------
if (values.probe) {
  const base = providerRuntime(values.provider!, values.model);
  const sizes = values.probe.split(",").map(Number);
  if (sizes.some((n) => !Number.isInteger(n) || n < 1)) {
    console.error(`--probe takes whole token counts, e.g. 131072,65536 (got "${values.probe}")`);
    process.exit(1);
  }
  for (const n of sizes) {
    const rt = { ...base, blockOutputTokens: n };
    try {
      const r = await chatText(rt, [{ role: "user", content: "Reply with the single word OK." }], { long: true, effort: resolveEffort(rt, values.effort) ?? rt.defaultEffort });
      console.log(`${rt.providerId} ${rt.model} max_tokens ${n}: accepted · finish ${r.finishReason} · out ${r.usage?.tokensOut} · ${r.latencyMs} ms · "${r.content.trim().slice(0, 40)}"`);
    } catch (err) {
      const e = err as { status?: number; message: string; body?: string };
      console.log(`${rt.providerId} ${rt.model} max_tokens ${n}: REJECTED ${e.status ?? ""} ${e.message} ${e.body ?? ""}`);
    }
  }
  process.exit(0);
}

const casesDir = resolve(values.cases!);
if (!existsSync(join(casesDir, "cases"))) {
  console.error(`no frozen cases in ${casesDir}/cases — run eval:freeze (local database) first, or pass --cases <dir>`);
  process.exit(1);
}
const flags = (() => {
  try {
    return parseRunFlags({ runs: values.runs, capUsd: values["cap-usd"], concurrency: values.concurrency });
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }
})();
const { runs, capUsd, concurrency } = flags;

const suite = loadFixtures(casesDir);
const only = values.only
  ?.split(",")
  .map((s) => s.trim().replace(/^[^:]+:/, "")) // old "deepseek:b6-ab" form
  .filter(Boolean);
console.log(`eval:block — ${suite.fixtures.length} cases in ${casesDir} · ${runs} run(s) each · cap US$${capUsd}\n`);

const result = await runEval({
  suite,
  provider: values.provider!,
  model: values.model,
  effort: values.effort,
  only,
  runs,
  concurrency,
  capUsd,
  log: (line) => console.log(line),
});

// --- report -------------------------------------------------------------------
const nameOf = new Map(suite.catalog.map((e) => [e.id, e.name]));
const exName = (e: { exerciseId?: string | null; exerciseName?: string | null }) =>
  e.exerciseName ?? (e.exerciseId ? nameOf.get(e.exerciseId) ?? e.exerciseId : "?");

const rows: Record<string, string | number>[] = [];
const details: string[] = [];
for (const [id, c] of Object.entries(result.cases))
  for (const r of c.runs) {
    const s = r.score;
    rows.push({
      case: `${id}#${r.run}`,
      ok: r.skipped ? "skipped" : r.ok ? (s && scorePasses(s) ? "ok" : "ok (checks fail)") : "FAIL",
      seconds: Math.round(r.latencyMs / 1000),
      "in/out/reason": `${r.tokensIn}/${r.tokensOut}/${r.tokensReasoning}`,
      finish: r.finish,
      attempts: r.attempts,
      "US$": r.costUsd.toFixed(3),
      weeks: s ? s.detail.weeks : "—",
      rotation: s ? (s.rotationOk ? "ok" : "WRONG") : "—",
      "A≠B": s?.abDiffer == null ? "n/a" : `${s.abDiffer} ex differ`,
      progress: s ? `${s.detail.progress.changed}/${s.detail.progress.pairs} pairs change · ${s.jumps} jumps${s.detail.progress.added ? ` · ${s.detail.progress.added} first loads` : ""}` : "—",
      locked: s?.lockedOk == null ? "n/a" : s.lockedOk ? "unchanged" : "CHANGED",
      prep: s ? blockEvalCell(s.detail.blocks) : "—",
    });
    details.push(
      [
        `### ${id}#${r.run} — ${c.about}`,
        r.failure ? `Failure: ${r.failure.slice(0, 1500)}` : "",
        ...r.calls.map(
          (x) =>
            `- attempt ${x.attempt}: ${x.status} · finish ${x.finishReason ?? "—"} · ${Math.round((x.latencyMs ?? 0) / 1000)} s · in ${x.tokensIn} / out ${x.tokensOut} / reasoning ${x.tokensReasoning} / cached ${x.tokensCached}`,
        ),
        s?.detail.jumps.length ? `Jumps: ${s.detail.jumps.join("; ")}` : "",
        s?.detail.a.length && s.detail.b.length ? `A: ${s.detail.a.join(", ")}\nB: ${s.detail.b.join(", ")}` : "",
        s?.detail.blocks.primaryOff.length ? `Primary off (main work): ${s.detail.blocks.primaryOff.join("; ")}` : "",
        s?.detail.blocks.primaryInPrep.length ? `Primary in prep: ${s.detail.blocks.primaryInPrep.join("; ")}` : "",
        s?.detail.blocks.ruleBroken.length ? `Block rules broken: ${s.detail.blocks.ruleBroken.join("; ")}` : "",
        s?.detail.blocks.spotCheck.length
          ? `Movement prep (not counted, ${s.detail.blocks.prepSets} sets kept out of the totals) → first main lift:\n${s.detail.blocks.spotCheck.map((x) => `- ${x}`).join("\n")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

function renderDraft(d: AiProgramDraft): string {
  const set = (s: AiProgramDraft["weeks"][number]["sessions"][number]["exercises"][number]["prescribedSets"][number]) =>
    [
      s.repsMin != null ? `${s.repsMin}–${s.reps}` : s.durationSeconds ? `${s.durationSeconds}s` : `${s.reps}${s.amrap ? "+" : ""}`,
      s.targetWeightKg != null ? `@${s.targetWeightKg}kg` : "",
      s.percent1rm != null ? `@${s.percent1rm}%` : "",
      s.targetRpe != null ? `RPE ${s.targetRpeMin != null && s.targetRpeMin !== s.targetRpe ? `${s.targetRpeMin}–` : ""}${s.targetRpe}` : "",
      s.targetRir != null ? `RIR ${s.targetRir}` : "",
      s.type !== "working" ? `(${s.type})` : "",
    ]
      .filter(Boolean)
      .join(" ");
  const sets = (list: Parameters<typeof set>[0][]) => {
    const parts: string[] = [];
    for (const s of list) {
      const t = set(s);
      const prev = parts.at(-1)?.match(/^(\d+)× (.*)$/);
      if (prev && prev[2] === t) parts[parts.length - 1] = `${Number(prev[1]) + 1}× ${t}`;
      else parts.push(`1× ${t}`);
    }
    return parts.join(", ");
  };
  const out = [`# ${d.name}`, "", d.rationale, ""];
  if (d.phasing) out.push(`Phasing: ${JSON.stringify(d.phasing.weeks?.map((w) => `W${w.week} ${w.directive ?? ""}`) ?? d.phasing)}`, "");
  for (const w of d.weeks) {
    out.push(`## Week ${w.week}${w.rotation ? ` (${w.rotation})` : ""}${w.locked ? " — trainer's" : ""}`);
    for (const s of w.sessions) {
      out.push(`**${s.name}**${s.weekday ? ` · day ${s.weekday}` : ""}${s.kind === "cardio" ? ` · cardio ${JSON.stringify(s.cardio)}` : ""}`);
      for (const e of s.exercises) out.push(`- ${e.block === "prep" ? "(prep) " : ""}${e.group ? `[${e.group}] ` : ""}${exName(e)}${e.role ? ` (${e.role})` : ""}: ${sets(e.prescribedSets)}${e.notes ? ` — ${e.notes}` : ""}`);
      out.push("");
    }
  }
  return out.join("\n");
}

console.log();
console.table(rows);
const allRuns = Object.values(result.cases).flatMap((c) => c.runs);
const calls = allRuns.reduce((n, r) => n + r.calls.length, 0);
console.log(`${result.provider} ${result.model} effort ${result.effort ?? "—"} · provider calls ${calls} · spend US$${result.costUsd.toFixed(3)} of cap ${result.capUsd}${result.stoppedByCap ? " · STOPPED BY THE CAP" : ""}`);

mkdirSync(join(values.out!, "drafts"), { recursive: true });
const header = Object.keys(rows[0] ?? {});
writeFileSync(
  join(values.out!, "report.md"),
  [
    `# eval:block — ${result.createdAt}`,
    "",
    `${result.provider} ${result.model} effort ${result.effort ?? "—"} · build ${result.appBuild} · ${result.runsPerCase} run(s) per case · provider calls ${calls} · US$${result.costUsd.toFixed(3)} (cap ${result.capUsd})${result.stoppedByCap ? " · stopped by the cap" : ""}`,
    "",
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${header.map((h) => String(r[h]).replace(/\|/g, "\\|")).join(" | ")} |`),
    "",
    ...details.flatMap((d) => [d, ""]),
  ].join("\n"),
);
// Scores only (no drafts) — the shape slice 1c compares.
const scoresOnly: EvalResult = {
  ...result,
  cases: Object.fromEntries(Object.entries(result.cases).map(([id, c]) => [id, { ...c, runs: c.runs.map((r) => ({ ...r, draft: null })) }])),
};
writeFileSync(join(values.out!, "result.json"), JSON.stringify(scoresOnly, null, 2) + "\n");
for (const [id, c] of Object.entries(result.cases))
  for (const r of c.runs) {
    if (!r.draft) continue;
    writeFileSync(join(values.out!, "drafts", `${id}-${r.run}.md`), renderDraft(r.draft));
    writeFileSync(join(values.out!, "drafts", `${id}-${r.run}.json`), JSON.stringify(r.draft, null, 2));
  }
console.log(`report: ${join(values.out!, "report.md")} · result: ${join(values.out!, "result.json")}`);
process.exit(0);
