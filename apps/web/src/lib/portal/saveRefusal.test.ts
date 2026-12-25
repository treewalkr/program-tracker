import { describe, expect, test } from "bun:test";
import { saveRefusal } from "./saveRefusal";
import { en, th } from "./messages";

describe("a refused save says what the server refused", () => {
  const cases: [string, string, boolean][] = [
    ["check the date on your phone", "log.phoneDate", false],
    ["date is in the future", "log.dateRange", false],
    ["date is before last week", "log.dateRange", false],
    ["date is before this week", "log.dateRange", false],
    ["only this week's and last week's sessions can be logged", "log.notThisWeek", false],
    ["invalid log", "log.invalid", false],
    ["this session isn't in your program any more", "log.sessionChanged", true],
    ["no active program", "log.sessionChanged", true],
    ["your program starts on 2026-12-28", "log.sessionChanged", true],
    ["unknown exercises", "log.sessionChanged", true],
    ["movement prep is a checklist: log sets on main work only", "log.sessionChanged", true],
  ];
  test.each(cases)("%s", (said, key, changed) => {
    expect(saveRefusal(said)).toEqual({ key: key as never, changed });
    expect(en[key as keyof typeof en]).toBeTruthy();
    expect(th[key as keyof typeof th]).toBeTruthy();
  });

  test("a session saved as not done has no numbers to be wrong: the coach has changed it", () => {
    expect(saveRefusal("invalid log", true)).toEqual({ key: "log.sessionChanged", changed: true });
  });
});
