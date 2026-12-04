/**
 * When the local feedback watcher starts the auto-reply agent. Pure, so it
 * can be tested; feedback-watch.ts does the polling and the spawning.
 */
import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

/** The agent's scratch folder: images, answer files, transcripts, run.json. */
export const AGENT_DIR = "/tmp/pt-fb-agent";

/** What the last agent run saw, kept between polls (and restarts). */
export interface WatchState {
  /** `/pending` cursor the last run was started for; null = never ran. */
  cursor: string | null;
  /** When that run started, ms. */
  lastRunAt: number | null;
}

export interface Pending {
  inbox: number;
  cursor: string;
}

/** Same work, no news: run again after this long anyway — a run may have failed or skipped a 409. */
export const RETRY_MS = 30 * 60_000;
/** Seconds between polls unless --interval says otherwise, and the floor (be kind to the API). */
export const DEFAULT_INTERVAL_S = 60;
export const MIN_INTERVAL_S = 15;

export type Decision = { run: true; reason: "new work" | "retry" } | { run: false; reason: string };

/**
 * Start the agent when the inbox has tickets and either they changed since
 * the last run (a new ticket, a reply, an edit) or the last run was long
 * enough ago that a retry is due. An empty inbox never starts a run.
 */
export function shouldRun(state: WatchState, pending: Pending, now: number, retryMs = RETRY_MS): Decision {
  if (pending.inbox === 0) return { run: false, reason: "inbox empty" };
  if (pending.cursor !== state.cursor) return { run: true, reason: "new work" };
  if (state.lastRunAt === null || now - state.lastRunAt >= retryMs) return { run: true, reason: "retry" };
  const mins = Math.round((now - state.lastRunAt) / 60_000);
  return { run: false, reason: `same ${pending.inbox} ticket(s) as the run ${mins}m ago` };
}

/** `--interval` seconds → ms, at least MIN_INTERVAL_S; junk → the default. */
export function intervalMs(raw: string | undefined): number {
  const n = Number(raw);
  if (!raw || !Number.isFinite(n) || n <= 0) return DEFAULT_INTERVAL_S * 1000;
  return Math.max(n, MIN_INTERVAL_S) * 1000;
}

/** A state file's contents → state; anything unreadable starts fresh. */
export function parseState(raw: string | null): WatchState {
  try {
    const v = JSON.parse(raw ?? "") as Partial<WatchState>;
    return {
      cursor: typeof v.cursor === "string" ? v.cursor : null,
      lastRunAt: typeof v.lastRunAt === "number" ? v.lastRunAt : null,
    };
  } catch {
    return { cursor: null, lastRunAt: null };
  }
}

/**
 * The run in progress, so `feedback:agent answer` can upload its transcript:
 * the watcher writes `run.json` in the agent dir before starting the agent
 * and removes it once the agent exits.
 */
export interface RunPointer {
  /** Absolute path of the stream-json transcript being written. */
  transcript: string;
  /** When the run started, ms. */
  startedAt: number;
}

/** `run.json` → the run in progress; anything unreadable → null. */
export function parseRunPointer(raw: string | null): RunPointer | null {
  try {
    const v = JSON.parse(raw ?? "") as Partial<RunPointer>;
    return typeof v.transcript === "string" && typeof v.startedAt === "number" ? { transcript: v.transcript, startedAt: v.startedAt } : null;
  } catch {
    return null;
  }
}

/**
 * The real path of `raw` when it is an existing file inside `dir` (after
 * `resolve` and `realpath`, so `..` and symlinks can't lead out); null
 * otherwise. `feedback:agent answer` reads and uploads only such files —
 * ticket text steers the agent, so a path it passes must not reach a secret.
 */
export function insideAgentDir(raw: string, dir = AGENT_DIR, real: (p: string) => string = realpathSync): string | null {
  let base: string;
  let target: string;
  try {
    base = real(resolve(dir));
    target = real(resolve(raw));
  } catch {
    return null;
  }
  const rel = relative(base, target);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) ? target : null;
}

/** `run-2026-11-11T10-04-05-123Z.jsonl`: sorts by start time, safe in any file system. */
export const transcriptName = (startedAt: number) => `run-${new Date(startedAt).toISOString().replace(/[:.]/g, "-")}.jsonl`;

/**
 * Deny rules. Ticket text is untrusted, so the agent must not see a secret
 * it could quote in a reply, nor turn a read-only command into a write:
 * - Read on every `.env*` file: the repo root's (`./`), any depth below it
 *   (`**`) and any absolute path (`//**`, e.g. the main checkout's when the
 *   agent runs in a worktree). Read rules also cover Grep and Glob.
 * - Read on the git-ignored data inside the repo: root `*.sql` backups (prod
 *   data; `packages/db/drizzle/*.sql` migrations stay readable, and a deny
 *   can't be undone by an allow, so the rule is root-only), every `*.dump`,
 *   `backups/`, `.wrangler/`, the release dump folder, and the private notes
 *   that may hold client data (`docs/`, `feedback/`, `FEEDBACK*.md`,
 *   `.playwright-cli/`), and Claude Code's own folder (`~/.claude`: memory,
 *   transcripts, settings).
 * - git options that write a file or run a command, which `git show:*`
 *   would otherwise allow (`git show --output=<path>` does write). The guard
 *   hook refuses these too; this holds even where the hook isn't installed.
 */
