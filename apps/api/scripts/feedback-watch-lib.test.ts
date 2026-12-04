import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_SPAWN_ENV, DEFAULT_AGENT_CMD, RETRY_MS, insideAgentDir, intervalMs, parseRunPointer, parseState, shouldRun, transcriptName } from "./feedback-watch-lib";

const NOW = 1_800_000_000_000;

describe("shouldRun", () => {
  const fresh = { cursor: null, lastRunAt: null };
  test("an empty inbox never runs, whatever the state", () => {
    expect(shouldRun(fresh, { inbox: 0, cursor: "" }, NOW)).toEqual({ run: false, reason: "inbox empty" });
    expect(shouldRun({ cursor: "a", lastRunAt: 0 }, { inbox: 0, cursor: "" }, NOW).run).toBe(false);
  });
  test("new or changed work runs at once", () => {
    expect(shouldRun(fresh, { inbox: 2, cursor: "a" }, NOW)).toEqual({ run: true, reason: "new work" });
    expect(shouldRun({ cursor: "a", lastRunAt: NOW - 1000 }, { inbox: 2, cursor: "b" }, NOW)).toEqual({ run: true, reason: "new work" });
  });
  test("the same work waits for the retry window", () => {
    const state = { cursor: "a", lastRunAt: NOW - 5 * 60_000 };
    expect(shouldRun(state, { inbox: 1, cursor: "a" }, NOW)).toEqual({ run: false, reason: "same 1 ticket(s) as the run 5m ago" });
    expect(shouldRun(state, { inbox: 1, cursor: "a" }, state.lastRunAt + RETRY_MS)).toEqual({ run: true, reason: "retry" });
    expect(shouldRun({ cursor: "a", lastRunAt: null }, { inbox: 1, cursor: "a" }, NOW)).toEqual({ run: true, reason: "retry" });
  });
});

describe("intervalMs", () => {
  test("defaults to 60s, floors at 15s", () => {
    expect(intervalMs(undefined)).toBe(60_000);
    expect(intervalMs("nope")).toBe(60_000);
    expect(intervalMs("-5")).toBe(60_000);
    expect(intervalMs("5")).toBe(15_000);
    expect(intervalMs("120")).toBe(120_000);
  });
});

describe("parseState", () => {
  test("reads a saved state; junk starts fresh", () => {
    expect(parseState('{"cursor":"ab","lastRunAt":5}')).toEqual({ cursor: "ab", lastRunAt: 5 });
    expect(parseState(null)).toEqual({ cursor: null, lastRunAt: null });
    expect(parseState("{oops")).toEqual({ cursor: null, lastRunAt: null });
    expect(parseState('{"cursor":3,"lastRunAt":"x"}')).toEqual({ cursor: null, lastRunAt: null });
  });
});

