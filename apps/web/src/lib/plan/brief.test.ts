import { describe, expect, test } from "bun:test";
import { INSTRUCTIONS_MAX, addDays, localDateOf } from "@pt/shared";
import type { GenerationDto, InstructionTemplateDto, ProgramDto } from "$lib/api/types";
import { briefAsk, briefCheck, briefDefaults, briefEvidence, briefGoalName, briefHeading, briefPreview, briefSchemes, briefSetup, briefTemplates, fillPlan, ledgerFold, periodContextLine, schemeAsk, sendBrief, upcomingWeek, weekNotice, type PlanBrief } from "./brief";

const week = (n: number, rotation?: "A" | "B") => ({ week: n, ...(rotation ? { rotation } : {}), sessions: [] });

const program = (o: Partial<ProgramDto> = {}): ProgramDto => ({
  id: "p1",
  clientId: "c1",
  name: "Strength Base A",
  description: null,
  status: "active",
  version: 3,
  aiAssisted: true,
  createdFromProgramId: null,
  weeks: [week(1), week(2), week(3), week(4), week(5), week(6)],
  createdAt: "2026-11-01T00:00:00Z",
  ...o,
});

const own: InstructionTemplateDto[] = [{ id: "t-mine", name: "No barbell Fridays", content: "No barbell work on Fridays.", updatedAt: "" }];
const templates = briefTemplates(own);

const brief = (o: Partial<PlanBrief> = {}): PlanBrief => ({
  mode: "block",
  weeks: 4,
  choice: "same",
  note: "",
  keep: false,
  selected: [],
  targetWeek: null,
  startsOn: "2026-12-07",
  focus: [],
  scheme: null,
  ...o,
});

describe("briefDefaults", () => {
  test("block length and Weeks come from the current program", () => {
    const b = briefDefaults({ mode: "block", current: program(), lastChoice: "alternate", templates });
    expect(b.weeks).toBe(6);
    expect(b.choice).toBe("same");
  });

  test("an A/B program starts on A/B weeks; its planned length wins over the weeks written", () => {
    const ab = program({ weeks: [week(1, "A"), week(2, "B"), week(3, "A")], phasing: { plannedWeeks: 8, weeks: [] } as unknown as ProgramDto["phasing"] });
    const b = briefDefaults({ mode: "block", current: ab, lastChoice: "same", templates });
    expect(b.weeks).toBe(8);
    expect(b.choice).toBe("alternate");
  });

  test("no program: 4 weeks and the trainer's last Weeks choice", () => {
    expect(briefDefaults({ mode: "block", current: null, lastChoice: "alternate", templates })).toMatchObject({ weeks: 4, choice: "alternate" });
  });

  test("a program longer than the AI writes is capped at 12 weeks", () => {
    const long = program({ weeks: Array.from({ length: 16 }, (_, i) => week(i + 1)) });
    expect(briefDefaults({ mode: "block", current: long, lastChoice: "same", templates }).weeks).toBe(12);
  });

  test("a signal's note and hinted rule ride in; an unknown rule is dropped", () => {
    const b = briefDefaults({ mode: "block", current: null, lastChoice: "same", templates, note: "Deload, then build.", templateHint: "t-mine" });
    expect(b).toMatchObject({ note: "Deload, then build.", selected: ["t-mine"] });
    expect(briefDefaults({ mode: "block", current: null, lastChoice: "same", templates, templateHint: "gone" }).selected).toEqual([]);
  });

  test("a week brief keeps its week; a block brief has none", () => {
    expect(briefDefaults({ mode: "week", current: program(), lastChoice: "same", templates, targetWeek: 4 }).targetWeek).toBe(4);
    expect(briefDefaults({ mode: "block", current: program(), lastChoice: "same", templates, targetWeek: 4 }).targetWeek).toBeNull();
  });
});