export const AGENT_DENIED_TOOLS = [
  "Read(./.env*)",
  "Read(**/.env*)",
  "Read(//**/.env*)",
  "Read(./*.sql)",
  "Read(**/*.dump)",
  "Read(//**/*.dump)",
  "Read(./backups/**)",
  "Read(**/.wrangler/**)",
  "Read(//tmp/program-tracker/**)",
  "Read(**/.playwright-cli/**)",
  "Read(./docs/**)",
  "Read(./feedback/**)",
  "Read(./FEEDBACK*.md)",
  "Read(~/.claude/**)",
  "Read(//Users/*/.claude/**)",
  "Bash(git *--output*)",
  "Bash(git *--upload-pack*)",
  "Bash(git *--receive-pack*)",
  "Bash(git *--exec*)",
  "Bash(git *--config-env*)",
  "Bash(git *--open-files-in-pager*)",
];

/**
 * The built-in tools that exist in the run at all (`--tools`). Grep and Glob
 * must be named here: without a bare allow rule this Claude Code leaves them
 * out, and the model falls back to Bash `grep -r` / `rg`, which ignore the
 * Read deny rules.
 */
export const AGENT_TOOLS = ["Read", "Edit", "Grep", "Glob", "Bash"];

/**
 * No bare Read / Grep / Glob: in `-p` mode Claude Code allows those inside
 * the working directory (the repo) on its own and refuses them anywhere else
 * (home, ~/.ssh, other repos), except the scratch folder named here for the
 * ticket images and answer files.
 *
 * Exactly the commands the `answer-feedback` skill runs. No `git fetch:*`
 * (`--upload-pack=<cmd>` runs a command); `git log`/`git show` options that
 * write files or run commands are denied above and refused by the guard
 * hook (scripts/guards/claude.ts).
 */
export const AGENT_ALLOWED_TOOLS = [
  "Read(//tmp/pt-fb-agent/**)",
  "Edit(//tmp/pt-fb-agent/**)",
  "Bash(git fetch origin main --quiet)",
  "Bash(git log --oneline:*)",
  "Bash(git show:*)",
  // Only the subcommands the skill runs: not `dataset` (every ticket as JSON) or `calibration`.
  "Bash(bun run feedback:agent inbox)",
  "Bash(bun run feedback:agent open)",
  "Bash(bun run feedback:agent lessons:*)",
  "Bash(bun run feedback:agent logs:*)",
  "Bash(bun run feedback:agent duplicate:*)",
  "Bash(bun run feedback:agent answer:*)",
];

/**
 * Added to the agent's environment. Claude Code's hook processes inherit it,
 * so the repo's guard hook (scripts/guards/claude.ts) holds this headless run
 * to the subagent rules: no `.env*` reads, no git options that write files
 * or run commands.
 */
export const AGENT_SPAWN_ENV = { PT_AGENT_SANDBOX: "1" } as const;

/**
 * The repo's guard hook, loaded by the run itself (`--settings`) rather than
 * trusting the owner's ~/.claude/settings.json to have it with Read and Grep
 * in the matcher. With PT_AGENT_SANDBOX=1 it allows only the skill's Bash
 * commands — Claude Code alone lets `grep -r` / `rg` read .env files in the
 * repo — and refuses .env reads and wide Grep globs. Fails closed: a hook
 * that crashes blocks the call. Auto-memory is off: the owner's memory
 * folder (~/.claude/projects/…/memory) holds private ids and must not reach
 * a run that reads untrusted tickets.
 */
export const AGENT_HOOK_SETTINGS = JSON.stringify({
  autoMemoryEnabled: false,
  hooks: {
    PreToolUse: [{ matcher: "Bash|Read|Grep", hooks: [{ type: "command", command: 'bun "$CLAUDE_PROJECT_DIR/scripts/guards/claude.ts" || exit 2' }] }],
  },
});

/**
 * The agent the watcher starts: headless Claude Code running the skill on
 * Opus at medium effort (pinned, not the global default model), with a
 * narrow tool allowlist and the `.env*` deny list above, writing its run as
 * stream-json (which `-p` only allows with `--verbose`) so the watcher can
 * save the transcript. FEEDBACK_WATCH_CMD replaces it (run through `sh -c`).
 */
export const DEFAULT_AGENT_CMD = [
  "claude",
  "-p",
  "/answer-feedback",
  "--model",
  "opus",
  "--effort",
  "medium",
  "--output-format",
  "stream-json",
  "--verbose",
  "--tools",
  AGENT_TOOLS.join(","),
  "--settings",
  AGENT_HOOK_SETTINGS,
  "--strict-mcp-config",
  "--allowedTools",
  AGENT_ALLOWED_TOOLS.join(","),
  "--disallowedTools",
  AGENT_DENIED_TOOLS.join(","),
];
