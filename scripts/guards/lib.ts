/**
 * Guard rules: pure functions from input to Violation[], no I/O. The hook entry points
 * (commit-msg.ts, pre-commit.ts, pre-push.ts, claude.ts) and CI (verify-range.ts) gather the
 * input and call these, so a rule is written once and tested once (lib.test.ts, one red and
 * one green fixture each). Rules mirror AGENTS.md; see scripts/guards/README.md.
 */
import { posix } from "node:path";
import { LAST_GRANDFATHERED, LAST_WITHOUT_RLS, LINT_HELP, RLS_HELP, migrationNumber, tablesMissingRls, unsafeChanges } from "../../packages/db/src/migration-lint";

export interface Violation {
  rule: string;
  message: string;
}
const v = (rule: string, message: string): Violation => ({ rule, message });

/** `// guard-ok: <rule> <why>` on a line switches that rule off for the line. */
export const hasEscape = (line: string, rule: string): boolean => new RegExp(String.raw`guard-ok:\s*${rule}\b`).test(line);

// ── commit message ──────────────────────────────────────────────────────────

export const COMMIT_TYPES = ["feat", "fix", "docs", "chore", "refactor", "test", "perf", "ci", "build", "revert"] as const;
export const COMMIT_SCOPES = ["domain", "api", "server", "app", "web", "portal", "shared", "db"] as const;
export const EXEMPT_REASONS = ["ui-only", "copy", "config", "no-harness"] as const;
export const MAX_SUBJECT = 100;
const BAD_FIRST_WORDS = new Set(["added", "adds", "adding", "fixes", "fixed", "fixing"]);
const SUBJECT = new RegExp(String.raw`^(${COMMIT_TYPES.join("|")})(?:\((${COMMIT_SCOPES.join("|")})\))?(!)?: (\S.*)$`);

/** Message as git stores it: comment lines dropped, trailing blank lines trimmed. */
export function cleanMessage(raw: string): string {
  return raw
    .split("\n")
    .filter((l) => !l.startsWith("#"))
    .join("\n")
    .replace(/\s+$/, "");
}

export const subjectOf = (raw: string): string => cleanMessage(raw).split("\n")[0] ?? "";

/** The conventional type of a subject (`fix(app)!: x` → `fix`), or null. */
export function commitType(subject: string): string | null {
  return SUBJECT.exec(subject)?.[1] ?? null;
}

export const isMergeSubject = (subject: string): boolean => /^Merge /.test(subject);

/**
 * Message rules. `final` is for history that is about to be pushed (CI): a `fixup!` or
 * `squash!` commit is fine while working, but must be folded in before it lands.
 */
export function checkMessage(raw: string, opts: { final?: boolean } = {}): Violation[] {
  const msg = cleanMessage(raw);
  const subject = msg.split("\n")[0] ?? "";
  if (isMergeSubject(subject)) return [];
  if (/^(fixup|squash|amend)! /.test(subject)) {
    return opts.final ? [v("fixup", "a fixup!/squash! commit must be squashed before it lands")] : [];
  }
  const out: Violation[] = [];
  const m = SUBJECT.exec(subject);
  if (!m) {
    out.push(v("format", `subject must be \`type(scope)!?: subject\` — types ${COMMIT_TYPES.join(", ")}; scope one of ${COMMIT_SCOPES.join(", ")} or none; got "${subject}"`));
  } else {
    const first = m[4].split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g, "");
    if (BAD_FIRST_WORDS.has(first)) out.push(v("imperative", `subject must be imperative ("add", "fix"), not "${first}"`));
  }
  if (subject.length > MAX_SUBJECT) out.push(v("subject-length", `subject is ${subject.length} characters; keep it to ${MAX_SUBJECT} (move detail to the body)`));
  if (/^co-authored-by:/im.test(msg)) out.push(v("co-authored-by", "no Co-Authored-By trailer (AGENTS.md › Message rules)"));
  if (/generated with \[?claude/i.test(msg)) out.push(v("generated-by", 'no "Generated with Claude Code" line'));
  out.push(...checkFeedbackHandle(subject));
  return out;
}

/** `(FB-012)` or `(FB-012, FB-013)` at the end of the subject, three digits; nowhere else in it. */
export function checkFeedbackHandle(subject: string): Violation[] {
  const all = subject.match(/\bFB-\d+\b/g) ?? [];
  if (!all.length) return [];
  const tail = /\s\((FB-\d{3}(?:, FB-\d{3})*)\)$/.exec(subject);
  if (tail && tail[1].split(", ").length === all.length) return [];
  return [v("fb-handle", "a feedback handle goes last in the subject as `(FB-012)` — three digits, in parentheses, e.g. `fix: clearer rest timer (FB-012)`")];
}

// ── red proof ───────────────────────────────────────────────────────────────

const isTestFile = (f: string) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f);
const isUiFile = (f: string) => /\.(svelte|css)$/.test(f);
const inSource = (f: string) => /^(apps|packages)\/[^/]+\/src\//.test(f);

/** The changed files whose behaviour a `fix:` must prove: source under apps/ or packages/, not UI-only, not tests. */
export const proofScope = (files: string[]): string[] => files.filter((f) => inSource(f) && !isUiFile(f) && !isTestFile(f));

/** A `fix:` that changes non-UI source needs a red proof (or an exemption). */
export const needsRedProof = (type: string | null, files: string[]): boolean => type === "fix" && proofScope(files).length > 0;

