import { describe, expect, test } from "bun:test";
import type { ChatMessageDto, GenerationDto } from "$lib/api/types";
import { draftEventLabel, openDraftChain, planTimeline } from "./thread";

const msg = (id: string, at: string, over: Partial<ChatMessageDto> = {}): ChatMessageDto => ({
  id,
  role: "trainer",
  kind: "chat",
  content: id,
  generationId: null,
  createdAt: `2026-12-01T${at}:00.000Z`,
  ...over,
});

const gen = (id: string, at: string, over: Partial<GenerationDto> = {}): GenerationDto => ({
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
  createdAt: `2026-12-01T${at}:00.000Z`,
  ...over,
});

const shape = (items: ReturnType<typeof planTimeline>) => items.map((i) => (i.type === "message" ? i.message.id : i.label));

describe("planTimeline", () => {
  test("an empty thread is empty, whatever drafts exist (the landing shows)", () => {
    expect(planTimeline([], [gen("g1", "09:00")])).toEqual([]);
  });

  test("messages in time order, whatever order they arrive in", () => {
    const items = planTimeline([msg("b", "10:05"), msg("a", "10:00"), msg("c", "10:09")], []);
    expect(shape(items)).toEqual(["a", "b", "c"]);
  });

  test("drafts slot in by time; a draft a message already speaks for shows once", () => {
    const items = planTimeline(
      [msg("q", "10:00"), msg("notice", "10:30", { role: "assistant", kind: "draft", generationId: "g2" })],
      [gen("g1", "10:10", { status: "rejected" }), gen("g2", "10:29", { parentGenerationId: "g1" })],
    );
    expect(shape(items)).toEqual(["q", "Block draft v1 rejected", "notice"]);
  });

  test("a message and a draft at the same instant: the message first", () => {
    const items = planTimeline([msg("q", "10:00")], [gen("g1", "10:00")]);
    expect(shape(items)).toEqual(["q", "Block draft v1 ready to review"]);
  });

  test("after New chat: drafts older than the oldest visible message stay hidden", () => {
    const items = planTimeline([msg("fresh", "12:00")], [gen("old", "09:00", { status: "approved" }), gen("new", "12:10", { kind: "week", status: "pending" })]);
    expect(shape(items)).toEqual(["fresh", "Writing week draft v1…"]);
  });

  test("after New chat: the open draft chain still shows, old versions included", () => {
    const gens = [gen("v1", "09:00", { status: "rejected" }), gen("v2", "09:30", { parentGenerationId: "v1" })];
    const items = planTimeline([msg("fresh", "12:00")], gens);
    expect(shape(items)).toEqual(["Block draft v1 rejected", "Block draft v2 ready to review", "fresh"]);
  });
});

describe("openDraftChain", () => {
  test("only while the newest draft is pending or waiting for review", () => {
    const v1 = gen("v1", "09:00", { status: "rejected" });
    const v2 = gen("v2", "09:30", { parentGenerationId: "v1" });
    expect([...openDraftChain([v1, v2])].sort()).toEqual(["v1", "v2"]);
    expect(openDraftChain([v1, { ...v2, status: "approved" }]).size).toBe(0);
    expect(openDraftChain([]).size).toBe(0);
  });
});

test("draftEventLabel says what happened, by status", () => {
  expect(draftEventLabel(gen("g", "09:00", { status: "failed_provider" }), 3)).toEqual({ label: "Block draft v3 failed", tone: "bad" });
  expect(draftEventLabel(gen("g", "09:00", { kind: "fill", status: "cancelled" }), 1).label).toBe("Fill draft v1 cancelled");
});
