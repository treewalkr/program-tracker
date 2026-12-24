import { describe, expect, test } from "bun:test";
import { portalWire } from "./portalWire";

describe("portalWire", () => {
  test("Eden-revived day fields come back as YYYY-MM-DD, timestamps as full ISO, strings untouched", () => {
    const revived = {
      currentWeek: 1,
      weeks: [
        {
          startDate: new Date("2026-11-10"),
          endDate: new Date("2026-11-16"),
          sessions: [{ id: "s1", log: { id: "l1", loggedBy: "client", date: new Date("2026-11-16") } }],
        },
      ],
      createdAt: new Date("2026-11-16T09:30:00.000Z"),
      name: "Lower A",
    };
    expect(portalWire(revived)).toEqual({
      currentWeek: 1,
      weeks: [{ startDate: "2026-11-10", endDate: "2026-11-16", sessions: [{ id: "s1", log: { id: "l1", loggedBy: "client", date: "2026-11-16" } }] }],
      createdAt: "2026-11-16T09:30:00.000Z",
      name: "Lower A",
    });
  });
});

test("every day field of the portal's answers stays a calendar day", () => {
  const revived = {
    program: { id: "p", name: "Base", startsOn: new Date("2026-12-28") },
    endedOn: new Date("2026-12-20"),
    cardio: { since: new Date("2026-12-21") },
    tests: [{ points: [{ testedOn: new Date("2026-12-02"), value: 41 }] }],
  };
  expect(portalWire(revived)).toEqual({
    program: { id: "p", name: "Base", startsOn: "2026-12-28" },
    endedOn: "2026-12-20",
    cardio: { since: "2026-12-21" },
    tests: [{ points: [{ testedOn: "2026-12-02", value: 41 }] }],
  });
});

describe("portalWire reads the session kind alias", () => {
  test("a release-1 week (kind lifting) reads as exercises; flags keep their kinds", () => {
    const week = {
      weeks: [
        {
          sessions: [
            { id: "s1", kind: "lifting", log: { id: "l", date: new Date("2026-11-16"), entry: { kind: "lifting", flags: [{ kind: "pain" }] } } },
            { id: "c1", kind: "cardio", log: null },
          ],
        },
      ],
    };
    expect(portalWire(week)).toEqual({
      weeks: [
        {
          sessions: [
            { id: "s1", kind: "exercises", log: { id: "l", date: "2026-11-16", entry: { kind: "exercises", flags: [{ kind: "pain" }] } } },
            { id: "c1", kind: "cardio", log: null },
          ],
        },
      ],
    });
  });
});
