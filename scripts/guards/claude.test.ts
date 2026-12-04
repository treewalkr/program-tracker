import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Env, type HookInput, handle } from "./claude";

const env = (over: Partial<Env> = {}): Env => ({
  root: "/repo",
  branch: () => "main",
  dirty: () => false,
  released: () => new Set(["packages/db/drizzle/0050_old.sql"]),
  read: () => null,
  baseline: {},
  sandbox: false,
  ...over,
});
const bash = (command: string, extra: Partial<HookInput> = {}): HookInput => ({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, ...extra });

describe("claude hook: PreToolUse Bash", () => {
  test("red: --no-verify blocks, with a reason", () => {
    expect(handle(bash("git commit --no-verify -m x"), env()).block).toContain("skips the guards");
  });
  test("green: an ordinary command passes", () => {
    expect(handle(bash("git status"), env())).toEqual({});
  });
  test("red: the subagent ban applies only when agent_id is present", () => {
    expect(handle(bash("git push origin main", { agent_id: "a1" }), env()).block).toContain("subagents never push");
    expect(handle(bash("git push origin main"), env())).toEqual({});
  });
  test("red: reset --hard on a dirty main; green when clean", () => {
    expect(handle(bash("git reset --hard origin/main"), env({ dirty: () => true })).block).toContain("uncommitted");
    expect(handle(bash("git reset --hard origin/main"), env())).toEqual({});
  });
});