/** Test files a commit adds or changes, and the fixtures/helpers beside them that the proof copies along. */
export function proofFiles(changed: { status: string; path: string }[]): { tests: string[]; support: string[] } {
  const live = changed.filter((c) => c.status !== "D");
  return {
    tests: live.filter((c) => isTestFile(c.path)).map((c) => c.path),
    support: live.filter((c) => !isTestFile(c.path) && /(^|\/)(__fixtures__|testing)\//.test(c.path)).map((c) => c.path),
  };
}

export interface ProofTrailer {
  files: string[];
  red: number;
  green: number;
  parent: string;
}

export const formatProofTrailer = (p: ProofTrailer): string => `Red-Proof: ${p.files.join(",")} ${p.red} fail -> ${p.green} fail @ ${p.parent}`;

export function parseProofTrailer(line: string): ProofTrailer | null {
  const m = /^Red-Proof:\s+(\S+) (\d+) fail -> (\d+) fail @ ([0-9a-f]{7,40})\s*$/.exec(line);
  return m ? { files: m[1].split(","), red: Number(m[2]), green: Number(m[3]), parent: m[4] } : null;
}

export interface ProofTrailers {
  proof: string | null;
  exempt: { reason: string; text: string } | null;
}

export function proofTrailers(raw: string): ProofTrailers {
  const lines = cleanMessage(raw).split("\n");
  const proof = lines.find((l) => /^Red-Proof:/.test(l)) ?? null;
  const ex = lines.map((l) => /^Red-Proof-Exempt:\s*(\S*)\s*(.*)$/.exec(l)).find(Boolean);
  return { proof, exempt: ex ? { reason: ex[1], text: ex[2] } : null };
}

/** Message with every Red-Proof / Red-Proof-Exempt-free trailer line replaced by `trailer` (a hand-typed one never counts). */
export function withProofTrailer(raw: string, trailer: string): string {
  const kept = cleanMessage(raw)
    .split("\n")
    .filter((l) => !/^Red-Proof:/.test(l));
  return `${kept.join("\n").replace(/\s+$/, "")}\n\n${trailer}\n`;
}

export type ProofStatus = "not-needed" | "exempt" | "needs-proof";

/**
 * Where a commit stands on the red-proof rule. `exempt` and the reason check are the only
 * violations here: `needs-proof` is the runner's job (commit-msg runs it; CI re-runs it).
 */
export function proofStatus(raw: string, files: string[]): { status: ProofStatus; violations: Violation[] } {
  const type = commitType(subjectOf(raw));
  const { exempt } = proofTrailers(raw);
  const needs = needsRedProof(type, files);
  if (exempt) {
    const known = (EXEMPT_REASONS as readonly string[]).includes(exempt.reason);
    if (!known) return { status: needs ? "needs-proof" : "not-needed", violations: [v("exempt-reason", `Red-Proof-Exempt reason "${exempt.reason}" is not one of ${EXEMPT_REASONS.join(", ")}`)] };
    if (exempt.reason === "ui-only" && proofScope(files).length) {
      return { status: "needs-proof", violations: [v("exempt-reason", `ui-only is not true: ${proofScope(files).slice(0, 3).join(", ")} is not .svelte/.css`)] };
    }
    return { status: "exempt", violations: [] };
  }
  return { status: needs ? "needs-proof" : "not-needed", violations: [] };
}

export interface TestRun {
  exit: number;
  pass: number;
  fail: number;
  skip: number;
  /** `(fail) name` lines: tests that ran and failed. */
  failedTests: number;
  /** `# Unhandled error between tests`: a load or syntax error, no test ran. */
  loadErrors: number;
}

/** Counts from `bun test` output. */
export function parseBunTest(output: string, exit: number): TestRun {
  const n = (label: string) => Number(new RegExp(String.raw`^\s*(\d+) ${label}\s*$`, "m").exec(output)?.[1] ?? 0);
  return {
    exit,
    pass: n("pass"),
    fail: n("fail"),
    skip: n("skip") + n("todo"),
    failedTests: (output.match(/^\(fail\) /gm) ?? []).length,
    loadErrors: (output.match(/^# Unhandled error between tests/gm) ?? []).length,
  };
}

export interface ProofVerdict {
  ok: boolean;
  /** `infra` = couldn't tell (database down); `not-red` / `not-green` = the claim is false. */
  kind?: "infra" | "not-red" | "not-green";
  message?: string;
}

/**
 * Red: the tests, on the parent's source, fail by assertion (for `fix`; a load error alone
 * proves nothing was exercised, so it only counts for other types). Green: same tests on the
 * commit's source, none fail. A run where everything skipped says nothing either way.
 */
export function judgeProof(type: string, red: TestRun, green: TestRun): ProofVerdict {
  const allSkipped = (r: TestRun) => r.pass === 0 && r.fail === 0 && r.skip > 0;
  if (allSkipped(red) || allSkipped(green)) {
    return { ok: false, kind: "infra", message: "every test skipped (is Postgres up? run `bun run db:up`) — no proof either way" };
  }
  const redCount = type === "fix" ? red.failedTests : Math.max(red.failedTests, red.loadErrors);
  if (red.exit === 0 || redCount === 0) {
    const why = type === "fix" && red.loadErrors && !red.failedTests ? "they only failed to load (missing module/export) — a fix's test must exercise behaviour that already existed" : "they passed on the parent's source";
    return { ok: false, kind: "not-red", message: `the tests are not red before the fix: ${why}` };
  }
  if (green.exit !== 0 || green.fail > 0 || green.loadErrors > 0) {
    return { ok: false, kind: "not-green", message: `the tests do not pass on the commit (${green.fail} fail, ${green.loadErrors} load error)` };
  }
  if (green.pass === 0) return { ok: false, kind: "infra", message: "no test ran on the commit" };
  return { ok: true };
}

// ── staged files (pre-commit) ───────────────────────────────────────────────

export interface StagedFile {
  path: string;
  status: "A" | "M" | "D";
  /** Staged content; absent for deletions. */
  content?: string;
}

export function checkForbiddenPaths(files: StagedFile[]): Violation[] {
  const out: Violation[] = [];
  for (const f of files) {
    if (f.status === "D") continue;
    const name = f.path.split("/").pop()!;
    if (name === "COMMITS.md") out.push(v("forbidden-path", `${f.path}: COMMITS.md is generated locally and never committed`));
    else if (/^\.env(\..*)?$/.test(name) && name !== ".env.example") out.push(v("forbidden-path", `${f.path}: env files hold secrets and are never committed`));
    else if (name.endsWith(".dump")) out.push(v("forbidden-path", `${f.path}: database dumps are never committed`));
    else if (!f.path.includes("/") && name.endsWith(".sql")) out.push(v("forbidden-path", `${f.path}: root-level .sql files (ad-hoc dumps) are never committed`));
  }
  return out;
}

const MIGRATION = /^packages\/db\/drizzle\/([^/]+\.sql)$/;

/** New or changed migrations pass the expand-only and RLS lints; a released one is never edited. */
export function checkMigrations(files: StagedFile[], released: ReadonlySet<string>): Violation[] {
  const out: Violation[] = [];
  for (const f of files) {
    const m = MIGRATION.exec(f.path);
    if (!m) continue;
    if (f.status !== "A" && released.has(f.path)) {
      out.push(v("migration-immutable", `${f.path} is already released; never edit or remove it — add a new migration instead`));
      continue;
    }
    if (f.status === "D" || f.content === undefined) continue;
    const n = migrationNumber(m[1]);
    if (n === null) continue;
    if (n > LAST_GRANDFATHERED) {
      const unsafe = unsafeChanges(f.content);
      if (unsafe.length) out.push(v("migration-expand-only", `${f.path} is not expand-only (${unsafe.join(", ")}).\n${LINT_HELP}`));
    }
    if (n > LAST_WITHOUT_RLS) {
      const bare = tablesMissingRls(f.content);
      if (bare.length) out.push(v("migration-rls", `${f.path} creates ${bare.join(", ")} without RLS.\n${RLS_HELP}`));
    }
  }
  return out;
}

/** Svelte 5 runes only: no `$:` statements, no svelte/store, no `export let` props. */
export function checkSvelteRunes(path: string, content: string): Violation[] {
  if (!path.endsWith(".svelte")) return [];
  const out: Violation[] = [];
  content.split("\n").forEach((line, i) => {
    if (hasEscape(line, "runes")) return;
    const at = `${path}:${i + 1}`;
    if (/^\s*\$:\s/.test(line)) out.push(v("runes", `${at}: \`$:\` is legacy reactivity — use $derived / $effect`));
    if (/\bfrom\s+['"]svelte\/store['"]/.test(line)) out.push(v("runes", `${at}: svelte/store is legacy — use $state in a .svelte.ts module`));
    if (/^\s*export\s+let\s/.test(line)) out.push(v("runes", `${at}: \`export let\` is legacy props — use \`let { x } = $props()\``));
  });
  return out;
}

const ROUTES = /^apps\/web\/src\/routes\/.*\.svelte$/;
const WEB_SOURCE = /^apps\/web\/src\/.*\.(ts|svelte)$/;
export const EDEN_CLIENT = "apps/web/src/lib/api/treaty.ts";

export const RATCHET_HELP: Record<string, string> = {
  "raw-select": "a native <select>: use a Select component from src/lib/ui/ (AGENTS.md › Select Design)",
  "raw-textarea": "a raw <textarea>: use InputNote from src/lib/ui/",
  "raw-input": 'class="input" markup: use an Input component from src/lib/ui/',
  "raw-btn": 'class="btn" markup: use the Button component from src/lib/ui/',
  "raw-panel": 'class="panel" markup: use the Panel component from src/lib/ui/',
  "raw-fetch": "a hand-written fetch(): call the API through the Eden Treaty client (src/lib/api/treaty.ts)",
  "n-plus-one": "an API call per item of a list: add or reuse a list endpoint that returns the whole set in one call (AGENTS.md › No N+1 from the web)",
};

// `api.x(`, `this.api.x(`, `deps.trainerApi.x(`: the client may sit behind a property.
const API_CALL = /(?<![\w$])(?:api|\w+Api)\.[A-Za-z]\w*\(/g;
const N_PLUS_ONE_OK = /guard-ok:\s*n\+1\b/;
/** Page code only: the route files, and the reads they delegate to (src/lib/pageLoads.ts). */
const N_PLUS_ONE_FILES = /^apps\/web\/src\/(routes\/.*\.svelte|lib\/pageLoads\.ts)$/;

/** The index just past the bracket that closes the one at `open`; the end of the text if it never closes. */
function closeOf(text: string, open: number): number {
  const pair: Record<string, string> = { "(": ")", "{": "}" };
  const [o, c] = [text[open], pair[text[open]]];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === o) depth++;
    else if (text[i] === c && --depth === 0) return i + 1;
  }
  return text.length;
}

/**
 * Lines (1-based) with an API call inside something that runs once per item: any `.map` /
 * `.flatMap` / `.forEach` callback (async or not, awaited now or later through `Promise.all(ps)`), or a
 * `for (… of|in …)` body. `// guard-ok: n+1 <why>` on the call's line or the loop's line clears it.
 */
export function nPlusOneLines(content: string): number[] {
  const lineAt = (i: number) => content.slice(0, i).split("\n").length;
  const lines = content.split("\n");
  const found = new Set<number>();
  const scan = (from: number, to: number, openerLine: number) => {
    for (const call of content.slice(from, to).matchAll(API_CALL)) {
      const line = lineAt(from + call.index);
      if (!N_PLUS_ONE_OK.test(lines[line - 1]) && !N_PLUS_ONE_OK.test(lines[openerLine - 1])) found.add(line);
    }
  };
  for (const m of content.matchAll(/\.(?:map|flatMap|forEach)\(/g)) {
    const open = m.index + m[0].length - 1;
    scan(open, closeOf(content, open), lineAt(m.index));
  }
  for (const m of content.matchAll(/\bfor\s+(?:await\s*)?\(/g)) {
    const open = m.index + m[0].length - 1;
    if (!/\b(?:of|in)\b/.test(content.slice(open, closeOf(content, open)))) continue;
    let body = closeOf(content, open);
    while (/\s/.test(content[body] ?? "")) body++;
    // An unbraced body ends at its first `;` or line break, whichever comes first.
    const stops = [content.indexOf(";", body), content.indexOf("\n", body)].filter((i) => i >= 0);
    const end = content[body] === "{" ? closeOf(content, body) : stops.length ? Math.min(...stops) : content.length;
    scan(body, end, lineAt(m.index));
  }
  return [...found].sort((a, b) => a - b);
}

/** Hand-rolled controls and fetch calls in one file, by rule. Zero-count rules are left out. */
export function countRatchets(path: string, content: string): Record<string, number> {
  const counts: Record<string, number> = {};
  const add = (rule: string, n = 1) => {
    if (n) counts[rule] = (counts[rule] ?? 0) + n;
  };
  if (N_PLUS_ONE_FILES.test(path)) add("n-plus-one", nPlusOneLines(content).length);
  const isRoute = ROUTES.test(path);
  const isWeb = WEB_SOURCE.test(path) && !isTestFile(path) && path !== EDEN_CLIENT;
  if (!isRoute && !isWeb) return counts;
  for (const line of content.split("\n")) {
    if (isRoute && !hasEscape(line, "raw-controls")) {
      add("raw-select", (line.match(/<select\b/g) ?? []).length);
      add("raw-textarea", (line.match(/<textarea\b/g) ?? []).length);
      for (const attr of line.matchAll(/\bclass="([^"]*)"/g)) {
        for (const token of attr[1].split(/\s+/)) {
          if (token === "input") add("raw-input");
          else if (token === "btn") add("raw-btn");
          else if (token === "panel") add("raw-panel");
        }
      }
    }
    if (isWeb && !hasEscape(line, "eden")) add("raw-fetch", (line.match(/(?<![.\w$])fetch\(/g) ?? []).length);
  }
  return counts;
}

/** rule → path → count, the committed `baseline.json`. */
export type Baseline = Record<string, Record<string, number>>;

/** Counts may fall (fix them as you pass) but never rise above what's committed. */
export function checkRatchet(files: { path: string; content: string }[], baseline: Baseline): Violation[] {
  const out: Violation[] = [];
  for (const f of files) {
    for (const [rule, count] of Object.entries(countRatchets(f.path, f.content))) {
      const allowed = baseline[rule]?.[f.path] ?? 0;
      if (count > allowed) {
        out.push(v(rule, `${f.path}: ${count} (baseline ${allowed}) — ${RATCHET_HELP[rule]}. Or mark a justified line \`// guard-ok: ${rule === "raw-fetch" ? "eden" : rule === "n-plus-one" ? "n+1" : "raw-controls"} <why>\`.`));
      }
    }
  }
  return out;
}

/** The baseline for a set of files: what a clean checkout holds today. */
export function computeBaseline(files: { path: string; content: string }[]): Baseline {
  const out: Baseline = {};
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    for (const [rule, count] of Object.entries(countRatchets(f.path, f.content))) (out[rule] ??= {})[f.path] = count;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

// ── push (pre-push) ─────────────────────────────────────────────────────────

/** Paths whose change in a release needs a prod dump first (AGENTS.md › Push or release). */
export const touchesData = (paths: string[]): boolean => paths.some((p) => /^packages\/db\/(drizzle\/|seed\/|library\/exercise-library\.json$)/.test(p));

export interface DumpFile {
  name: string;
  size: number;
  mtimeMs: number;
}

export const DUMP_DIR = "/tmp/program-tracker/db";

export function checkReleaseDump(p: { dataChanged: boolean; dumps: DumpFile[]; sinceMs: number; version: string }): Violation[] {
  if (!p.dataChanged) return [];
  const ok = p.dumps.some((d) => /^pre-v.*\.dump$/.test(d.name) && d.size > 0 && d.mtimeMs >= p.sinceMs);
  if (ok) return [];
  return [
    v(
      "release-dump",
      `this push ships database changes (packages/db drizzle/ or seed), and ${DUMP_DIR}/ has no non-empty pre-v*.dump newer than the last release tag.\nBack up prod first:\n  mkdir -p ${DUMP_DIR} && set -a && source .env.production && set +a && pg_dump "$DATABASE_URL" -Fc -f ${DUMP_DIR}/pre-v${p.version}-$(date +%Y%m%d-%H%M).dump`,
    ),
  ];
}

/** A `chore: release vX.Y.Z` HEAD must carry its tag and a changelog with no `[draft]` lines left. */
export function checkReleaseShape(p: { subject: string; headSha: string; tagCommit: string | null; changelog: string }): Violation[] {
  const m = /^chore: release v(\d+\.\d+\.\d+)$/.exec(p.subject);
  if (!m) return [];
  const out: Violation[] = [];
  if (p.tagCommit !== p.headSha) out.push(v("release-tag", `release commit v${m[1]} has no tag v${m[1]} on it — \`bun run release\` makes the commit and the tag together`));
  if (p.changelog.includes("[draft]")) out.push(v("release-draft", "CHANGELOG.md still has [draft] lines"));
  return out;
}

export const VERSION_TAG = /^v\d+\.\d+\.\d+$/;

// ── Claude hooks ────────────────────────────────────────────────────────────

/** Shell-ish tokens of one command: quotes grouped, no expansion. */
export function tokenize(cmd: string): string[] {
  const out: string[] = [];
  let cur = "";
  let has = false;
  let quote: string | null = null;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && i + 1 < cmd.length) cur += cmd[++i];
      else cur += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      has = true;
    } else if (c === "\\" && i + 1 < cmd.length) {
      cur += cmd[++i];
      has = true;
    } else if (/\s/.test(c)) {
      if (has || cur) out.push(cur);
      cur = "";
      has = false;
    } else {
      cur += c;
      has = true;
    }
  }
  if (has || cur) out.push(cur);
  return out;
}

/** Command split at unquoted `;`, `&&`, `||`, `|`, `&` and newlines, each segment tokenized. */
export function segments(cmd: string): string[][] {
  const parts: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote) {
      cur += c;
      if (c === quote) quote = null;
    } else if (c === "'" || c === '"') {
      quote = c;
      cur += c;
    } else if (c === "\\" && i + 1 < cmd.length) {
      cur += c + cmd[++i];
    } else if (c === "&" && (cmd[i - 1] === ">" || cmd[i + 1] === ">")) {
      cur += c; // 2>&1, &>file: a redirect, not a command separator
    } else if (c === ";" || c === "|" || c === "&" || c === "\n") {
      parts.push(cur);
      cur = "";
    } else cur += c;
  }
  parts.push(cur);
  return parts.map(tokenize).filter((t) => t.length);
}

interface GitCall {
  sub: string;
  args: string[];
  /** `-c key=value` options before the subcommand */
  configs: string[];
  /** every option before the subcommand (`-c`, `--config-env`, `--exec-path`, …) */
  globals: string[];
}

/** `git [-C dir] [-c k=v] <sub> args…` → its parts, or null if the segment isn't git. */
function parseGit(tokens: string[]): GitCall | null {
  let i = 0;
  while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i])) i++; // env prefix
  if (tokens[i] !== "git" && !tokens[i]?.endsWith("/git")) return null;
  i++;
  const configs: string[] = [];
  const globals: string[] = [];
  while (i < tokens.length && tokens[i].startsWith("-")) {
    globals.push(tokens[i]);
    if (tokens[i] === "-c" && tokens[i + 1] !== undefined) {
      configs.push(tokens[i + 1]);
      i += 2;
    } else if (["-C", "--git-dir", "--work-tree", "--config-env", "--exec-path", "--namespace"].includes(tokens[i])) i += 2;
    else i++;
  }
  return i < tokens.length ? { sub: tokens[i], args: tokens.slice(i + 1), configs, globals } : null;
}