describe("briefCheck", () => {
  const check = (b: PlanBrief, providerId = "deepseek") => briefCheck(b, { templates, providerId });

  test("a note asking for A/B weeks while Weeks says same: the hint shows", () => {
    expect(check(brief({ note: "Run A/B weeks, upper and lower" })).abHint).toBe(true);
    expect(check(brief({ note: "Run A/B weeks", choice: "alternate" })).abHint).toBe(false);
    expect(check(brief({ note: "Heavier squats" })).abHint).toBe(false);
  });

  test("the A/B hint is a block brief's only: a week and a fill keep the program's weeks", () => {
    expect(check(brief({ mode: "week", targetWeek: 4, note: "alternate A/B" })).abHint).toBe(false);
  });

  test("over the size limit: Generate is off and says by how much", () => {
    const big = brief({ note: "x".repeat(INSTRUCTIONS_MAX + 40) });
    const c = check(big);
    expect(c.meter.over).toBe(true);
    expect(c.meter.overBy).toBe(40);
    expect(c.blocked).toBe("The brief is 40 characters over the AI's limit.");
  });

  test("the rules count toward the limit, and turning one off is offered", () => {
    const rule = templates[0];
    const c = check(brief({ note: "y".repeat(INSTRUCTIONS_MAX - rule.content.length + 10), selected: [rule.id] }));
    expect(c.meter.over).toBe(true);
    expect(c.meter.fixRule?.id).toBe(rule.id);
  });

  test("a kept note goes as the direction, not the instructions, and only 500 fit", () => {
    const c = check(brief({ note: "Squat focus", keep: true }));
    expect(c.request).toMatchObject({ instructions: "", direction: "Squat focus" });
    expect(check(brief({ note: "z".repeat(501), keep: true })).blocked).toMatch(/500 characters/);
  });

  test("block length outside 2–12 blocks Generate", () => {
    expect(check(brief({ weeks: 13 })).blocked).toMatch(/2–12 weeks/);
    expect(check(brief({ weeks: 6 })).blocked).toBeNull();
  });

  test("no model: Generate is off", () => {
    expect(check(brief(), "").blocked).toBe("No AI model is set up.");
  });

  test("the button and the wait follow the mode", () => {
    expect(check(brief({ weeks: 6 })).go).toBe("Draft 6 weeks");
    expect(check(brief({ mode: "week", targetWeek: 4 })).go).toBe("Draft week 4");
    const fill = briefCheck(brief({ mode: "fill" }), { templates, providerId: "deepseek", fill: { writes: [4, 5, 6], tooLong: false } });
    expect(fill.go).toBe("Fill W4–W6");
    expect(check(brief({ weeks: 6 })).wait).toMatch(/^about /);
  });

  test("a fill with nothing left blocks Generate", () => {
    expect(briefCheck(brief({ mode: "fill" }), { templates, providerId: "deepseek", fill: { writes: [], tooLong: false } }).blocked).toMatch(/nothing left to fill/);
  });
});

describe("fillPlan", () => {
  test("logged weeks are kept, the rest are written", () => {
    const p = program();
    const logs = [{ id: "l1", clientId: "c1", programId: "p1", date: "2026-11-03", sets: [] }, { id: "l2", clientId: "c1", programId: "p1", date: "2026-11-10", sets: [] }];
    const f = fillPlan({ ...p, startsOn: "2026-11-02" } as ProgramDto, logs as never);
    expect(f.kept).toEqual([1, 2]);
    expect(f.writes).toEqual([3, 4, 5, 6]);
  });
  test("no program: nothing to fill", () => {
    expect(fillPlan(null, [])).toEqual({ kept: [], writes: [], tooLong: false });
  });
});