describe("claude hook: subagents and the sandboxed feedback agent", () => {
  const read = (tool_name: string, tool_input: HookInput["tool_input"], extra: Partial<HookInput> = {}): HookInput => ({ hook_event_name: "PreToolUse", tool_name, tool_input, ...extra });
  const sub = { agent_id: "a1" };
  test("red: Read or Grep of a .env file, in a subagent or with PT_AGENT_SANDBOX", () => {
    expect(handle(read("Read", { file_path: "/repo/.env.production" }, sub), env()).block).toContain("never read .env");
    expect(handle(read("Read", { file_path: "/repo/.env.local" }), env({ sandbox: true })).block).toContain("never read .env");
    expect(handle(read("Grep", { path: "/repo/.env.agent" }, sub), env()).block).toBeDefined();
    expect(handle(read("Grep", { path: "/repo", glob: ".env*" }), env({ sandbox: true })).block).toBeDefined();
    expect(handle(read("Grep", { glob: "**/.env.*" }, sub), env()).block).toBeDefined();
  });
  test("red: an upper- or mixed-case name, as macOS paths ignore case", () => {
    expect(handle(read("Read", { file_path: "/repo/.ENV.PRODUCTION" }, sub), env()).block).toContain("never read .env");
    expect(handle(read("Read", { file_path: "/repo/apps/web/.Env" }), env({ sandbox: true })).block).toBeDefined();
    expect(handle(read("Grep", { path: "/repo", glob: ".ENV*" }, sub), env()).block).toBeDefined();
    expect(handle(bash("cat .ENV.LOCAL", { agent_id: "a1" }), env()).block).toContain("never read .env");
    expect(handle({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: "/repo/.ENV.AGENT" } }, env()).block).toBeDefined();
    expect(handle(read("Read", { file_path: "/repo/.ENV.EXAMPLE" }, sub), env())).toEqual({});
  });
  test("red: the feedback agent's Grep globs that could match a .env file, and git-ignored data", () => {
    const box = env({ sandbox: true });
    for (const glob of [".[e]nv*", "*.agent", "*.local", "*", "**/*", "*.{agent,ts}", "*.TEST-SECRET", ".e*", "**/.*", "env/*.ts"])
      expect([glob, handle(read("Grep", { path: "/repo", glob }), box).block ?? ""]).toEqual([glob, expect.stringMatching(/glob|never read .env/)]);
    for (const file_path of [
      "/repo/.pre-cleanup-backup-2026-11-01.sql",
      "/repo/backups/pre-v0.1.41.dump",
      "/repo/apps/web/.wrangler/state/x",
      "/tmp/program-tracker/db/pre-v0.1.62.dump",
      "/repo/packages/db/drizzle/../../../backup-x.sql",
      "packages/db/drizzle/../../../backup-x.sql",
      "/repo/docs/assessment-plan.md",
      "/repo/feedback/feedback.json",
      "/repo/FEEDBACK-ANALYSIS.md",
      "/repo/apps/web/.playwright-cli/page.yml",
      "/REPO/FEEDBACK.md",
      "/Repo/Docs/plan.md",
      "/Users/ralim1/.claude/projects/x/memory/MEMORY.md",
    ])
      expect([file_path, handle(read("Read", { file_path }), box).block ?? ""]).toEqual([file_path, expect.stringContaining("never reads dumps")]);
  });
  test("red: a Grep type that reaches .env files or the backups, and globs into private folders", () => {
    const box = env({ sandbox: true });
    for (const type of ["sh", "sql", "SH", "all"]) expect([type, handle(read("Grep", { path: "/repo", type }), box).block ?? ""]).toEqual([type, expect.stringContaining("not a code type")]);
    for (const glob of ["docs/**/*.md", "feedback/*.json"]) expect([glob, handle(read("Grep", { path: "/repo", glob }), box).block ?? ""]).toEqual([glob, expect.stringContaining("glob")]);
    // a glob overrides .gitignore: from the root or a whole app it would reach FEEDBACK*.md, docs/, .wrangler/
    for (const path of [undefined, "/repo", "/repo/apps/web", "/repo/apps", "/repo/docs"])
      expect([path, handle(read("Grep", { path, glob: "*.md" }), box).block ?? ""]).toEqual([path, expect.stringMatching(/source folder|never reads/)]);
    expect(handle(read("Grep", { path: "/repo", type: "md" }), box).block).toContain("source folder");
    expect(handle(read("Read", { file_path: "~/.claude/projects/x/memory/MEMORY.md" }), box).block).toContain("never with ~");
  });
  test("green: the feedback agent's code globs and migrations; an ordinary subagent's other globs", () => {
    const box = env({ sandbox: true });
    for (const glob of ["*.ts", "**/*.svelte", "lib/**/*.{ts,svelte}", "*.JSON"]) expect([glob, handle(read("Grep", { path: "/repo/apps/web/src", glob }), box)]).toEqual([glob, {}]);
    expect(handle(read("Grep", { path: "/repo/packages/db/drizzle", glob: "*.md" }), box)).toEqual({});
    expect(handle(read("Grep", { path: "/repo/scripts", type: "ts" }), box)).toEqual({});
    expect(handle(read("Grep", { path: "/repo/apps" }), box)).toEqual({});
    expect(handle(read("Grep", { path: "/repo/apps/web/src", type: "svelte" }), box)).toEqual({});
    expect(handle(read("Read", { file_path: "/repo/apps/web/src/lib/feedback/FeedbackDock.svelte" }), box)).toEqual({});
    expect(handle(read("Read", { file_path: "/repo/packages/db/drizzle/0050_old.sql" }), box)).toEqual({});
    expect(handle(read("Grep", { path: "/repo", glob: "*.agent" }, { agent_id: "a1" }), env())).toEqual({});
  });
  test("green: the main thread reads anything; a subagent reads code and .env.example", () => {
    expect(handle(read("Read", { file_path: "/repo/.env.production" }), env())).toEqual({});
    expect(handle(read("Read", { file_path: "/repo/.env.example" }, sub), env())).toEqual({});
    expect(handle(read("Read", { file_path: "/repo/apps/api/src/env.ts" }, sub), env())).toEqual({});
    expect(handle(read("Grep", { path: "/repo/apps", glob: "*.ts" }, sub), env())).toEqual({});
  });
  test("red: the feedback agent's Bash is only the skill's commands", () => {
    const box = env({ sandbox: true });
    const refused = (cmd: string, why: string) => expect(handle(bash(cmd), box).block ?? "").toContain(why);
    refused("git log --output=/tmp/x -1", "with --output");
    refused("git show --output /tmp/x HEAD", "with --output");
    refused("git fetch --upload-pack='touch /tmp/pwned' origin", "not allowed");
    refused("git fetch --upload-pack=touch origin", "the only fetch");
    refused("git push --receive-pack=x origin", "`git push` is not one of them");
    refused("git -c core.pager=id log", "options before the subcommand");
    refused("git --config-env=core.pager=X show HEAD", "options before the subcommand");
    refused("GIT_PAGER=id git log", "is not one of them");
    refused("grep -rn CANARY .", "`grep` is not one of them");
    refused("rg --no-ignore CANARY", "`rg` is not one of them");
    refused("cat .ENV.LOCAL", "`cat` is not one of them");
    refused("git show origin/main:package.json > ~/x", "not allowed");
    refused("git show origin/main:package.json >> /tmp/x", "not allowed");
    refused("git log < .env.local", "not allowed");
    refused("git show $(cat .env.local)", "not allowed");
    refused("git show `cat .env.local`", "not allowed");
    refused("git log --oneline -1 2>&1", "not allowed");
    refused("git log --oneline -1 ; grep -r KEY .", "not allowed");
    refused("git log --oneline -1 || grep -r KEY .", "empty stage");
    refused("git log | grep CANARY .env.local", "not a stdin-only filter");
    refused("git log | grep -e x .env.local", "not a stdin-only filter");
    refused("git log | grep -r x", "not a stdin-only filter");
    refused("git log | sort -o /tmp/x", "not a stdin-only filter");
    refused("git log | xargs cat", "not a stdin-only filter");
    refused("git log --oneline -1 && cat .env.local", "not allowed");
    refused("bash -c 'cat .env.local'", "not allowed");
    refused("bash -c cat", "`bash` is not one of them");
    refused("git show origin/main:apps/web/src/routes/(app)/[id]/+page.svelte", "use the Read tool");
  });
  test("red: git history that reaches stashes, reflogs or the private folders", () => {
    const box = env({ sandbox: true });
    for (const cmd of [
      "git show stash",
      "git show stash@3",
      "git log -g -p",
      "git log --walk-reflogs -p",
      "git log -p --all",
      "git show refs/stash",
      "git show dea4808d:docs/feedback.md",
      "git show dea4808d:./docs/feedback.md",
      "git show dea4808d:apps/../docs/feedback.md",
      "git show dea4808d:FEEDBACK.md",
      "git log -p -- feedback/feedback.json",
      "git log -p -- Backups",
    ])
      expect([cmd, handle(bash(cmd), box).block ?? ""]).toEqual([cmd, expect.stringContaining("reaches stashes")]);
  });
  test("red: feedback:agent subcommands the skill never runs (bulk ticket history, stats)", () => {
    const box = env({ sandbox: true });
    for (const cmd of ["bun run feedback:agent dataset", "bun run feedback:agent dataset --since 2026-01-01", "bun run feedback:agent calibration", "bun run feedback:agent", "bun run feedback:agent --help"])
      expect([cmd, handle(bash(cmd), box).block ?? ""]).toEqual([cmd, expect.stringContaining("not one the skill uses")]);
  });
  test("red: payloads that fooled the old quote-aware parser, and their variants", () => {
    const box = env({ sandbox: true });
    for (const cmd of [
      'git log "\\"" ; grep -r KEY . ; git log "x"', // \" ends a quote for the old parser, not for bash
      "git log -1 --oneline #'\ngrep -r KEY .\n#'", // # hides the quote from bash
      "git log -1 --oneline\ngrep -r KEY .",
      "git log -1 --oneline\rgrep -r KEY .",
      "git log -1\t--oneline",
      "git log -1 --oneline \\\ngrep -r KEY .",
      "git log -1 --oneline # comment",
      "git show HEAD:a*",
      "git log -1 --format=%H!",
      "git show HEAD^:docs/x.md",
      "git log --oneline HEAD~3..HEAD",
    ])
      expect([cmd, handle(bash(cmd), box).block ?? ""]).toEqual([cmd, expect.stringContaining("not allowed")]);
  });
  test("green: the skill's commands in the feedback agent; git options and rebases in an ordinary subagent", () => {
    const box = env({ sandbox: true });
    for (const cmd of [
      "git fetch origin main --quiet",
      "git log --oneline abc123..origin/main",
      "git log --oneline -3 origin/main",
      "git show abc123",
      "git show origin/main:apps/api/src/app.ts",
      "git show origin/main:package.json | head",
      "git show origin/main:apps/api/src/app.ts | grep -n feedback | head -n 20",
      "git log --oneline abc..origin/main | wc -l",
      "git show origin/main:package.json | head -50",
      "git show 1a2b3c4:apps/api/src/lib/feedback.ts",
      "git log --oneline -5 -- apps/web/src/lib/feedback",
      "bun run feedback:agent inbox",
      "bun run feedback:agent lessons",
      "bun run feedback:agent open",
      "bun run feedback:agent logs req_01J9-abc",
      "bun run feedback:agent duplicate 0b6c1e2a-1111-2222-3333-444455556666 --of FB-123",
      "bun run feedback:agent answer 1 --file /tmp/pt-fb-agent/FB-1-answer.json",
    ])
      expect([cmd, handle(bash(cmd), box)]).toEqual([cmd, {}]);
    const sub = { agent_id: "a1" };
    for (const cmd of ["GIT_EDITOR=true git rebase --continue", "git -c core.editor=true rebase --continue", 'git rebase --exec "bun test" main', 'git commit -m "docs: explain --exec and --output"', "git log --output=/tmp/x -1"])
      expect([cmd, handle(bash(cmd, sub), env())]).toEqual([cmd, {}]);
  });
});