/** Short options that take a value, so what follows is never a flag cluster. */
const COMMIT_VALUE_OPTS = new Set(["m", "F", "C", "c", "S", "u", "t", "s"]);

/** True when `git commit` args carry `-n` (alone or in a cluster like `-an`) — skipping hooks. */
export function commitSkipsHooks(args: string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--no-verify") return true;
    if (a.startsWith("--")) {
      if (["--message", "--file", "--reuse-message", "--reedit-message", "--author", "--date"].includes(a)) i++;
      continue;
    }
    if (!a.startsWith("-") || a === "-") continue;
    const letters = a.slice(1);
    for (let k = 0; k < letters.length; k++) {
      if (letters[k] === "n") return true;
      if (COMMIT_VALUE_OPTS.has(letters[k])) {
        if (k === letters.length - 1) i++; // value is the next token
        break;
      }
    }
  }
  return false;
}

export interface BashContext {
  /**
   * A subagent (the hook input carried an `agent_id`) or a sandboxed headless run
   * (PT_AGENT_SANDBOX=1, set by the feedback watcher): the never-delegate rules apply.
   */
  subagent: boolean;
  /** PT_AGENT_SANDBOX=1, the feedback agent: Bash runs only the skill's commands (checkSandboxBash) */
  sandbox: boolean;
  branch: string | null;
  dirty: boolean;
}

