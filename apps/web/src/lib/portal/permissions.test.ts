import { describe, expect, test } from "bun:test";
import { PORTAL_REFUSED, portalPermissionsOf } from "@pt/shared";
import { logHrefOf, refusalKey, shownTab, weekTabs } from "./permissions";
import { apiFailure } from "$lib/api/errors";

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

  test("a switch turned off mid-page: the refusal gets the portal's own line, never 'check your connection'", () => {
    // what the live seam throws for the API's 403
    expect(refusalKey(apiFailure({ status: 403, value: { error: PORTAL_REFUSED.log } }))).toBe("week.logOff");
    expect(refusalKey(apiFailure({ status: 403, value: { error: PORTAL_REFUSED.history } }))).toBe("progress.off");
    // the mock throws the same shape
    expect(refusalKey(Object.assign(new Error(PORTAL_REFUSED.log), { status: 403 }))).toBe("week.logOff");
    // a dropped connection or a 422 is not a refusal
    expect(refusalKey(apiFailure({ status: 503, value: new TypeError("Failed to fetch") }))).toBeNull();
    expect(refusalKey(apiFailure({ status: 422, value: { error: "invalid log" } }))).toBeNull();
  });
});