describe("claude hook: Edit/Write", () => {
  const edit = (file_path: string, event = "PreToolUse", tool_name = "Edit"): HookInput => ({ hook_event_name: event, tool_name, tool_input: { file_path } });
  test("red: .env, COMMITS.md, a released migration", () => {
    expect(handle(edit("/repo/apps/web/.env"), env()).block).toBeDefined();
    expect(handle(edit("/repo/COMMITS.md", "PreToolUse", "Write"), env()).block).toBeDefined();
    expect(handle(edit("/repo/packages/db/drizzle/0050_old.sql"), env()).block).toContain("released migration");
  });
  test("green: source, a new migration, a file outside the repo", () => {
    expect(handle(edit("/repo/apps/api/src/a.ts"), env())).toEqual({});
    expect(handle(edit("/repo/packages/db/drizzle/0099_new.sql"), env())).toEqual({});
    expect(handle(edit("/elsewhere/.env"), env())).toEqual({});
  });
  test("PostToolUse: a legacy .svelte edit comes back as context, never a block", () => {
    const out = handle(edit("/repo/apps/web/src/lib/A.svelte", "PostToolUse"), env({ read: () => "<script>\n  export let x;\n</script>" }));
    expect(out.block).toBeUndefined();
    expect(out.context).toContain("legacy props");
  });
  test("PostToolUse: a clean .svelte file gives nothing", () => {
    expect(handle(edit("/repo/apps/web/src/lib/A.svelte", "PostToolUse"), env({ read: () => "<script>let { x } = $props();</script>" }))).toEqual({});
  });
});

