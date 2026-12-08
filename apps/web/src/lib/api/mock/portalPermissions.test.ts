import { afterEach, describe, expect, test } from "bun:test";
import { localDateOf } from "@pt/shared";
import { mockApi } from "./api";
import { mockPortalApi, mockPortalWeek } from "./portal";
import { resetMockPortalPermissions } from "./portalPermissions";

/** The demo portal member (Nattapong). */
const NAT = "cl-nat";

describe("mock portal permissions (trainer switch → member's portal)", () => {
  afterEach(() => resetMockPortalPermissions());

  test("never set: everything on, and the portal session carries no permissions (like the API)", async () => {
    expect((await mockApi.clientPortal(NAT)).permissions).toEqual({ log: true, nextWeek: true, history: true });
    const s = await mockPortalApi.session();
    expect(s.kind === "signedIn" && "permissions" in s.me).toBe(false);
    expect(mockPortalWeek().weeks).toHaveLength(2);
  });

  test("a trainer's change merges over what's set and shows on the card and in the portal", async () => {
    expect(await mockApi.setClientPortalPermissions(NAT, { log: false })).toEqual({ permissions: { log: false, nextWeek: true, history: true } });
    expect((await mockApi.setClientPortalPermissions(NAT, { history: false })).permissions).toEqual({ log: false, nextWeek: true, history: false });
    expect((await mockApi.clientPortal(NAT)).permissions).toEqual({ log: false, nextWeek: true, history: false });
    const s = await mockPortalApi.session();
    expect(s.kind === "signedIn" ? s.me.permissions : null).toEqual({ log: false, nextWeek: true, history: false });
  });

  test("a partial value kept for the tab reaches the portal as the full set", async () => {
    // the browser's tab storage, as a page reload leaves it
    const kept = new Map([["pt.mock.portalPermissions", JSON.stringify({ [NAT]: { history: false } })]]);
    const g = globalThis as { sessionStorage?: unknown };
    g.sessionStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
    try {
      const s = await mockPortalApi.session();
      expect(s.kind === "signedIn" ? s.me.permissions : null).toEqual({ log: true, nextWeek: true, history: false });
    } finally {
      resetMockPortalPermissions();
      delete g.sessionStorage;
    }
  });

  test("an invalid change is a 422 and an unknown member a 404", async () => {
    await expect(mockApi.setClientPortalPermissions(NAT, { message: true } as never)).rejects.toMatchObject({ status: 422 });
    await expect(mockApi.setClientPortalPermissions("cl-nobody", { log: false })).rejects.toMatchObject({ status: 404 });
  });

  test("log off: logging and removing answer 403", async () => {
    await mockApi.setClientPortalPermissions(NAT, { log: false });
    const session = mockPortalWeek().weeks[0].sessions.find((x) => x.kind === "exercises")!;
    await expect(
      mockPortalApi.log({ programSessionId: session.id, date: localDateOf(Date.now()), sets: [] }),
    ).rejects.toMatchObject({ status: 403, message: "your coach logs your sessions for you" });
    await expect(mockPortalApi.deleteLog("any")).rejects.toMatchObject({ status: 403 });
  });

  test("nextWeek off: the week without next week; history off: progress answers 403", async () => {
    const before = mockPortalWeek();
    await mockApi.setClientPortalPermissions(NAT, { nextWeek: false });
    const after = mockPortalWeek();
    expect(after.weeks.map((w) => w.week)).toEqual([before.currentWeek!]);
    expect(after.weeks[0]).toEqual(before.weeks[0]);
    await mockApi.setClientPortalPermissions(NAT, { history: false });
    await expect(mockPortalApi.progress()).rejects.toMatchObject({ status: 403 });
  });
});