describe("sendBrief", () => {
  const gen = { id: "g" } as GenerationDto;
  const calls: { path: string; body: unknown }[] = [];
  const api = {
    generate: async (body: unknown) => (calls.push({ path: "generate", body }), gen),
    fillProgram: async (body: unknown) => (calls.push({ path: "fill", body }), gen),
  };
  const model = { providerId: "deepseek", model: "", effort: "max" };

  test("a block goes to /generate with its length, weeks and direction", async () => {
    calls.length = 0;
    const b = brief({ weeks: 6, choice: "alternate", note: "Squat focus", keep: true });
    await sendBrief(api, b, { clientId: "c1", current: program(), check: briefCheck(b, { templates, providerId: "deepseek" }), model });
    expect(calls[0]).toEqual({
      path: "generate",
      body: { clientId: "c1", basedOnProgramId: "p1", plannedWeeks: 6, alternate: true, direction: "Squat focus", providerId: "deepseek", model: undefined, effort: "max", instructions: undefined },
    });
  });

  test("a week goes to /generate with its week; a fill to /fill", async () => {
    calls.length = 0;
    const w = brief({ mode: "week", targetWeek: 4, note: "Hold loads" });
    await sendBrief(api, w, { clientId: "c1", current: program(), check: briefCheck(w, { templates, providerId: "deepseek" }), model });
    const f = brief({ mode: "fill" });
    await sendBrief(api, f, { clientId: "c1", current: program(), check: briefCheck(f, { templates, providerId: "deepseek" }), model });
    expect(calls.map((c) => c.path)).toEqual(["generate", "fill"]);
    expect(calls[0].body).toMatchObject({ targetWeek: 4, instructions: "Hold loads" });
    expect(calls[1].body).toMatchObject({ programId: "p1" });
  });
});

describe("a brief's training goal", () => {
  const goals = [
    { id: "g-power", name: "Power", presetKey: "power", archivedAt: null, usedIn: 0 },
    { id: "g-run", name: "Return to running", presetKey: null, archivedAt: null, usedIn: 1 },
  ];
  const live = program({ goalId: "g-run", goalName: "Return to running" });

  test("an open block brief follows the program's goal when it changes beside it, until the trainer picks one here", () => {
    const b = briefDefaults({ mode: "block", current: live, lastChoice: "same", templates });
    const changed = { goalId: "g-power", goalName: "Power" };
    expect(briefGoalName(b, live, goals)).toBe("Return to running");
    expect(briefGoalName(b, changed, goals)).toBe("Power");
    expect(briefGoalName(b, { goalId: null, goalName: null }, goals)).toBeNull();
    expect(briefGoalName({ ...b, goalId: "g-run" }, changed, goals)).toBe("Return to running");
    expect(briefGoalName({ ...b, goalId: null }, changed, goals)).toBeNull();
  });

  test("the pick is sent with a block (none as null, so the server doesn't inherit), nothing while it follows the program, and never with a week or a fill", async () => {
    const sent: Record<string, unknown>[] = [];
    const api = {
      generate: async (body: unknown) => (sent.push(body as never), {} as GenerationDto),
      fillProgram: async (body: unknown) => (sent.push(body as never), {} as GenerationDto),
    };
    for (const b of [brief({ goalId: "g-power" }), brief({ goalId: null }), brief(), brief({ mode: "week", targetWeek: 4 }), brief({ mode: "fill" })]) {
      await sendBrief(api, b, { clientId: "c1", current: live, check: briefCheck(b, { templates, providerId: "deepseek" }), model: { providerId: "deepseek", model: "", effort: "" } });
    }
    expect(sent.map((b) => ("goalId" in b ? b.goalId : "absent"))).toEqual(["g-power", null, "absent", "absent", "absent"]);
  });

  test("its name: the pick for a block, the live program's for a week or fill, and the kept name when the list isn't read", () => {
    expect(briefGoalName(brief({ goalId: "g-power" }), live, goals)).toBe("Power");
    expect(briefGoalName(brief({ goalId: null }), live, goals)).toBeNull();
    expect(briefGoalName(brief({ goalId: "g-run" }), live, null)).toBe("Return to running");
    expect(briefGoalName(brief({ goalId: "g-power" }), live, null)).toBeNull();
    for (const mode of ["week", "fill"] as const) expect(briefGoalName(brief({ mode }), live, goals)).toBe("Return to running");
  });

  test("the preview shows the line the AI gets, and none without a goal", () => {
    const b = brief({ goalId: "g-power" });
    const check = briefCheck(b, { templates, providerId: "deepseek" });
    expect(briefPreview(b, check, live, null, "Power")).toStartWith("TRAINING GOAL (this block, trainer's choice; the phase plan sits under it): Power\n\n");
    expect(briefPreview(b, check, live, null, null)).not.toContain("TRAINING GOAL");
  });
});

