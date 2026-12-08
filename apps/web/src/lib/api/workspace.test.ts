import { afterEach, describe, expect, test } from "bun:test";
import { WORKSPACE_HEADER, isWorkspaceChanged, setWorkspaceId, workspaceFetch } from "./workspace";

const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("the stale-tab guard", () => {
  afterEach(() => setWorkspaceId(null));

  test("sends the tab's account on every call, none before it is known", async () => {
    const seen: (string | null)[] = [];
    const base = (async (_: RequestInfo | URL, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get(WORKSPACE_HEADER));
      return respond(200, {});
    }) as typeof fetch;
    const f = workspaceFetch(base, () => {});
    await f("/v1/clients");
    setWorkspaceId("acc-1");
    await f("/v1/clients", { headers: { "x-other": "1" } });
    expect(seen).toEqual([null, "acc-1"]);
  });

  test("reloads on 409 workspace changed, and only then", async () => {
    let reloads = 0;
    setWorkspaceId("acc-1");
    const answer = (status: number, body: unknown) => workspaceFetch((async () => respond(status, body)) as typeof fetch, () => reloads++);
    const res = await answer(409, { error: "workspace changed", workspace: "acc-2" })("/v1/clients");
    expect(reloads).toBe(1);
    // the caller still reads the body
    expect(await res.json()).toEqual({ error: "workspace changed", workspace: "acc-2" });
    await answer(409, { error: "already logged" })("/v1/logs/sessions");
    await answer(200, { error: "workspace changed" })("/v1/clients");
    expect(reloads).toBe(1);
    expect(await isWorkspaceChanged(new Response("not json", { status: 409 }))).toBe(false);
  });
});