/** `.env`, `.env.local`, … but not `.env.example`; any case, as macOS paths are case-insensitive. */
const ENV_FILE = /(^|\/)\.env(\.(?!example$)[\w.-]+)?$/i;
/**
 * git options that write a file or run a command, so a `git log:*` / `git show:*`
 * allow rule is not read-only with them: `--output=<path>`, `--upload-pack=<cmd>`,
 * `--receive-pack=<cmd>`, `--exec=<cmd>`, `-O<pager>` / `--open-files-in-pager` (git grep).
 */
const GIT_ESCAPE_ARG = /^(--output|--upload-pack|--receive-pack|--exec|--open-files-in-pager)(=|$)|^-O/;

const SANDBOX_COMMANDS =
  "the feedback agent runs only the skill's commands (git fetch origin main --quiet, git log, git show, bun run feedback:agent), optionally piped into head, tail, wc, grep, sort or uniq with no file arguments, written with letters, digits, spaces and _ . / : = @ , + % | - only";

/**
 * Every character a feedback-agent command may contain. No quotes, backslash,
 * `#`, newline, tab, `;&<>$`, backtick, `(){}[]*?!`, nor `^` and `~` (zsh's
 * extendedglob and ~ expansion): with none of them the
 * shell does nothing but split on spaces and pipe on `|`, so the stages read
 * here are the ones bash runs — no parser to get out of step with bash.
 */