test("ledgerFold and briefHeading", () => {
  expect(ledgerFold([{ key: "a", value: "", lamp: "green" }, { key: "b", value: "", lamp: "gray" }])).toBe("2 sources · 1 with nothing yet");
  expect(briefHeading(brief())).toBe("Brief");
  expect(briefHeading(brief({ mode: "week", targetWeek: 4 }))).toBe("Week 4 brief");
  expect(briefHeading(brief({ mode: "fill" }), [4, 5, 6])).toBe("Weeks 4–6 brief");
  expect(briefHeading(brief({ mode: "fill" }), [6])).toBe("Week 6 brief");
  expect(briefHeading(brief({ mode: "fill" }), [3, 5, 6])).toBe("Weeks 3, 5 and 6 brief");
});

describe("briefAsk", () => {
  const live = { plannedWeeks: 6, currentWeek: 4 };
  test("a request for the next block opens a block brief with no note", () => {
    expect(briefAsk("Plan Maya's next block", null)).toEqual({ kind: "brief", mode: "block", targetWeek: null, note: "" });
    expect(briefAsk("Draft a 6-week block for Maya, 4 sessions a week", null)).toMatchObject({ mode: "block", note: "Draft a 6-week block for Maya, 4 sessions a week" });
  });
  test("with a live program, week N opens a week brief and fill opens a fill", () => {
    expect(briefAsk("Draft week 5", live)).toEqual({ kind: "brief", mode: "week", targetWeek: 5, note: "" });
    expect(briefAsk("Fill weeks 5–6", live)).toEqual({ kind: "brief", mode: "fill", targetWeek: null, note: "" });
  });
  test("a week brief drafts only the upcoming week: another N keeps it as asked", () => {
    const jonas = { plannedWeeks: 6, currentWeek: 2 };
    expect(briefAsk("Draft week 3", jonas)).toEqual({ kind: "brief", mode: "week", targetWeek: 3, note: "" });
    expect(briefAsk("Draft week 5", jonas)).toEqual({ kind: "brief", mode: "week", targetWeek: 3, note: "", asked: 5 });
    expect(briefAsk("Draft week 9", jonas)).toMatchObject({ mode: "week", targetWeek: 3, asked: 9 });
    expect(briefAsk("Draft week 6", { plannedWeeks: 6, currentWeek: 6 })).toMatchObject({ mode: "week", targetWeek: null, asked: 6 });
  });
  test("the week notice says which week can be drafted", () => {
    expect(weekNotice(5, 3)).toBe("Only week 3 can be drafted now.");
    expect(weekNotice(3, 3)).toBeNull();
    expect(weekNotice(undefined, 3)).toBeNull();
    expect(weekNotice(6, null)).toBe("No week is left to draft in this block.");
    expect(upcomingWeek({ plannedWeeks: 6, currentWeek: 2 })).toBe(3);
    expect(upcomingWeek({ plannedWeeks: 6, currentWeek: 6 })).toBeNull();
  });
  test("a typed request keeps its words as the note", () => {
    expect(briefAsk("Draft week 5 and hold the bench load flat", live)).toMatchObject({ mode: "week", targetWeek: 5, note: "Draft week 5 and hold the bench load flat" });
  });
  test("week numbers mean a block brief when there is no live program", () => {
    expect(briefAsk("Draft week 3", null)).toMatchObject({ mode: "block" });
  });
  test("blank, copy, example and pasted notes are hand-built starts", () => {
    expect(briefAsk("Start a blank draft", null)).toEqual({ kind: "hand", start: "blank" });
    expect(briefAsk("Copy Strength Base A and move the loads up", null)).toEqual({ kind: "hand", start: "copy" });
    expect(briefAsk("Start from an example", null)).toEqual({ kind: "hand", start: "example" });
    expect(briefAsk("Turn my notes into a block", null)).toEqual({ kind: "hand", start: "paste" });
  });
  test("comparing schemes is a hand-built start, though the landing sends it as a question", () => {
    expect(schemeAsk("Compare periodization schemes")).toBe(true);
    expect(briefAsk("Compare periodization schemes", null)).toEqual({ kind: "hand", start: "scheme" });
    expect(schemeAsk("Why did the squat stall?")).toBe(false);
    expect(schemeAsk("Draft the next block on a linear scheme")).toBe(false);
    expect(schemeAsk("Show me the periodization schemes")).toBe(true);
    expect(schemeAsk("list all schemes")).toBe(true);
    expect(schemeAsk("Please compare the linear and wave schemes")).toBe(true);
    // Questions that only name a scheme are Q&A.
    expect(schemeAsk("Show me how Jonas is progressing on this scheme")).toBe(false);
    expect(schemeAsk("List the exercises in his current scheme week")).toBe(false);
    expect(schemeAsk("Which schemes has Jonas run? Show me")).toBe(false);
    expect(briefAsk("Show me how Jonas is progressing on this scheme", null)).toMatchObject({ kind: "brief" });
  });

  test("asks for the scheme list in other words, with a lead-in; comparing a lift across schemes is Q&A", () => {
    for (const ask of [
      "Can you compare the schemes?",
      "What schemes can I pick from?",
      "show me all of the schemes",
      "I'd like to compare periodisation schemes",
      "compare scheme options",
      "Could you list the progression schemes?",
      "Which schemes are there?",
      "Okay, compare the various schemes",
    ])
      expect([ask, schemeAsk(ask)]).toEqual([ask, true]);
    for (const q of [
      "Compare his squat over the last two schemes",
      "Compare Jonas's bench across both schemes",
      "How did the squat compare between the two schemes?",
      "Which schemes has Jonas run? Show me",
      "Compare Maya's deadlift on the two schemes",
      "compare the squat on the wave and linear schemes",
      "compare bench under the linear and wave schemes",
      "Compare how Maya did on these schemes",
      "compare the last two blocks and suggest schemes",
      "show me the schemes Jonas ran",
    ])
      expect([q, schemeAsk(q)]).toEqual([q, false]);
  });

  test("only scheme words sit between compare and schemes; a list ask ends at schemes (or options, or for whom)", () => {
    for (const ask of ["compare the two schemes", "compare linear vs undulating schemes", "Compare all the progression schemes for Maya", "compare the schemes.", "show me the scheme options"])
      expect([ask, schemeAsk(ask)]).toEqual([ask, true]);
  });
});

