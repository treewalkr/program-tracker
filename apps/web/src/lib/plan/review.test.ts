import { describe, expect, test } from "bun:test";
import type { ProgramDto } from "$lib/api/types";
import { cutShortWarning, goLiveHint, liveDaysLeft, pastStartWarning } from "./review";

const live = (startsOn: string, weeks = 6): ProgramDto =>
  ({
    id: "p1",
    clientId: "c1",
    name: "Strength Base A",
    status: "active",
    version: 1,
    weeks: Array.from({ length: weeks }, (_, i) => ({ week: i + 1, sessions: [] })),
    createdAt: "2026-10-01T00:00:00.000Z",
    activatedAt: "2026-10-01T00:00:00.000Z",
    startsOn,
  }) as unknown as ProgramDto;

describe("Plans to start: what Approve does", () => {
  test("the hint says it goes live as soon as you approve, and the live block moves to the archive now", () => {
    expect(goLiveHint("2026-12-07", "Strength Base A")).toBe("Live as soon as you approve. Week 1 starts Mon 7 Dec. “Strength Base A” moves to the archive now.");
    expect(goLiveHint("2026-12-07", null)).toBe("Live as soon as you approve. Week 1 starts Mon 7 Dec.");
    expect(goLiveHint("", "Strength Base A")).toBeNull();
  });

  test("days the live block still runs, today included", () => {
    // Week 1 Mon 2 Nov → week 6 ends Sun 13 Dec.
    expect(liveDaysLeft(live("2026-11-02"), "2026-12-02")).toBe(12);
    expect(liveDaysLeft(live("2026-11-02"), "2026-12-13")).toBe(0);
    expect(liveDaysLeft(live("2026-11-02"), "2026-12-20")).toBe(0);
    expect(liveDaysLeft({ ...live("2026-11-02"), status: "draft" } as ProgramDto, "2026-12-02")).toBe(0);
    expect(liveDaysLeft(null, "2026-12-02")).toBe(0);
  });

  test("approving early cuts the live block short: a warning that points at Save as draft", () => {
    expect(cutShortWarning("Strength Base A", 7, "2026-12-07", "2026-12-02", "Maya")).toBe(
      "“Strength Base A” still has 7 days left. Approving ends it now, and Maya has no sessions until Mon 7 Dec. To approve without going live, use Save as draft.",
    );
    expect(cutShortWarning("Strength Base A", 1, "2026-12-02", "2026-12-02", "Maya")).toBe(
      "“Strength Base A” still has 1 day left. Approving ends it now. To approve without going live, use Save as draft.",
    );
    expect(cutShortWarning("Strength Base A", 0, "2026-12-07", "2026-12-02", "Maya")).toBeNull();
    expect(cutShortWarning(null, 7, "2026-12-07", "2026-12-02", "Maya")).toBeNull();
  });

  test("a stale planned start in the past is warned about", () => {
    expect(pastStartWarning("2026-11-30", "2026-12-02")).toBe("Mon 30 Nov has passed: Week 1 would have started already. Pick today or later.");
    expect(pastStartWarning("2026-12-02", "2026-12-02")).toBeNull();
    expect(pastStartWarning("2026-12-07", "2026-12-02")).toBeNull();
    expect(pastStartWarning("", "2026-12-02")).toBeNull();
  });
});
