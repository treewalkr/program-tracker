import { describe, expect, test } from "bun:test";
import type { TrainerApi } from "$lib/api/types";
import { PlanShell } from "./shell.svelte";

/** A thread list read that fails until `ok` is set, counting calls. */
function fakeApi() {
  const s = { calls: 0, ok: false, release: () => {} };
  const api = {
    planThreads: () => {
      s.calls++;
      return new Promise((resolve, reject) => {
        s.release = () => (s.ok ? resolve([]) : reject(new Error("offline")));
      });
    },
  } as unknown as TrainerApi;
  return { s, api };
}

describe("PlanShell.load", () => {
  test("a failed read can be retried: the error clears and the list loads", async () => {
    const { s, api } = fakeApi();
    const shell = new PlanShell(api, (() => {}) as never);
    const first = shell.load();
    expect(shell.loading).toBe(true);
    s.release();
    await first;
    expect(shell.error).toBe("offline");
    expect(shell.loading).toBe(false);

    s.ok = true;
    const retry = shell.load();
    expect(shell.error).toBeNull();
    expect(shell.loading).toBe(true);
    s.release();
    await retry;
    expect(shell.threads).toEqual([]);
    expect(shell.loading).toBe(false);
  });

  test("a second load while one is in flight doesn't read twice", async () => {
    const { s, api } = fakeApi();
    s.ok = true;
    const shell = new PlanShell(api, (() => {}) as never);
    const a = shell.load();
    void shell.load();
    expect(s.calls).toBe(1);
    s.release();
    await a;
  });
});