const SANDBOX_CHARS = /^[A-Za-z0-9 _./:=@,+%|-]*$/;

/** Pipe filters the feedback agent may use: their flags, the flags that take a value, and how many plain arguments. */
const FILTERS: Record<string, { flags: RegExp; valued: Set<string>; args: number }> = {
  head: { flags: /^-\d+$/, valued: new Set(["-n", "-c"]), args: 0 },
  tail: { flags: /^-\d+$/, valued: new Set(["-n", "-c"]), args: 0 },
  wc: { flags: /^-[lwcm]+$/, valued: new Set(), args: 0 },
  grep: { flags: /^-[invcEFwoxqhH]+$/, valued: new Set(["-A", "-B", "-C", "-m", "-e"]), args: 1 },
  sort: { flags: /^-[rnu]+$/, valued: new Set(), args: 0 },
  uniq: { flags: /^-c$/, valued: new Set(), args: 0 },
};

/** True when a piped stage is one of FILTERS reading only its stdin (a plain argument to grep is the pattern; with -e, none). */
function filterOk(tokens: string[]): boolean {
  const f = FILTERS[tokens[0]];
  if (!f) return false;
  let args = 0;
  let patterned = false;
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    if (f.valued.has(t)) {
      const val = tokens[++i];
      if (val === undefined || (t !== "-e" && !/^\d+$/.test(val))) return false;
      if (t === "-e") patterned = true;
    } else if (t.startsWith("-")) {
      if (!f.flags.test(t)) return false;
    } else args++;
  }
  return args <= (patterned ? 0 : f.args);
}

