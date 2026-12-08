import { describe, expect, test } from "bun:test";
import { portalPermissionsOf } from "@pt/shared";
import { logHrefOf, shownTab, weekTabs } from "./permissions";

const all = portalPermissionsOf(null);

describe("portal page under the trainer's permissions", () => {
  test("everything on (never set): the tabs as before", () => {
    expect(weekTabs(true, all)).toEqual(["this", "next", "progress"]);
    expect(weekTabs(false, all)).toEqual(["this", "progress"]);
  });

  test("history off: no Progress tab; nextWeek off: no Next week tab", () => {
    expect(weekTabs(true, portalPermissionsOf({ history: false }))).toEqual(["this", "next"]);
    expect(weekTabs(true, portalPermissionsOf({ nextWeek: false }))).toEqual(["this", "progress"]);
    expect(weekTabs(true, portalPermissionsOf({ nextWeek: false, history: false }))).toEqual(["this"]);
  });

  test("a hidden tab falls back to this week", () => {
    expect(shownTab("progress", ["this", "next"])).toBe("this");
    expect(shownTab("next", ["this", "progress"])).toBe("this");
    expect(shownTab("next", ["this", "next"])).toBe("next");
  });

  test("logging off: every session card is read-only", () => {
    expect(logHrefOf("s1", true, all)).toBe("/me/log/s1");
    expect(logHrefOf("s1", false, all)).toBeNull();
    expect(logHrefOf("s1", true, portalPermissionsOf({ log: false }))).toBeNull();
  });
});