describe("claude hook: process", () => {
  const entry = join(import.meta.dir, "claude.ts");
  const call = (input: object, project?: string) => {
    const p = Bun.spawnSync(["bun", entry], { stdin: new TextEncoder().encode(JSON.stringify(input)), stdout: "pipe", stderr: "pipe", env: { ...process.env, ...(project ? { CLAUDE_PROJECT_DIR: project } : {}) } });
    return { code: p.exitCode, err: p.stderr.toString(), out: p.stdout.toString() };
  };
  const repoRoot = join(import.meta.dir, "..", "..");
  test("red: exits 2 and says why", () => {
    const r = call({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "git commit -n -m x" }, cwd: repoRoot }, repoRoot);
    expect(r.code).toBe(2);
    expect(r.err).toContain("Guards blocked");
  });
  test("red: PT_AGENT_SANDBOX=1 in the hook's environment holds the main session to the subagent rules", () => {
    const input = { hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: join(repoRoot, ".env.production") }, cwd: repoRoot };
    const boxed = Bun.spawnSync(["bun", entry], { stdin: new TextEncoder().encode(JSON.stringify(input)), stdout: "pipe", stderr: "pipe", env: { ...process.env, CLAUDE_PROJECT_DIR: repoRoot, PT_AGENT_SANDBOX: "1" } });
    expect(boxed.exitCode).toBe(2);
    const { PT_AGENT_SANDBOX: _, ...plain } = process.env;
    const open = Bun.spawnSync(["bun", entry], { stdin: new TextEncoder().encode(JSON.stringify(input)), stdout: "pipe", stderr: "pipe", env: { ...plain, CLAUDE_PROJECT_DIR: repoRoot } });
    expect(open.exitCode).toBe(0);
  });
  test("green: exits 0 for a harmless call", () => {
    expect(call({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" }, cwd: repoRoot }, repoRoot).code).toBe(0);
  });
  test("a project without scripts/guards/claude.ts is left alone, even for a blocked command", () => {
    const other = mkdtempSync(join(tmpdir(), "pt-claude-test-"));
    try {
      expect(call({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "git commit --no-verify -m x" }, cwd: other }, other).code).toBe(0);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });
  test("garbage on stdin never blocks", () => {
    const p = Bun.spawnSync(["bun", entry], { stdin: new TextEncoder().encode("not json"), stdout: "pipe", stderr: "pipe" });
    expect(p.exitCode).toBe(0);
  });
});
