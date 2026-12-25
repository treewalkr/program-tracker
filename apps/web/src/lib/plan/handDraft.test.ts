import { describe, expect, test } from "bun:test";
import { MAX_AI_BLOCK_WEEKS, ProgramWeeksWrite, sessionsByWeekday, type ProgramExercise } from "@pt/shared";
import type { PeriodizationSchemeDto, ProgramExampleDto } from "$lib/api/types";
import {
  blankHandDraft,
  copyBlockInput,
  emptySession,
  defaultSchemePick,
  examplesFor,
  fromDraftForm,
  goalOf,
  handBlocker,
  handFillBlocker,
  handFillWeeks,
  handKeeper,
  handPhasing,
  handProgramInput,
  handSchemeName,
  handWeeks,
  lastBlock,
  nextBlockName,
  pickHandScheme,
  readHandDraft,
  schemeChoices,
  toDraftForm,
  weekCover,
  type HandDraft,
} from "./handDraft";
import { GOAL_GONE, keptGoal } from "$lib/trainingGoals";

let n = 0;
const newId = () => `id-${++n}`;
const catalog = [
  { id: "ex-squat", name: "Back Squat" },
  { id: "ex-bench", name: "Bench Press" },
];
const types = [{ id: "st-strength", name: "Loaded strength", format: "exercises" as const }];

const set = (setNumber: number) => ({ setNumber, type: "working" as const, reps: 5, amrap: false, targetRpe: 8, restSeconds: 150 });
const ex = (exerciseId: string, extra: Partial<ProgramExercise> = {}): ProgramExercise => ({
  id: newId(),
  exerciseId,
  exerciseName: "",
  order: 0,
  prescribedSets: [set(1), set(2), set(3)],
  ...extra,
});

const blank = (o: Partial<Parameters<typeof blankHandDraft>[0]> = {}) =>
  blankHandDraft({ name: "Ploy's first block", sessionsPerWeek: 3, trainingDays: [1, 3, 5], schemes: [], hidden: [], newId, ...o });

/** A blank draft with a main exercise in every session: ready to save. */
function filled(o: Partial<Parameters<typeof blankHandDraft>[0]> = {}): HandDraft {
  const h = blank(o);
  for (const s of h.sessions) s.exercises = [ex("ex-squat")];
  return h;
}

describe("a blank start", () => {
  test("takes the plan defaults: the default scheme, the member's sessions on their training days", () => {
    const h = blank();
    expect(h.selectedSchemeId).toBe("preset:linear-3-1");
    expect(h.schemeMode).toBe("saved");
    expect(h.plannedWeeks).toBe(4);
    expect(h.phase).toBe("intensification");
    expect(h.sessions.map((s) => [s.seq, s.weekday, s.kind])).toEqual([
      [1, 1, "exercises"],
      [2, 3, "exercises"],
      [3, 5, "exercises"],
    ]);
    expect(h.weekB).toBeNull();
  });

  test("the trainer's own scheme comes first; a hidden preset is never the default", () => {
    const mine = { id: "sc-1", name: "My wave", weeks: [{ week: 1, directive: "base" }, { week: 2, directive: "+volume" }, { week: 3, directive: "deload" }] } as PeriodizationSchemeDto;
    expect(defaultSchemePick([mine], [])).toBe("sc-1");
    expect(blank({ schemes: [mine] }).plannedWeeks).toBe(3);
    expect(defaultSchemePick([], ["linear-3-1"])).toBe("preset:block");
  });

  test("Use this on the compare card starts from that scheme", () => {
    const h = blank({ scheme: "preset:hypertrophy-ramp" });
    expect(handSchemeName(h, [])).toBe("Hypertrophy volume ramp");
    expect(h.plannedWeeks).toBe(5);
  });

  test("custom and none keep the length; a scheme with weeks sets it", () => {
    const h = { ...blank(), plannedWeeks: 7 };
    expect(pickHandScheme(h, "none", []).plannedWeeks).toBe(7);
    expect(pickHandScheme(h, "custom", []).plannedWeeks).toBe(4); // the default custom rows
    expect(pickHandScheme(h, "preset:peak-taper", []).plannedWeeks).toBe(3);
  });

  test("no sessions in the profile: three; never more than seven to start", () => {
    expect(blank({ sessionsPerWeek: null, trainingDays: null }).sessions.map((s) => s.weekday)).toEqual([null, null, null]);
    expect(blank({ sessionsPerWeek: 12 }).sessions).toHaveLength(7);
  });
});