describe("DEFAULT_AGENT_CMD", () => {
  test("runs the skill headless with a read-only allowlist", () => {
    expect(DEFAULT_AGENT_CMD.slice(0, 3)).toEqual(["claude", "-p", "/answer-feedback"]);
    const allowed = DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--allowedTools") + 1];
    expect(allowed).toContain("Bash(bun run feedback:agent inbox)");
    expect(allowed).toContain("Edit(//tmp/pt-fb-agent/**)");
    expect(allowed).not.toMatch(/Bash\(\*\)|git push|Edit\((?!\/\/tmp\/pt-fb-agent\/)/);
  });
  test("denies every .env* read: repo root, any depth, any absolute path", () => {
    const denied = DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--disallowedTools") + 1].split(",");
    expect(denied).toEqual(expect.arrayContaining(["Read(./.env*)", "Read(**/.env*)", "Read(//**/.env*)"]));
  });
  test("reads only the repo (Claude Code's default) and the scratch folder: no bare Read/Grep/Glob", () => {
    const allowed = DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--allowedTools") + 1].split(",");
    expect(allowed).toContain("Read(//tmp/pt-fb-agent/**)");
    expect(allowed.filter((t) => ["Read", "Grep", "Glob"].includes(t))).toEqual([]);
  });
  test("loads the guard hook itself for Bash, Read and Grep, failing closed; no MCP servers", () => {
    const settings = JSON.parse(DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--settings") + 1]);
    const [entry] = settings.hooks.PreToolUse;
    expect(entry.matcher.split("|").sort()).toEqual(["Bash", "Grep", "Read"]);
    expect(entry.hooks[0].command).toContain("scripts/guards/claude.ts");
    expect(entry.hooks[0].command).toEndWith("|| exit 2");
    expect(DEFAULT_AGENT_CMD).toContain("--strict-mcp-config");
  });
  test("runs without the owner's auto-memory and can't read ~/.claude", () => {
    expect(JSON.parse(DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--settings") + 1]).autoMemoryEnabled).toBe(false);
    const denied = DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--disallowedTools") + 1].split(",");
    expect(denied).toEqual(expect.arrayContaining(["Read(~/.claude/**)", "Read(//Users/*/.claude/**)"]));
  });
  test("names its built-in tools, so Grep and Glob exist without a bare allow rule", () => {
    expect(DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--tools") + 1].split(",").sort()).toEqual(["Bash", "Edit", "Glob", "Grep", "Read"]);
  });
  test("denies the git-ignored data in the repo: root .sql backups, dumps, backups/, .wrangler/", () => {
    const denied = DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--disallowedTools") + 1].split(",");
    for (const rule of ["Read(./*.sql)", "Read(**/*.dump)", "Read(//**/*.dump)", "Read(./backups/**)", "Read(**/.wrangler/**)", "Read(//tmp/program-tracker/**)", "Read(**/.playwright-cli/**)", "Read(./docs/**)", "Read(./feedback/**)", "Read(./FEEDBACK*.md)"]) expect(denied).toContain(rule);
    expect(denied).not.toContain("Read(**/*.sql)"); // migrations in packages/db/drizzle stay readable
  });
  test("denies git options that write files or run commands, which git show:* would allow", () => {
    const denied = DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--disallowedTools") + 1].split(",");
    for (const flag of ["--output", "--upload-pack", "--receive-pack", "--exec", "--config-env"]) expect(denied).toContain(`Bash(git *${flag}*)`);
  });
  test("Bash is exact commands and narrow prefixes: no open git fetch, no MCP wildcard", () => {
    const allowed = DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--allowedTools") + 1].split(",");
    expect(allowed.filter((t) => t.startsWith("Bash("))).toEqual([
      "Bash(git fetch origin main --quiet)",
      "Bash(git log --oneline:*)",
      "Bash(git show:*)",
      "Bash(bun run feedback:agent inbox)",
      "Bash(bun run feedback:agent open)",
      "Bash(bun run feedback:agent lessons:*)",
      "Bash(bun run feedback:agent logs:*)",
      "Bash(bun run feedback:agent duplicate:*)",
      "Bash(bun run feedback:agent answer:*)",
    ]);
    expect(allowed.join(",")).not.toMatch(/feedback:agent:\*|dataset|calibration/);
    expect(allowed.some((t) => /^Bash\(git fetch[^)]*:\*\)$/.test(t))).toBe(false);
    expect(allowed.some((t) => t.startsWith("mcp__"))).toBe(false);
  });
  test("writes its run as stream-json, which -p only allows with --verbose", () => {
    const i = DEFAULT_AGENT_CMD.indexOf("--output-format");
    expect(DEFAULT_AGENT_CMD[i + 1]).toBe("stream-json");
    expect(DEFAULT_AGENT_CMD).toContain("--verbose");
  });
  test("runs sandboxed, so the guard hook holds it to the subagent rules", () => {
    expect(AGENT_SPAWN_ENV).toEqual({ PT_AGENT_SANDBOX: "1" });
  });
  test("pins Opus at medium effort instead of the global default model", () => {
    expect(DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--model") + 1]).toBe("opus");
    expect(DEFAULT_AGENT_CMD[DEFAULT_AGENT_CMD.indexOf("--effort") + 1]).toBe("medium");
  });
});

describe("run pointer", () => {
  test("reads the run in progress; junk is none", () => {
    expect(parseRunPointer('{"transcript":"/tmp/pt-fb-agent/run-x.jsonl","startedAt":5}')).toEqual({ transcript: "/tmp/pt-fb-agent/run-x.jsonl", startedAt: 5 });
    expect(parseRunPointer(null)).toBeNull();
    expect(parseRunPointer('{"transcript":3}')).toBeNull();
  });
  test("transcript names sort by start time", () => {
    expect(transcriptName(Date.UTC(2026, 10, 11, 10, 4, 5, 123))).toBe("run-2026-11-11T10-04-05-123Z.jsonl");
    expect(transcriptName(1) < transcriptName(2)).toBe(true);
  });
});

describe("insideAgentDir", () => {
  // A stand-in for /tmp/pt-fb-agent, with a secret next to it.
  const root = mkdtempSync(join(tmpdir(), "pt-fb-path-"));
  const dir = join(root, "agent");
  mkdirSync(dir);
  writeFileSync(join(root, ".env.production"), "SECRET=1");
  writeFileSync(join(dir, "FB-001-answer.json"), "{}");
  symlinkSync(join(root, ".env.production"), join(dir, "run.jsonl"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test("green: a file in the folder, by absolute or relative path, comes back as its real path", () => {
    const real = realpathSync(join(dir, "FB-001-answer.json"));
    expect(insideAgentDir(join(dir, "FB-001-answer.json"), dir)).toBe(real);
    expect(insideAgentDir(join(dir, "sub", "..", "FB-001-answer.json"), dir)).toBe(real);
  });
  test("red: a path that climbs out, relative or absolute", () => {
    expect(insideAgentDir("../.env.production", dir)).toBeNull();
    expect(insideAgentDir(join(dir, "..", ".env.production"), dir)).toBeNull();
    expect(insideAgentDir(`${dir}/../../etc/x`, dir)).toBeNull();
    expect(insideAgentDir("/tmp/pt-fb-agent/../../etc/passwd")).toBeNull();
  });
  test("red: a symlink inside the folder that points out", () => {
    expect(insideAgentDir(join(dir, "run.jsonl"), dir)).toBeNull();
  });
  test("red: the folder itself, a missing file, a missing folder", () => {
    expect(insideAgentDir(dir, dir)).toBeNull();
    expect(insideAgentDir(join(dir, "nope.json"), dir)).toBeNull();
    expect(insideAgentDir(join(root, "none", "a.json"), join(root, "none"))).toBeNull();
  });
});