describe("the brief's block setup (no API field: told to the AI in the instructions)", () => {
  test("defaults start next Monday; sessions a week and training days stay the profile's, not the brief's", () => {
    const b = briefDefaults({ mode: "block", current: null, lastChoice: "same", templates, profile: { today: "2026-12-02" } });
    expect(b).toMatchObject({ startsOn: "2026-12-07", focus: [], scheme: null });
    expect(b).not.toHaveProperty("per");
    expect(b).not.toHaveProperty("days");
  });

  test("no focus, no scheme: no setup lines", () => {
    expect(briefSetup(brief(), [])).toBe("");
  });

  test("focus tags and a scheme each get a line; the schedule never does (the server reads the profile's)", () => {
    const schemes = briefSchemes([{ id: "s1", name: "Wave", description: null, basedOn: null, weeks: [{ week: 1, directive: "base" }, { week: 2, directive: "deload" }], updatedAt: null }] as never, []);
    const setup = briefSetup(brief({ focus: ["Squat", "Bench"], scheme: "s1" }), schemes);
    expect(setup).toBe("Block setup:\n- Focus: Squat, Bench.\n- Progression scheme: Wave (W1 base · W2 deload).");
    expect(setup).not.toMatch(/Schedule/);
    // It goes first in the instructions the generate call gets, and counts toward the limit.
    const c = briefCheck(brief({ note: "Keep it short." }), { templates, providerId: "mock", setup });
    expect(c.request.instructions.startsWith("Block setup:")).toBe(true);
    expect(c.request.instructions.endsWith("Keep it short.")).toBe(true);
    expect(c.meter.used).toBe(c.request.instructions.length);
  });

  test("a week or fill brief has no block setup", () => {
    expect(briefSetup(brief({ mode: "week", focus: ["Squat"] }), [])).toBe("");
  });

  test("hidden presets drop out; the trainer's own schemes follow the presets", () => {
    const all = briefSchemes([], []);
    const some = briefSchemes([], [all[0].id.slice("preset:".length)]);
    expect(some.length).toBe(all.length - 1);
    expect(all.every((x) => x.id.startsWith("preset:"))).toBe(true);
  });

  test("evidence: no program, no figures; sessions logged against planned", () => {
    expect(briefEvidence(null, [])).toEqual([]);
    const p = program({ status: "active", startsOn: "2026-11-02", activatedAt: "2026-11-01T00:00:00Z", weeks: [1, 2, 3].map((n) => ({ week: n, sessions: [{ id: `s${n}a`, exercises: [] }, { id: `s${n}b`, exercises: [] }] })) } as never);
    const logs = [
      { id: "l1", programId: "p1", date: "2026-11-03", sets: [] },
      { id: "l2", programId: "p1", date: "2026-11-10", sets: [] },
      { id: "l3", programId: "other", date: "2026-11-10", sets: [] },
    ] as never;
    const figs = briefEvidence(p, logs, Date.parse("2026-11-12T12:00:00Z"));
    expect(figs.find((f) => f.label === "Sessions")).toMatchObject({ value: "2 / 4", src: "through week 2" });
  });

  test("evidence counts each planned session once in its week, and none noted as not done", () => {
    const p = program({ status: "active", startsOn: "2026-11-02", activatedAt: "2026-11-01T00:00:00Z", weeks: [1, 2, 3].map((n) => ({ week: n, sessions: [1, 2].map((seq) => ({ id: `w${n}s${seq}`, kind: "exercises", seq, exercises: [] })) })) } as never);
    const log = (id: string, date: string, programSessionId: string, over = {}) => ({ id, programId: "p1", date, programSessionId, kind: "exercises", sets: [{ exerciseId: "sq", reps: 5, type: "working" }], ...over });
    const logs = [
      log("l1", "2026-11-02", "w1s1"),
      log("l2", "2026-11-04", "w1s1"),
      log("l3", "2026-11-09", "w2s1"),
      log("l4", "2026-11-10", "w2s2", { sets: [], flags: [{ kind: "skipped" }] }),
    ] as never;
    expect(briefEvidence(p, logs, Date.parse("2026-11-12T12:00:00Z")).find((f) => f.label === "Sessions")?.value).toBe("2 / 4");
  });
});

describe("periodContextLine", () => {
  const startedAgo = (days: number) => {
    const startsOn = addDays(localDateOf(Date.now()), -days);
    return program({ startsOn, activatedAt: `${startsOn}T00:00:00Z`, phasing: { plannedWeeks: 6, phase: "accumulation", weeks: [{ week: 6, directive: "deload" }] } as unknown as ProgramDto["phasing"] });
  };

  test("a running block names its week", () => {
    expect(periodContextLine(startedAgo(8), [], null)).toBe("week 2 of 6");
  });

  test("after the last written week it says the block ended, as the AI prompt does — never week 9 of 6", () => {
    const line = periodContextLine(startedAgo(60), [], null);
    expect(line).toBe("block ended (ran 6 weeks)");
  });

  test("a target week is named as asked", () => {
    expect(periodContextLine(startedAgo(60), [], 6)).toBe("week 6 of 6 · directive deload");
  });
});