describe("save blockers name the week", () => {
  test("weeks covered: the whole block, or each letter's weeks", () => {
    expect(weekCover(null, 4)).toBe("Weeks 1–4");
    expect(weekCover(null, 1)).toBe("Week 1");
    expect(weekCover("A", 4)).toBe("Week A (W1, W3)");
    expect(weekCover("B", 5)).toBe("Week B (W2, W4)");
  });

  test("an empty session names the weeks it repeats in", () => {
    expect(handBlocker(blank())).toBe("Weeks 1–4 · Session 1 needs a main exercise. Movement prep isn't counted.");
    const h = filled();
    h.sessions[1].exercises = [];
    h.sessions[1].name = "Upper";
    expect(handBlocker(h)).toBe("Weeks 1–4 · Upper needs a main exercise. Movement prep isn't counted.");
  });

  test("movement prep alone isn't enough", () => {
    const h = filled();
    h.sessions[2].exercises = [ex("ex-squat", { block: "prep" })];
    expect(handBlocker(h)).toContain("Session 3 needs a main exercise");
  });

  test("with A/B weeks, Week B's own session is named with its weeks", () => {
    const h = filled();
    h.weekB = structuredClone(h.sessions);
    h.weekB[0].exercises = [];
    expect(handBlocker(h)).toBe("Week B (W2, W4) · Session 1 needs a main exercise. Movement prep isn't counted.");
  });

  test("a name, a session, and a cardio modality", () => {
    expect(handBlocker({ ...filled(), name: "  " })).toBe("Name the program to save it.");
    expect(handBlocker({ ...filled(), sessions: [] })).toBe("Weeks 1–4 has no sessions. Add one to save it.");
    const h = filled();
    h.sessions.push({ id: "c", name: "", seq: 1, weekday: null, order: 0, kind: "cardio", exercises: [], cardio: { modality: " ", durationMin: 30 } });
    expect(handBlocker(h)).toBe("Weeks 1–4 · Cardio 1 needs a modality.");
  });

  test("a ready draft has none, and its stamped weeks pass the schema", () => {
    const h = filled();
    expect(handBlocker(h, () => handProgramInput(h, { clientId: "c", catalog, types, schemes: [], newId }).weeks)).toBeNull();
  });
});

describe("stamping", () => {
  test("the template goes into every week with fresh ids, names and catalog names", () => {
    const h = filled();
    h.sessions[0].typeId = "st-strength";
    const input = handProgramInput(h, { clientId: "cl-ploy", catalog, types, schemes: [], newId });
    expect(input.weeks.map((w) => w.week)).toEqual([1, 2, 3, 4]);
    expect(ProgramWeeksWrite.safeParse(input.weeks).success).toBe(true);
    const ids = input.weeks.flatMap((w) => w.sessions.map((s) => s.id));
    expect(new Set(ids).size).toBe(ids.length);
    const s1 = input.weeks[2].sessions[0];
    expect(s1.name).toBe("Session 1");
    expect(s1.typeName).toBe("Loaded strength");
    expect(s1.exercises[0].exerciseName).toBe("Back Squat");
    expect(input.weeks[0].sessions.map((s) => s.weekday)).toEqual([1, 3, 5]);
    expect(input.phasing).toMatchObject({ plannedWeeks: 4, phase: "intensification", nextPhase: "accumulation" });
    expect(input.phasing?.weeks).toHaveLength(4);
  });

  test("A/B weeks: odd weeks run A, even weeks B", () => {
    const h = filled();
    h.weekB = structuredClone(h.sessions).map((s) => ({ ...s, exercises: [ex("ex-bench")] }));
    const input = handProgramInput(h, { clientId: "c", catalog, types, schemes: [], newId });
    expect(input.weeks.map((w) => w.rotation)).toEqual(["A", "B", "A", "B"]);
    expect(input.weeks[1].sessions[0].exercises[0].exerciseName).toBe("Bench Press");
    expect(input.weeks[2].sessions[0].exercises[0].exerciseName).toBe("Back Squat");
  });

  test("a type that doesn't fit the session is dropped", () => {
    const h = filled();
    h.sessions[0].typeId = "st-gone";
    h.sessions[0].typeName = "Gone";
    const s = handProgramInput(h, { clientId: "c", catalog, types, schemes: [], newId }).weeks[0].sessions[0];
    expect(s.typeId).toBeUndefined();
    expect(s.typeName).toBeUndefined();
  });

  test("no periodization plan: no phasing", () => {
    expect(handPhasing({ ...filled(), usePhasing: false }, [])).toBeNull();
    expect(handPhasing({ ...filled(), schemeMode: "none", phase: " " }, [])).toEqual({ plannedWeeks: 4, phase: "block", nextPhase: "accumulation" });
  });
});

