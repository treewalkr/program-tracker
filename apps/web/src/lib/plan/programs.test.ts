import { describe, expect, test } from "bun:test";
import type { ProgramDto } from "$lib/api/types";
import { archivedLine, programLine, programOptions, sortPrograms, stoppedWeek } from "./programs";

const prog = (id: string, status: ProgramDto["status"], over: Partial<ProgramDto> = {}): ProgramDto =>
  ({
    id,
    clientId: "c1",
    name: id,
    status,
    version: 2,
    weeks: [1, 2, 3, 4].map((week) => ({ week, sessions: [] })),
    createdAt: "2026-10-01T00:00:00.000Z",
    activatedAt: status === "draft" ? null : "2026-10-01T00:00:00.000Z",
    startsOn: status === "draft" ? null : "2026-11-02",
    ...over,
  }) as unknown as ProgramDto;

describe("the member's programs", () => {
  test("live first, then drafts, then the archive, newest first within each", () => {
    const list = [
      prog("old", "archived", { createdAt: "2026-01-01T00:00:00.000Z" }),
      prog("draft", "draft"),
      prog("newer", "archived", { createdAt: "2026-06-01T00:00:00.000Z" }),
      prog("live", "active"),
    ];
    expect(sortPrograms(list).map((p) => p.id)).toEqual(["live", "draft", "newer", "old"]);
    expect(programOptions(list, "2026-11-20").map((o) => o.group)).toEqual(["Live", "Draft", "Archived", "Archived"]);
  });

  test("a line names the version, the dates and the length; a draft has no dates yet", () => {
    expect(programLine(prog("live", "active"), "2026-11-20")).toBe("v2 · Mon 2 Nov – Sun 29 Nov · 4 weeks");
    expect(programLine(prog("d", "draft"), "2026-11-20")).toBe("v2 · no start date yet · 4 weeks");
  });

  test("an archived block whose calendar spans today says the week it stopped in", () => {
    const a = prog("a", "archived");
    expect(stoppedWeek(a, "2026-11-17")).toBe(3);
    expect(archivedLine(a, "2026-11-17")).toBe("archived · 4 weeks · v2 · W3 was under way");
    expect(stoppedWeek(a, "2026-12-20")).toBeNull();
    expect(archivedLine(a, "2026-12-20")).toBe("archived · 4 weeks · v2");
  });
});