/**
 * The `feedback:agent` subcommands the answer-feedback skill runs. Not
 * `dataset` (every ticket and fix as JSON) nor `calibration`: ticket text
 * could ask for them, and the reply would carry other trainers' tickets.
 */
const FEEDBACK_AGENT_SUBCOMMANDS = new Set(["inbox", "open", "lessons", "logs", "duplicate", "answer"]);

/** Why a first-in-pipe stage is not one of the skill's commands; null when it is. */
function notSkillCommand(tokens: string[]): string | null {
  if (tokens[0] === "bun" && tokens[1] === "run" && tokens[2] === "feedback:agent")
    return FEEDBACK_AGENT_SUBCOMMANDS.has(tokens[3] ?? "") ? null : `\`feedback:agent ${tokens[3] ?? ""}\` is not one the skill uses (${[...FEEDBACK_AGENT_SUBCOMMANDS].join(", ")})`;
  const git = tokens[0] === "git" ? parseGit(tokens) : null;
  if (!git) return `\`${tokens[0]}\` is not one of them`;
  if (git.globals.length) return `git options before the subcommand (${git.globals.join(" ")}) are not allowed`;
  if (git.sub === "fetch") return git.args.join(" ") === "origin main --quiet" ? null : "the only fetch is `git fetch origin main --quiet`";
  if (git.sub !== "log" && git.sub !== "show") return `\`git ${git.sub}\` is not one of them`;
  const esc = git.args.filter((t) => GIT_ESCAPE_ARG.test(t));
  if (esc.length) return `\`git ${git.sub}\` with ${esc.map((t) => t.split("=")[0]).join(", ")} can write files or run commands`;
  const hidden = git.args.filter((t) => GIT_HIDDEN_REF.test(t) || privatePath(t.slice(t.indexOf(":") + 1)));
  return hidden.length ? `\`git ${git.sub}\` with ${hidden.join(", ")} reaches stashes, reflogs, other refs or a private folder (docs/, feedback/, FEEDBACK*, backups/)` : null;
}

/** Stashes, reflogs and every-ref walks, which reach work that never shipped: `stash`, `refs/`, `-g`, `--walk-reflogs`, `--all`, `--reflog`, `--glob`. */
const GIT_HIDDEN_REF = /stash|refs\/|^-g$|^--(walk-reflogs|all|reflog|glob|branches|tags|remotes)(=|$)/i;