describe("two sessions on one day", () => {
  test("they save in the order shown, not the order they were added", () => {
    const first = { ...emptySession([], "exercises", 1, newId), name: "First" };
    const second = { ...emptySession([first], "exercises", 3, newId), name: "Second" };
    // The canvas moves First to Wednesday: it lands after Second.
    const sessions = [{ ...first, weekday: 3, order: 1 }, second];
    const shown = sessionsByWeekday(sessions).get(3)!.map((s) => s.name);
    expect(shown).toEqual(["Second", "First"]);
    for (const week of handWeeks({ ...filled(), sessions }, catalog, types, newId)) {
      expect(sessionsByWeekday(week.sessions).get(3)!.map((s) => [s.name, s.order])).toEqual([["Second", 0], ["First", 1]]);
      expect(week.sessions.map((s) => s.name)).toEqual(["First", "Second"]);
    }
  });
});

describe("Save & fill", () => {
  test(`AI fills blocks of up to ${MAX_AI_BLOCK_WEEKS} weeks`, () => {
    expect(handFillBlocker({ plannedWeeks: 12, weekB: null })).toBeNull();
    expect(handFillBlocker({ plannedWeeks: 13, weekB: null })).toBe("AI fills blocks of up to 12 weeks");
  });

  test("a block needs a week left after the trainer's", () => {
    expect(handFillBlocker({ plannedWeeks: 1, weekB: null })).toContain("2 weeks or longer");
    expect(handFillBlocker({ plannedWeeks: 2, weekB: [] })).toContain("3 weeks or longer");
    expect(handFillWeeks({ plannedWeeks: 4, weekB: null })).toEqual([2, 3, 4]);
    expect(handFillWeeks({ plannedWeeks: 4, weekB: [] })).toEqual([3, 4]);
  });
});

describe("the builder's form", () => {
  test("round-trips through Paste notes' form, placed on the training days", () => {
    const h = filled();
    h.sessions[1].name = "Upper";
    const back = fromDraftForm(toDraftForm(h), { days: [1, 3, 5], types });
    expect(back.sessions.map((s) => [s.id, s.name, s.seq, s.kind])).toEqual(h.sessions.map((s) => [s.id, s.name, s.seq, s.kind]));
    expect(back.sessions.every((s) => s.weekday != null)).toBe(true);
    expect(back.weekB).toBeNull();
  });

  test("a pasted A/B form keeps Week B", () => {
    const f = toDraftForm(filled());
    const back = fromDraftForm({ ...f, weekB: f.sessions }, { days: null, types });
    expect(back.weekB).toHaveLength(3);
  });

  test("the training goal: opens with the one given, is saved, and survives pasted notes; a draft kept before goals existed still loads", () => {
    expect(blank().goalId).toBeNull();
    const h = filled({ goalId: "g-power" });
    expect(h.goalId).toBe("g-power");
    const post = (d: HandDraft) => handProgramInput(d, { clientId: "c", catalog, types, schemes: [], newId });
    expect(post(h).goalId).toBe("g-power");
    expect(fromDraftForm(toDraftForm(h), { days: null, types }).goalId).toBe("g-power");
    const { goalId: _g, ...older } = JSON.parse(JSON.stringify(h));
    const loaded = readHandDraft(older)!;
    expect(loaded.sessions).toHaveLength(3);
    expect(keptGoal(loaded.goalId, [])).toEqual({ goalId: null, notice: null });
    expect(post(loaded).goalId).toBeNull();
  });

  test("a kept draft whose goal was deleted since: cleared, and it says so", () => {
    const kept = readHandDraft(JSON.parse(JSON.stringify(filled({ goalId: "g-gone" }))))!;
    expect(keptGoal(kept.goalId, [{ id: "g-power", name: "Power", presetKey: "power", archivedAt: null, usedIn: 0 }])).toEqual({ goalId: null, notice: GOAL_GONE });
  });

  test("a damaged kept draft reads as none", () => {
    expect(readHandDraft(null)).toBeNull();
    expect(readHandDraft({ name: "x" })).toBeNull();
    expect(readHandDraft({ name: "x", plannedWeeks: 4, sessions: [{}] })).toBeNull();
    expect(readHandDraft(JSON.parse(JSON.stringify(blank())))?.sessions).toHaveLength(3);
  });
});

