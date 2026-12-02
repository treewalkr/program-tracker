import { describe, expect, test } from "bun:test";
import type { GenerationDto, ProgramDto } from "$lib/api/types";
import { draftProgram, planPin, type PinInput } from "./pin";

const gen = (id: string, over: Partial<GenerationDto> = {}): GenerationDto =>
  ({
    id,
    clientId: "c1",
    basedOnProgramId: null,
    kind: "block",
    targetWeek: null,
    providerId: "mock",
    model: "mock",
    status: "validated",
    draft: null,
    error: null,
    parentGenerationId: null,
    revisionMessage: null,
    instructions: null,
    rejectReason: null,
    approvedProgramId: null,
    exampleProgramIds: [],
    createdAt: "2026-12-01T10:00:00.000Z",
    ...over,
  }) as GenerationDto;

const prog = (id: string, status: ProgramDto["status"], createdAt: string, over: Partial<ProgramDto> = {}): ProgramDto =>
  ({ id, clientId: "c1", name: id, status, weeks: [], createdAt, activatedAt: status === "active" ? createdAt : null, startsOn: null, ...over }) as unknown as ProgramDto;

const base: PinInput = { firstName: "Ada", building: null, writing: null, target: null, gens: [], programs: [], cancelled: false, busy: false };

describe("planPin", () => {
  test("nothing to say: no pin", () => {
    expect(planPin(base)).toBeNull();
  });

  test("a build wins over everything, then a draft being written", () => {
    const live = prog("live", "active", "2026-11-01T00:00:00.000Z");
    expect(planPin({ ...base, building: { next: 3 }, writing: { what: "week 4" }, programs: [live] })?.title).toBe("Building v3");
    expect(planPin({ ...base, writing: { what: "week 4" }, programs: [live] })?.title).toBe("Writing week 4");
  });

  test("a draft ready to review names its version", () => {
    const v1 = gen("g1", { status: "rejected" });
    const v2 = gen("g2", { parentGenerationId: "g1" });
    const p = planPin({ ...base, target: v2, gens: [v1, v2] });
    expect(p).toMatchObject({ key: "ready", title: "Draft v2 ready", text: "Ada's next block is waiting for your review." });
  });

  test("a hand-made draft program says so, with the program to open and activate", () => {
    const d = prog("Strength Base", "draft", "2026-12-01T00:00:00.000Z");
    expect(planPin({ ...base, programs: [d] })).toMatchObject({ key: "draft", title: "“Strength Base” · draft, not active", program: d });
  });

  test("an AI-approved draft program names the version it came from", () => {
    const d = prog("Next", "draft", "2026-12-01T00:00:00.000Z");
    const g = gen("g1", { status: "approved", approvedProgramId: "Next" });
    expect(planPin({ ...base, gens: [g], programs: [d] })).toMatchObject({ key: "approved", title: "v1 approved, not active" });
  });

  test("a draft program older than the live one is stale: the live pin shows", () => {
    const old = prog("Old", "draft", "2026-10-01T00:00:00.000Z");
    const live = prog("Live", "active", "2026-11-01T00:00:00.000Z");
    expect(draftProgram([old, live])).toBeNull();
    expect(planPin({ ...base, programs: [old, live] })?.key).toBe("live");
  });

  test("a cancel shows until a newer draft; the live program after that", () => {
    const live = prog("Live", "active", "2026-11-01T00:00:00.000Z");
    expect(planPin({ ...base, cancelled: true, programs: [live] })).toMatchObject({ key: "cancelled", tone: "quiet", title: "Generation cancelled" });
  });

  test("the live pin is compact (no text) once the chat has messages", () => {
    const live = prog("Live", "active", "2026-11-01T00:00:00.000Z");
    expect(planPin({ ...base, programs: [live] })?.text).toBe("Ada can see it now. New drafts build on it.");
    expect(planPin({ ...base, programs: [live], busy: true })).toMatchObject({ key: "live", title: "“Live” is live", text: null, program: live });
  });
});