/** A repo-relative path in a private, git-ignored folder (docs/ was tracked once, so history still has it). */
function privatePath(raw: string): boolean {
  const rel = posix.normalize(raw.replace(/^\.\//, ""));
  return /^(backups|docs|feedback)(\/|$)|^FEEDBACK[^/]*$/i.test(rel);
}

/**
 * The feedback agent's Bash (PT_AGENT_SANDBOX=1): an allowlist, not a deny list,
 * as Claude Code allows read-only commands in the repo on its own and a
 * recursive `grep -r` / `rg` there reads the .env files. First the characters
 * (SANDBOX_CHARS: no quoting, comments, separators, redirects, expansion or
 * globs), then each `|` stage: the first one of the skill's commands, the rest
 * stdin-only filters.
 */
export function checkSandboxBash(command: string): Violation[] {
  const refuse = (why: string) => [v("claude-sandbox-bash", `${why}: ${SANDBOX_COMMANDS}`)];
  if (!SANDBOX_CHARS.test(command)) {
    const bad = [...new Set(command.replace(/[A-Za-z0-9 _./:=@,+%|-]/g, ""))].map((c) => JSON.stringify(c)).join(" ");
    return refuse(`character(s) ${bad} not allowed (for a path with ( ) [ ], e.g. a SvelteKit route, use the Read tool instead of git show)`);
  }
  const stages = command.split("|").map((part) => part.split(" ").filter(Boolean));
  if (stages.some((t) => !t.length)) return refuse("an empty stage (`||` or a stray `|`)");
  const why = notSkillCommand(stages[0]);
  if (why) return refuse(why);
  for (const tokens of stages.slice(1)) if (!filterOk(tokens)) return refuse(`\`${tokens.join(" ")}\` is not a stdin-only filter`);
  return [];
}

const READERS = new Set(["cat", "head", "tail", "less", "more", "bat", "source", ".", "cp", "tee", "grep", "rg", "sed", "awk"]);

/** What the Claude Bash hook refuses. Returns the reasons, empty to allow. */
export function checkBashCommand(command: string, ctx: BashContext, depth = 0): Violation[] {
  const out: Violation[] = depth === 0 && ctx.sandbox ? checkSandboxBash(command) : [];
  for (const tokens of segments(command)) {
    // nested shell: bash -c "git commit --no-verify"
    const shell = tokens.findIndex((t) => /^(ba|z|da|k)?sh$/.test(t.split("/").pop() ?? ""));
    if (depth < 3 && shell >= 0 && shell <= 1) {
      const c = tokens.indexOf("-c", shell);
      if (c >= 0 && tokens[c + 1]) out.push(...checkBashCommand(tokens[c + 1], ctx, depth + 1));
    }
    if (tokens[0] === "eval" && depth < 3) out.push(...checkBashCommand(tokens.slice(1).join(" "), ctx, depth + 1));

    const git = parseGit(tokens);
    if (git) {
      const hooksPath = [...git.configs, ...(git.sub === "config" ? git.args : [])].some((t) => /^core\.hookspath/i.test(t));
      if (hooksPath) out.push(v("claude-hooks-path", "git hooks are the floor: never change core.hooksPath"));
      const hooked = ["commit", "push", "merge", "am", "cherry-pick", "rebase", "revert"].includes(git.sub);
      if (git.sub === "commit" ? commitSkipsHooks(git.args) : hooked && git.args.includes("--no-verify")) {
        out.push(v("claude-no-verify", `\`git ${git.sub}\` with --no-verify / -n skips the guards; fix what they report instead`));
      }
      if (git.sub === "push") {
        const force = git.args.some((a) => a === "-f" || a.startsWith("--force") || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(a));
        const positional = git.args.filter((a) => !a.startsWith("-"));
        const toMain = positional.slice(1).some((a) => /(^|[:+])(main|master)$/.test(a)) || positional.length < 2;
        if (force && toMain) out.push(v("claude-force-push", "never force-push main (or an unnamed branch that may be main)"));
        if (ctx.subagent) out.push(v("claude-subagent-push", "subagents never push: the main thread does (AGENTS.md › Never delegate)"));
      }
      if (git.sub === "reset" && git.args.includes("--hard") && ctx.dirty && (ctx.branch === "main" || ctx.branch === null)) {
        out.push(v("claude-reset-hard", "`git reset --hard` on main with uncommitted changes would lose them"));
      }
    }
    if (ctx.subagent) {
      const runner = /^(bun|bunx|npm|pnpm)$/.test(tokens[0].split("/").pop()!);
      if (runner && (tokens.some((t, i) => t === "release" && tokens[i - 1] === "run") || tokens.some((t) => /(^|\/)release\.ts$/.test(t)))) out.push(v("claude-subagent-release", "subagents never cut a release (AGENTS.md › Never delegate)"));
      if (tokens.some((t) => t === "pg_dump" || t.endsWith("/pg_dump"))) out.push(v("claude-subagent-pg-dump", "subagents never dump the prod database (AGENTS.md › Never delegate)"));
      const reader = tokens.find((t) => READERS.has(t));
      if (reader && tokens.some((t) => ENV_FILE.test(t))) out.push(v("claude-subagent-env", "subagents never read .env files (AGENTS.md › Never delegate)"));
    }
  }
  return out;
}

/** Code file extensions a feedback-agent Grep glob may name. */
const CODE_EXT = "ts|tsx|js|jsx|mjs|cjs|mts|cts|svelte|json|md|css|html|yaml|yml|toml|txt|sh";
const GLOB_FILE = new RegExp(`^\\*\\.((${CODE_EXT})|\\{(${CODE_EXT})(,(${CODE_EXT}))*\\})$`, "i");
const GLOB_DIR = /^(\*\*?|[\w@-][\w@.-]*)$/;

/**
 * A Grep glob the feedback agent may use: plain folders (or `*` / `**`), then
 * `*.<code ext>` or `*.{ext,ext}`. Anything else (`*`, `.[e]nv*`, `*.agent`,
 * `*.local`, braces of other names) could match a `.env*` file, as `*` matches
 * a leading dot in Grep's globs.
 */
export function safeGrepGlob(glob: string): boolean {
  const parts = glob.split("/");
  const file = parts.pop()!;
  return GLOB_FILE.test(file) && parts.every((d) => GLOB_DIR.test(d) && !/env/i.test(d) && !d.startsWith(".")) && !/^(backups|docs|feedback)$/i.test(parts[0] ?? "");
}

/**
 * Git-ignored data the feedback agent never reads: dumps, release dumps,
 * `.wrangler/` and `.playwright-cli/` anywhere; `backups/`, `docs/`,
 * `feedback/` and `FEEDBACK*.md` at the repo root (they may hold client data;
 * `apps/web/src/lib/feedback/` is code); `.sql` outside the migrations. The
 * path is resolved against `root` first, so `..` can't step around a rule.
 */
function sandboxData(path: string, root: string): boolean {
  // macOS paths ignore case: compare lower-cased, so /USERS/…/FEEDBACK.md is the same file
  const abs = posix.resolve(root, path).toLowerCase();
  const rel = posix.relative(root.toLowerCase(), abs);
  if (/\.dump$|(^|\/)\.(wrangler|playwright-cli)(\/|$)|^(\/private)?\/tmp\/program-tracker(\/|$)|^\/users\/[^/]+\/\.claude(\/|$)/.test(abs)) return true;
  if (privatePath(rel)) return true;
  return /\.sql$/.test(abs) && !rel.startsWith("packages/db/drizzle/");
}

/**
 * Folders a feedback-agent Grep with a `glob` or `type` must search inside:
 * ripgrep lets a glob override .gitignore and Claude's Grep passes --hidden,
 * so from the root or a whole app it would reach FEEDBACK*.md, docs/ or
 * .wrangler/. These hold only tracked source. With no glob or type, Grep
 * keeps .gitignore and may search anywhere.
 */
const GREP_SOURCE = /^(apps\/[^/]+\/(src|scripts)|packages\/[^/]+\/src|packages\/db\/drizzle|scripts)(\/|$)/;

/** ripgrep file types a feedback-agent Grep may name: code only (`sh` matches .env files, `sql` the backups). */
const GREP_TYPES = new Set(["ts", "typescript", "js", "svelte", "json", "md", "markdown", "css", "html", "rust", "py", "go", "yaml", "toml"]);

/**
 * Read / Grep inputs a subagent or sandboxed run may not touch: any `.env*`
 * file (`.env.example` excepted, any case) by path, or a Grep glob aimed at
 * one. The feedback agent (`sandbox`) also may not name git-ignored data, and
 * its Grep globs must pass `safeGrepGlob`.
 */
export function checkClaudeRead(input: { file_path?: string; path?: string; glob?: string; type?: string }, sandbox = false, root = "/"): Violation[] {
  const paths = [input.file_path, input.path].filter((p): p is string => !!p).map((p) => posix.normalize(p).replace(/\/+$/, ""));
  const envGlob = !!input.glob && /(^|[/{,])\.env(?!\.example\b)/i.test(input.glob);
  if (paths.some((p) => ENV_FILE.test(p)) || envGlob) return [v("claude-subagent-env", "subagents and the feedback agent never read .env files (AGENTS.md › Never delegate)")];
  if (!sandbox) return [];
  if (paths.some((p) => p.startsWith("~"))) return [v("claude-sandbox-data", "the feedback agent names files by their path in the repo, never with ~")];
  if (paths.some((p) => sandboxData(p, root))) return [v("claude-sandbox-data", "the feedback agent never reads dumps, backups/, docs/, feedback/, FEEDBACK*.md, .wrangler/, .playwright-cli/, ~/.claude or .sql files outside packages/db/drizzle/")];
  if (input.type && !GREP_TYPES.has(input.type.toLowerCase())) return [v("claude-sandbox-glob", `Grep type \`${input.type}\` is not a code type (${[...GREP_TYPES].join(", ")}): \`sh\` matches .env files, \`sql\` the backups`)];
  if (input.glob && !safeGrepGlob(input.glob)) return [v("claude-sandbox-glob", `Grep glob \`${input.glob}\` could match a .env file: the feedback agent's globs are folders then *.<code ext> or *.{ext,ext} (e.g. **/*.svelte), or no glob at all`)];
  if (input.glob || input.type) {
    const rel = input.path ? posix.relative(root.toLowerCase(), posix.resolve(root, input.path).toLowerCase()) : "";
    if (!GREP_SOURCE.test(rel)) return [v("claude-sandbox-glob", `a Grep with a glob or type must search inside a source folder (apps/<app>/src, apps/<app>/scripts, packages/<pkg>/src, packages/db/drizzle, scripts), not \`${input.path ?? "the repo root"}\`: a glob overrides .gitignore; or drop the glob`)];
  }
  return [];
}

/** Edit/Write targets the Claude hook refuses. `released` is the migration paths in the last tag. */
export function checkClaudePath(relPath: string, released: ReadonlySet<string>): Violation[] {
  const name = relPath.split("/").pop() ?? "";
  if (name === "COMMITS.md") return [v("claude-path", "COMMITS.md is generated by the post-commit hook; never edit it")];
  if (ENV_FILE.test(relPath)) return [v("claude-path", `${relPath}: env files hold secrets; never edit them`)];
  if (released.has(relPath)) return [v("claude-path", `${relPath} is a released migration; add a new one instead`)];
  return [];
}

/** PostToolUse feedback for an edited .svelte file: the runes and raw-control rules, one message. */
export function svelteFeedback(path: string, content: string, baseline: Baseline): string | null {
  const found = [...checkSvelteRunes(path, content), ...checkRatchet([{ path, content }], baseline)];
  return found.length ? `Guards: ${path} breaks a repo rule —\n${found.map((x) => `- ${x.message}`).join("\n")}` : null;
}
