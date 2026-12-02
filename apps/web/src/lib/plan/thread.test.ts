import { describe, expect, test } from "bun:test";
import type { ChatMessageDto, CoachingRuleDto, GenerationDto } from "$lib/api/types";
import { canRemember, chainTip, decisionEvents, draftEventLabel, draftFollowUps, openDraftChain, planTimeline, proposalStates, ruleLead, threadRules, type ThreadProgram } from "./thread";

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
  test("an empty thread with no open draft is empty (the landing shows)", () => {
    expect(planTimeline([], [])).toEqual([]);
    expect(planTimeline([], [gen("g1", "09:00", { status: "approved" }), gen("g2", "09:30", { status: "failed_provider" })])).toEqual([]);
  });

  test("no messages, but a draft waiting for review: its chain shows, as a card (it outlives a reload)", () => {
    const items = planTimeline([], [gen("g1", "09:00")]);
    expect(shape(items)).toEqual(["Block draft v1 ready to review"]);
    expect(items[0]).toMatchObject({ type: "draft", card: true });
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

describe("draft cards", () => {
  test("a first version is a card; a later version no message speaks for is a line", () => {
    const items = planTimeline([msg("q", "10:00")], [gen("v1", "10:05"), gen("v2", "10:20", { parentGenerationId: "v1", manualEdit: true })]);
    expect(items.filter((i) => i.type === "draft").map((i) => (i.type === "draft" ? [i.label, i.card] : null))).toEqual([
      ["Block draft v1 ready to review", true],
      ["Block draft v2 ready to review", false],
    ]);
  });

  test("a brief sent before any message: drafts from then on show, failed and cancelled ones included", () => {
    const gens = [gen("old", "08:00", { status: "approved" }), gen("g1", "10:01", { status: "failed_provider" }), gen("g2", "10:03", { status: "cancelled" })];
    expect(shape(planTimeline([], gens, "2026-12-01T10:00:00.000Z"))).toEqual(["Block draft v1 failed", "Block draft v1 cancelled"]);
  });

  test("a week draft writing now shows as a busy card", () => {
    const [item] = planTimeline([], [gen("w", "10:00", { kind: "week", targetWeek: 4, status: "pending" })]);
    expect(item).toMatchObject({ type: "draft", card: true, tone: "busy", label: "Writing week draft v1…" });
  });
});

describe("proposalStates", () => {
  const proposal = (id: string, at: string, parent: string, built: string | null = null) =>
    msg(id, at, { role: "assistant", kind: "proposal", proposal: { parentGenerationId: parent, builtGenerationId: built, changes: [] } as unknown as ChatMessageDto["proposal"] });

  test("only the newest unbuilt proposal on the shown draft is open; older ones are superseded", () => {
    const states = proposalStates([proposal("p1", "10:00", "v1"), proposal("p2", "10:05", "v1")], "v1");
    expect(Object.fromEntries(states)).toEqual({ p1: "superseded", p2: "open" });
  });

  test("a built proposal stays built; a proposal on an older version is superseded", () => {
    const states = proposalStates([proposal("p1", "10:00", "v1", "v2"), proposal("p2", "10:05", "v1")], "v2");
    expect(Object.fromEntries(states)).toEqual({ p1: "built", p2: "superseded" });
  });

  test("the one being built says so; no draft on screen means nothing is open", () => {
    expect(proposalStates([proposal("p1", "10:00", "v1")], "v1", "p1").get("p1")).toBe("building");
    expect(proposalStates([proposal("p1", "10:00", "v1")], null).get("p1")).toBe("superseded");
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

describe("chainTip", () => {
  const d = { name: "B", weeks: [] } as unknown as GenerationDto["draft"];
  test("a link to an older version opens the chain's newest written version", () => {
    const gens = [gen("v1", "09:00", { draft: d }), gen("v2", "09:30", { parentGenerationId: "v1", draft: d }), gen("v3", "09:40", { parentGenerationId: "v2", status: "pending" })];
    expect(chainTip(gens, "v1")?.id).toBe("v2");
    expect(chainTip(gens, "v2")?.id).toBe("v2");
  });
  test("a draft that was never written has no tip", () => {
    expect(chainTip([gen("f", "09:00", { status: "failed_provider" })], "f")).toBeNull();
    expect(chainTip([], "nope")).toBeNull();
  });
});

describe("draftFollowUps", () => {
  const set = (reps: number, type: "working" | "warmup" = "working") => ({ setNumber: 1, type, reps, amrap: false });
  const week = (n: number, main: { reps: number; sets: number }) => ({
    week: n,
    sessions: [
      {
        name: "Lower",
        exercises: [
          { exerciseName: "Glute bridge", block: "prep" as const, prescribedSets: [set(10)] },
          { exerciseName: "Back squat", prescribedSets: [set(5, "warmup"), ...Array.from({ length: main.sets }, () => set(main.reps))] },
        ],
      },
    ],
  });

  test("the last hard week: lighten it, and ask why its main scheme", () => {
    const draft = { weeks: [week(1, { sets: 4, reps: 5 }), week(2, { sets: 4, reps: 2 }), week(3, { sets: 3, reps: 5 })], phasing: { plannedWeeks: 3, weeks: [{ week: 3, directive: "deload" }] } };
    expect(draftFollowUps(draft as never)).toEqual(["Make week 2 lighter", "Why 4×2 in week 2?"]);
  });

  test("no deload: the last week; no draft: nothing", () => {
    expect(draftFollowUps({ weeks: [week(4, { sets: 3, reps: 8 })] } as never)).toEqual(["Make week 4 lighter", "Why 3×8 in week 4?"]);
    expect(draftFollowUps(null)).toEqual([]);
  });
});

describe("decisions in the thread: approved, live, rejected", () => {
  const prog = (id: string, at: string, over: Partial<ThreadProgram> = {}): ThreadProgram => ({
    id,
    name: id,
    status: "draft",
    createdAt: `2026-12-01T${at}:00.000Z`,
    activatedAt: null,
    startsOn: null,
    ...over,
  });

  test("approving a block draft: a line at the time its program was made, not live yet", () => {
    const gens = [gen("v1", "10:05", { status: "approved", approvedProgramId: "p1" })];
    const items = planTimeline([msg("q", "10:00"), msg("later", "10:20")], gens, null, [prog("p1", "10:30")]);
    expect(shape(items)).toEqual(["q", "Block draft v1 approved", "later", "Approved v1 · not live yet"]);
    expect(items.at(-1)).toMatchObject({ type: "event", kind: "approved", tone: "good", programId: "p1" });
  });

  test("activating it: the approved line keeps 'not live yet' (it was, then) and a live line names when week 1 starts", () => {
    const gens = [gen("v1", "10:05"), gen("v2", "10:10", { parentGenerationId: "v1", status: "approved", approvedProgramId: "p1" })];
    const p = prog("p1", "10:30", { status: "active", activatedAt: "2026-12-01T10:40:00.000Z", startsOn: "2026-12-07" });
    const items = planTimeline([msg("q", "10:00", { generationId: "v2" })], gens, null, [p]);
    expect(shape(items).slice(-2)).toEqual(["Approved v2 · not live yet", "Live from Mon 7 Dec"]);
    expect(items.at(-1)).toMatchObject({ type: "event", kind: "live", at: "2026-12-01T10:40:00.000Z", programId: "p1" });
  });

  test("the live line names the program it built on when that one moved to the archive", () => {
    const gens = [gen("v1", "10:05", { basedOnProgramId: "p0", status: "approved", approvedProgramId: "p1" })];
    const live = prog("p1", "10:30", { status: "active", activatedAt: "2026-12-01T10:40:00.000Z", startsOn: "2026-12-07" });
    const old = prog("p0", "08:00", { name: "Strength Base A", status: "archived" });
    expect(decisionEvents(gens, [live, old]).map((e) => e.label)).toEqual(["Approved v1 · not live yet", "Live from Mon 7 Dec · Strength Base A moved to the archive"]);
    expect(decisionEvents(gens, [live, { ...old, status: "active" }]).at(-1)?.label).toBe("Live from Mon 7 Dec");
  });

  test("an approved revision shown as its own line says 'not live yet' there, with no second approved line", () => {
    const gens = [gen("v1", "10:05"), gen("v2", "10:10", { parentGenerationId: "v1", status: "approved", approvedProgramId: "p1" })];
    const items = planTimeline([msg("q", "10:00")], gens, null, [prog("p1", "10:30")]);
    expect(shape(items)).toEqual(["q", "Block draft v1 ready to review", "Block draft v2 approved · not live yet"]);
    expect(decisionEvents(gens, [prog("p1", "10:30")])).toEqual([]);
  });

  test("a program not loaded (deleted), or a week draft's live program: no approved line of its own", () => {
    expect(decisionEvents([gen("v1", "10:05", { status: "approved", approvedProgramId: "gone" })], [])).toEqual([]);
    expect(decisionEvents([gen("w", "10:05", { kind: "week", status: "approved", approvedProgramId: "p1" })], [prog("p1", "08:00")])).toEqual([]);
  });

  test("rejecting a draft: a line with the reason after its card", () => {
    const gens = [gen("v1", "10:05", { status: "rejected", rejectReason: "Too much hinge volume" })];
    const items = planTimeline([msg("q", "10:00")], gens);
    expect(shape(items)).toEqual(["q", "Block draft v1 rejected", "Rejected v1 · “Too much hinge volume”"]);
    expect(items.at(-1)).toMatchObject({ type: "event", kind: "rejected", tone: "quiet" });
  });

  test("a rejected draft's line comes after the chat about it, not at the draft's own time", () => {
    const gens = [gen("v1", "10:05", { status: "rejected", rejectReason: "Too much hinge volume" })];
    const items = planTimeline(
      [msg("q", "10:00"), msg("notice", "10:06", { role: "assistant", kind: "draft", generationId: "v1" }), msg("ask", "10:08", { generationId: "v1" }), msg("later", "10:20")],
      gens,
    );
    expect(shape(items)).toEqual(["q", "notice", "ask", "Rejected v1 · “Too much hinge volume”", "later"]);
    expect(items[3]).toMatchObject({ at: "2026-12-01T10:08:00.000Z" });
  });

  test("a rejected version something was built from, or one shown as its own line, adds no rejected line", () => {
    const built = [gen("v1", "10:05", { status: "rejected" }), gen("v2", "10:10", { parentGenerationId: "v1" })];
    expect(decisionEvents(built, [])).toEqual([]);
    const own = [gen("v1", "10:05", { status: "validated" }), gen("v2", "10:10", { parentGenerationId: "v1", status: "rejected" })];
    expect(decisionEvents(own, [])).toEqual([]);
    expect(decisionEvents(own, [], new Set(["v2"])).map((e) => e.label)).toEqual(["Rejected v2"]);
  });

  test("after New chat, decisions older than the thread stay hidden; with no thread at all, none show", () => {
    const gens = [gen("v1", "09:00", { status: "approved", approvedProgramId: "p1" })];
    expect(shape(planTimeline([msg("fresh", "12:00")], gens, null, [prog("p1", "09:30")]))).toEqual(["fresh"]);
    expect(planTimeline([], gens, null, [prog("p1", "09:30")])).toEqual([]);
    expect(shape(planTimeline([], gens, "2026-12-01T08:59:00.000Z", [prog("p1", "09:30")]))).toEqual(["Block draft v1 approved", "Approved v1 · not live yet"]);
  });
});

const rule = (id: string, at: string, over: Partial<CoachingRuleDto> = {}): CoachingRuleDto => ({
  id,
  clientId: "c1",
  clientName: null,
  text: `rule ${id}`,
  category: "style",
  status: "proposed",
  source: "chat",
  appliedCount: 0,
  violatedCount: 0,
  createdAt: `2026-12-01T${at}:00.000Z`,
  updatedAt: `2026-12-01T${at}:00.000Z`,
  ...over,
});

describe("rule cards in the thread", () => {
  const ruleShape = (items: ReturnType<typeof planTimeline>) => items.map((i) => (i.type === "message" ? i.message.id : i.type === "rule" ? `rule:${i.rule.id}` : i.label));

  test("a learned rule shows at the time it was proposed, after the build it came from", () => {
    const items = planTimeline(
      [msg("ask", "10:00"), msg("built", "10:05", { role: "assistant", kind: "draft", generationId: "g2" }), msg("later", "10:20")],
      [gen("g1", "10:01"), gen("g2", "10:05", { parentGenerationId: "g1" })],
      null,
      [],
      [rule("r1", "10:06")],
    );
    expect(ruleShape(items)).toEqual(["ask", "Block draft v1 ready to review", "built", "rule:r1", "later"]);
    expect(items[3]).toMatchObject({ type: "rule", id: "rule-r1" });
  });

  test("after New chat a rule older than the thread stays hidden, unless it was learned on this visit", () => {
    const old = rule("old", "08:00");
    expect(ruleShape(planTimeline([msg("fresh", "12:00")], [], null, [], [old]))).toEqual(["fresh"]);
    expect(ruleShape(planTimeline([msg("fresh", "12:00")], [], null, [], [old], new Set(["old"])))).toEqual(["rule:old", "fresh"]);
    // No thread at all: only this visit's rules.
    expect(planTimeline([], [], null, [], [old])).toEqual([]);
  });

  test("the member's learned rules belong in their thread; a dismissed one, another member's and a written one don't", () => {
    const rules = [
      rule("waiting", "10:00"),
      rule("kept", "10:01", { status: "active" }),
      rule("dismissed", "10:02", { status: "retired" }),
      rule("boon", "10:03", { clientId: "c2" }),
      rule("mine", "10:04", { source: "manual", status: "active" }),
      rule("note", "10:05", { source: "note" }),
      rule("everyone", "10:06", { clientId: null, status: "active" }),
    ];
    expect(threadRules(rules, "c1").map((r) => r.id)).toEqual(["waiting", "kept", "note"]);
  });

  test("a rule decided on this visit stays, whatever became of it (kept for all members, dismissed)", () => {
    const rules = [rule("everyone", "10:06", { clientId: null, status: "active" }), rule("dismissed", "10:02", { status: "retired" })];
    expect(threadRules(rules, "c1", new Set(["everyone", "dismissed"])).map((r) => r.id)).toEqual(["everyone", "dismissed"]);
  });

  test("the AI's line says what it learned the rule from", () => {
    expect(ruleLead({ source: "chat" }, "Ada")).toBe("Here's the rule I'd take from that change. Change the wording if you like, then keep it.");
    expect(ruleLead({ source: "note" }, "Ada")).toMatch(/^That sounds like something to remember for Ada\./);
  });

  test("Remember this: only on a version built from a chat request", () => {
    const draft = { name: "B", weeks: [] } as unknown as GenerationDto["draft"];
    const gens = [gen("g1", "09:00", { draft }), gen("g2", "10:00", { draft, parentGenerationId: "g1", revisionMessage: "Swap the squat" }), gen("g3", "10:10", { draft, parentGenerationId: "g2" })];
    const built = (generationId: string | null) => msg("m", "10:00", { role: "assistant", kind: "draft", generationId });
    expect(canRemember(built("g2"), gens)).toBe(true);
    expect(canRemember(built("g1"), gens)).toBe(false); // the first draft: no request to learn from
    expect(canRemember(built("g3"), gens)).toBe(false); // a hand edit or plan change: no request
    expect(canRemember({ ...built("g2"), kind: "chat" }, gens)).toBe(false);
    expect(canRemember(built(null), gens)).toBe(false);
  });

  test("Remember this: gone after a reload once a rule was learned from that version", () => {
    const draft = { name: "B", weeks: [] } as unknown as GenerationDto["draft"];
    const gens = [gen("g1", "09:00", { draft }), gen("g2", "10:00", { draft, parentGenerationId: "g1", revisionMessage: "Swap the squat" }), gen("g4", "11:00", { draft, parentGenerationId: "g2", revisionMessage: "Shorter" })];
    const v2 = msg("m2", "10:00", { role: "assistant", kind: "draft", generationId: "g2" });
    const v3 = msg("m3", "11:00", { role: "assistant", kind: "draft", generationId: "g4" });
    const messages = [v2, msg("ask", "10:30", { role: "trainer", kind: "chat" }), v3];
    const learned = rule("r", "10:05", { source: "chat" });
    // Asked on v2: v2's link goes, v3's stays (the rule came before v3).
    expect(canRemember(v2, gens, messages, [learned], "c1")).toBe(false);
    expect(canRemember(v3, gens, messages, [learned], "c1")).toBe(true);
    // Kept for all members (no member) or dismissed: still asked.
    expect(canRemember(v2, gens, messages, [{ ...learned, clientId: null }], "c1")).toBe(false);
    expect(canRemember(v2, gens, messages, [{ ...learned, status: "retired" }], "c1")).toBe(false);
    // A rule from a note, another member's, or one from before the version doesn't count.
    expect(canRemember(v2, gens, messages, [{ ...learned, source: "note" }], "c1")).toBe(true);
    expect(canRemember(v2, gens, messages, [{ ...learned, clientId: "c2" }], "c1")).toBe(true);
    expect(canRemember(v2, gens, messages, [rule("old", "09:30", { source: "chat" })], "c1")).toBe(true);
  });
});