describe("copy the last block", () => {
  const p = (id: string, status: string, createdAt: string) => ({ id, status, createdAt }) as never;
  test("the live block, else the newest archived one; drafts don't count", () => {
    expect(lastBlock([p("a", "archived", "2026-01-01"), p("b", "active", "2025-01-01")])).toMatchObject({ id: "b" });
    expect(lastBlock([p("a", "archived", "2026-01-01"), p("c", "archived", "2026-03-01"), p("d", "draft", "2026-05-01")])).toMatchObject({ id: "c" });
    expect(lastBlock([p("d", "draft", "2026-05-01")])).toBeNull();
  });

  test("the copy's name follows on", () => {
    expect(nextBlockName("Accumulation")).toBe("Accumulation II");
    expect(nextBlockName("Strength II")).toBe("Strength III");
    expect(nextBlockName("Block 2")).toBe("Block 3");
  });

  test("fresh ids, the same plan, linked back to the source", () => {
    const weeks = handProgramInput(filled(), { clientId: "c", catalog, types, schemes: [], newId }).weeks;
    const input = copyBlockInput({ id: "pg-1", name: "Strength Base A", description: null, weeks, phasing: { plannedWeeks: 4, phase: "base" } }, "cl-ploy");
    expect(input.name).toBe("Strength Base A II");
    expect(input.createdFromProgramId).toBe("pg-1");
    // no goal in the request: the server takes the source block's
    expect("goalId" in input).toBe(false);
    expect(input.weeks[0].sessions[0].id).not.toBe(weeks[0].sessions[0].id);
    expect(input.weeks[0].sessions[0].exercises[0].exerciseId).toBe("ex-squat");
  });

  test("the copy moves the working weights up 2.5%, RPE targets kept", () => {
    const h = filled();
    for (const s of h.sessions) s.exercises = [ex("ex-squat", { prescribedSets: [{ ...set(1), targetWeightKg: 100, targetRpe: 8 }, { ...set(2), targetWeightKg: 80, targetRpe: 7 }] })];
    const weeks = handProgramInput(h, { clientId: "c", catalog, types, schemes: [], newId }).weeks;
    const input = copyBlockInput({ id: "pg-1", name: "Accumulation", description: null, weeks, phasing: null }, "cl-ploy");
    expect(input.weeks[0].sessions[0].exercises[0].prescribedSets.map((x) => [x.targetWeightKg, x.targetRpe])).toEqual([
      [102.5, 8],
      [82, 7],
    ]);
    expect(weeks[0].sessions[0].exercises[0].prescribedSets[0].targetWeightKg).toBe(100);
  });
});

describe("examples and schemes", () => {
  const example = (id: string, goal: string, level: ProgramExampleDto["level"], daysPerWeek: number) => ({ id, programId: `pg-${id}`, goal, level, daysPerWeek }) as ProgramExampleDto;
  test("examples that fit come first, the rest after", () => {
    const list = [example("a", "hypertrophy", "advanced", 5), example("b", "learn to squat", "beginner", 3)];
    const { fit, rest } = examplesFor(list, { goals: "Get strong and squat safely", experience: "beginner", sessionsPerWeek: 3 });
    expect(fit.map((e) => e.id)).toEqual(["b"]);
    expect(rest.map((e) => e.id)).toEqual(["a"]);
  });

  test("schemes: the trainer's own first, then presets that fit the member", () => {
    expect(goalOf("Feel strong on hikes and learn to squat")).toBe("strength");
    expect(goalOf("Build muscle")).toBe("hypertrophy");
    expect(goalOf(null)).toBe("general");
    const mine = { id: "sc-1", name: "My wave", weeks: [] } as unknown as PeriodizationSchemeDto;
    const beginner = schemeChoices([mine], ["block"], { goals: "Learn to squat", experience: "beginner" });
    expect(beginner[0]).toMatchObject({ value: "sc-1", mine: true });
    expect(beginner[1].value).toBe("preset:novice-linear");
    expect(beginner.some((c) => c.value === "preset:block")).toBe(false);
    const lifter = schemeChoices([], [], { goals: "Build muscle", experience: "intermediate" });
    expect(lifter[0].value).toBe("preset:hypertrophy-ramp");
    expect(lifter.at(-1)?.value).toBe("preset:novice-linear");
  });
});


describe("kept on this device", () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  test("an edit just before the draft closes is kept (edit → unmount → stored)", () => {
    const stored: string[] = [];
    let name = "Ploy's first block";
    const keep = handKeeper(() => stored.push(name), 400);
    name = "Strength base";
    const cleanup = keep.edited() as unknown as (() => void) | undefined;
    // Unmount within the 400 ms: the edit effect's cleanup runs, then the close effect's.
    cleanup?.();
    keep.close();
    expect(stored).toEqual(["Strength base"]);
  });

  test("edits close together are written once, after the pause", async () => {
    const stored: number[] = [];
    let v = 0;
    const keep = handKeeper(() => stored.push(v), 20);
    for (v = 1; v <= 3; v++) keep.edited();
    v = 3;
    expect(stored).toEqual([]);
    await wait(40);
    expect(stored).toEqual([3]);
    keep.close();
    expect(stored).toEqual([3]);
  });

  test("saved or thrown away: a waiting write is dropped, and closing writes nothing", () => {
    const stored: number[] = [];
    const keep = handKeeper(() => stored.push(1), 400);
    keep.edited();
    keep.stop();
    keep.close();
    expect(stored).toEqual([]);
  });
});
