import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The CLI refuses a --file or --transcript outside /tmp/pt-fb-agent/ before it reads
// anything — before it even looks for the API — so these never touch the network.
describe("feedback-agent answer: paths outside the scratch folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "pt-fb-cli-"));
  writeFileSync(join(dir, ".env.local"), "CANARY=CANARY-test-9c1d");
  // a real answer file in the real scratch folder, so the --transcript check is the one that fires
  mkdirSync("/tmp/pt-fb-agent", { recursive: true });
  const good = `/tmp/pt-fb-agent/test-${process.pid}-answer.json`;
  writeFileSync(good, "{}");
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(good, { force: true });
  });
  const entry = join(import.meta.dir, "feedback-agent.ts");
  const run = (...args: string[]) => {
    const p = Bun.spawnSync(["bun", entry, "answer", "00000000-0000-0000-0000-000000000000", ...args], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, PT_API_URL: "http://127.0.0.1:9", FEEDBACK_AGENT_TOKEN: "test-token" },
    });
    return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
  };

  test("red: --file .env.local is refused without reading it", () => {
    const r = run("--file", ".env.local");
    expect(r.code).toBe(1);
    expect(r.out).toContain("must be an existing file inside /tmp/pt-fb-agent/");
    expect(r.out).not.toContain("CANARY-test-9c1d");
  });
  test("red: --transcript ../.env.production is refused, even with a good --file", () => {
    const r = run("--file", good, "--transcript", "../.env.production");
    expect(r.code).toBe(1);
    expect(r.out).toContain("--transcript ../.env.production: must be an existing file inside /tmp/pt-fb-agent/");
  });
  test("red: --transcript naming a secret file is refused before it is read", () => {
    const r = run("--file", join(dir, ".env.local"), "--transcript", join(dir, ".env.local"));
    expect(r.code).toBe(1);
    expect(r.out).not.toContain("CANARY-test-9c1d");
  });
});
